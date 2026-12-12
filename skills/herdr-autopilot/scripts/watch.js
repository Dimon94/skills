'use strict';

// ============================================================================
// L3-L6 Contract: herdr-autopilot 哨兵（代码巡检，有变化才唤醒 T3 总控线程）
// - launchd 拥有每个 (session, T3 线程) 的任务注册和重启，重启间隔内注册仍有效。
// - watch 返回 label、log、already_running 及查询时的 pid（尚未运行时为 null）。
// - 每拍经持锁的 `poll --thread` 从账本恢复基线；`--managed` 允许空订阅时记录退出并注销。
// - runSentinel 的可选 isOwnerBusy(threadId) 支持同步或异步探针，缺省视为空闲。忙时零发送，空闲时合并仍有效的巡检结果。
// - 唤醒成功才去重。单次 stalled 可跨拍保留，T3 以默认 poll 的 unchanged 确认仍静止。
// - 唤醒 JSON 的交接只含结构化数据，异常保留 tail，Herdr 状态尾段按原合同转义。
// - Fail-close: launchctl 错误与 T3 环境缺失显式失败；巡检连续失败 3 次通知并退出，交给 launchd 重启。
// - SIGTERM、SIGHUP、SIGINT 在进程退出前写入日志；唤醒失败通知人并写日志。
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const { constants } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { isDeepStrictEqual, promisify } = require('node:util');

const TICK_MS = 15000;
const MAX_POLL_FAILURES = 3;
const LAUNCHCTL_NOT_FOUND = 113;
const WAKE_BUCKETS = ['needs_attention', 'missing', 'stalled'];
const runFile = promisify(execFile);

function labelPart(value) {
  return encodeURIComponent(value).replaceAll('.', '%2E');
}

function sentinelLabel(session, threadId, namespace = 'herdr-autopilot') {
  return `com.dverity.${namespace}.${labelPart(session)}.${labelPart(threadId)}`;
}

function sentinelLog(ledgerPath, session, threadId) {
  return path.resolve(path.dirname(ledgerPath), `${labelPart(session)}.sentinel.${labelPart(threadId)}.log`);
}

function defaultLaunchctl(args) {
  return spawnSync('/bin/launchctl', args, { encoding: 'utf8' });
}

function checkLaunchctl(result, command, label) {
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || result.stderr?.trim() || `exit ${result.status}`;
    throw new Error(`launchctl ${command} ${label}: ${detail}`, { cause: result.error });
  }
}

function registeredJob(label, launchctl) {
  const result = launchctl(['list', label]);
  if (result.status === LAUNCHCTL_NOT_FOUND) return null;
  checkLaunchctl(result, 'list', label);
  const pid = result.stdout.match(/^\s*"PID"\s*=\s*([1-9]\d*);/m)?.[1];
  return { pid: pid ? Number(pid) : null };
}

function sentinelRegistered(session, threadId, launchctl = defaultLaunchctl, namespace = 'herdr-autopilot') {
  return registeredJob(sentinelLabel(session, threadId, namespace), launchctl) !== null;
}

// 唤醒通道的全部前提：T3 Code 给线程 shell 注入的 t3 CLI。订阅时和真正唤醒时读同一份，缺了就在订阅时失败。
function t3WakeEnv(env = process.env) {
  const cli = env.T3CODE_CLI_PATH;
  try {
    if (!cli) throw new Error('unset');
    fs.accessSync(cli, fs.constants.X_OK);
  } catch {
    throw new Error(`T3 wake channel unavailable: T3CODE_CLI_PATH (${cli || 'unset'}) is not an executable t3 CLI; run watch from a T3 Code thread`);
  }
  return { cli };
}

