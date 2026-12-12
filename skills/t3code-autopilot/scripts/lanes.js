'use strict';

// ============================================================================
// L3-L6 Contract: t3code-autopilot 会话拓扑、命名与 lane 纯逻辑（无 IO）
// - COORD: skills/t3code-autopilot/scripts/lanes.js
// - Owns: Map/Epic/Fix 分组身份与唯一总控绑定、顶层/SubAgent 拓扑判定、
//   三层命名格式化与宽度校验、delegate_task/t3_thread_launch 目标解析、
//   lane 登记与跨拓扑阶段拦截、T3 线程快照分类。
// - INVARIANT:
//   1. 全局最大深度 = 1：有 parentThreadId 的子线程绝不能再登记任何 lane；
//   2. 顶层先入组：register 同时校验 owner 与目标线程都在本分组内；
//   3. 一分组一总控：Map/Epic/Fix 分组只绑定唯一 owner_thread（已登记的 MMF
//      顶层会话可在所属 Epic 分组内派生自身 ticket SubAgent）；
//   4. 命名受门禁保护：分组为 "<Map|Epic|Fix> <Key> <简写>"（≤24列），
//      线程标题为 "[<Tag>] <Key> <简写>"（≤28列），plan 同时给出纯调度者兜底标题
//      owner_title（"[Coord] <Key> <简写>"），登记时放行本分组角色前缀或 [Coord]；
//   5. 顶层回报合同受门禁保护：plan 为所有 launch==="top" 输出 callback_prompt，
//      register 校验目标顶层会话首条用户消息包含 t3_thread_send 与父总控 threadId。
//   6. plan 冻结每条待启动 lane 的模型路由；register 核对线程的 provider/model 后消费计划。
// - CHAIN: MMF 进入 awaiting_merge 后继续巡检和派发同组叶子任务；独立 Fix 在该状态暂停巡检。
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const dispatch = require('./dev-dispatch.js');
const crypto = require('node:crypto');
const { standardsExemption } = require('../../implement/scripts/implement.js');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { displayWidth, extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');
const { configKey, dispatchModel, assertDispatchedModel } = require('./model-routing.js');

const { ISSUE_RE } = herdrLedger;
const MAX_GROUP_COLS = 24;
const MAX_TITLE_COLS = 28;
const DEFAULT_STALL_MINUTES = 20;
const MAX_REPLIES = 3;
const MAX_SPEC_ALIGN_REPLIES = 6;
const MAX_SPEC_ALIGN_STALLS = 2;
const ESCALATION_KINDS = new Set([
  'irreversible',
  'scope_drift',
  'spec_signoff',
  'merge_signoff',
  'circuit_breaker',
]);
const PREVIEW_URL_RE = /^https?:\/\/\S+$/;
const BUSY = new Set(['preparing', 'queued', 'starting', 'running']);
const TERMINAL_STAGES = new Set(['awaiting_merge', 'merge_confirmed', 'done']);
const GROUP_PREFIX = { map: 'Map', epic: 'Epic', fix: 'Fix' };
const COORD_TAG = 'Coord';

// ----------------------------------------------------------------------------
// 阶段拓扑表：单一真相源，决定 launch 方式、分组归属、标题前缀与默认模型角色
// ----------------------------------------------------------------------------
const STAGE_SPEC = {
  map:    { launch: 'top',      groupKind: 'map',  tag: 'Map',    task: 'planning' },
  grill:  { launch: 'top',      groupKind: 'map',  tag: 'Grill',  task: 'design' },
  proto:  { launch: 'top',      groupKind: 'map',  tag: 'Proto',  task: 'design' },
  search: { launch: 'subagent', groupKind: 'map',  tag: 'Search', task: 'research' },
  epic:   { launch: 'top',      groupKind: 'epic', tag: 'Epic',   task: 'planning' },
  mmf:    { launch: 'top',      groupKind: 'epic', tag: 'MMF',    task: 'planning' },
  dev:    { launch: 'subagent', groupKind: 'epic', tag: 'Dev',    task: null },
  merge:  { launch: 'subagent', groupKind: 'epic', tag: 'Merge',  task: 'backend' },
  test:   { launch: 'subagent', groupKind: 'epic', tag: 'Test',   task: 'testing' },
  review: { launch: 'subagent', groupKind: 'epic', tag: 'Review', task: null },
  repair: { launch: 'subagent', groupKind: 'epic', tag: 'Repair', task: null },
  fix:    { launch: 'top',      groupKind: 'fix',  tag: 'Fix',    task: null },
};

function requireStage(raw) {
  const stage = String(raw || '').trim();
  const spec = STAGE_SPEC[stage];
  if (!spec) throw new Error(`无效 --stage "${stage}"；允许值：<${Object.keys(STAGE_SPEC).join('|')}>`);
  return { stage, spec };
}

function requireIssue(raw, flag) {
  const issue = String(raw || '').trim();
  if (!ISSUE_RE.test(issue)) throw new Error(`${flag} 需要 issue key 或 URL，收到 "${issue}"`);
  return issue;
}

function requireText(raw, flag) {
  const value = String(raw || '').trim();
  if (!value) throw new Error(`缺少 ${flag}`);
  return value;
}

function stageTag(stage, seq) {
  if (stage === 'mmf' && seq !== undefined && seq !== false) {
    const num = String(seq).trim();
    if (!/^[1-9]\d*$/.test(num)) throw new Error(`--seq 需要正整数，收到 "${seq}"`);
    return `M${num}`;
  }
  return STAGE_SPEC[stage].tag;
}

// ----------------------------------------------------------------------------
// 命名格式化：统一前缀 + IssueKey + 中文简写（≥2 汉字），严格限制显示宽度
// ----------------------------------------------------------------------------
function formatPrefixedLabel({ prefix, issue, label, maxCols, kind }) {
  const cleaned = String(label || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) throw new Error(`${kind} 缺少中文简写`);
  if ((cleaned.match(/[\u3400-\u9FFF]/g) || []).length < 2) {
    throw new Error(`${kind} "${cleaned}" 缺少中文简写（至少 2 个汉字）`);
  }
  const key = extractIssueKey(issue);
  const body = key && !cleaned.includes(key) ? `${key} ${cleaned}` : cleaned;
  const formatted = `${prefix} ${body}`;
  const width = displayWidth(formatted);
  if (width > maxCols) {
    throw new Error(`${kind} "${formatted}" 显示宽度 ${width} 超过上限 ${maxCols}，请缩短简写`);
  }
  return formatted;
}

function groupId(kind, key) {
  const hex = crypto.createHash('sha256').update(`t3code-autopilot:${kind}:${key}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function resolveGroupRef(stage, spec, flags, issue) {
  const flagName = spec.groupKind === 'map' ? 'map' : spec.groupKind === 'epic' ? 'epic' : null;
  const raw = flagName && flags[flagName]
    ? requireIssue(flags[flagName], `--${flagName}`)
    : (stage === spec.groupKind ? issue : requireIssue(flags[flagName], `--${flagName}`));
  const key = extractIssueKey(raw) || raw;
  return { kind: spec.groupKind, raw, key, groupKey: `${spec.groupKind}:${key}` };
}

function isMmf(lane) {
  return /^(MMF|M[1-9]\d*)$/.test(lane.tag);
}

function isRegisteredMmf(ledger, groupKey, caller) {
  return Object.values(ledger.lanes).some(
    (l) => isMmf(l) && l.status !== 'done' && l.group_key === groupKey && l.thread_id === caller,
  );
}

function assertGroupCaller(ledger, group, spec, caller) {
  if (spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, caller)) {
    return;
  }
  if (group.owner_thread && group.owner_thread !== caller) {
    throw new Error(`分组 ${group.name} 已由总控 ${group.owner_thread} 持有；交接请先跑 adopt`);
  }
  const conflict = Object.values(ledger.groups || {}).find(
    (g) => g.group_key !== group.group_key && g.owner_thread === caller &&
      Object.values(ledger.lanes).some((l) => l.group_key === g.group_key && l.status !== 'done'),
  );
  if (conflict) {
    throw new Error(`本线程已持有分组 ${conflict.name}；新任务请用 t3_thread_launch 开独立顶层会话`);
  }
}

function ensureGroup(ledger, ref, groupLabel, caller, spec) {
  ledger.groups = ledger.groups || {};
  const known = ledger.groups[ref.groupKey];
  if (known) {
    assertGroupCaller(ledger, known, spec, caller);
    if (!known.owner_thread) known.owner_thread = caller;
    return known;
  }
  if (!groupLabel) {
    throw new Error(`分组 ${ref.groupKey} 尚未创建：首次 plan 需要 --group-label "<中文简写>"`);
  }
  const name = formatPrefixedLabel({
    prefix: GROUP_PREFIX[ref.kind], issue: ref.raw, label: groupLabel, maxCols: MAX_GROUP_COLS, kind: '会话分组',
  });
  const group = { id: groupId(ref.kind, ref.key), name, kind: ref.kind, key: ref.key, group_key: ref.groupKey, owner_thread: caller };
  assertGroupCaller(ledger, group, spec, caller);
  ledger.groups[ref.groupKey] = group;
  return group;
}

const MMF_DISPATCH = '拆票后先执行 ap dispatch，按波次用 ap plan --stage dev、delegate_task 和 ap register 把每张票交给开发者；无子票时将 Spec 交给开发者。你只调度、集成和验收，修复交原开发者或 repair 叶子。';

function topCallbackPrompt(owner, stage) {
  const base = `完成后必须调用 t3_thread_send({ threadId: "${owner}", message: "<状态与结果摘要>" }) 主动向父总控汇报；仅在本会话回复不会自动唤醒父总控。`;
  const routing = ' 每次派发前按 t3code-autopilot 的「模型路由」为当次任务生成 launch_args。';
  if (stage === 'mmf') {
    return `${base}${routing} ${MMF_DISPATCH} 本 MMF 按自动调度执行（planning_mode: auto）：Spec 规划期的 Type 2 可逆决策与 Epic 对齐问题以 NEXT: coordinator-review 交回父总控多轮裁决，不直接阻塞人类；总控确认对齐 Epic 后再经 smyw 打开 Spec 预览并交回 spec_signoff 等用户人工确认放行开发；PR/MR 就绪时按 closeout.md#预览门 生成 compare/plan.json，由总控用 --mmf-plan 和 --compare 登记 awaiting_merge 后经 smyw 打开对比页。用户确认差异后先登记 merge_confirmed，再合入与收尾。`;
  }
  return base + routing;
}

function ownerTitleForGroup(group) {
  const prefix = GROUP_PREFIX[group.kind];
  const rest = String(group.name || '').startsWith(`${prefix} `)
    ? group.name.slice(prefix.length + 1)
    : group.name;
  return `[${COORD_TAG}] ${rest}`;
}

function planLane(ledger, resolveRole, flags, caller) {
  const { stage, spec } = requireStage(flags.stage);
  const issue = requireIssue(flags.issue, '--issue');
  const ref = resolveGroupRef(stage, spec, flags, issue);
  const group = ensureGroup(ledger, ref, flags['group-label'], caller, spec);
  const tag = stageTag(stage, flags.seq);
  const title = formatPrefixedLabel({ prefix: `[${tag}]`, issue, label: flags.label, maxCols: MAX_TITLE_COLS, kind: '会话标题' });
  const isMmfCaller = spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, caller);
  const owner_title = isMmfCaller ? null : ownerTitleForGroup(group);
  const callback_prompt = spec.launch === 'top' ? topCallbackPrompt(caller, stage) : null;
  const key = configKey(flags, spec.task, stage === 'review');
  const selection = dispatchModel(key, resolveRole(key, flags), spec.launch);
  const plan_id = crypto.randomUUID();
  const plans = ledger.model_plans ??= {};
  plans[plan_id] = { caller, group: group.id, stage, tag, issue, title, route: selection.model_route };
  return { plan_id, issue, group_key: ref.groupKey, stage, launch: spec.launch, tag, title, owner_title, group, callback_prompt, ...selection };
}

