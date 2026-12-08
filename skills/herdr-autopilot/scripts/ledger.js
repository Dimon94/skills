'use strict';

// ============================================================================
// L3-L6 Contract: herdr-autopilot 账本读写与 lane 状态机
// - COORD: skills/herdr-autopilot/scripts/ledger.js
// - Owns: session 校验、账本原子落盘、lane 登记/归属/交接/熔断/阶段迁移、
//   Epic 与 workspace / backend 一致性校验。
// - TEST: node --test skills/herdr-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { extractIssueKey } = require('./layout.js');
const { validateBackend, laneBackend } = require('./backend.js');

const DEFAULT_MAX_REPLIES = 3;
const VALID_STAGES = new Set([
  'epic',
  'spec',
  'tickets',
  'pipeline',
  'wayfinder',
  'bugfix',
  'awaiting_merge',
  'done',
]);
const AGENT_NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const SESSION_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const ISSUE_RE = /^(?:[A-Z][A-Z0-9]*-\d+|https?:\/\/\S+)$/;

function validateSession(session) {
  const value = String(session || '').trim();
  if (!value) throw new Error('session is required and cannot be empty; pass --session <name>');
  if (!SESSION_NAME_RE.test(value)) throw new Error(`invalid session name "${value}": use [a-zA-Z0-9._-]`);
  return value;
}

function defaultLedgerPath(session) {
  return path.join(os.homedir(), '.config', 'herdr-autopilot', `${session}.json`);
}

function emptyLedger(session) {
  return { version: 1, session, updated_at: new Date().toISOString(), lanes: {} };
}

function loadLedger(ledgerPath, session) {
  if (!fs.existsSync(ledgerPath)) return emptyLedger(session);
  const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || typeof parsed.lanes !== 'object') {
    throw new Error(`corrupt ledger at ${ledgerPath}: missing lanes object`);
  }
  if (parsed.session && parsed.session !== session) {
    throw new Error(`ledger session mismatch at ${ledgerPath}: ledger has "${parsed.session}", got "${session}"`);
  }
  return parsed;
}

