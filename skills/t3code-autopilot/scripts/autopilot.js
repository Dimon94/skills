#!/usr/bin/env node
'use strict';

// ============================================================================
// L3-L6 Contract: t3code-autopilot 账本 CLI
// - COORD: skills/t3code-autopilot/scripts/autopilot.js
// - Owns: 账本读写与加锁、T3 线程快照读取（t3 thread show）、Issue 状态同步触发、工作树回收触发。
// - 不调用 MCP：t3_thread_launch、delegate_task、t3_thread_group、t3_thread_send、t3_thread_organize、
//   schedule_task 由总控 agent 调用；本 CLI 给参数（plan）并事后核验（register 回读总控与目标线程分组、深度与标题前缀）。
// - 命令：plan | register | poll | record-reply | set-stage | escalate | resolve | adopt |
//   heartbeat | frontier | sync-issue | list。
// - 账本：~/.config/t3code-autopilot/ledger.json（--ledger 覆盖），lockf/flock 串行。
// - 状态同步：register → started；set-stage awaiting_merge → review；set-stage done → 回收工作树后 done。
//   每次写都回读，回读不符即失败，账本不前进。
// - Stdout: 严格 JSON；错误：stderr 结构化 JSON + 非零退出码；熔断退出码 2。
// - Depends on: herdr-autopilot/scripts/{ledger,closeout,issue-sync,layout}.js、t3 CLI、git。
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { ownedTree, retireTree } = require('../../herdr-autopilot/scripts/closeout.js');
const { syncIssueState, readMapFrontier, parseIssueRef } = require('../../herdr-autopilot/scripts/issue-sync.js');
const lanes = require('./lanes.js');

const SESSION = 't3code';
const TAIL_CHARS = 600;
const UNLOCKED = new Set(['--help', '-h', 'list', 'sync-issue', 'frontier']);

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