function registrationRoute(plan, { owner, group, stage, tag, issue }) {
  if (!plan || plan.caller !== owner || plan.group !== group.id || plan.stage !== stage || plan.tag !== tag || plan.issue !== issue) {
    throw new Error(`缺少 ${issue} ${stage} 的匹配模型计划；先跑 ap plan，用 launch_args 启动并传 --plan-id`);
  }
  return plan.route;
}

function assertTopology({ owner, ownerSnap, childSnap, group, stage, spec, tag, isMmfCaller }) {
  if (!ownerSnap) throw new Error(`读不到总控线程 "${owner}"`);
  if (ownerSnap.parentThreadId) throw new Error(`子线程不能再派生子线程（最大深度 1）；当前线程父级为 ${ownerSnap.parentThreadId}`);
  if (ownerSnap.group?.id !== group.id) {
    throw new Error(`总控线程 ${owner} 不在分组 ${group.name}（${group.id}）；先对本线程调 t3_thread_group`);
  }
  if (!isMmfCaller) {
    const rolePrefix = `[${GROUP_PREFIX[group.kind]}] `;
    const coordPrefix = `[${COORD_TAG}] `;
    const ownerTitle = String(ownerSnap.title || '');
    if (!ownerTitle.startsWith(rolePrefix) && !ownerTitle.startsWith(coordPrefix)) {
      const expectedOwnerTitle = ownerTitleForGroup(group);
      throw new Error(`总控线程标题 "${ownerTitle}" 未按调度者规范命名，应以 "${rolePrefix}" 或 "${coordPrefix}" 开头；纯调度会话先对本线程调 t3_thread_update({ action: "rename", title: "${expectedOwnerTitle}" })`);
    }
  }
  if (childSnap.group?.id !== group.id) {
    throw new Error(`目标线程 ${childSnap.threadId} 不在分组 ${group.name}（${group.id}）；先 t3_thread_group 再登记`);
  }
  if (spec.launch === 'top' && childSnap.parentThreadId) {
    throw new Error(`stage "${stage}" 必须用 t3_thread_launch 起顶层会话，不能用 delegate_task`);
  }
  if (spec.launch === 'top') {
    const prompt = String(childSnap.firstUserText || '');
    if (stage === 'mmf' && !prompt.includes(MMF_DISPATCH)) {
      throw new Error('MMF 启动消息缺少开发派发合同；原样贴入 plan.callback_prompt');
    }
    if (!prompt.includes('t3_thread_send') || !prompt.includes(owner)) {
      throw new Error(`顶层会话首条消息缺少回报合同：必须包含 t3_thread_send 与父总控 threadId "${owner}"（直接贴入 plan.callback_prompt）`);
    }
  }
  if (spec.launch === 'subagent' && childSnap.parentThreadId !== owner) {
    throw new Error(`stage "${stage}" 必须由本线程经 delegate_task 派出（实际父线程：${childSnap.parentThreadId || '无'}）`);
  }
  const expectedPrefix = `[${tag}] `;
  if (!String(childSnap.title || '').startsWith(expectedPrefix)) {
    throw new Error(`线程标题 "${childSnap.title || ''}" 未按规范命名，应以 "${expectedPrefix}" 开头`);
  }
}

