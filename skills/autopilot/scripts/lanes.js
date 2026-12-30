'use strict';

// ============================================================================
// L3-L6 Contract: autopilot 会话拓扑、命名与 lane 纯逻辑（无 IO）
// - COORD: skills/autopilot/scripts/lanes.js
// - Owns: Map/Epic/Fix 分组身份与唯一总控绑定、顶层/SubAgent 拓扑判定、
//   三层命名格式化与宽度校验、delegate_task/t3_thread_launch 目标解析、
//   lane 登记与跨拓扑阶段拦截、Wake Gating 与交接水位。
// - INVARIANT:
//   1. 全局最大深度 = 1：有 parentThreadId 的子线程绝不能再登记任何 lane；
//   2. 顶层先入组：register 同时校验 owner 与目标线程都在本分组内；
//   3. 一分组一总控：Map/Epic/Fix 分组只绑定唯一 owner_thread（已登记的 MMF
//      顶层会话可在所属 Epic 分组内派生自身 ticket SubAgent）；
//   4. 命名受门禁保护：分组为 "<Map|Epic|Fix> <Key> <简写>"（≤24列），
//      线程标题为 "[<Tag>] <Key> <简写>"（≤28列），plan 同时给出纯调度者兜底标题
//      owner_title（"[Coord] <Key> <简写>"），登记时放行本分组角色前缀或 [Coord]；
//   5. 顶层回报合同受门禁保护：plan 为顶层输出 callback_prompt，register 校验首轮交接合同。
//   6. plan 冻结每条待启动 lane 的模型路由；register 核对线程的 provider/model 后消费计划。
// - CHAIN: MMF 进入 awaiting_merge 后继续巡检和派发同组叶子任务；独立 Fix 在该状态暂停巡检。
// - pollLanes 默认在报告时标记超时，观测到恢复活动后可再报；sentinelTick: true 按送达回执去重。
// - TEST: node --test skills/autopilot/tests/autopilot.test.js
// ============================================================================

