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
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const crypto = require('node:crypto');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { displayWidth, extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');

const { ISSUE_RE } = herdrLedger;
const MAX_GROUP_COLS = 24;
const MAX_TITLE_COLS = 28;
const DEFAULT_STALL_MINUTES = 20;
const MAX_REPLIES = 3;
const BUSY = new Set(['preparing', 'queued', 'starting', 'running']);
const TERMINAL_STAGES = new Set(['awaiting_merge', 'done']);
const GROUP_PREFIX = { map: 'Map', epic: 'Epic', fix: 'Fix' };
const COORD_TAG = 'Coord';

// ----------------------------------------------------------------------------
// 阶段拓扑表：单一真相源，决定 launch 方式、分组归属、标题前缀与默认模型角色
// ----------------------------------------------------------------------------
const STAGE_SPEC = {
  map:    { launch: 'top',      groupKind: 'map',  tag: 'Map',    task: 'planning' },
  grill:  { launch: 'top',      groupKind: 'map',  tag: 'Grill',  task: 'planning' },
  proto:  { launch: 'top',      groupKind: 'map',  tag: 'Proto',  task: 'planning' },
  search: { launch: 'subagent', groupKind: 'map',  tag: 'Search', task: 'planning' },
  epic:   { launch: 'top',      groupKind: 'epic', tag: 'Epic',   task: 'planning' },
  mmf:    { launch: 'top',      groupKind: 'epic', tag: 'MMF',    task: 'planning' },
  dev:    { launch: 'subagent', groupKind: 'epic', tag: 'Dev',    task: null },
  merge:  { launch: 'subagent', groupKind: 'epic', tag: 'Merge',  task: 'backend' },
  test:   { launch: 'subagent', groupKind: 'epic', tag: 'Test',   task: 'backend' },
  review: { launch: 'subagent', groupKind: 'epic', tag: 'Review', task: 'planning' },
  repair: { launch: 'subagent', groupKind: 'epic', tag: 'Repair', task: null },
  fix:    { launch: 'top',      groupKind: 'fix',  tag: 'Fix',    task: null },
};

const PROVIDERS = {
  claude:      { providerInstanceId: 'claudeAgent', effortKey: 'effort',          skillPrefix: '/' },
  codex:       { providerInstanceId: 'codex',       effortKey: 'reasoningEffort', skillPrefix: '$' },
  antigravity: { providerInstanceId: 'antigravity', effortKey: 'thought_level',   skillPrefix: '/' },
  pi:          { providerInstanceId: 'pi',          effortKey: 'thinking',        skillPrefix: '/' },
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

function isRegisteredMmf(ledger, groupKey, caller) {
  return Object.values(ledger.lanes).some(
    (l) => l.stage === 'mmf' && l.status !== 'done' && l.group_key === groupKey && l.thread_id === caller,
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

function resolveTarget(roles, stage, spec, task) {
  const chosen = String(task || spec.task || '').trim();
  if (!chosen) throw new Error(`stage "${stage}" 没有默认任务类型，需要显式 --task`);
  const role = roles?.work?.[chosen];
  if (!role) throw new Error(`模型配置缺少 work.${chosen}`);
  const provider = PROVIDERS[role.agent];
  if (!provider) throw new Error(`模型配置 work.${chosen} 的 agent "${role.agent}" 没有 T3 provider 映射`);
  const options = role.effort ? { [provider.effortKey]: role.effort } : {};
  return {
    task: chosen,
    skill_prefix: provider.skillPrefix,
    target: { providerInstanceId: provider.providerInstanceId, model: role.model, options },
  };
}

function topCallbackPrompt(owner, stage) {
  const base = `完成后必须调用 t3_thread_send({ threadId: "${owner}", message: "<状态与结果摘要>" }) 主动向父总控汇报；仅在本会话回复不会自动唤醒父总控。`;
  if (stage === 'mmf') {
    return `${base} 本 MMF 按无人值守自动调度执行（planning_mode: auto、spec_review: auto）：Spec 审核与预览确认、拆票、实施与推远程 PR 全程自动推进，无需停下等人工审 Spec，仅在最终 PR 合入前（awaiting_merge）回报总控由人确认合并。`;
  }
  return base;
}

function ownerTitleForGroup(group) {
  const prefix = GROUP_PREFIX[group.kind];
  const rest = String(group.name || '').startsWith(`${prefix} `)
    ? group.name.slice(prefix.length + 1)
    : group.name;
  return `[${COORD_TAG}] ${rest}`;
}

function planLane(ledger, roles, flags, caller) {
  const { stage, spec } = requireStage(flags.stage);
  const issue = requireIssue(flags.issue, '--issue');
  const ref = resolveGroupRef(stage, spec, flags, issue);
  const group = ensureGroup(ledger, ref, flags['group-label'], caller, spec);
  const tag = stageTag(stage, flags.seq);
  const title = formatPrefixedLabel({ prefix: `[${tag}]`, issue, label: flags.label, maxCols: MAX_TITLE_COLS, kind: '会话标题' });
  const isMmfCaller = spec.groupKind === 'epic' && spec.launch === 'subagent' && isRegisteredMmf(ledger, group.group_key, caller);
  const owner_title = isMmfCaller ? null : ownerTitleForGroup(group);
  const callback_prompt = spec.launch === 'top' ? topCallbackPrompt(caller, stage) : null;
  return { issue, group_key: ref.groupKey, stage, launch: spec.launch, tag, title, owner_title, group, callback_prompt, ...resolveTarget(roles, stage, spec, flags.task) };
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
  const now = new Date().toISOString();
  const lane = {
    id, issue, group_key: ref.groupKey, stage, launch: spec.launch, tag,
    task_id: requireText(flags['task-id'], '--task-id'),
    thread_id: childSnap.threadId,
    owner_thread: owner,
    tree: flags.tree || null,
    status: 'active',
    consecutive_replies: 0,
    max_consecutive_replies: MAX_REPLIES,
    escalated_reason: null,
    seen: null,
    created_at: now,
    updated_at: now,
  };
  ledger.lanes[id] = lane;
  return lane;
}

function setLaneStage(ledger, id, stage) {
  const lane = herdrLedger.requireLane(ledger, id);
  const next = String(stage || '').trim();
  if (!TERMINAL_STAGES.has(next)) {
    const { spec } = requireStage(next);
    if (lane.launch && spec.launch !== lane.launch) {
      throw new Error(`lane "${id}"（${lane.launch}）不能跨拓扑切换到 "${next}"（${spec.launch}）`);
    }
  }
  lane.stage = next;
  lane.consecutive_replies = 0;
  lane.escalated_reason = null;
  lane.status = next === 'done' ? 'done' : next === 'awaiting_merge' ? 'awaiting_merge' : 'active';
  lane.updated_at = new Date().toISOString();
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
    if (lane.status === 'awaiting_merge') { out.awaiting_merge.push(brief(lane)); continue; }
    if (lane.status === 'escalated') { out.escalated.push({ ...brief(lane), reason: lane.escalated_reason }); continue; }
    const snap = snapshots[lane.thread_id];
    const kind = classify(lane, snap, now, stallMinutes);
    if (kind === 'working') { out.working += 1; continue; }
    const sig = `${kind}|${snap?.status}|${snap?.updatedAt}`;
    if (!opts.full && lane.seen === sig) { out.unchanged.push(brief(lane)); continue; }
    lane.seen = sig;
    out[kind].push({ ...brief(lane), status: snap?.status ?? null, pending: snap?.pendingRequestCount ?? 0, tail: snap?.tail ?? null });
  }
  const loud = out.needs_attention.length + out.stalled.length + out.missing.length;
  return { status: loud ? 'attention' : 'quiet', ...out };
}

function brief(lane) {
  return { lane_id: lane.id, issue: lane.issue, stage: lane.stage, launch: lane.launch || null, thread_id: lane.thread_id };
}

function activeOwned(ledger, owner) {
  return Object.values(ledger.lanes).filter((l) => l.owner_thread === owner && !['done', 'awaiting_merge'].includes(l.status));
}

module.exports = {
  STAGE_SPEC, PROVIDERS, DEFAULT_STALL_MINUTES,
  groupId, resolveTarget, planLane, registerLane, setLaneStage, adoptLaneWithGroup, classify, pollLanes, activeOwned,
};