function registerLane(ledger, flags, { owner, ownerSnap, childSnap }) {
  const id = String(flags.id || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error(`--id "${id}" 需匹配 [a-z0-9][a-z0-9._-]{0,63}`);
  if (ledger.lanes[id]) throw new Error(`lane "${id}" 已登记`);
  const { stage, spec } = requireStage(flags.stage);
  const issue = requireIssue(flags.issue, '--issue');
  const ref = resolveGroupRef(stage, spec, flags, issue);
  const group = ledger.groups?.[ref.groupKey];
  if (!group) throw new Error(`分组 ${ref.groupKey} 不存在；先跑 plan`);
  const tag = stageTag(stage, flags.seq);
  const isMmfCaller = spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, owner);
  assertTopology({ owner, ownerSnap, childSnap, group, stage, spec, tag, isMmfCaller });
  assertGroupCaller(ledger, group, spec, owner);
  const planId = flags['plan-id'];
  const model_route = registrationRoute(ledger.model_plans?.[planId], { owner, group, stage, tag, issue });
  assertDispatchedModel(model_route, childSnap);
  if (stage === 'dev') {
    const title = ledger.model_plans[planId].title;
    if (title && childSnap.title !== title) throw new Error(`开发线程与派发票不匹配，预期标题 ${title}`);
    if (!flags.tree) throw new Error('开发者需要独立可写工作树，登记时传 --repo 和 --base');
    if (flags.tree.path === ownerSnap.worktreePath) throw new Error('开发线程与 MMF 共用工作树；用 worktree 隔离启动开发者');
    if (Object.values(ledger.lanes).some(l => l.thread_id === childSnap.threadId)) {
      throw new Error(`开发线程 ${childSnap.threadId} 已登记；沿原 lane 接续`);
    }
  }
  const now = new Date().toISOString();
  const lane = {
    id, issue, group_key: ref.groupKey, stage, launch: spec.launch, tag, model_route,
    task_id: requireText(flags['task-id'], '--task-id'),
    thread_id: childSnap.threadId,
    owner_thread: owner,
    tree: flags.tree || null,
    status: 'active',
    consecutive_replies: 0,
    max_consecutive_replies: MAX_REPLIES,
    spec_align: isMmf({ tag })
      ? { replies: 0, max_replies: MAX_SPEC_ALIGN_REPLIES, stall_count: 0, max_stalls: MAX_SPEC_ALIGN_STALLS, last_progress: null }
      : null,
    spec_signoff: isMmf({ tag }) ? { status: 'required', preview: null, decisions: [] } : null,
    proxy_decisions: [],
    escalated_kind: null,
    escalated_reason: null,
    seen: null,
    created_at: now,
    updated_at: now,
  };
  ledger.lanes[id] = lane;
  delete ledger.model_plans[planId];
  return lane;
}

