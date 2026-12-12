#!/usr/bin/env node
'use strict';

// ============================================================================
// L3-L6 Contract: t3code-autopilot 账本 CLI
// - COORD: skills/t3code-autopilot/scripts/autopilot.js
// - Owns: 账本读写与加锁、T3 线程快照读取（t3 thread show）、15s 代码哨兵注册与自动注销、
//   Issue 状态同步触发、工作树回收触发。
// - 不调用 MCP：t3_thread_launch、delegate_task、t3_thread_group、t3_thread_update、t3_thread_send、t3_thread_organize、
//   schedule_task 由总控 agent 调用；本 CLI 给参数（plan，含调度者 owner_title 与顶层 callback_prompt）、事后核验
//   （register 回读分组、拓扑、命名及顶层首轮交接合同，并为顶层 lane 自动拉起哨兵）。
// - 命令：model | plan | register | handoff | poll | watch | sentinel | record-reply | set-stage | escalate | resolve | adopt |
//   heartbeat | frontier | dispatch | sync-issue | list。
// - dispatch --spec <Spec> --waves <二维 JSON> 由 MMF 自身登记；派发及收口均核对 tracker 原生子票。
// - 账本：~/.config/t3code-autopilot/ledger.json（--ledger 覆盖），lockf/flock 串行。
// - handoff 用 T3CODE_THREAD_ID 验证调用线程，分诊和生命周期变更提交水位，升级先落盘再通知。
// - 状态同步：register → started；set-stage awaiting_merge → review；set-stage done → 回收工作树后 done。
//   每次写都回读，回读不符即失败，账本不前进。
// - Stdout: 严格 JSON；错误：stderr 结构化 JSON + 非零退出码；熔断退出码 2。
// - Depends on: herdr-autopilot/scripts/{ledger,closeout,issue-sync,layout,watch}.js、t3 CLI、launchctl、git。
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { ownedTree, retireTree } = require('../../herdr-autopilot/scripts/closeout.js');
const { syncIssueState, readMapFrontier, readChildIssues, parseIssueRef } = require('../../herdr-autopilot/scripts/issue-sync.js');
const { ensureSentinel, sentinelRegistered, retireSentinel, runSentinel, lockedPoll, logSentinelSignals, t3WakeEnv, notifyHuman } = require('../../herdr-autopilot/scripts/watch.js');
const lanes = require('./lanes.js');
const dispatch = require('./dev-dispatch.js');
const { resolveConfiguredRole, configKey, dispatchModel } = require('./model-routing.js');

const SESSION = 't3code';
const NAMESPACE = 't3code-autopilot';
const WAKE_HINT = '按 t3code-autopilot 主循环第 3 步分诊处理。';
const TAIL_CHARS = 600;
const UNLOCKED = new Set(['--help', '-h', 'list', 'sync-issue', 'frontier', 'sentinel', 'model']);
const runFile = promisify(execFile);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i];
    if (!key.startsWith('--')) throw new Error(`unexpected argument "${key}"`);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) flags[key.slice(2)] = true;
    else { flags[key.slice(2)] = next; i += 1; }
  }
  return { command, flags };
}

function defaultLedgerPath() {
  return path.join(os.homedir(), '.config', 't3code-autopilot', 'ledger.json');
}

function openT3State(env) {
  const { DatabaseSync } = require('node:sqlite');
  const home = env.REFRESH_HOME || env.T3CODE_HOME || path.join(os.homedir(), '.t3');
  return new DatabaseSync(path.join(home, 'userdata', 'statev2.sqlite'), { readOnly: true });
}

// thread show 只返回最近消息和当前模型；延迟登记需要从首轮引用的用户消息回读启动合同。
function readLaunch(threadId, env) {
  const db = openT3State(env);
  try {
    const launch = db.prepare(`
      SELECT r.provider_instance_id AS providerInstanceId,
             json_extract(r.payload_json, '$.modelSelection.model') AS model,
             json_extract(m.payload_json, '$.text') AS firstUserText
      FROM orchestration_v2_projection_runs r
      JOIN orchestration_v2_projection_messages m
        ON m.message_id = json_extract(r.payload_json, '$.userMessageId')
       AND m.thread_id = r.thread_id AND m.run_id = r.run_id AND m.role = 'user'
      WHERE r.thread_id = ? AND r.ordinal = 1
    `).get(threadId);
    if (!launch) throw new Error(`读不到目标线程 ${threadId} 的首轮启动记录`);
    return launch;
  } finally {
    db.close();
  }
}

