#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: skills/formal-verify-delivery-cycle/scripts/verify.js
//   INPUT: repo://skills/delivery-cycle/scripts/delivery-cycle.js 的 maintainCurrentWeek（真实产品代码，不复刻）；
//          ./world.js（环境与故障注入）
//   OUTPUT: stdout 每场景轨迹数、步数上界与反例；退出码 0 = 全部性质在界内成立，1 = 有反例，2 = 未知场景，不探索
//   POS: 有界穷举调度探索，不是无界证明；不覆盖真实 Linear 平台行为
//   TEST: node skills/formal-verify-delivery-cycle/scripts/mutants.js（每条性质都能被真实代码错误变体打破）
// L6
//   TRACE: run0、run1 可消耗环境事件与故障预算；run2 恢复单周边界并冻结环境；run3 冻结并检查 R11
//   PROPERTIES: R8 不写回旧周；R9 先读后写、不盲重放；R9V verified 必有写后回读；
//               R9S synchronized 不掩盖失败；R11 重跑零写；RP 恢复轮收敛；RD 漂移停写；RC 结果分类；EXEC 维护入口异常退出
// ==========================================================================

import { maintainCurrentWeek } from '../../delivery-cycle/scripts/delivery-cycle.js';
import { World, Chooser, nextPrefix, SCENARIOS, FakeEvidence } from './world.js';
import { SCOPE } from '../../delivery-cycle/tests/fake-adapters.js';

const BOUNDS = Object.freeze({ env: 2, faults: 2 });
const RECOVERY_RUN = 2;
const RUNS = 4;
const BAD_WRITES = new Set(['failed', 'unknown']);
const BLOCKING = new Set(['cycle_expired', 'configuration_mismatch', 'cycle_missing', 'write_unknown', 'write_failed']);

// 一条轨迹：同一 World 上连跑 RUNS 次真实 maintainCurrentWeek
async function trace(scenario, prefix) {
  const chooser = new Chooser(prefix);
  const world = new World(scenario, chooser, BOUNDS);
  const request = { scope: SCOPE, exclude: scenario.excluded, restore: [] };
  for (let run = 0; run < RUNS; run += 1) {
    Object.assign(world, { run, frozen: run >= RECOVERY_RUN || scenario === SCENARIOS.idle });
    if (run === RECOVERY_RUN) world.restoreConfig();
    const before = world.truth();
    world.runCycleId = before.currentId;
    const logStart = world.log.length;
    let result;
    try {
      result = await maintainCurrentWeek(request, { linear: world, evidence: new FakeEvidence(), now: world.now });
    } catch (error) {
      world.violations.push({ property: 'EXEC', run, why: `维护入口异常退出：${error.stack ?? error}` });
      break;
    }
    const after = world.truth();
    const ops = world.log.slice(logStart);
    const sends = ops.filter((entry) => entry.op === 'patch');
    const classification = classifyRun(before, after, scenario, ops);
    world.log.push({
      run, op: 'result', status: result.status, changed: result.changed, writes: sends.length,
      kind: classification.kind, unmet: classification.unmet, problems: result.problems.map((p) => p.code),
      exceptions: result.items.filter((item) => BAD_WRITES.has(item.write)).map((item) => `${item.issueId}=${item.write}`)
    });

    if (run === RECOVERY_RUN) checkProgress(world, run, result, classification);
    if (run === RUNS - 1) checkIdempotent(world, run, result, sends.length);
    checkRun(world, run, result, classification, ops);
  }
  return { world, chooser };
}

function conforms(id, state, currentId, scenario) {
  if (!state) return false;
  if (scenario.excluded.includes(id)) {
    return state.cycleId !== currentId && state.labels.includes(SCOPE.exclusionLabelId);
  }
  return state.cycleId === currentId || (currentId === 'cycle-0' && state.cycleId === 'cycle-1');
}

function unmetIssues({ currentId, issues }, scenario) {
  return [...scenario.feasible, ...scenario.excluded].filter((id) => !conforms(id, issues.get(id), currentId, scenario));
}