function setLaneStage(ledger, id, stage) {
  const lane = herdrLedger.requireLane(ledger, id);
  const next = String(stage || '').trim();
  if (next === 'merge_confirmed' && !isMmf(lane)) throw new Error('merge_confirmed 仅适用于 MMF');
  if (!TERMINAL_STAGES.has(next)) {
    const { spec } = requireStage(next);
    if (lane.launch && spec.launch !== lane.launch) {
      throw new Error(`lane "${id}"（${lane.launch}）不能跨拓扑切换到 "${next}"（${spec.launch}）`);
    }
  }
  if (lane.stage !== next) lane.seen = null;
  lane.stage = next;
  lane.consecutive_replies = 0;
  lane.escalated_kind = null;
  lane.escalated_reason = null;
  lane.status = TERMINAL_STAGES.has(next) ? next : 'active';
  lane.updated_at = new Date().toISOString();
  return lane;
}

function appendProxyDecision(lane, { mode, round, decision, note, now }) {
  const text = String(decision || '').trim();
  if (!text) return;
  lane.proxy_decisions = Array.isArray(lane.proxy_decisions) ? lane.proxy_decisions : [];
  lane.proxy_decisions.push({ round, mode, decision: text, note: note || null, at: now });
}

function recordLaneReply(ledger, id, flags = {}) {
  const lane = herdrLedger.requireLane(ledger, id);
  const mode = String(flags.mode || 'ops').trim();
  if (mode !== 'ops' && mode !== 'spec-align') {
    throw new Error(`无效 --mode "${mode}"；允许值：<ops|spec-align>`);
  }
  const now = new Date().toISOString();
  const note = flags.note ? String(flags.note).trim() : null;
  if (mode === 'ops') {
    const out = herdrLedger.recordReply(ledger, id, note);
    if (out.allowed) appendProxyDecision(lane, { mode, round: out.consecutive_replies, decision: flags.decision, note, now });
    if (!out.allowed && out.reason === 'circuit_breaker') lane.escalated_kind = 'circuit_breaker';
    return out;
  }
  if (lane.status === 'escalated') {
    return { allowed: false, reason: 'already_escalated', lane_id: id, escalated_kind: lane.escalated_kind || null, escalated_reason: lane.escalated_reason };
  }
  const align = lane.spec_align || {
    replies: 0,
    max_replies: MAX_SPEC_ALIGN_REPLIES,
    stall_count: 0,
    max_stalls: MAX_SPEC_ALIGN_STALLS,
    last_progress: null,
  };
  lane.spec_align = align;
  const nextReplies = align.replies + 1;
  const progress = flags.progress !== undefined && flags.progress !== true ? String(flags.progress).trim() : null;
  const stalled = flags.stalled === true || (progress !== null && align.last_progress !== null && progress === align.last_progress);
  const nextStalls = stalled ? align.stall_count + 1 : 0;
  if (nextStalls >= align.max_stalls) {
    lane.status = 'escalated';
    lane.escalated_kind = 'circuit_breaker';
    lane.escalated_reason = `spec_align_stalled: ${nextStalls} consecutive rounds without progress`;
    lane.updated_at = now;
    return {
      allowed: false,
      reason: 'circuit_breaker',
      lane_id: id,
      mode,
      spec_align_replies: align.replies,
      stall_count: nextStalls,
      escalated_kind: lane.escalated_kind,
      escalated_reason: lane.escalated_reason,
    };
  }
  if (nextReplies > align.max_replies) {
    lane.status = 'escalated';
    lane.escalated_kind = 'circuit_breaker';
    lane.escalated_reason = `spec_align_limit: exceeded ${align.max_replies} spec alignment rounds`;
    lane.updated_at = now;
    return {
      allowed: false,
      reason: 'circuit_breaker',
      lane_id: id,
      mode,
      spec_align_replies: align.replies,
      max_spec_align_replies: align.max_replies,
      escalated_kind: lane.escalated_kind,
      escalated_reason: lane.escalated_reason,
    };
  }
  align.replies = nextReplies;
  align.stall_count = nextStalls;
  if (progress !== null) align.last_progress = progress;
  lane.last_reply_note = note;
  appendProxyDecision(lane, { mode, round: nextReplies, decision: flags.decision, note, now });
  lane.updated_at = now;
  return {
    allowed: true,
    lane_id: id,
    mode,
    spec_align_replies: align.replies,
    remaining: align.max_replies - align.replies,
    stall_count: align.stall_count,
    proxy_decisions_count: (lane.proxy_decisions || []).length,
  };
}