const dispatch = require('./dev-dispatch.js');
const crypto = require('node:crypto');
const { standardsExemption } = require('../../implement/scripts/implement.js');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { displayWidth, extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');
const { configKey, dispatchModel, assertDispatchedModel, assertInheritedRuntime } = require('./model-routing.js');

const { ISSUE_RE } = herdrLedger;
const MAX_GROUP_COLS = 24;
const MAX_TITLE_COLS = 28;
const DEFAULT_STALL_MINUTES = 20;
const MAX_REPLIES = 3;
const MAX_MMF_ALIGN_REPLIES = 6;
const MAX_MMF_ALIGN_STALLS = 2;
const ESCALATION_KINDS = new Set([
  'irreversible',
  'scope_drift',
  'mmf_signoff',
  'merge_signoff',
  'circuit_breaker',
]);
const PREVIEW_URL_RE = /^https?:\/\/\S+$/;
const HANDOFF_REASONS = new Set(['coordinator-review', 'mmf_signoff', 'awaiting_merge', 'done', 'blocked']);
const IDLE = new Set(['idle', 'waiting', 'completed', 'failed', 'interrupted', 'cancelled', 'rolled_back']);
const TERMINAL_STAGES = new Set(['awaiting_merge', 'merge_confirmed', 'done']);
const GROUP_PREFIX = { map: 'Map', epic: 'Epic', fix: 'Fix' };
const COORD_TAG = 'Coord';
const BOT_EPIC = { launch: 'top', groupKind: 'epic', tag: 'Epic', task: 'planning' };

// ----------------------------------------------------------------------------
// 阶段拓扑表：单一真相源，决定 launch 方式、分组归属、标题前缀与默认模型角色
// ----------------------------------------------------------------------------
const STAGE_SPEC = {
  map:    { launch: 'top',      groupKind: 'map',  tag: 'Map',    task: 'planning' },
  grill:  { launch: 'top',      groupKind: 'map',  tag: 'Grill',  task: 'design' },
  proto:  { launch: 'top',      groupKind: 'map',  tag: 'Proto',  task: 'design' },
  search: { launch: 'subagent', groupKind: 'map',  tag: 'Search', task: 'research' },
  mmf:    { launch: 'top',      groupKind: 'epic', tag: 'MMF',    task: null },
  dev:    { launch: 'subagent', groupKind: 'epic', tag: 'Dev',    task: null },
  merge:  { launch: 'subagent', groupKind: 'epic', tag: 'Merge',  task: 'backend' },
  test:   { launch: 'subagent', groupKind: 'epic', tag: 'Test',   task: 'testing' },
  review: { launch: 'subagent', groupKind: 'epic', tag: 'Review', task: null },
  repair: { launch: 'subagent', groupKind: 'epic', tag: 'Repair', task: null },
  fix:    { launch: 'top',      groupKind: 'fix',  tag: 'Fix',    task: null },
};

function requireStage(raw, botDispatch) {
  const stage = String(raw || '').trim();
  // dd841/dd850/epic-91：独立 Epic 会话只写一次计划，lane 永远停在 active，白占一个会话。
  if (stage === 'epic') {
    if (botDispatch) return { stage, spec: BOT_EPIC };
    throw new Error('Epic 规划由总控在本线程直接执行 to-epic，不再起独立 Epic 会话；拆出的 MMF 用 ap plan --stage mmf 派发');
  }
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
  return (STAGE_SPEC[stage] || BOT_EPIC).tag;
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
  // 摘要盐是外部合同：T3 现存分组的 UUID 由 `t3code-autopilot:` 盐确定性生成，
  // 改名后盐保持不变，存量 lane 的分组回读与 register 核验才能继续命中。
  const hex = crypto.createHash('sha256').update(`t3code-autopilot:${kind}:${key}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// Coord #116/#129：Epic 总控合入后发现本 Epic 的缺陷，Fix 另起分组会被“本线程已持有分组”拒绝，转手派出的
// 线程又不能当总控，Fix 发不出去。属于本 Epic 的 Fix 用 --epic 挂进原分组，由同一总控登记、收口和归档；
// 与 Epic 无关的 Fix（keyveil #166）仍走独立顶层会话。
function resolveGroupRef(stage, spec, flags, issue) {
  if (stage === 'fix' && flags.epic) return resolveGroupRef('epic', STAGE_SPEC.mmf, { epic: flags.epic }, issue);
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

function isClosed(lane) {
  return lane.status === 'done' || lane.status === 'superseded';
}

function isRegisteredMmf(ledger, groupKey, caller) {
  return Object.values(ledger.lanes).some(
    (l) => isMmf(l) && !isClosed(l) && l.group_key === groupKey && l.thread_id === caller,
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
      Object.values(ledger.lanes).some((l) => l.group_key === g.group_key && !isClosed(l)),
  );
  if (conflict) {
    const mount = conflict.kind === 'epic' && spec.groupKind === 'fix'
      ? `属于本 Epic 的缺陷加 --epic ${conflict.key} 挂进原分组由本线程派发；无关的 Fix ` : '新任务';
    throw new Error(`本线程已持有分组 ${conflict.name}；${mount}请用户另开独立顶层会话执行 autopilot`);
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

const MMF_DISPATCH = '默认不拆：签版后执行 ap dispatch --waves [[MMF]]，由你在本线程端到端实现、修复审查意见并验收，同一上下文不交接。仅当 Spec 写明「拆票依据: parallel|relay <理由>」并有原生子票时，才按波次用 ap plan --stage dev、delegate_task 和 ap register 交给开发者，修复交原开发者。';
const HANDOFF_COMMAND = 'ap handoff --reason';
const EXECUTOR_CONTRACT = '执行转发合同';
const WORKER_GATES = '叶工作树仅跑 Local Action Check（禁止在 t3/* 分支跑 check-git.sh 等仓级钩子），所有 Integration Gate 在 MMF 集成分支统一执行。';

// 配置 work.<task>.executor 时，规划模型只做上下文、计划、验收与集成，产品文件修改强制交执行模型。
function executionPrompt(stage, execution) {
  if (execution?.mode !== 'delegate') return '';
  const exec = execution.task;
  const launch = stage === 'mmf'
    ? `每个切片用 ap plan --stage dev --issue <ticket> --task ${exec} 派发并 ap register`
    : `每个切片用 ap model --launch subagent --task ${exec} 的 launch_args 派发`;
  return ` ${EXECUTOR_CONTRACT}（配置强制，覆盖“由你实现”与 breakeven 判断）：你只负责上下文、计划、验收、集成与中央接线，产品文件修改一律按 worker-dispatch 交 work.${exec} 执行；plan.json 写 "execution": {"source": "config", "task": "${exec}"}，每个 slice 的 task_type 必须是 ${exec}，${launch}。work.${exec} 的候选模型全部失败或熔断时执行 ap escalate 交人工，不得改由自己实现。`;
}

function topCallbackPrompt(owner, stage, execution = null) {
  const base = `需要父总控 "${owner}" 裁决、终审或收口时，在本线程执行 ${HANDOFF_COMMAND} <${[...HANDOFF_REASONS].join('|')}> --summary "<一句话>" [--preview <smyw URL>]，由哨兵送达。等待自己的下级时保持静默。仅通过账本交接向父总控回报。`;
  const routing = ' 每次派发前按 autopilot 的「模型路由」为当次任务生成 launch_args。';
  if (stage === 'mmf') {
    const contract = executionPrompt(stage, execution);
    const workers = contract
      ? `${contract} ${WORKER_GATES}`
      : ` 只有 plan.json 的 breakeven 证明并行墙钟短于本会话直做时，才按 worker-dispatch 拆成互不相交的均衡叶切片（单份 plan.json + gate validate-plan/render-prompt/merge-wave），${WORKER_GATES}`;
    return `${base}${routing} ${MMF_DISPATCH}${workers} 本 MMF 按自动调度执行（planning_mode: auto）。用 coordinator-review 交回 MMF 合同草稿（AEL 支持栈走 .ael/ 薄合同，否则走弹性 Spec）与 Type 2 可逆分歧。Epic 对齐后以 mmf_signoff 交接终审（含 UI 变更时经 smyw 确认原型并附 --preview；UI: none 无需预览），等人工确认后开始开发。PR/MR 就绪后默认走确定性门禁收口（未命中 code-review §1.6 风险触发项时记录 deterministic-only 豁免与 Verifier n/a 回执，仅命中风险项或显式要求时派独立 verifier 验真）并生成经 implement.js 校验通过的验收计划 JSON，按 closeout.md#preview-gate 准备送审（含 UI 变更附 --compare compare/plan.json，非 UI 附 Attention.md），执行 ap handoff --reason awaiting_merge --mmf-plan <abs-path> [--compare <abs-path>] --summary "<一句话>" 交接。总控送审并经人工确认、登记 merge_confirmed 后再合入，最后用 done 交接。`;
  }
  return base + routing + executionPrompt(stage, execution);
}

function ownerTitleForGroup(group) {
  const prefix = GROUP_PREFIX[group.kind];
  const rest = String(group.name || '').startsWith(`${prefix} `)
    ? group.name.slice(prefix.length + 1)
    : group.name;
  return `[${COORD_TAG}] ${rest}`;
}

function planLane(ledger, resolveRole, flags, caller, executionFor = () => null, botLaunch = null) {
  const { stage, spec } = requireStage(flags.stage, botLaunch);
  const issue = requireIssue(flags.issue, '--issue');
  const ref = resolveGroupRef(stage, spec, flags, issue);
  const currentOwner = ledger.groups?.[ref.groupKey]?.owner_thread;
  if (botLaunch && currentOwner && currentOwner !== caller) {
    throw new Error(`分组 ${ref.groupKey} 已有项目总控 ${currentOwner}；由派发 Bot 联系现有总控，请该总控为 ${issue} 执行 ap plan --stage ${stage} 并按普通派工登记`);
  }
  const group = ensureGroup(ledger, ref, flags['group-label'], caller, spec);
  const tag = stageTag(stage, flags.seq);
  const title = formatPrefixedLabel({ prefix: `[${tag}]`, issue, label: flags.label, maxCols: MAX_TITLE_COLS, kind: '会话标题' });
  const isMmfCaller = spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, caller);
  const owner_title = isMmfCaller ? null : ownerTitleForGroup(group);
  const key = configKey(flags, spec.task, stage === 'review');
  const execution = stage === 'mmf' || stage === 'fix' ? executionFor(key.slice('work.'.length)) : null;
  const callback_prompt = spec.launch === 'top' ? topCallbackPrompt(caller, stage, execution) : null;
  let selection = dispatchModel(key, resolveRole(key, flags), spec.launch);
  if (botLaunch) {
    const expected = selection.launch_args.modelSelection;
    selection = [selection, ...selection.fallbacks].find(({ launch_args: { modelSelection: model } }) =>
      model.instanceId === botLaunch.providerInstanceId && model.model === botLaunch.model);
    if (!selection) {
      throw new Error(`${key} 首轮使用 ${botLaunch.providerInstanceId}/${botLaunch.model}，不在当前配置的主选或回退中；派发 Bot 用 ap model --launch top --task ${key.slice(5)} 取得 launch_args 后重新启动（主选 ${expected.instanceId}/${expected.model}）`);
    }
  }
  const plan_id = crypto.randomUUID();
  const plans = ledger.model_plans ??= {};
  plans[plan_id] = { caller, group: group.id, stage, tag, issue, title, route: selection.model_route, ...(execution && { execution }) };
  return { plan_id, issue, group_key: ref.groupKey, stage, launch: spec.launch, tag, title, owner_title, group, callback_prompt, ...selection, ...(execution && { execution }) };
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
    if (!prompt.includes(HANDOFF_COMMAND) || !prompt.includes(owner) || /\bt3_thread_send\b/.test(prompt)) {
      throw new Error(`顶层会话首条消息需使用 ${HANDOFF_COMMAND} 合同交给父总控 "${owner}"；请原样贴入 plan.callback_prompt，仅通过账本交接。`);
    }
    if (stage === 'mmf' && !prompt.includes(MMF_DISPATCH)) {
      throw new Error('MMF 启动消息缺少开发派发合同；原样贴入 plan.callback_prompt');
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

function registerLane(ledger, flags, { owner, ownerSnap, childSnap, botDispatch }) {
  const id = String(flags.id || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error(`--id "${id}" 需匹配 [a-z0-9][a-z0-9._-]{0,63}`);
  if (ledger.lanes[id]) throw new Error(`lane "${id}" 已登记`);
  const { stage, spec } = requireStage(flags.stage, botDispatch);
  const issue = requireIssue(flags.issue, '--issue');
  const ref = resolveGroupRef(stage, spec, flags, issue);
  const group = ledger.groups?.[ref.groupKey];
  if (!group) throw new Error(`分组 ${ref.groupKey} 不存在；先跑 plan`);
  const tag = stageTag(stage, flags.seq);
  const isMmfCaller = spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, owner);
  if (!botDispatch) assertTopology({ owner, ownerSnap, childSnap, group, stage, spec, tag, isMmfCaller });
  assertGroupCaller(ledger, group, spec, owner);
  const planId = flags['plan-id'];
  const plan = ledger.model_plans?.[planId];
  const model_route = registrationRoute(plan, { owner, group, stage, tag, issue });
  assertDispatchedModel(model_route, childSnap);
  if (!botDispatch) assertInheritedRuntime(ownerSnap, childSnap);
  if (!botDispatch && plan.execution?.mode === 'delegate' && !String(childSnap.firstUserText || '').includes(executionPrompt(stage, plan.execution).trim())) {
    throw new Error(`启动消息缺少${EXECUTOR_CONTRACT}（work.${plan.execution.task}）；原样贴入 plan.callback_prompt`);
  }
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
    ...(botDispatch && { bot_dispatch: botDispatch }),
    ...(plan.execution && { execution: plan.execution }),
    task_id: requireText(flags['task-id'], '--task-id'),
    thread_id: childSnap.threadId,
    owner_thread: owner,
    tree: flags.tree || null,
    status: 'active',
    consecutive_replies: 0,
    max_consecutive_replies: MAX_REPLIES,
    mmf_align: isMmf({ tag })
      ? { replies: 0, max_replies: MAX_MMF_ALIGN_REPLIES, stall_count: 0, max_stalls: MAX_MMF_ALIGN_STALLS, last_progress: null }
      : null,
    mmf_signoff: isMmf({ tag }) ? { status: 'required', preview: null, decisions: [] } : null,
    proxy_decisions: [],
    escalated_kind: null,
    escalated_reason: null,
    wake: initialWake(),
    created_at: now,
    updated_at: now,
  };
  ledger.lanes[id] = lane;
  delete ledger.model_plans[planId];
  return lane;
}

function initialWake() {
  return { event_seq: 0, acked_seq: 0, pending_handoff: null, stalled_reported_at: null };
}

function validTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function readWake(lane) {
  if (!Object.hasOwn(lane, 'wake')) return initialWake();
  const wake = lane.wake;
  const error = `lane "${lane.id}" 的 wake 账本状态无效`;
  if (!wake || !Number.isSafeInteger(wake.event_seq) || !Number.isSafeInteger(wake.acked_seq)
    || wake.acked_seq < 0 || wake.acked_seq > wake.event_seq
    || (wake.stalled_reported_at !== null && !validTimestamp(wake.stalled_reported_at))
    || (Object.hasOwn(wake, 'stalled_delivered_update') && !validTimestamp(wake.stalled_delivered_update))) {
    throw new Error(error);
  }
  const pending = wake.pending_handoff;
  const validOptionalPath = (value) => value === undefined || value === null || (typeof value === 'string' && Boolean(value.trim()));
  const validPending = wake.event_seq === wake.acked_seq
    ? pending === null
    : pending?.seq === wake.event_seq && HANDOFF_REASONS.has(pending.reason)
      && typeof pending.summary === 'string' && pending.summary.trim() && validTimestamp(pending.at)
      && (pending.preview === null || (typeof pending.preview === 'string' && PREVIEW_URL_RE.test(pending.preview)))
      && validOptionalPath(pending.mmf_plan) && validOptionalPath(pending.compare);
  if (!validPending) throw new Error(error);
  return wake;
}

const SIGNOFF_ESCALATIONS = new Set(['mmf_signoff', 'merge_signoff']);

function isSignoffEscalated(lane) {
  return lane.status === 'escalated' && isMmf(lane) && SIGNOFF_ESCALATIONS.has(lane.escalated_kind);
}

function canHandoff(lane) {
  return lane.status === 'active'
    || (isMmf(lane) && ['awaiting_merge', 'merge_confirmed'].includes(lane.status))
    || isSignoffEscalated(lane);
}

function recordHandoff(ledger, id, { reason, summary, preview = null, mmfPlan = null, compare = null, now = new Date().toISOString() }) {
  const lane = herdrLedger.requireLane(ledger, id);
  if (!canHandoff(lane)) throw new Error(`lane "${id}" 当前不可交接；请确认本线程仍有活跃 lane`);
  if (!HANDOFF_REASONS.has(reason)) throw new Error(`handoff 需要 --reason <${[...HANDOFF_REASONS].join('|')}>`);
  const text = typeof summary === 'string' ? summary.trim() : '';
  if (!text) throw new Error('handoff 需要 --summary "<一句话>"');
  if (preview !== null && (typeof preview !== 'string' || !PREVIEW_URL_RE.test(preview))) {
    throw new Error('handoff --preview 需要有效的 http(s) URL');
  }
  const normalizedPlan = mmfPlan === null || mmfPlan === undefined ? null : (typeof mmfPlan === 'string' ? mmfPlan.trim() : '');
  if (mmfPlan !== null && mmfPlan !== undefined && !normalizedPlan) {
    throw new Error('handoff --mmf-plan 需要有效的验收计划文件路径');
  }
  const normalizedCompare = compare === null || compare === undefined ? null : (typeof compare === 'string' ? compare.trim() : '');
  if (compare !== null && compare !== undefined && !normalizedCompare) {
    throw new Error('handoff --compare 需要有效的对比页文件路径');
  }
  if (isMmf(lane) && reason === 'awaiting_merge' && !normalizedPlan && !lane.dispatch?.planFile) {
    throw new Error('MMF awaiting_merge 交接需要 --mmf-plan <implement {input, record} JSON 路径>；请先生成并通过 implement.js 校验后再交接');
  }
  const wake = readWake(lane);
  if (wake.event_seq === Number.MAX_SAFE_INTEGER) throw new Error(`lane "${id}" 的交接序号已达上限`);
  if (!validTimestamp(now)) throw new Error('handoff 需要有效时间');
  const event = {
    seq: wake.event_seq + 1, reason, summary: text, preview, at: now,
    ...(normalizedPlan ? { mmf_plan: normalizedPlan } : {}),
    ...(normalizedCompare ? { compare: normalizedCompare } : {}),
  };
  lane.wake = wake;
  wake.event_seq = event.seq;
  wake.pending_handoff = event;
  wake.stalled_reported_at = null;
  return event;
}

function ackHandoff(ledger, id, upToSeq) {
  const lane = herdrLedger.requireLane(ledger, id);
  const wake = readWake(lane);
  const seq = upToSeq ?? wake.event_seq;
  if (!Number.isSafeInteger(seq) || seq < 0 || seq > wake.event_seq) throw new Error(`lane "${id}" 无法确认未签发的交接序号 "${seq}"`);
  if (seq <= wake.acked_seq) return lane;
  wake.acked_seq = seq;
  if (wake.pending_handoff?.seq <= seq) wake.pending_handoff = null;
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
  ackHandoff(ledger, id);
  lane.stage = next;
  lane.consecutive_replies = 0;
  lane.escalated_kind = null;
  lane.escalated_reason = null;
  delete lane.escalated_preview;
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
  if (mode !== 'ops' && mode !== 'mmf-align') {
    throw new Error(`无效 --mode "${mode}"；允许值：<ops|mmf-align>`);
  }
  if (lane.status === 'done') throw new Error(`lane "${id}" 已收口，无法继续分诊`);
  ackHandoff(ledger, id);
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
  const align = lane.mmf_align || {
    replies: 0,
    max_replies: MAX_MMF_ALIGN_REPLIES,
    stall_count: 0,
    max_stalls: MAX_MMF_ALIGN_STALLS,
    last_progress: null,
  };
  lane.mmf_align = align;
  const nextReplies = align.replies + 1;
  const progress = flags.progress !== undefined && flags.progress !== true ? String(flags.progress).trim() : null;
  const stalled = flags.stalled === true || (progress !== null && align.last_progress !== null && progress === align.last_progress);
  const nextStalls = stalled ? align.stall_count + 1 : 0;
  if (nextStalls >= align.max_stalls) {
    lane.status = 'escalated';
    lane.escalated_kind = 'circuit_breaker';
    lane.escalated_reason = `mmf_align_stalled: ${nextStalls} consecutive rounds without progress`;
    lane.updated_at = now;
    return {
      allowed: false,
      reason: 'circuit_breaker',
      lane_id: id,
      mode,
      mmf_align_replies: align.replies,
      stall_count: nextStalls,
      escalated_kind: lane.escalated_kind,
      escalated_reason: lane.escalated_reason,
    };
  }
  if (nextReplies > align.max_replies) {
    lane.status = 'escalated';
    lane.escalated_kind = 'circuit_breaker';
    lane.escalated_reason = `mmf_align_limit: exceeded ${align.max_replies} spec alignment rounds`;
    lane.updated_at = now;
    return {
      allowed: false,
      reason: 'circuit_breaker',
      lane_id: id,
      mode,
      mmf_align_replies: align.replies,
      max_mmf_align_replies: align.max_replies,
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
    mmf_align_replies: align.replies,
    remaining: align.max_replies - align.replies,
    stall_count: align.stall_count,
    proxy_decisions_count: (lane.proxy_decisions || []).length,
  };
}

function escalateLanePolicy(ledger, id, flags = {}) {
  const lane = herdrLedger.requireLane(ledger, id);
  if (lane.status === 'done') throw new Error(`lane "${id}" 已收口，无法升级`);
  const kind = String(flags.kind || '').trim();
  if (!ESCALATION_KINDS.has(kind)) {
    throw new Error(`escalate 需要合法 --kind <${[...ESCALATION_KINDS].join('|')}>；Type 2 可逆决策由 Coordinator 直接裁决，禁止升级人类`);
  }
  const reason = typeof flags.reason === 'string' ? flags.reason.trim() : '';
  if (!reason) throw new Error('escalate 需要 --reason "<一句话>"');
  const preview = flags.preview && flags.preview !== true ? String(flags.preview).trim() : null;
  if (preview && !PREVIEW_URL_RE.test(preview)) {
    throw new Error(`--preview 需要有效的 http(s) URL，收到 "${preview}"`);
  }
  const now = new Date().toISOString();
  if (kind === 'mmf_signoff') {
    const noPreview = flags['no-preview'] === true;
    if (!preview && !noPreview) {
      throw new Error('mmf_signoff 升级必须提供已探活的 --preview <smyw URL>（无 UI 变更的 AEL/弹性 MMF 显式传 --no-preview）');
    }
    const recorded = Array.isArray(lane.proxy_decisions) ? lane.proxy_decisions.map((d) => d.decision) : [];
    const inline = flags.decisions && flags.decisions !== true ? String(flags.decisions).trim() : '';
    const decisions = inline ? [...recorded, inline] : recorded;
    const noProxy = flags['no-proxy-decisions'] === true;
    if (!decisions.length && !noProxy) {
      throw new Error('mmf_signoff 升级必须附 Coordinator 代决摘要（经 record-reply --decision 记账或传 --decisions "<摘要>"；零代决传 --no-proxy-decisions）');
    }
    lane.mmf_signoff = { status: 'pending', preview: preview || null, ...(noPreview && { no_preview: true }), decisions, requested_at: now };
  }
  if (kind !== 'mmf_signoff' && preview) lane.escalated_preview = preview;
  else delete lane.escalated_preview;
  lane.status = 'escalated';
  lane.escalated_kind = kind;
  lane.escalated_reason = reason;
  lane.updated_at = now;
  return ackHandoff(ledger, id);
}

function resolveLanePolicy(ledger, id) {
  const lane = herdrLedger.requireLane(ledger, id);
  readWake(lane);
  if (lane.status !== 'escalated') return lane;
  const previousKind = lane.escalated_kind || null;
  herdrLedger.resolveLane(ledger, id);
  if (previousKind === 'mmf_signoff' && lane.mmf_signoff) {
    lane.mmf_signoff = { ...lane.mmf_signoff, status: 'approved', approved_at: lane.updated_at };
  }
  if (previousKind === 'merge_signoff') {
    lane.merge_signoff = { status: 'approved', approved_at: lane.updated_at };
  }
  if (lane.mmf_align) lane.mmf_align.stall_count = 0;
  lane.escalated_kind = null;
  delete lane.escalated_preview;
  return ackHandoff(ledger, id);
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

function escalationCard(lane) {
  if (lane?.status !== 'escalated') return null;
  const card = { ...brief(lane), kind: lane.escalated_kind || null, reason: lane.escalated_reason };
  if (card.kind === 'mmf_signoff' && lane.mmf_signoff) {
    return { ...card, preview: lane.mmf_signoff.preview, decisions: lane.mmf_signoff.decisions };
  }
  return lane.escalated_preview ? { ...card, preview: lane.escalated_preview } : card;
}

function isThreadIdle(snap) {
  return IDLE.has(snap?.status) && !snap.activeRunId && !(snap.pendingRequestCount > 0);
}

function pendingRequestKey(snap) {
  const identity = snap.pendingRequestIds?.length
    ? ['ids', [...snap.pendingRequestIds].sort()]
    : ['legacy', snap.tail ?? null];
  return crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

function recordStalledDelivery(ledger, owner, receipts) {
  for (const { lane_id, stalled_update } of receipts) {
    const lane = ledger.lanes[lane_id];
    if (!lane || lane.owner_thread !== owner || !canHandoff(lane)) continue;
    const wake = readWake(lane);
    if (Date.parse(wake.stalled_delivered_update) >= Date.parse(stalled_update)) continue;
    wake.stalled_delivered_update = stalled_update;
    lane.wake = wake;
  }
}

function pollLanes(ledger, owner, snapshots, opts = {}) {
  const sentinelTick = opts.sentinelTick === true;
  const now = opts.now ?? Date.now();
  const stallMs = (opts.stallMinutes ?? DEFAULT_STALL_MINUTES) * 60000;
  const out = {
    needs_attention: [], stalled: [], missing: [], unchanged: [], working: 0,
    awaiting_merge: [], escalated: [], dispatch_diagnostics: [], other_threads: 0,
  };
  for (const lane of Object.values(ledger.lanes)) {
    if (isClosed(lane)) continue;
    const owned = lane.owner_thread === owner;
    if (!owned) out.other_threads += 1;
    if (lane.status !== 'escalated' && (owned || lane.thread_id === owner)) {
      const dispatchNeeded = owned && isMmf(lane) && !lane.dispatch;
      const missingDev = lane.dispatch ? dispatch.progress(ledger, lane).missing : [];
      if (dispatchNeeded || missingDev.length) {
        out.dispatch_diagnostics.push({
          ...brief(lane), issue: lane.dispatch?.spec || lane.issue, missing_dev: missingDev, dispatch_needed: dispatchNeeded,
        });
      }
    }
    if (!owned) continue;
    if (lane.status === 'awaiting_merge') out.awaiting_merge.push(brief(lane));
    const card = escalationCard(lane);
    if (card) out.escalated.push(card);
    if (card && !isSignoffEscalated(lane)) continue;
    if (!isWatched(lane)) continue;
    const wake = lane.wake = readWake(lane);
    const handoff = wake.pending_handoff;
    const snap = snapshots[lane.thread_id];
    const lastUpdate = Date.parse(snap?.updatedAt);
    const hasActiveWork = snap?.hasActiveChildren === true || snap?.activeRunId || snap?.status === 'running';
    if (!sentinelTick && hasActiveWork) wake.stalled_reported_at = null;
    if (handoff && handoff.seq > wake.acked_seq) {
      out.needs_attention.push({
        lane_id: lane.id, issue: lane.issue, stage: lane.stage, event_seq: handoff.seq,
        reason: handoff.reason, summary: handoff.summary, preview: handoff.preview,
        ...(handoff.mmf_plan ? { mmf_plan: handoff.mmf_plan } : {}),
        ...(handoff.compare ? { compare: handoff.compare } : {}),
      });
    } else if (card) {
      continue;
    } else if (!snap) {
      out.missing.push({ ...brief(lane), status: null, pending: 0, tail: null });
    } else if (snap.pendingRequestCount > 0) {
      out.needs_attention.push({
        ...brief(lane), status: snap.status, pending: snap.pendingRequestCount, pending_request_key: pendingRequestKey(snap),
      });
    } else if (isThreadIdle(snap) && snap.hasActiveChildren === false && now - lastUpdate >= stallMs) {
      const reported = Date.parse(wake.stalled_delivered_update) >= lastUpdate
        || (!sentinelTick && Date.parse(wake.stalled_reported_at) >= lastUpdate);
      if (reported) out.unchanged.push(brief(lane));
      else {
        const stall = { ...brief(lane), status: snap.status, pending: 0, tail: snap.tail ?? null };
        if (sentinelTick) stall.stalled_update = snap.updatedAt;
        else wake.stalled_reported_at = new Date(now).toISOString();
        out.stalled.push(stall);
      }
    } else {
      out.working += 1;
      if (opts.full) out.unchanged.push(brief(lane));
    }
  }
  const loud = out.needs_attention.length + out.stalled.length + out.missing.length;
  return { status: loud ? 'attention' : 'quiet', ...out };
}

function brief(lane) {
  return { lane_id: lane.id, issue: lane.issue, stage: lane.stage, launch: lane.launch || null, thread_id: lane.thread_id };
}

function isWatched(lane) {
  return !(lane.bot_dispatch && lane.owner_thread === lane.thread_id)
    && !isClosed(lane) && (lane.status !== 'awaiting_merge' || isMmf(lane));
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

const isElasticSpec = spec => spec?.elastic === true && !nonempty(spec.planSha) && !nonempty(spec.specSha);
const COMMIT_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/i;
const DIGEST_HEX = /^[0-9a-f]{64}$/i;
const VERIFIER_EXEMPTIONS = new Set(['docs-only', 'deterministic-only']);

function validateAttestationShape(att, expectedHead) {
  if (!att || typeof att !== 'object') return { ok: false, reason: '缺 Verifiable Attestation 对象' };
  if (!COMMIT_SHA.test(att.parent || '') || !COMMIT_SHA.test(att.head || '')) {
    return { ok: false, reason: 'attestation.parent 与 attestation.head 必须为完整提交哈希' };
  }
  if (expectedHead && att.head !== expectedHead) return { ok: false, reason: `attestation.head (${att.head}) 与当前 head (${expectedHead}) 不一致` };
  if (att.parent === att.head) return { ok: false, reason: 'attestation.parent 不得与 attestation.head 相同' };
  const paths = att.charter?.paths;
  if (!Array.isArray(paths) || !paths.length || !paths.every(nonempty)) {
    return { ok: false, reason: 'Session Charter 须列出至少一条已覆盖路径 (charter.paths)' };
  }
  const uncovered = att.charter?.uncovered ?? [];
  if (!Array.isArray(uncovered) || uncovered.some(u => !nonempty(u?.item) || !nonempty(u?.reason))) {
    return { ok: false, reason: 'charter.uncovered 每项须包含非空 item 与 reason' };
  }
  if (!Array.isArray(att.artifacts) || !att.artifacts.length ||
      att.artifacts.some(a => !nonempty(a?.path) || !DIGEST_HEX.test(a?.sha256 || ''))) {
    return { ok: false, reason: 'Execution Trace Artifact 列表为空或含非法 path / 64 位 sha256' };
  }
  const visible = att.assertions?.visible;
  const sideEffects = att.assertions?.sideEffects;
  if (!Array.isArray(visible) || !visible.length || !visible.every(nonempty)) {
    return { ok: false, reason: 'attestation.assertions.visible 须含至少一条可见状态断言' };
  }
  if (!Array.isArray(sideEffects) || !sideEffects.length || !sideEffects.every(nonempty)) {
    return { ok: false, reason: 'attestation.assertions.sideEffects 须含至少一条副作用断言（无副作用请显式写 none: <reason>）' };
  }
  return { ok: true };
}

function hasVerifierExemption(spec) {
  const ex = spec?.verifierExemption;
  return Boolean(ex && VERIFIER_EXEMPTIONS.has(ex.kind) && nonempty(ex.reason));
}

function isDeterministicOnlyExemption(spec) {
  const ex = spec?.verifierExemption;
  return ex?.kind === 'deterministic-only' && nonempty(ex?.reason);
}

function evidenceKey(facts) {
  const { spec, treeHead, verdict, reviews } = facts;
  const records = reviews.filter(r => r.head === treeHead).sort((a, b) => a.lane.localeCompare(b.lane));
  const specLock = isElasticSpec(spec)
    ? `elastic:${spec.specDigest || digest(JSON.stringify(spec.scenarios || []))}${DIGEST_HEX.test(spec.uiBaselineSha || '') ? `:ui:${spec.uiBaselineSha}` : ''}`
    : spec && `v${spec.version} sha256:${spec.planSha} spec-sha256:${spec.specSha}`;
  return {
    head: treeHead, planDigest: verdict?.planDigest,
    specLock,
    reviews: digest(JSON.stringify(records)),
  };
}

function dispatchBlocks(facts, add) {
  const { spec, waves, branch, epicKey } = facts;
  if (isElasticSpec(spec)) {
    if (spec.hasUi === true && !DIGEST_HEX.test(spec.uiBaselineSha || '')) {
      add('ui-gate', '含 UI 改动的弹性 Spec 缺已确认的 UI 原型/预览基线 (uiBaselineSha)', 'spec');
    }
    if (spec.mode === 'sliced' && (!sameSet(waves.flat(), spec.tickets) ||
        (spec.waves && (spec.waves.length !== waves.length || waves.some((w, i) => !sameSet(w, spec.waves[i])))))) {
      add('tickets', `波次与原生票或依赖不符，须逐票派发 ${spec.tickets}`, 'mmf');
    }
  } else if (!spec || !Number.isSafeInteger(spec.version) || spec.version < 1 || !nonempty(spec.planSha) || !nonempty(spec.specSha)) {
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
  // 无子票的 MMF（锁 mode=waived）按 delegate 合同派 split 片时，清单归一为 sliced；票集相同即一致，片回执由 implement 逐片核验。
  const delegatedWaived = spec?.mode === 'waived' && facts.manifest?.mode === 'sliced';
  if (spec && facts.manifest && (!sameSet(facts.manifest.tickets, spec.tickets) ||
      (facts.manifest.mode !== spec.mode && !delegatedWaived))) {
    add('dispatch', `M1 已派清单与原生票 ${spec.tickets} 不一致`, 'mmf');
  }
  const aelThinNoScenarios = isElasticSpec(spec) && Boolean(spec.ael) && Array.isArray(spec.scenarios) && spec.scenarios.length === 0;
  if (spec && !aelThinNoScenarios && (!Array.isArray(verdict?.scenarios) || !sameSet(verdict.scenarios.map(s => s?.id), spec.scenarios))) {
    add('scenarios', `裁决须逐项覆盖确认版场景 ${spec.scenarios}`, 'implement');
  }
  if (facts.aelCloseout && !facts.aelCloseout.ok) {
    add('ael-closeout', `AEL Contract Crystallization 门禁未通过：${facts.aelCloseout.reason || '需确认 ael check 通过且 .ael/changes/<mmf>.k 已溶解'}`, 'implement');
  }
  for (const check of facts.requiredChecks ?? []) {
    if (check.status === 'pass') continue;
    const owner = check.status === 'invalid' && /Type 1/.test(check.reason) ? 'human' : 'implement';
    add('required-check', `必需检查 ${check.name} ${check.status}：${check.reason}`, owner);
  }
  const verifierCurrent = linkedCurrent(reviews, 'verifier', treeHead);
  if (verifierCurrent.length > 0) {
    const [record] = verifierCurrent;
    const attCheck = validateAttestationShape(record.attestation, treeHead);
    const attVerified = attCheck.ok && record.attestation?.verified !== false;
    if (verifierCurrent.length !== 1 || !nonempty(record.lane) || record.openFindings !== 0 || record.outcome !== 'pass' || !reviewChain(reviews, record) || !attVerified) {
      const detail = !attCheck.ok ? `（${attCheck.reason}）` : record.attestation?.verified === false ? '（磁盘 Execution Trace Artifact 核验失败）' : '';
      add('review', `verifier 需要唯一的当前提交独立验真、零未处理 P0/P1、通过结论与有效 Verifiable Attestation${detail}，增量复审须经 base 接回整段验真`, 'review',
        `按 verifier Review lane 的 result_file 补齐当前 head 的 JSON 结论与 Verifiable Attestation，再运行 ${submit}`);
    }
  } else if (isElasticSpec(spec) && isDeterministicOnlyExemption(spec)) {
    const verifierReceipt = verdict?.checks?.find(g => g.name === 'Verifier');
    if (verifierReceipt?.status !== 'n/a') {
      add('review', 'deterministic-only 豁免须携带 implement.js 校验通过的 Verifier n/a 确定性回执', 'implement', submit);
    }
  } else if (isElasticSpec(spec) && !hasVerifierExemption(spec)) {
    add('review', '当前 head 要求独立 verifier 实证（Verifiable Attestation）；禁止静默回退旧双轴，仅 deterministic-only / docs-only 豁免须显式声明 verifierExemption', 'review',
      `为当前 head 派发独立 verifier 并提交 Verifiable Attestation，或按确定性门禁声明 deterministic-only 豁免后重新运行 ${submit}`);
  } else {
    for (const axis of ['standards', 'spec']) {
      const current = linkedCurrent(reviews, axis, treeHead);
      const [record] = current;
      const receipt = verdict?.checks?.find(g => g.name === (axis === 'standards' ? 'Standards' : 'Spec'));
      const skipped = record?.outcome === 'skipped';
      const exempt = axis === 'standards' && receipt?.status === 'n/a';
      const exemption = skipped ? standardsExemption(record.reason) : null;
      const match = exempt ? skipped && exemption !== null && exemption === standardsReceipt
        : receipt?.status === 'pass' && record?.outcome === 'pass';
      if (current.length !== 1 || !nonempty(record.lane) || record.openFindings !== 0 || !match || !reviewChain(reviews, record)) {
        add('review', `${axis} 需要唯一的当前提交独立审查、零未处理 P0/P1、有效结论，增量复审须经 base 接回整段审查`, 'review',
          `按该轴 Review lane 的 result_file 补齐当前 head 的 JSON 结论，再运行 ${submit}`);
      }
    }
  }
  const hasVerifier = verifierCurrent.length > 0;
  for (const { id, axis, file, legacy, reason } of facts.invalidReviews) {
    const axisCovered = axis ? reviews.some(record => record.axis === axis && record.head === treeHead) : !file;
    if ((!file || legacy) && (hasVerifier || axisCovered)) continue;
    const fix = file ? `由当前 head 的独立审查者补正 result_file ${shellArg(file, 'RESULT_FILE')}`
      : `为当前 head 登记独立 ${axis} Review lane，填写其 result_file`;
    add('review', `Review ${id} 缺可核实的结果文件${reason ? `（${reason}）` : ''}`, 'review', `${fix}，再运行 ${submit}`);
  }
}

// 当前 head 若有多条记录，断链的旧轮次让位给能接回整段审查的那条；全部断链时原样返回以便报错。
function linkedCurrent(reviews, axis, head) {
  const current = reviews.filter(r => r.axis === axis && r.head === head);
  const linked = current.filter(r => reviewChain(reviews, r));
  return linked.length ? linked : current;
}

function axisRounds(reviews, axis) {
  return reviews.filter(r => r.axis === axis).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

// 同轴轮次按时间连成一条链：从当前记录之前最近一次整段审查起，之后每轮的 base 与 prior 必须指向紧邻
// 上一轮的 head 和结果文件摘要，结论合法。跳轮、改写旧轮、缺结论都断链；重新整段审查可以重起一条链。
function reviewChain(reviews, record) {
  const sorted = axisRounds(reviews, record.axis);
  const all = sorted.slice(0, sorted.indexOf(record) + 1);
  const rounds = all.slice(all.findLastIndex(r => r.base === undefined));
  return rounds.every((r, i) => {
    const valid = r.outcome === 'pass' || r.outcome === 'block' || (r.outcome === 'skipped' && r.axis === 'standards');
    if (!valid) return false;
    if (i === 0) return r.base === undefined && r.prior === undefined;
    return r.base === rounds[i - 1].head && r.prior === rounds[i - 1].digest;
  });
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
  const elasticNoCompareHint = isElasticSpec(facts.spec) && facts.spec?.hasUi !== true && !facts.compare && !previous?.compare?.file;
  const compareArg = elasticNoCompareHint ? '' : ` --compare ${shellArg(facts.compare?.file || previous?.compare?.file, 'COMPARE')}`;
  const submit = `ap set-stage --id ${lane.id} --stage awaiting_merge --mmf-plan ${shellArg(facts.planFile, 'MMF_PLAN')}${compareArg}`;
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
  const elasticNoCompare = isElasticSpec(facts.spec) && facts.spec?.hasUi !== true && !compare;
  if (target === 'awaiting_merge') {
    if (!elasticNoCompare && (!compare || (reviewed && (compare.sha256 !== previous.compare.sha256 || compare.file !== previous.compare.file)))) {
      add('merge-confirmed', '缺有效对比页或对比页已替换', 'mmf', submit);
    }
    if (blocks.length) return blocked();
    if (reviewed) return noop;
    const compareSummary = compare ? { file: compare.file, version: compare.version, sha256: compare.sha256 } : { file: 'elastic-no-preview', version: 0, sha256: key.specLock };
    return advance({ key, reviewedAt: facts.now, compare: compareSummary });
  }
  if (!reviewed) add('verdict', '缺本 MMF 的送审记录', 'mmf', submit);
  else if (elasticNoCompare && previous.compare.file === 'elastic-no-preview') {
    if (!(Date.parse(approval?.at) > Date.parse(previous.reviewedAt))) {
      add('merge-confirmed', '缺晚于送审的合入确认时间戳', 'human',
        `ap set-stage --id ${lane.id} --stage merge_confirmed`);
    }
  } else if (!compare || !nonempty(compare.sha256) || compare.sha256 !== previous.compare.sha256 || compare.version !== previous.compare.version ||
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
  axisRounds, reviewChain, validateAttestationShape,
  decide, digest, evidenceKey, sameKey, STAGE_SPEC, DEFAULT_STALL_MINUTES, MAX_MMF_ALIGN_REPLIES, MAX_MMF_ALIGN_STALLS, ESCALATION_KINDS,
  isMmf, isClosed, groupId, planLane, registerLane, setLaneStage, recordLaneReply, escalateLanePolicy, resolveLanePolicy, adoptLaneWithGroup,
  recordHandoff, ackHandoff, HANDOFF_COMMAND, readWake, validTimestamp, recordStalledDelivery, topCallbackPrompt, canHandoff,
  pollLanes, activeOwned, escalationCard, isThreadIdle,
};