function classifyRun(before, after, scenario, ops) {
  const unmet = unmetIssues(after, scenario);
  const lastReads = new Map();
  const lastSends = new Map();
  for (const [index, entry] of ops.entries()) {
    if (entry.op === 'read') lastReads.set(entry.id, { entry, index });
    if (entry.op === 'patch') lastSends.set(entry.id, { entry, index });
  }

  const observedUnmet = new Set();
  const unknown = new Set();
  const rejected = new Set();
  for (const id of [...scenario.feasible, ...scenario.excluded]) {
    const read = lastReads.get(id);
    const send = lastSends.get(id);
    const readback = send && read?.index > send.index ? read.entry : null;
    const confirmed = send && satisfied(send.entry.patch, readback?.state);
    if (read && !conforms(id, read.entry.state, before.currentId, scenario)) observedUnmet.add(id);
    if (send && !confirmed) observedUnmet.add(id);
    if (readback?.state === null) unknown.add(id);
    if (send?.entry.outcome === 'rejected' && readback?.state && !confirmed) rejected.add(id);
  }

  const drift = ops.find((entry) => entry.op === 'observe-drift');
  let kind = 'synchronized';
  if (drift) kind = 'blocked';
  else if (unknown.size) kind = 'unknown';
  else if (observedUnmet.size || scenario.feasible.some((id) => unmet.includes(id))) kind = 'incomplete';
  // 原生滚动可使当前计划失效，即使滚动后的 Issue 仍在允许的 Cycle 内。
  else if (!unmet.length && !lastSends.size && !ops.some((entry) => entry.op === 'env')
    && !unmetIssues(before, scenario).length) kind = 'idle';
  return { kind, unmet, observedUnmet, unknown, rejected, drift };
}

const satisfied = (patch, s) => s && ('cycle' in patch ? s.cycleId === patch.cycle : true)
  && (patch.addLabels ?? []).every((l) => s.labels.includes(l))
  && (patch.removeLabels ?? []).every((l) => !s.labels.includes(l));

// R9V：verified 项在本轮最后一次 patch 之后必须有可读且满足 patch 的回读
function checkRun(world, run, result, { kind, unmet, observedUnmet, unknown, rejected, drift }, mine) {
  for (const item of result.items.filter((i) => i.write === 'verified')) {
    const ops = mine.filter((e) => e.id === item.issueId);
    const p = ops.findLastIndex((e) => e.op === 'patch');
    const after = ops.slice(p + 1).find((e) => e.op === 'read');
    if (p < 0 || !satisfied(ops[p].patch, after?.state)) {
      world.violations.push({ property: 'R9V', run, id: item.issueId, why: 'verified 没有满足写入的写后回读' });
    }
  }
  const fail = (property, why, id) => world.violations.push({ property, run, id, why });
  if (drift && (!result.problems.some((p) => p.code === 'configuration_mismatch')
    || mine.slice(mine.indexOf(drift) + 1).some((entry) => entry.op === 'patch'))) {
    fail('RD', `观察到 ${drift.cycleId} 漂移后未停止写入或缺少 configuration_mismatch`);
  }

  const sync = result.status === 'synchronized';
  if (kind === 'idle' && !sync) fail('RC', `idle 应为 synchronized，status=${result.status}`);
  if (['incomplete', 'unknown', 'blocked'].includes(kind)) {
    for (const id of observedUnmet) {
      const actual = result.items.findLast((item) => item.issueId === id)?.write;
      if (!BAD_WRITES.has(actual)) fail('RC', `未符合的目标 Issue 应报告 failed 或 unknown，实际 write=${actual ?? '缺少结果'}`, id);
    }
    if (sync) fail('RC', `${kind} 不得为 synchronized，未符合=[${unmet}] 回读未知=[${[...unknown]}]`);
  }
  for (const [ids, expected] of [[unknown, 'unknown'], [rejected, 'failed']]) {
    for (const id of ids) {
      const actual = result.items.findLast((item) => item.issueId === id)?.write;
      if (actual !== expected) fail('RC', `预期 write=${expected}，实际 write=${actual}`, id);
    }
  }

  if (!sync) return;
  const bad = result.items.filter((i) => BAD_WRITES.has(i.write)).map((i) => i.issueId);
  const blocking = result.problems.filter((p) => BLOCKING.has(p.code)).map((p) => p.code);
  if (bad.length || blocking.length) fail('R9S', `synchronized 但有 ${[...bad, ...blocking].join(',')}`);
}

function checkProgress(world, run, result, { unmet }) {
  if (unmet.length || result.status !== 'synchronized') {
    world.violations.push({
      property: 'RP', run, why: `稳定后未收敛 Issues=[${unmet}] status=${result.status}`
    });
  }
}

function checkIdempotent(world, run, result, writes) {
  if (writes || result.changed) {
    world.violations.push({ property: 'R11', run, why: `稳定状态重跑仍写 ${writes} 次，changed=${result.changed}` });
  }
}