function escalateLanePolicy(ledger, id, flags = {}) {
  const lane = herdrLedger.requireLane(ledger, id);
  const kind = String(flags.kind || '').trim();
  if (!ESCALATION_KINDS.has(kind)) {
    throw new Error(`escalate 需要合法 --kind <${[...ESCALATION_KINDS].join('|')}>；Type 2 可逆决策由 Coordinator 直接裁决，禁止升级人类`);
  }
  const reason = String(flags.reason || '').trim();
  if (!reason) throw new Error('escalate 需要 --reason "<一句话>"');
  const preview = flags.preview && flags.preview !== true ? String(flags.preview).trim() : null;
  if (preview && !PREVIEW_URL_RE.test(preview)) {
    throw new Error(`--preview 需要有效的 http(s) URL，收到 "${preview}"`);
  }
  const now = new Date().toISOString();
  if (kind === 'spec_signoff') {
    if (!preview) throw new Error('spec_signoff 升级必须提供已探活的 --preview <smyw URL>');
    const recorded = Array.isArray(lane.proxy_decisions) ? lane.proxy_decisions.map((d) => d.decision) : [];
    const inline = flags.decisions && flags.decisions !== true ? String(flags.decisions).trim() : '';
    const decisions = inline ? [...recorded, inline] : recorded;
    const noProxy = flags['no-proxy-decisions'] === true;
    if (!decisions.length && !noProxy) {
      throw new Error('spec_signoff 升级必须附 Coordinator 代决摘要（经 record-reply --decision 记账或传 --decisions "<摘要>"；零代决传 --no-proxy-decisions）');
    }
    lane.spec_signoff = { status: 'pending', preview, decisions, requested_at: now };
  }
  lane.status = 'escalated';
  lane.escalated_kind = kind;
  lane.escalated_reason = reason;
  lane.updated_at = now;
  return lane;
}