function defaultModelRoles() {
  const file = process.env.T3CODE_AUTOPILOT_MODEL_ROLES ||
    path.join(os.homedir(), '.config', 'delivery-pipeline', 'model-roles.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// t3 thread show 的线程字段 + 最后一条消息尾部；线程不存在时返回 null。
function defaultShowThread(threadId, env = process.env) {
  const cli = env.T3CODE_CLI_PATH || 't3';
  let raw;
  try {
    raw = execFileSync(cli, ['thread', 'show', '--json', '--messages', '1', threadId], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
  const { thread, messages } = JSON.parse(raw);
  const last = (messages || []).at(-1)?.text || null;
  return { ...thread, tail: last && last.slice(-TAIL_CHARS) };
}

function defaultDeps() {
  return { showThread: defaultShowThread, syncIssue: syncIssueState, mapFrontier: readMapFrontier, modelRoles: defaultModelRoles, ownedTree, retireTree };
}

function owned(ledger, flags, env) {
  const thread = herdrLedger.callerThread(flags, env);
  return { thread, lane: flags.id ? herdrLedger.requireOwnedLane(ledger, flags.id, thread) : null };
}

function register(ledger, flags, env, deps) {
  const owner = herdrLedger.callerThread(flags, env);
  const ownerSnap = deps.showThread(owner, env);
  const threadId = String(flags.child || '').trim();
  const snap = threadId && deps.showThread(threadId, env);
  if (!snap) throw new Error(`读不到目标线程 "${threadId}"；--child 填 t3_thread_launch 或 delegate_task 返回的 threadId`);
  const readOnly = flags['read-only'] === true;
  const tree = readOnly ? null : deps.ownedTree(flags.repo, snap.worktreePath, flags.base);
  const lane = lanes.registerLane(ledger, { ...flags, tree }, { owner, ownerSnap, childSnap: { ...snap, threadId } });
  lane.issue_sync = deps.syncIssue(lane.issue, 'started');
  return lane;
}

function setStage(ledger, flags, env, deps, checkpoint) {
  const { lane } = owned(ledger, flags, env);
  const stage = String(flags.stage || '').trim();
  if (stage === 'awaiting_merge') lane.issue_sync = deps.syncIssue(lane.issue, 'review');
  if (stage === 'done') finish(lane, flags, deps, checkpoint);
  return lanes.setLaneStage(ledger, lane.id, stage);
}

function keepReason(flags, key) {
  if (flags[key] !== true) return null;
  const reason = String(flags.reason || '').trim();
  if (!reason) throw new Error(`--${key} 需要 --reason "<原因>"`);
  return reason;
}

function finish(lane, flags, deps, checkpoint) {
  const keepTree = keepReason(flags, 'keep-tree');
  const keepIssue = keepReason(flags, 'keep-issue-open');
  if (lane.tree && !keepTree && !lane.tree.retired) {
    deps.retireTree(lane.tree, checkpoint);
    lane.tree.retired = true;
    checkpoint();
  }
  lane.kept = { tree: keepTree, issue: keepIssue };
  lane.issue_sync = deps.syncIssue(lane.issue, keepIssue ? 'review' : 'done');
}

function poll(ledger, flags, env, deps) {
  const owner = herdrLedger.callerThread(flags, env);
  const snapshots = {};
  for (const lane of lanes.activeOwned(ledger, owner)) snapshots[lane.thread_id] = deps.showThread(lane.thread_id, env);
  const stallMinutes = flags['stall-minutes'] ? Number(flags['stall-minutes']) : undefined;
  const result = lanes.pollLanes(ledger, owner, snapshots, { full: flags.full === true, stallMinutes });
  const heartbeat = ledger.heartbeats?.[owner] || null;
  const active = lanes.activeOwned(ledger, owner).length;
  return { ...result, heartbeat, heartbeat_needed: active > 0 && !heartbeat, heartbeat_idle: active === 0 && !!heartbeat };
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

const COMMANDS = {
  plan: (ledger, flags, env, deps) => lanes.planLane(ledger, deps.modelRoles(), flags, herdrLedger.callerThread(flags, env)),
  register,
  poll,
  'set-stage': setStage,
  heartbeat,
  'record-reply': (ledger, flags, env) => herdrLedger.recordReply(ledger, owned(ledger, flags, env).lane.id, flags.note),
  escalate: (ledger, flags, env) => herdrLedger.escalateLane(ledger, owned(ledger, flags, env).lane.id, flags.reason),
  resolve: (ledger, flags, env) => herdrLedger.resolveLane(ledger, owned(ledger, flags, env).lane.id),
  adopt: (ledger, flags, env) => lanes.adoptLaneWithGroup(ledger, flags.id, flags.from, herdrLedger.callerThread(flags, env)),
};

function runCli(argv, env = process.env, deps = defaultDeps()) {
  const { command, flags } = parseArgs(argv);
  if (!command || command === '--help' || command === '-h') return { exitCode: 0, output: { commands: [...Object.keys(COMMANDS), 'frontier', 'sync-issue', 'list'] } };
  if (command === 'sync-issue') return { exitCode: 0, output: deps.syncIssue(String(flags.issue || '').trim(), String(flags.target || '').trim()) };
  const ledgerPath = flags.ledger || defaultLedgerPath();
  const ledger = herdrLedger.loadLedger(ledgerPath, SESSION);
  if (command === 'list') return { exitCode: 0, output: { ledger: ledgerPath, groups: ledger.groups || {}, lanes: Object.values(ledger.lanes) } };
  if (command === 'frontier') return { exitCode: 0, output: frontier(ledger, flags, deps) };
  const handler = COMMANDS[command];
  if (!handler) throw new Error(`unknown command "${command}"`);
  const checkpoint = () => herdrLedger.saveLedger(ledgerPath, ledger);
  try {
    const output = handler(ledger, flags, env, deps, checkpoint);
    checkpoint();
    const tripped = command === 'record-reply' && output.allowed === false;
    return { exitCode: tripped ? 2 : 0, output };
  } catch (err) {
    if (command === 'set-stage' && ['done', 'awaiting_merge'].includes(flags.stage) && ledger.lanes[flags.id]) {
      herdrLedger.escalateLane(ledger, flags.id, `set-stage ${flags.stage} 失败：${err.message}`);
      checkpoint();
    }
    throw err;
  }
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

function main(argv) {
  try {
    const { exitCode, output } = argv[0] === '--locked' ? runCli(argv.slice(1)) : lockedCli(argv);
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exit(exitCode);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ error: err.message })}\n`);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { runCli, parseArgs, defaultDeps };