// thread show returns pendingRequestCount. Read the IDs from the same runtime-request projection.
function readPendingRequestIds(threadId, env) {
  const db = openT3State(env);
  try {
    return db.prepare(`
      SELECT runtime_request_id FROM orchestration_v2_projection_runtime_requests
      WHERE thread_id = ? AND status = 'pending'
    `).all(threadId).map(row => row.runtime_request_id);
  } finally {
    db.close();
  }
}

function defaultShowThread(threadId, env = process.env, messageLimit = 1, forRegistration = false) {
  const cli = env.T3CODE_CLI_PATH || 't3';
  let raw;
  try {
    raw = execFileSync(cli, ['thread', 'show', '--json', '--messages', String(messageLimit), threadId], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
  const { thread, messages } = JSON.parse(raw);
  const last = (messages || []).at(-1)?.text || null;
  const firstUserText = (messages || []).find((m) => m.role === 'user')?.text ?? null;
  const launch = forRegistration && (!thread.parentThreadId || thread.runCount > 1)
    ? readLaunch(threadId, env)
    : null;
  const pendingRequestIds = !forRegistration && messageLimit > 0 && thread.pendingRequestCount > 0
    ? readPendingRequestIds(threadId, env)
    : undefined;
  return { ...thread, tail: last && last.slice(-TAIL_CHARS), firstUserText, pendingRequestIds, ...launch };
}

function defaultIsThreadBusy(threadId, env) {
  return !lanes.isThreadIdle(defaultShowThread(threadId, env, 0));
}

// t3 thread list 不含所有委派线程。用登记已有的只读投影补足尚未登记的活跃下级。
function defaultActiveChildOwners(parentIds, env) {
  if (!parentIds.length) return new Set();
  const db = openT3State(env);
  try {
    const rows = db.prepare(`
      SELECT DISTINCT json_extract(child.payload_json, '$.lineage.parentThreadId') AS parent
      FROM orchestration_v2_projection_runs run
      JOIN orchestration_v2_projection_threads child ON child.thread_id = run.thread_id
      WHERE run.status IN ('preparing', 'queued', 'starting', 'running', 'waiting')
        AND child.archived_at IS NULL AND child.deleted_at IS NULL
        AND json_extract(child.payload_json, '$.lineage.relationshipToParent') = 'subagent'
        AND json_extract(child.payload_json, '$.lineage.parentThreadId') IN (SELECT value FROM json_each(?))
    `).all(JSON.stringify(parentIds));
    return new Set(rows.map(row => row.parent));
  } finally {
    db.close();
  }
}

function defaultDeps() {
  return {
    showThread: defaultShowThread, syncIssue: syncIssueState, mapFrontier: readMapFrontier, childIssues: readChildIssues,
    resolveRole: resolveConfiguredRole, ownedTree, retireTree,
    ensureSentinel, sentinelRegistered, retireSentinel, runSentinel,
    isThreadBusy: defaultIsThreadBusy, activeChildOwners: defaultActiveChildOwners, notifyHuman,
  };
}

function owned(ledger, flags, env) {
  const thread = herdrLedger.callerThread(flags, env);
  return { thread, lane: flags.id ? herdrLedger.requireOwnedLane(ledger, flags.id, thread) : null };
}

function startSentinel(ledgerPath, owner, env, deps) {
  if (deps.ensureSentinel === ensureSentinel) t3WakeEnv(env);
  return deps.ensureSentinel({ ledgerPath, session: SESSION, threadId: owner, scriptPath: __filename, env, launchctl: deps.launchctl, namespace: NAMESPACE });
}

function register(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const ownerSnap = deps.showThread(owner, env, 1);
  const threadId = String(flags.child || '').trim();
  const snap = threadId && deps.showThread(threadId, env, 5, true);
  if (!snap) throw new Error(`读不到目标线程 "${threadId}"；--child 填 t3_thread_launch 或 delegate_task 返回的 threadId`);
  const readOnly = flags['read-only'] === true;
  const tree = readOnly ? null : deps.ownedTree(flags.repo, snap.worktreePath, flags.base);
  const lane = lanes.registerLane(ledger, { ...flags, tree }, { owner, ownerSnap, childSnap: { ...snap, threadId } });
  lane.issue_sync = deps.syncIssue(lane.issue, 'started');
  if (lane.launch === 'top' && (process.platform === 'darwin' || deps.ensureSentinel !== ensureSentinel)) {
    return { ...lane, sentinel: startSentinel(ledgerPath, owner, env, deps) };
  }
  return lane;
}

function handoff(ledger, flags, env) {
  if (!env.T3CODE_THREAD_ID?.trim()) throw new Error('handoff 需要 T3CODE_THREAD_ID；请在该 lane 的 T3 线程内执行');
  const thread = herdrLedger.callerThread(flags, env);
  if (flags.id !== undefined && (typeof flags.id !== 'string' || !flags.id.trim())) throw new Error('handoff --id 需要 lane_id');
  const ownedLanes = Object.values(ledger.lanes).filter(lane => lane.thread_id === thread);
  const matches = flags.id ? ownedLanes.filter(lane => lane.id === flags.id) : ownedLanes.filter(lanes.canHandoff);
  if (matches.length !== 1) {
    throw new Error('handoff 找不到本线程唯一的活跃 lane；请按账本核对归属并在需要时传 --id <lane_id>');
  }
  const [{ id }] = matches;
  const { reason, summary, preview } = flags;
  const event = lanes.recordHandoff(ledger, id, { reason, summary, preview });
  return { lane_id: id, event_seq: event.seq, reason: event.reason };
}

function setStage(ledger, flags, env, deps, checkpoint) {
  const { lane } = owned(ledger, flags, env);
  const stage = String(flags.stage || '').trim();
  if (!['awaiting_merge', 'done'].includes(stage)) return lanes.setLaneStage(ledger, lane.id, stage);
  const keepTree = stage === 'done' ? keepReason(flags, 'keep-tree') : null;
  const keepIssue = stage === 'done' ? keepReason(flags, 'keep-issue-open') : null;
  if (lanes.isMmf(lane)) dispatch.requireDelivery(ledger, lane, deps.childIssues);
  const keepsSpec = lane.tag === 'Dev' && Object.values(ledger.lanes).some(mmf =>
    mmf.thread_id === lane.owner_thread && mmf.dispatch?.spec === dispatch.issueKey(lane.issue));
  try {
    if (stage === 'done') finish(lane, { keepTree, keepIssue, keepsSpec }, deps, checkpoint);
    else if (!keepsSpec) lane.issue_sync = deps.syncIssue(lane.dispatch?.spec || lane.issue, 'review');
  } catch (err) {
    lanes.escalateLanePolicy(ledger, lane.id, { kind: 'irreversible', reason: `set-stage ${stage} 失败：${err.message}` });
    checkpoint();
    throw err;
  }
  return lanes.setLaneStage(ledger, lane.id, stage);
}

function keepReason(flags, key) {
  if (flags[key] === undefined) return null;
  if (flags[key] !== true) throw new Error(`--${key} 不接受参数值`);
  const reason = typeof flags.reason === 'string' ? flags.reason.trim() : '';
  if (!reason) throw new Error(`--${key} 需要 --reason "<原因>"`);
  return reason;
}

function finish(lane, { keepTree, keepIssue, keepsSpec }, deps, checkpoint) {
  if (lane.tree && !keepTree && !lane.tree.retired) {
    deps.retireTree(lane.tree, checkpoint);
    lane.tree.retired = true;
    checkpoint();
  }
  lane.kept = { tree: keepTree, issue: keepIssue || keepsSpec };
  if (!keepsSpec) lane.issue_sync = deps.syncIssue(lane.dispatch?.spec || lane.issue, keepIssue ? 'review' : 'done');
}

function poll(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const { 'stall-minutes': rawStallMinutes } = flags;
  const stallMinutes = rawStallMinutes === undefined ? undefined : Number(rawStallMinutes);
  if (stallMinutes !== undefined && (rawStallMinutes === true || !Number.isFinite(stallMinutes) || stallMinutes < 0)) {
    throw new Error('--stall-minutes 需要非负分钟数');
  }
  const activeLanes = lanes.activeOwned(ledger, owner);
  const monitored = activeLanes.filter(lanes.canHandoff).map(lane => lane.thread_id);
  const registeredParents = new Set(Object.values(ledger.lanes).filter(lanes.canHandoff).map(lane => lane.owner_thread));
  const nativeParents = deps.activeChildOwners(monitored.filter(id => !registeredParents.has(id)), env);
  const snapshots = Object.fromEntries(monitored.map(id => {
    const snap = deps.showThread(id, env, 1);
    return [id, snap && { ...snap, hasActiveChildren: registeredParents.has(id) || nativeParents.has(id) }];
  }));
  const result = lanes.pollLanes(ledger, owner, snapshots,
    { full: flags.full === true, stallMinutes, sentinelTick: flags['sentinel-tick'] === true });
  const heartbeat = ledger.heartbeats?.[owner] || null;
  const watching = activeLanes.length;
  const sentinelAlive = deps.sentinelRegistered(SESSION, owner, deps.launchctl, NAMESPACE);
  if (flags.managed === true && watching === 0 && sentinelAlive) {
    deps.retireSentinel({ ledgerPath, session: SESSION, threadId: owner, launchctl: deps.launchctl, namespace: NAMESPACE });
  }
  return {
    ...result, watching, sentinel_needed: watching > 0 && !sentinelAlive,
    heartbeat, heartbeat_needed: watching > 0 && !heartbeat, heartbeat_idle: watching === 0 && !!heartbeat,
  };
}

function recordStalledDelivery(ledger, flags, env) {
  const owner = herdrLedger.callerThread(flags, env);
  const receipts = JSON.parse(flags.receipts);
  if (!Array.isArray(receipts) || !receipts.every(receipt =>
    typeof receipt?.lane_id === 'string' && lanes.validTimestamp(receipt.stalled_update))) {
    throw new Error('无效的超时投递回执');
  }
  lanes.recordStalledDelivery(ledger, owner, receipts);
  return { recorded: receipts.length };
}

function watch(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const watching = lanes.activeOwned(ledger, owner).length;
  if (watching === 0) throw new Error('当前线程没有活跃 lane，无需启动哨兵');
  return { thread: owner, watching, sentinel: startSentinel(ledgerPath, owner, env, deps) };
}

function heartbeat(ledger, flags, env) {
  const owner = herdrLedger.callerThread(flags, env);
  ledger.heartbeats = ledger.heartbeats || {};
  if (flags.clear === true) delete ledger.heartbeats[owner];
  else if (typeof flags.set === 'string') ledger.heartbeats[owner] = flags.set;
  return { thread: owner, heartbeat: ledger.heartbeats[owner] || null };
}

function frontier(ledger, flags, deps) {
  const result = deps.mapFrontier(String(flags.map || '').trim());
  const running = new Map(Object.values(ledger.lanes).filter(l => l.status !== 'done').map(l => [parseIssueRef(l.issue).id, l.id]));
  const dispatched = result.frontier.filter(t => running.has(t.issue)).map(t => ({ ...t, lane_id: running.get(t.issue) }));
  return { ...result, frontier: result.frontier.filter(t => !running.has(t.issue)), dispatched };
}

function activeMmf(ledger, thread) {
  return Object.values(ledger.lanes).find(lane => lanes.isMmf(lane) && lane.thread_id === thread && lane.status !== 'done');
}

const COMMANDS = {
  plan: (ledger, flags, env, deps) => lanes.planLane(ledger, (key) => deps.resolveRole(key, env), flags, herdrLedger.callerThread(flags, env)),
  register,
  handoff,
  dispatch: (ledger, flags, env, deps) => {
    const caller = herdrLedger.callerThread(flags, env);
    const mmf = activeMmf(ledger, caller);
    if (!mmf) throw new Error('dispatch 需要已登记的活跃 MMF 线程');
    dispatch.bindDispatch(ledger, mmf, flags, deps.childIssues);
    return { ...mmf.dispatch, missing_dev: dispatch.progress(ledger, mmf).missing };
  },
  poll,
  watch,
  'set-stage': setStage,
  heartbeat,
  'record-reply': (ledger, flags, env) => lanes.recordLaneReply(ledger, owned(ledger, flags, env).lane.id, flags),
  escalate: (ledger, flags, env) => lanes.escalateLanePolicy(ledger, owned(ledger, flags, env).lane.id, flags),
  resolve: (ledger, flags, env) => lanes.resolveLanePolicy(ledger, owned(ledger, flags, env).lane.id),
  adopt: (ledger, flags, env) => lanes.adoptLaneWithGroup(ledger, flags.id, flags.from, herdrLedger.callerThread(flags, env)),
};

function runCli(argv, env = process.env, deps = defaultDeps()) {
  const { command, flags } = parseArgs(argv);
  if (!command || command === '--help' || command === '-h') return { exitCode: 0, output: { commands: [...Object.keys(COMMANDS), 'model', 'sentinel', 'frontier', 'sync-issue', 'list'] } };
  if (command === 'sync-issue') return { exitCode: 0, output: deps.syncIssue(String(flags.issue || '').trim(), String(flags.target || '').trim()) };
  if (command === 'model') {
    const launch = flags.launch;
    if (!['top', 'subagent'].includes(launch)) throw new Error('model 需要 --launch <top|subagent>');
    const key = configKey(flags);
    return { exitCode: 0, output: dispatchModel(key, deps.resolveRole(key, env), launch) };
  }
  const ledgerPath = flags.ledger || defaultLedgerPath();
  if (command === 'sentinel') {
    const threadId = herdrLedger.callerThread(flags, env);
    return deps.runSentinel({
      threadId,
      tag: NAMESPACE,
      hint: WAKE_HINT,
      stallMinutes: lanes.DEFAULT_STALL_MINUTES,
      isOwnerBusy: (id) => deps.isThreadBusy(id, env),
      notify: (message) => process.stderr.write(`${JSON.stringify({ at: new Date().toISOString(), error: message })}\n`),
      poll: () => lockedPoll({ ledgerPath, session: SESSION, threadId, scriptPath: __filename, env,
        managed: flags.managed === true, sentinelTick: true }),
      acknowledgeStalls: (receipts) => runFile(process.execPath,
        [__filename, 'ack-stalled', '--ledger', ledgerPath, '--thread', threadId, '--receipts', JSON.stringify(receipts)], { env }),
    }).then((output) => ({ exitCode: output.exit, output }));
  }
  const ledger = herdrLedger.loadLedger(ledgerPath, SESSION);
  for (const lane of Object.values(ledger.lanes)) lanes.readWake(lane);
  if (command === 'list') return { exitCode: 0, output: { ledger: ledgerPath, groups: ledger.groups || {}, lanes: Object.values(ledger.lanes) } };
  if (command === 'frontier') return { exitCode: 0, output: frontier(ledger, flags, deps) };
  const handler = command === 'ack-stalled' ? recordStalledDelivery : COMMANDS[command];
  if (!handler) throw new Error(`unknown command "${command}"`);
  const escalationLane = ['escalate', 'record-reply', 'set-stage'].includes(command) ? flags.id : null;
  let notifiedKind = lanes.escalationCard(ledger.lanes[escalationLane])?.kind;
  const checkpoint = () => {
    herdrLedger.saveLedger(ledgerPath, ledger);
    if (!escalationLane) return;
    const card = lanes.escalationCard(ledger.lanes[escalationLane]);
    if (!lanes.ESCALATION_KINDS.has(card?.kind) || card.kind === notifiedKind) return;
    notifiedKind = card.kind;
    deps.notifyHuman([card.lane_id, card.kind, card.reason, card.preview].filter(Boolean).join('\n'), NAMESPACE);
  };
  const output = handler(ledger, flags, env, deps, checkpoint, ledgerPath);
  checkpoint();
  const tripped = command === 'record-reply' && output.allowed === false;
  return { exitCode: tripped ? 2 : 0, output };
}

// 进程锁覆盖账本读取、外部动作和落盘；内核在进程退出时释放锁。
function lockedCli(argv) {
  const { command, flags } = parseArgs(argv);
  if (!command || UNLOCKED.has(command)) return runCli(argv);
  const ledger = flags.ledger || defaultLedgerPath();
  fs.mkdirSync(path.dirname(ledger), { recursive: true });
  const mac = process.platform === 'darwin';
  const args = [...(mac ? ['-k'] : []), `${ledger}.lock`, process.execPath, __filename, '--locked', ...argv];
  const child = spawnSync(mac ? 'lockf' : 'flock', args, { stdio: 'inherit' });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}

async function main(argv) {
  try {
    if (argv[0] === 'sentinel') logSentinelSignals();
    const { exitCode, output } = await (argv[0] === '--locked' ? runCli(argv.slice(1)) : lockedCli(argv));
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exit(exitCode);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ error: err.message })}\n`);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { runCli, parseArgs, defaultDeps };