function resolveLanePolicy(ledger, id) {
  const lane = herdrLedger.requireLane(ledger, id);
  const previousKind = lane.escalated_kind || null;
  herdrLedger.resolveLane(ledger, id);
  if (previousKind === 'spec_signoff' && lane.spec_signoff) {
    lane.spec_signoff = { ...lane.spec_signoff, status: 'approved', approved_at: lane.updated_at };
  }
  if (lane.spec_align) lane.spec_align.stall_count = 0;
  lane.escalated_kind = null;
  return lane;
}

function adoptLaneWithGroup(ledger, id, from, caller) {
  const result = herdrLedger.adoptLane(ledger, id, from, caller);
  const lane = ledger.lanes[id];
  const group = lane?.group_key && ledger.groups?.[lane.group_key];
  if (group && (!group.owner_thread || group.owner_thread === from)) {
    group.owner_thread = caller;
  }
  return result;
}

// ----------------------------------------------------------------------------
// 快照分类：T3 线程状态 → lane 需要总控做什么。签名没变的 lane 只报身份。
// ----------------------------------------------------------------------------
function classify(lane, snap, now, stallMinutes) {
  if (!snap) return 'missing';
  if (snap.pendingRequestCount > 0 || snap.status === 'waiting') return 'needs_attention';
  if (BUSY.has(snap.status)) {
    const idle = (now - Date.parse(snap.updatedAt)) / 60000;
    return idle >= stallMinutes ? 'stalled' : 'working';
  }
  return 'needs_attention';
}

function pollLanes(ledger, owner, snapshots, opts = {}) {
  const now = opts.now ?? Date.now();
  const stallMinutes = opts.stallMinutes ?? DEFAULT_STALL_MINUTES;
  const out = { needs_attention: [], stalled: [], missing: [], unchanged: [], working: 0, awaiting_merge: [], escalated: [], other_threads: 0 };
  for (const lane of Object.values(ledger.lanes)) {
    if (lane.status === 'done') continue;
    if (lane.owner_thread !== owner) { out.other_threads += 1; continue; }
    if (lane.status === 'awaiting_merge') out.awaiting_merge.push(brief(lane));
    if (lane.status === 'escalated') {
      out.escalated.push({
        ...brief(lane),
        kind: lane.escalated_kind || null,
        reason: lane.escalated_reason,
        ...(lane.escalated_kind === 'spec_signoff' && lane.spec_signoff ? { preview: lane.spec_signoff.preview, decisions: lane.spec_signoff.decisions } : {}),
      });
      continue;
    }
    if (!isWatched(lane)) continue;
    const snap = snapshots[lane.thread_id];
    const missing = lane.dispatch ? dispatch.progress(ledger, lane).missing : [];
    const unbound = isMmf(lane) && !lane.dispatch;
    const observed = classify(lane, snap, now, stallMinutes);
    const handoff = unbound || missing.length > 0;
    const kind = handoff && observed === 'working' ? 'needs_attention' : observed;
    if (kind === 'working') { out.working += 1; continue; }
    const update = observed === 'working' ? '' : snap?.updatedAt;
    const sig = JSON.stringify([kind, snap?.status, update, missing, unbound]);
    if (!opts.full && lane.seen === sig) { out.unchanged.push(brief(lane)); continue; }
    lane.seen = sig;
    out[kind].push({ ...brief(lane), status: snap?.status ?? null, pending: snap?.pendingRequestCount ?? 0,
      tail: snap?.tail ?? null, ...(handoff && { missing_dev: missing, dispatch_needed: unbound }) });
  }
  const loud = out.needs_attention.length + out.stalled.length + out.missing.length;
  return { status: loud ? 'attention' : 'quiet', ...out };
}

function brief(lane) {
  return { lane_id: lane.id, issue: lane.issue, stage: lane.stage, launch: lane.launch || null, thread_id: lane.thread_id };
}

function isWatched(lane) {
  return lane.status !== 'done' && (lane.status !== 'awaiting_merge' || isMmf(lane));
}

function activeOwned(ledger, owner) {
  return Object.values(ledger.lanes).filter((l) => l.owner_thread === owner && isWatched(l));
}

// L4-L6: decide 只读本轮快照，时间、Git、审查文件和 tracker 由 CLI 采集。
// 送审与合入确认使用同一组门禁。关闭阶段只看已确认记录和目标分支包含关系。
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length > 0 &&
  a.length === b.length && new Set(a).size === a.length && a.every(id => nonempty(id) && b.includes(id));
const sameKey = (a, b) => ['head', 'planDigest', 'specLock', 'reviews'].every(k => nonempty(a?.[k]) && a[k] === b?.[k]);
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function evidenceKey(facts) {
  const { spec, treeHead, verdict, reviews } = facts;
  const records = reviews.filter(r => r.head === treeHead).sort((a, b) => a.lane.localeCompare(b.lane));
  return {
    head: treeHead, planDigest: verdict?.planDigest,
    specLock: spec && `v${spec.version} sha256:${spec.planSha} spec-sha256:${spec.specSha}`,
    reviews: digest(JSON.stringify(records)),
  };
}