// `t3 thread send`：线程忙时排成下一轮，不打断。正文走 stdin，免得长巡检结果撑爆 argv。
function defaultT3Waker({ threadId, message }, env = process.env) {
  const { cli } = t3WakeEnv(env);
  try {
    return execFileSync(cli, ['thread', 'send', threadId, '-'], {
      encoding: 'utf8',
      input: message,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    throw new Error(`t3 thread send failed: ${String(err.stderr || err.message).trim()}`);
  }
}

// 调用方持账本锁，所以同一线程不会并发起两个哨兵。
function ensureSentinel({ ledgerPath, session, threadId, scriptPath, env, launchctl = defaultLaunchctl, namespace = 'herdr-autopilot' }) {
  const label = sentinelLabel(session, threadId, namespace);
  const log = sentinelLog(ledgerPath, session, threadId);
  const existing = registeredJob(label, launchctl);
  if (existing) return { label, log, already_running: true, ...existing };

  fs.mkdirSync(path.dirname(log), { recursive: true });
  const jobEnv = ['PATH', 'T3CODE_CLI_PATH', 'T3CODE_HOME']
    .filter((key) => env[key])
    .map((key) => `${key}=${key === 'T3CODE_CLI_PATH' ? path.resolve(env[key]) : env[key]}`);
  const args = ['submit', '-l', label, '-o', log, '-e', log, '--', '/usr/bin/env', ...jobEnv,
    process.execPath, scriptPath, 'sentinel', '--session', session, '--ledger', path.resolve(ledgerPath),
    '--thread', threadId, '--managed'];
  checkLaunchctl(launchctl(args), 'submit', label);
  const job = registeredJob(label, launchctl);
  return { label, log, already_running: false, pid: job?.pid ?? null };
}

// remove 会终止该任务的进程组。先把原因写入日志，再在持锁的空巡检内注销。
function retireSentinel({ ledgerPath, session, threadId, launchctl = defaultLaunchctl, namespace = 'herdr-autopilot' }) {
  const label = sentinelLabel(session, threadId, namespace);
  fs.appendFileSync(sentinelLog(ledgerPath, session, threadId),
    `${JSON.stringify({ exit: 0, reason: 'nothing_watched' })}\n`);
  checkLaunchctl(launchctl(['remove', label]), 'remove', label);
}

async function lockedPoll({ ledgerPath, session, threadId, scriptPath, managed }) {
  const argv = [scriptPath, 'poll', '--session', session, '--ledger', ledgerPath, '--thread', threadId];
  if (managed) argv.push('--managed');
  try {
    const { stdout } = await runFile(process.execPath, argv, { encoding: 'utf8' });
    return JSON.parse(stdout);
  } catch (err) {
    throw new Error(String(err.stderr || err.message).trim());
  }
}

function notifyHuman(text, title = 'herdr-autopilot') {
  process.stderr.write(`${JSON.stringify({ at: new Date().toISOString(), notify: text })}\n`);
  try {
    const script = `display notification ${JSON.stringify(text)} with title ${JSON.stringify(title)}`;
    execFileSync('osascript', ['-e', script], { stdio: 'ignore' });
  } catch { /* 没有 osascript 的机器只留日志 */ }
}

function logSentinelSignals() {
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
    process.once(signal, () => {
      const exit = 128 + constants.signals[signal];
      fs.writeSync(2, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, signal, exit })}\n`);
      process.exit(exit);
    });
  }
}

function laneId(lane) {
  return lane.id || lane.lane_id;
}

function wakeChanges(snapshot, delivered, pending) {
  const reported = snapshot.status === 'attention' ? snapshot : {};
  const observed = new Set(WAKE_BUCKETS.flatMap(bucket => (reported[bucket] || []).map(laneId)));
  // Herdr 只给增量。T3 重报每条待分诊 lane，已报的同一次静止只出现在 unchanged。
  const unchanged = snapshot.unchanged && new Set(snapshot.unchanged.map(laneId));
  const current = new Map();
  const changed = {};
  for (const bucket of WAKE_BUCKETS) {
    const retained = (pending[bucket] || []).filter(lane => {
      const id = laneId(lane);
      return !observed.has(id) && (!unchanged || (bucket === 'stalled' && unchanged.has(id)));
    });
    const fresh = [];
    for (const lane of [...retained, ...(reported[bucket] || [])]) {
      // Herdr 的同一 lane 可以同时出现在状态变化和超时栏。
      const key = `${bucket}:${laneId(lane)}`;
      current.set(key, lane);
      if (!isDeepStrictEqual(delivered.get(key), lane)) fresh.push(lane);
    }
    if (bucket !== 'stalled' || fresh.length) changed[bucket] = fresh;
  }
  return { current, changed };
}

function wakeCount(changed) {
  return Object.values(changed).reduce((sum, lanes) => sum + lanes.length, 0);
}

function wakeMessage(changed, { tag = 'herdr-autopilot', hint = '按暂停分诊处理。', stallMinutes = 10 } = {}) {
  const stalled = changed.stalled
    ? `其中 ${changed.stalled.length} 条 lane 现场静止超过 ${stallMinutes} 分钟（stalled），按暂停分诊「无进展」一行直接推进，不等用户。`
    : '';
  const needs_attention = changed.needs_attention.map(lane => {
    if (!Object.hasOwn(lane, 'event_seq')) return lane;
    const { tail, ...handoff } = lane;
    return handoff;
  });
  // T3 在正文中识别技能前缀，JSON 转义保留原始尾部并避开命令解析。
  const snapshot = JSON.stringify({ ...changed, needs_attention }, null, 1).replace(
    /(^|[\s"]|\\[rnt])([/$])(?=[a-z0-9])/gi,
    (_, boundary, prefix) => boundary + (prefix === '/' ? '\\u002f' : '\\u0024'),
  );
  return [
    `[${tag} WAKE] ${wakeCount(changed)} 条 lane 需要处理。可直接按以下巡检结果分诊，不用再跑 poll。${hint}${stalled}`,
    snapshot,
  ].join('\n');
}

// 一拍 = 一次持锁巡检。只有巡检报出变化才碰模型。
async function runSentinel({
  threadId, poll, isOwnerBusy = () => false, wake = defaultT3Waker, notify, sleep = () => delay(TICK_MS),
  tag = 'herdr-autopilot', hint = '按暂停分诊处理。', stallMinutes = 10,
}) {
  const alert = notify || ((text) => notifyHuman(text, tag));
  let delivered = new Map();
  let pending = {};
  for (let failures = 0; ; await sleep()) {
    let snapshot;
    try {
      snapshot = await poll();
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures < MAX_POLL_FAILURES) continue;
      alert(`哨兵连续 ${failures} 次巡检失败，已退出（线程 ${threadId}）：${err.message}`);
      return { exit: 1, reason: 'poll_failed' };
    }
    if (snapshot.watching === 0) return { exit: 0, reason: 'nothing_watched' };
    const { current, changed } = wakeChanges(snapshot, delivered, pending);
    for (const key of delivered.keys()) {
      if (!current.has(key)) delivered.delete(key);
    }
    pending = changed;
    if (wakeCount(pending) === 0) continue;
    try {
      if (await isOwnerBusy(threadId)) continue;
      await wake({ threadId, message: wakeMessage(pending, { tag, hint, stallMinutes }) });
      delivered = current;
      pending = {};
    } catch (err) {
      alert(`lane 状态变了但叫不醒线程 ${threadId}：${err.message}。回到总控线程跑 poll --full。`);
    }
  }
}

module.exports = {
  ensureSentinel,
  sentinelRegistered,
  retireSentinel,
  runSentinel,
  lockedPoll,
  logSentinelSignals,
  t3WakeEnv,
  defaultT3Waker,
  notifyHuman,
};
