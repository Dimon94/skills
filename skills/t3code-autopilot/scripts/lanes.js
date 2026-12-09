'use strict';

// ============================================================================
// L3-L6 Contract: t3code-autopilot lane 纯逻辑（无 IO）
// - COORD: skills/t3code-autopilot/scripts/lanes.js
// - Owns: Epic 分组身份、delegate_task 目标解析、lane 登记、T3 线程快照分类。
// - 复用 herdr-autopilot 的账本状态机（recordReply / setStage / escalate / resolve）、
//   命名宽度校验与 ISSUE_RE；本模块只补 T3 原生 lane 的差异。
// - INVARIANT: 同一 Epic 永远得到同一个分组 id（由 Epic key 哈希而来，跨线程可重算）；
//   lane 必须已在本 Epic 分组里才能登记；每个快照签名只报一次。
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const crypto = require('node:crypto');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { formatVisualLabel, extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');

const { ISSUE_RE } = herdrLedger;
const STAGE_TASK = { epic: 'planning', spec: 'planning', tickets: 'planning', pipeline: 'planning', wayfinder: 'planning' };
const OPEN_STAGES = new Set(['epic', 'spec', 'tickets', 'pipeline', 'wayfinder', 'bugfix']);
const MAX_GROUP_COLS = 24;
const MAX_TITLE_COLS = 24;
const DEFAULT_STALL_MINUTES = 20;
const MAX_REPLIES = 3;
const BUSY = new Set(['preparing', 'queued', 'starting', 'running']);

// ----------------------------------------------------------------------------
// 模型配置 agent → T3 provider 实例与其 effort 选项名
// ----------------------------------------------------------------------------
const PROVIDERS = {
  claude: { providerInstanceId: 'claudeAgent', effortKey: 'effort', skillPrefix: '/' },
  codex: { providerInstanceId: 'codex', effortKey: 'reasoningEffort', skillPrefix: '$' },
  antigravity: { providerInstanceId: 'antigravity', effortKey: 'thought_level', skillPrefix: '/' },
  pi: { providerInstanceId: 'pi', effortKey: 'thinking', skillPrefix: '/' },
};

function requireIssue(raw, flag) {
  const issue = String(raw || '').trim();
  if (!ISSUE_RE.test(issue)) throw new Error(`${flag} 需要 issue key 或 URL，收到 "${issue}"`);
  return issue;
}

function resolveTarget(roles, stage, task) {
  const chosen = String(task || STAGE_TASK[stage] || '').trim();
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

// 分组 id 由 Epic key 派生：任何线程、任何时刻重算都得到同一个分组。
function epicGroupId(epic) {
  const hex = crypto.createHash('sha256').update(`t3code-autopilot:${epic}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function epicGroup(ledger, epic, label) {
  ledger.groups = ledger.groups || {};
  const known = ledger.groups[epic];
  if (known) return known;
  const name = formatVisualLabel({ issue: epic, label, maxCols: MAX_GROUP_COLS, kind: 'Epic 分组' });
  const group = { id: epicGroupId(extractIssueKey(epic) || epic), name };
  ledger.groups[epic] = group;
  return group;
}

function planLane(ledger, roles, flags) {
  const issue = requireIssue(flags.issue, '--issue');
  const epic = flags.epic ? requireIssue(flags.epic, '--epic') : issue;
  const stage = String(flags.stage || '').trim();
  if (!OPEN_STAGES.has(stage)) throw new Error(`plan 需要 --stage <${[...OPEN_STAGES].join('|')}>`);
  if (!ledger.groups?.[epic] && !flags['group-label']) {
    throw new Error(`Epic ${epic} 还没有分组：首条 lane 需要 --group-label "<中文简写>"`);
  }
  const group = epicGroup(ledger, epic, flags['group-label']);
  const title = formatVisualLabel({ issue, label: flags.label, maxCols: MAX_TITLE_COLS, kind: 'lane 标题' });
  return { issue, epic, stage, title, group, ...resolveTarget(roles, stage, flags.task) };
}

function registerLane(ledger, flags, thread, owner) {
  const id = String(flags.id || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) throw new Error(`--id "${id}" 需匹配 [a-z0-9][a-z0-9._-]{0,63}`);
  if (ledger.lanes[id]) throw new Error(`lane "${id}" 已登记`);
  const issue = requireIssue(flags.issue, '--issue');
  const epic = flags.epic ? requireIssue(flags.epic, '--epic') : issue;
  const group = ledger.groups?.[epic];
  if (!group) throw new Error(`Epic ${epic} 没有分组；先跑 plan`);
  if (thread.group?.id !== group.id) {
    throw new Error(`线程 ${thread.threadId} 不在分组 ${group.name}（${group.id}）；先 t3_thread_group 再登记`);
  }
  if (thread.parentThreadId !== owner) {
    throw new Error(`线程 ${thread.threadId} 的父线程是 ${thread.parentThreadId || '无'}，不是本总控 ${owner}；lane 只接受本线程 delegate_task 派出的子线程`);
  }
  const stage = String(flags.stage || '').trim();
  if (!OPEN_STAGES.has(stage)) throw new Error(`register 需要 --stage <${[...OPEN_STAGES].join('|')}>`);
  const now = new Date().toISOString();
  const lane = {
    id, issue, epic, stage,
    task_id: requireText(flags['task-id'], '--task-id'),
    thread_id: thread.threadId,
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

function requireText(raw, flag) {
  const value = String(raw || '').trim();
  if (!value) throw new Error(`缺少 ${flag}`);
  return value;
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
  return { lane_id: lane.id, issue: lane.issue, stage: lane.stage, thread_id: lane.thread_id };
}

function activeOwned(ledger, owner) {
  return Object.values(ledger.lanes).filter(l => l.owner_thread === owner && !['done', 'awaiting_merge'].includes(l.status));
}

module.exports = {
  PROVIDERS, DEFAULT_STALL_MINUTES,
  resolveTarget, epicGroupId, epicGroup, planLane, registerLane, classify, pollLanes, activeOwned,
};