function dispatchBlocks(facts, add) {
  const { spec, waves, branch, epicKey } = facts;
  if (!spec || !Number.isSafeInteger(spec.version) || spec.version < 1 || !nonempty(spec.planSha) || !nonempty(spec.specSha)) {
    const gate = facts.specError?.gate || 'spec-lock';
    add(gate, facts.specError?.message || '缺当前确认版双锁', gate === 'review' ? 'review' : 'spec');
  } else {
    if (!sameSet(waves.flat(), spec.tickets) || !['sliced', 'waived'].includes(spec.mode) ||
        (spec.waves && (spec.waves.length !== waves.length || waves.some((w, i) => !sameSet(w, spec.waves[i]))))) {
      add('tickets', `波次与原生票或依赖不符，须逐票派发 ${spec.tickets}`, 'mmf');
    }
  }
  if (!branch || epicKey === undefined) add('branch-name', '缺集成分支或原生父 Epic', 'mmf');
  else if (epicKey !== null && new RegExp(`(?:^|[^a-z0-9])${epicKey}(?:$|[^a-z0-9])`, 'i').test(branch)) {
    add('branch-name', `${branch} 含父 Epic ${epicKey}`, 'mmf', `git branch -m feat/${facts.branchSuffix}`);
  }
}

function reviewBlocks(facts, add, submit) {
  const { dispatchPending, openLeaves, reviews, verdict, spec, treeHead, standardsReceipt } = facts;
  if (dispatchPending.length) add('dispatch', `开发未收口或缺开发者 ${dispatchPending.join(', ')}`, 'dev');
  for (const id of openLeaves) add('open-leaf', `叶子 ${id} 尚未收尾`, facts.owners?.[id] || 'mmf', `ap set-stage --id ${id} --stage done`);
  if (!treeHead || verdict?.verdict !== 'pass' || !Array.isArray(verdict.gaps) || verdict.gaps.length ||
      verdict.head !== treeHead || !nonempty(verdict.planDigest)) {
    const why = verdict && verdict.head !== treeHead ? '裁决 head 与集成树不符' : '缺本次 implement 通过裁决';
    add('verdict', why, 'implement', undefined, verdict?.gaps);
  }
  if (spec && facts.manifest && (!sameSet(facts.manifest.tickets, spec.tickets) || facts.manifest.mode !== spec.mode)) {
    add('dispatch', `M1 已派清单与原生票 ${spec.tickets} 不一致`, 'mmf');
  }
  if (spec && (!Array.isArray(verdict?.scenarios) || !sameSet(verdict.scenarios.map(s => s?.id), spec.scenarios))) {
    add('scenarios', `裁决须逐项覆盖确认版场景 ${spec.scenarios}`, 'implement');
  }
  for (const axis of ['standards', 'spec']) {
    const current = reviews.filter(r => r.axis === axis && r.head === treeHead);
    const [record] = current;
    const receipt = verdict?.checks?.find(g => g.name === (axis === 'standards' ? 'Standards' : 'Spec'));
    const skipped = record?.outcome === 'skipped';
    const exempt = axis === 'standards' && receipt?.status === 'n/a';
    const exemption = skipped ? standardsExemption(record.reason) : null;
    const match = exempt ? skipped && exemption !== null && exemption === standardsReceipt
      : receipt?.status === 'pass' && record?.outcome === 'pass';
    if (current.length !== 1 || !nonempty(record.lane) || record.openFindings !== 0 || !match) {
      add('review', `${axis} 需要唯一的当前提交独立审查、零未处理发现和有效结论`, 'review',
        `按该轴 Review lane 的 result_file 补齐当前 head 的 JSON 结论，再运行 ${submit}`);
    }
  }
  for (const { id, axis, file } of facts.invalidReviews) {
    // 老账本的外部报告没有正式结果路径，有当前轴的正式记录后即可接续。
    if (!file && (!axis || reviews.some(record => record.axis === axis && record.head === treeHead))) continue;
    const fix = file ? `由当前 head 的独立审查者补正 result_file ${shellArg(file, 'RESULT_FILE')}`
      : `为当前 head 登记独立 ${axis} Review lane，填写其 result_file`;
    add('review', `Review ${id} 缺可核实的结果文件`, 'review', `${fix}，再运行 ${submit}`);
  }
}

function shellArg(value, variable) {
  return value ? "'" + value.replaceAll("'", "'\\''") + "'" : `"$${variable}"`;
}