// 反例按代码名词逐步讲：读、写、环境事件、每轮结果
function story({ world, chooser }) {
  const lines = world.log.map((e) => `  run${e.run} ${describe(e)}`);
  return [`  choices=[${chooser.taken.join(',')}]`, ...lines].join('\n');
}

const ENV_TEXT = Object.freeze({
  roll: 'Linear 原生滚动 cycle-0 → cycle-1',
  monday: '上海时钟跨到周一 00:00',
  manual: '他人手动把 P1 移到 cycle-1',
  drift: '当周 Cycle 的结束边界延后七天'
});

function describe(e) {
  if (e.op === 'env') return ENV_TEXT[e.event];
  if (e.op === 'restore') return 'owner 恢复单周 Cycle 配置';
  if (e.op === 'observe-drift') return `listCycles → ${e.cycleId} 边界漂移`;
  if (e.op === 'read') return `readIssue ${e.id} → ${e.state ? `cycleId=${e.state.cycleId} labels=[${e.state.labels}]` : '超时'}`;
  if (e.op === 'patch') return `patchIssue ${e.id} ${JSON.stringify(e.patch)} → ${e.outcome}`;
  return `maintainCurrentWeek → class=${e.kind} status=${e.status} writes=${e.writes} changed=${e.changed}`
    + ` unmet=[${e.unmet}] problems=[${e.problems}] issues=[${e.exceptions}]`;
}

function recordWitnesses(witnesses, log, idle) {
  const results = log.filter((entry) => entry.op === 'result');
  if (idle) witnesses.set('idle', results);
  for (const result of results) {
    if (!witnesses.has('drift') && result.kind === 'blocked' && !result.writes && result.unmet.length) {
      if (results.length === RUNS) witnesses.set('drift', [result, results[RECOVERY_RUN], results.at(-1)]);
    }
    for (const [outcome, write] of [['rejected', 'failed'], ['timeout_after_apply', 'unknown']]) {
      if (witnesses.has(outcome)) continue;
      const send = log.find((entry) => entry.run === result.run && entry.op === 'patch'
        && entry.outcome === outcome && result.exceptions.includes(`${entry.id}=${write}`));
      if (send) witnesses.set(outcome, [result]);
    }
  }
}

async function explore(scenario) {
  const stats = { traces: 0, maxDepth: 0, races: 0, first: new Map(), witnesses: new Map() };
  for (let prefix = []; prefix; ) {
    const t = await trace(scenario, prefix);
    stats.traces += 1;
    stats.maxDepth = Math.max(stats.maxDepth, t.chooser.taken.length);
    if (t.world.races) stats.races += 1;
    for (const v of t.world.violations) if (!stats.first.has(v.property)) stats.first.set(v.property, { v, t });
    if (stats.witnesses.size < 3) recordWitnesses(stats.witnesses, t.world.log, scenario === SCENARIOS.idle);
    prefix = nextPrefix(t.chooser);
  }
  return stats;
}

const only = process.argv.slice(2);
if (only.some((name) => !Object.hasOwn(SCENARIOS, name))) {
  console.error('未知场景；允许 carry、exclude、idle，或不传参数运行全部场景');
  process.exit(2);
}
let failed = false;
for (const [name, scenario] of Object.entries(SCENARIOS).filter(([n]) => !only.length || only.includes(n))) {
  const stats = await explore(scenario);
  console.log(`[${name}] traces=${stats.traces} maxChoices=${stats.maxDepth} unobservedRaceTraces=${stats.races}`
    + ` bounds=env≤${BOUNDS.env},faults≤${BOUNDS.faults},runs=${RUNS}`);
  for (const [name, results] of stats.witnesses) {
    for (const result of results) console.log(`  [${name}] run${result.run} ${describe(result)}`);
  }
  for (const [property, { v, t }] of stats.first) {
    failed = true;
    console.log(`VIOLATION ${property} run${v.run}${v.id ? ` ${v.id}` : ''}: ${v.why}\n${story(t)}`);
  }
}
console.log('SCOPE: (R8 R9 R9V R9S R11 RP RD RC；有界模型检查：'
  + `≤3 Issue、环境事件≤${BOUNDS.env}、故障≤${BOUNDS.faults}、${RUNS} 轮，恢复后冻结；`
  + '假设单次 port 原子、时钟单调、模拟 Linear 零网络；'
  + '界外包括在途竞态、真实 Adapter、多进程与超界调度；不代替 DD-540 真实 Linear 验收，不承诺外部写入恰好一次)');
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exitCode = failed ? 1 : 0;