function saveLedger(ledgerPath, ledger) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  ledger.updated_at = new Date().toISOString();
  const tmpPath = `${ledgerPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, ledgerPath);
}

function registerLane(ledger, opts) {
  const id = String(opts.id || '').trim();
  if (!id) throw new Error('register requires --id');
  if (ledger.lanes[id]) throw new Error(`lane "${id}" already exists in ledger`);
  const stage = String(opts.stage || '').trim();
  if (!VALID_STAGES.has(stage)) {
    throw new Error(`invalid stage "${stage}"; allowed: ${[...VALID_STAGES].join(', ')}`);
  }
  const agent = String(opts.agent || '').trim();
  if (!AGENT_NAME_RE.test(agent)) {
    throw new Error(`invalid agent name "${agent}"; must match ${AGENT_NAME_RE}`);
  }
  const issue = String(opts.issue || '').trim();
  if (!ISSUE_RE.test(issue)) {
    throw new Error(`register requires --issue <issue key 或 URL>，记录本 lane 服务的 Epic/Spec/ticket；got "${issue}"`);
  }
  const maxReplies = opts.maxReplies !== undefined ? Number(opts.maxReplies) : DEFAULT_MAX_REPLIES;
  if (!Number.isInteger(maxReplies) || maxReplies < 1) {
    throw new Error(`invalid --max-replies "${opts.maxReplies}"; must be integer >= 1`);
  }
  const now = new Date().toISOString();
  const lane = {
    id,
    backend: opts.backend ? validateBackend(opts.backend) : 'tui',
    issue,
    repo: opts.repo || null,
    worktree: opts.worktree || null,
    workspace: opts.workspace || null,
    pane: opts.pane || null,
    agent,
    stage,
    owner_thread: opts.ownerThread,
    status: 'active',
    consecutive_replies: 0,
    max_consecutive_replies: maxReplies,
    escalated_reason: null,
    last_observed_state: null,
    last_reply_note: null,
    created_at: now,
    updated_at: now,
  };
  ledger.lanes[id] = lane;
  return lane;
}

// 一个 Epic 独占一个 workspace：同 space 只容一个 Epic，同 Epic 只落一个 space。
function assertEpicWorkspace(ledger, { workspace, epic, self }) {
  const key = extractIssueKey(epic);
  if (!key) throw new Error(`invalid --epic "${epic}"; 需要 issue key 或 URL`);
  for (const other of Object.values(ledger.lanes)) {
    if (other === self || other.closed_at || other.status === 'done' || !other.workspace) continue;
    const otherKey = other.epic || extractIssueKey(other.issue);
    if (other.workspace === workspace && otherKey !== key) {
      throw new Error(`workspace "${workspace}" 已由 Epic ${otherKey}（lane ${other.id}）占用；Epic ${key} 须新建独立 workspace`);
    }
    if (other.workspace !== workspace && otherKey === key) {
      throw new Error(`Epic ${key} 已落在 workspace "${other.workspace}"（lane ${other.id}）；同一 Epic 的 lane 放回该 workspace`);
    }
  }
  return key;
}

function epicLaneWorkspace(ledger, epic) {
  const key = extractIssueKey(epic);
  return Object.values(ledger.lanes).find((l) => !l.closed_at && l.status !== 'done' && l.workspace &&
    (l.epic || extractIssueKey(l.issue)) === key)?.workspace || null;
}

function epicLaneBackend(ledger, epic) {
  const key = extractIssueKey(epic);
  const hit = Object.values(ledger.lanes).find((l) => !l.closed_at && l.status !== 'done' &&
    (l.epic || extractIssueKey(l.issue)) === key);
  return hit ? laneBackend(hit) : null;
}

function requireLane(ledger, id) {
  const lane = ledger.lanes[id];
  if (!lane) throw new Error(`lane "${id}" not found in ledger`);
  return lane;
}

function callerThread(flags, env) {
  const given = String(flags.thread || '').trim();
  const injected = String(env.T3CODE_THREAD_ID || '').trim();
  if (given && injected && given !== injected) {
    throw new Error(`--thread ${given} 与本线程 T3CODE_THREAD_ID ${injected} 不符；总控只能以自己的线程身份操作 lane`);
  }
  const thread = given || injected;
  if (!thread) {
    throw new Error('缺少总控线程身份：在 T3 Code 线程里运行（自带 T3CODE_THREAD_ID），或传 --thread <线程 ID>');
  }
  return thread;
}

function laneOwner(lane) {
  return lane.owner_thread || lane.wake_thread || null;
}

function requireOwnedLane(ledger, id, thread) {
  const lane = requireLane(ledger, id);
  const owner = laneOwner(lane);
  if (owner !== thread) {
    throw new Error(`lane "${lane.id}" 归线程 ${owner || '（无主）'}，不归本线程 ${thread}；` +
      `确属交接时在本线程跑 adopt --id ${lane.id} --from ${owner || 'none'}`);
  }
  lane.owner_thread = owner;
  return lane;
}

function adoptLane(ledger, id, from, thread) {
  const lane = requireLane(ledger, id);
  const owner = laneOwner(lane);
  const expected = String(from || '').trim();
  if (!expected) throw new Error('adopt requires --from <原归属线程 ID，无主写 none>');
  if (expected !== (owner || 'none')) {
    throw new Error(`lane "${lane.id}" 现归 ${owner || 'none'}，与 --from ${expected} 不符；先确认是哪个线程在管它`);
  }
  lane.owner_thread = thread;
  delete lane.wake_thread;
  delete lane.woken_sig;
  lane.updated_at = new Date().toISOString();
  return { lane_id: lane.id, owner_thread: thread, previous_owner: owner, rewatch: `watch --id ${lane.id}` };
}

function recordReply(ledger, id, note) {
  const lane = requireLane(ledger, id);
  if (lane.status === 'escalated') {
    return { allowed: false, reason: 'already_escalated', lane_id: id, escalated_reason: lane.escalated_reason };
  }
  const nextCount = lane.consecutive_replies + 1;
  if (nextCount > lane.max_consecutive_replies) {
    lane.status = 'escalated';
    lane.escalated_reason = `circuit_breaker: exceeded ${lane.max_consecutive_replies} consecutive auto-replies at stage "${lane.stage}"`;
    lane.updated_at = new Date().toISOString();
    return {
      allowed: false,
      reason: 'circuit_breaker',
      lane_id: id,
      consecutive_replies: lane.consecutive_replies,
      max_consecutive_replies: lane.max_consecutive_replies,
      escalated_reason: lane.escalated_reason,
    };
  }
  lane.consecutive_replies = nextCount;
  lane.last_reply_note = note || null;
  lane.updated_at = new Date().toISOString();
  return {
    allowed: true,
    lane_id: id,
    consecutive_replies: lane.consecutive_replies,
    remaining: lane.max_consecutive_replies - lane.consecutive_replies,
  };
}

function clearTerminalWatch(lane) {
  if (lane.status !== 'done' && lane.status !== 'awaiting_merge') return false;
  delete lane.wake_thread;
  delete lane.woken_sig;
  return true;
}

function setStage(ledger, id, stage) {
  if (!VALID_STAGES.has(stage)) {
    throw new Error(`invalid stage "${stage}"; allowed: ${[...VALID_STAGES].join(', ')}`);
  }
  const lane = requireLane(ledger, id);
  lane.stage = stage;
  lane.consecutive_replies = 0;
  if (stage === 'done') lane.status = 'done';
  else if (stage === 'awaiting_merge') lane.status = 'awaiting_merge';
  else if (lane.status !== 'escalated') lane.status = 'active';
  clearTerminalWatch(lane);
  lane.updated_at = new Date().toISOString();
  return lane;
}

function escalateLane(ledger, id, reason) {
  const lane = requireLane(ledger, id);
  const text = String(reason || '').trim();
  if (!text) throw new Error('escalate requires --reason');
  lane.status = 'escalated';
  lane.escalated_reason = text;
  lane.updated_at = new Date().toISOString();
  return lane;
}

function resolveLane(ledger, id) {
  const lane = requireLane(ledger, id);
  lane.status = lane.stage === 'done' ? 'done' : 'active';
  lane.escalated_reason = null;
  lane.consecutive_replies = 0;
  lane.updated_at = new Date().toISOString();
  return lane;
}

module.exports = {
  ISSUE_RE,
  validateSession,
  defaultLedgerPath,
  loadLedger,
  saveLedger,
  registerLane,
  assertEpicWorkspace,
  epicLaneWorkspace,
  epicLaneBackend,
  requireLane,
  callerThread,
  laneOwner,
  requireOwnedLane,
  adoptLane,
  recordReply,
  clearTerminalWatch,
  setStage,
  escalateLane,
  resolveLane,
};