function decide(lane, target, facts) {
  const previous = lane.delivery;
  const blocks = [];
  const blocked = () => ({ kind: 'blocked', blocks });
  const advance = delivery => ({ kind: 'advance', delivery });
  const noop = { kind: 'noop' };
  const submit = `ap set-stage --id ${lane.id} --stage awaiting_merge --mmf-plan ${shellArg(facts.planFile, 'MMF_PLAN')} --compare ${shellArg(facts.compare?.file || previous?.compare?.file, 'COMPARE')}`;
  const add = (gate, missing, owner, recover = facts.recover || submit, gaps) =>
    blocks.push({ gate, missing, owner, recover, ...(gaps && { gaps }) });
  if (previous?.closedAt || lane.status === 'done') {
    if (target === 'done' && previous?.closedAt) return noop;
    add('dispatch', '已关闭的 MMF 不能重启', 'mmf', 'ap list');
    return blocked();
  }
  if (previous?.pending && target !== previous.pending.target) {
    add('dispatch', `先恢复 ${previous.pending.target} 的未完成写入`, 'mmf',
      previous.pending.target === 'done' ? `ap set-stage --id ${lane.id} --stage done` : submit);
    return blocked();
  }
  if (target === 'done') {
    if (!previous?.reviewedAt || !previous.key?.head || !previous.compare || !lane.dispatch || !lane.tree) {
      add('verdict', '缺送审记录，请重新送审', 'mmf', submit);
    }
    if (!previous?.approval || lane.stage !== 'merge_confirmed') {
      add('merge-confirmed', '缺合入确认', 'human', `ap set-stage --id ${lane.id} --stage merge_confirmed`);
    }
    const flags = facts.keepFlags.map(key => `--${key}`).join(' ');
    const options = flags ? ` ${flags} --reason ${shellArg(facts.keepReason, 'KEEP_REASON')}` : '';
    const close = `ap set-stage --id ${lane.id} --stage done${options}`;
    if (previous?.key?.head && lane.tree && !facts.landedIn(previous.key.head)) {
      add('landed', `${lane.tree.target} 尚未包含送审提交 ${previous.key.head}`, 'mmf', close);
    }
    if (facts.closeError) add('landed', facts.closeError, 'mmf', close);
    return blocks.length ? blocked() : advance({ ...previous, landed: { target: lane.tree.target, readAt: facts.now } });
  }
  if (target === 'dispatch' && previous) {
    add('dispatch', '送审后不能重新派发', 'mmf', submit);
  }
  if (facts.dispatchError) add('dispatch', facts.dispatchError, 'mmf');
  if (facts.specReadError) {
    const { gate = 'spec-lock', message } = facts.specReadError;
    add(gate, `当前证据读取失败：${message}`, 'spec', target === 'merge_confirmed'
      ? `ap set-stage --id ${lane.id} --stage merge_confirmed` : undefined);
    return blocked();
  }
  dispatchBlocks(facts, add);
  if (target === 'dispatch') return blocks.length ? blocked() : advance(null);
  reviewBlocks(facts, add, submit);
  const key = evidenceKey(facts);
  const reviewed = previous?.reviewedAt && previous.key && previous.compare;
  if (reviewed && !sameKey(previous.key, key)) {
    for (const [name, gate, owner] of [['head', 'verdict', 'implement'], ['planDigest', 'verdict', 'implement'],
      ['specLock', 'spec-lock', 'spec'], ['reviews', 'review', 'review']]) {
      if (nonempty(key[name]) && previous.key[name] !== key[name]) add(gate, `送审 ${name} 已变化，需重新送审`, owner, submit);
    }
  }
  const { compare, approval } = facts;
  if (target === 'awaiting_merge') {
    if (!compare || (reviewed && (compare.sha256 !== previous.compare.sha256 || compare.file !== previous.compare.file))) {
      add('merge-confirmed', '缺有效对比页或对比页已替换', 'mmf', submit);
    }
    if (blocks.length) return blocked();
    if (reviewed) return noop;
    const { file, version, sha256 } = compare;
    return advance({ key, reviewedAt: facts.now, compare: { file, version, sha256 } });
  }
  if (!reviewed) add('verdict', '缺本 MMF 的送审记录', 'mmf', submit);
  else if (!compare || !nonempty(compare.sha256) || compare.sha256 !== previous.compare.sha256 || compare.version !== previous.compare.version ||
           compare.file !== previous.compare.file || compare.head !== previous.key.head ||
           compare.planDigest !== previous.key.planDigest || compare.specLock !== previous.key.specLock ||
           !(Date.parse(approval?.at) > Date.parse(previous.reviewedAt))) {
    add('merge-confirmed', '缺晚于送审的 smyw 确认，或对比页版本、摘要、绑定已变化', 'human',
      `ap set-stage --id ${lane.id} --stage merge_confirmed`);
  }
  if (blocks.length) return blocked();
  if (previous.approval?.sha256 === approval.sha256 && previous.approval.at === approval.at) return noop;
  return advance({ ...previous, approval });
}

module.exports = {
  decide, digest, evidenceKey, sameKey, STAGE_SPEC, DEFAULT_STALL_MINUTES, MAX_SPEC_ALIGN_REPLIES, MAX_SPEC_ALIGN_STALLS, ESCALATION_KINDS,
  isMmf, groupId, planLane, registerLane, setLaneStage, recordLaneReply, escalateLanePolicy, resolveLanePolicy, adoptLaneWithGroup, classify, pollLanes, activeOwned,
};
