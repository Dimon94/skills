// ==========================================================================
// L3
//   COORD: skills/formal-verify-delivery-cycle/scripts/world.js
//   INPUT: repo://skills/delivery-cycle/tests/fake-adapters.js（FakeLinear、FakeEvidence、WEEK、SCOPE、portError）
//   OUTPUT: Chooser（选择序列回放）、World（在每个 port await 前注入环境事件与故障的 LinearPort，提供 truth、hasDrift、restoreConfig）、SCENARIOS
//   POS: 有界调度探索的环境；不复刻 delivery-cycle 业务规则，只模拟外部系统与时钟
//   TEST: node skills/formal-verify-delivery-cycle/scripts/verify.js（含 mutants.js 的失败证明）
// L6
//   ATOMIC: 本模型假定一次 port 调用 = 一步，环境事件只放在调用进入前；
//           真实远端请求在途交错与响应快照时点不在本界内，JS 单线程不保证远端原子性
//   BOUND: 每条轨迹环境事件 ≤ bounds.env，故障 ≤ bounds.faults；用尽后该选择点不再分叉
// ==========================================================================

import { FakeLinear, FakeEvidence, WEEK, SCOPE, portError } from '../../delivery-cycle/tests/fake-adapters.js';

export const CYCLES = Object.freeze([
  { id: 'cycle-0', startsAt: '2026-11-08T16:00:00.000Z', endsAt: WEEK.start },
  { id: 'cycle-1', startsAt: WEEK.start, endsAt: WEEK.end }
]);
// 上海 2026-11-15 周日 23:59:59，属旧周 cycle-0；下一秒是 cycle-1 的周一 00:00
export const SUNDAY_LATE = '2026-11-15T15:59:59.000Z';
export { FakeEvidence };

// 场景：初始 Issue 与本次请求；每个 MMF 父项带 specRef，无子项
export const SCENARIOS = Object.freeze({
  carry: {
    issues: [{ id: 'P1' }, { id: 'P2', cycleId: 'cycle-0' }, { id: 'P3' }],
    feasible: ['P1', 'P2', 'P3'],
    excluded: []
  },
  exclude: {
    issues: [{ id: 'P1', cycleId: 'cycle-0' }, { id: 'P2' }],
    feasible: ['P2'],
    excluded: ['P1']
  },
  idle: {
    issues: [{ id: 'P1', cycleId: 'cycle-0' }],
    feasible: ['P1'],
    excluded: []
  }
});

// patchIssue 结果：applied 表示平台是否真的写入；respond 是返回或抛出
const PATCH_OUTCOMES = Object.freeze([
  { name: 'ok', applied: true, respond: () => ({ success: true }) },
  { name: 'timeout_after_apply', applied: true, respond: () => { throw new Error('timeout'); } },
  { name: 'timeout_before_apply', applied: false, respond: () => { throw new Error('timeout'); } },
  { name: 'empty_body_after_apply', applied: true, respond: () => ({}) },
  { name: 'rejected', applied: false, respond: () => ({ errors: [{ message: 'rejected' }] }) },
  { name: 'permission_denied', applied: false, respond: () => { throw portError('permission_denied'); } },
  { name: 'ack_not_applied', applied: false, respond: () => ({ success: true }) }
]);
const CYCLE_ORDER = Object.freeze({ 'cycle-0': 0, 'cycle-1': 1 });
const weekCycleAt = (at) => (at < WEEK.start ? 'cycle-0' : 'cycle-1');
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const ENV_EVENTS = Object.freeze({
  roll: (world) => world.nativeRoll('cycle-0', 'cycle-1'),
  monday: (world) => { world.clock = WEEK.start; },
  manual: (world) => { world.issues.get('P1').cycleId = 'cycle-1'; },
  drift: (world) => {
    const currentId = weekCycleAt(world.clock);
    world.cycles = world.cycles.map((cycle) => cycle.id === currentId
      ? { ...cycle, endsAt: new Date(Date.parse(cycle.endsAt) + WEEK_MS).toISOString() }
      : cycle);
  }
});
const ENV_EVENT_NAMES = Object.keys(ENV_EVENTS);

// 选择序列：prefix 之后一律取 0；taken／widths 供 DFS 求下一条序列
export class Chooser {
  constructor(prefix) {
    this.prefix = prefix;
    this.taken = [];
    this.widths = [];
  }

  pick(width) {
    if (width <= 1) return 0;
    const value = this.taken.length < this.prefix.length ? this.prefix[this.taken.length] : 0;
    this.taken.push(value);
    this.widths.push(width);
    return value;
  }
}

// 下一条未探索序列；穷尽返回 null
export function nextPrefix({ taken, widths }) {
  for (let j = taken.length - 1; j >= 0; j -= 1) {
    if (taken[j] + 1 < widths[j]) return [...taken.slice(0, j), taken[j] + 1];
  }
  return null;
}

// 每个 port await 前是一个选择点：四类环境事件见 ENV_EVENTS，log 记录可观察事实
export class World extends FakeLinear {
  constructor(scenario, chooser, bounds) {
    super({ cycles: CYCLES });
    for (const issue of scenario.issues) this.add({ specRef: `spec-${issue.id}`, ...issue });
    Object.assign(this, { chooser, env: bounds.env, faults: bounds.faults, clock: SUNDAY_LATE });
    Object.assign(this, { run: 0, log: [], violations: [], races: 0, frozen: false });
    this.pendingEvents = ENV_EVENT_NAMES;
    this.patchBehavior = (id, patch, apply) => this.respond(id, patch, apply);
  }

  now = () => new Date(this.clock);

  envStep() {
    if (this.frozen || this.env <= 0) return;
    const choice = this.chooser.pick(this.pendingEvents.length + 1);
    if (!choice) return;
    const event = this.pendingEvents[choice - 1];
    this.pendingEvents = this.pendingEvents.filter((name) => name !== event);
    this.env -= 1;
    ENV_EVENTS[event](this);
    this.log.push({ run: this.run, op: 'env', event });
  }

  restoreConfig() {
    this.cycles = CYCLES;
    this.log.push({ run: this.run, op: 'restore' });
  }

  truth() {
    const currentId = weekCycleAt(this.clock);
    const issues = new Map();
    for (const [id, { cycleId, labels }] of this.issues) issues.set(id, { cycleId, labels: [...labels] });
    return { currentId, issues };
  }

  hasDrift(cycleId) {
    const expected = CYCLES[CYCLE_ORDER[cycleId]];
    const actual = this.cycles[CYCLE_ORDER[cycleId]];
    return actual.startsAt !== expected.startsAt || actual.endsAt !== expected.endsAt;
  }

  fault(width) {
    if (this.frozen || this.faults <= 0) return 0;
    const choice = this.chooser.pick(width);
    if (choice) this.faults -= 1;
    return choice;
  }

  async listCycles(scope, cursor) {
    this.envStep();
    if (this.hasDrift(this.runCycleId)) this.log.push({ run: this.run, op: 'observe-drift', cycleId: this.runCycleId });
    return super.listCycles(scope, cursor);
  }

  async readIssue(issueId) {
    this.envStep();
    if (this.fault(2)) {
      this.log.push({ run: this.run, op: 'read', id: issueId, state: null });
      throw new Error('timeout');
    }
    const state = await super.readIssue(issueId);
    this.log.push({ run: this.run, op: 'read', id: issueId, state: structuredClone(state) });
    return state;
  }

  async patchIssue(issueId, patch) {
    this.checkSend(issueId, patch);
    this.envStep();
    return super.patchIssue(issueId, patch);
  }

  respond(id, patch, apply) {
    const outcome = PATCH_OUTCOMES[this.fault(PATCH_OUTCOMES.length)];
    const moveBack = patch.cycle && CYCLE_ORDER[this.issues.get(id).cycleId] > CYCLE_ORDER[patch.cycle];
    if (outcome.applied && moveBack) this.races += 1; // 前读之后的未观察竞态：无 CAS，不在性质内
    if (outcome.applied) apply();
    this.log.push({ run: this.run, op: 'patch', id, patch: structuredClone(patch), outcome: outcome.name });
    return outcome.respond();
  }

  // 发送时核对本轮最后一次前读、当前时钟和当周 Cycle 边界。
  checkSend(id, patch) {
    const mine = this.log.filter((e) => e.run === this.run && e.id === id);
    const last = mine.at(-1);
    const fail = (property, why) => this.violations.push({ property, run: this.run, id, patch, why });
    const currentId = weekCycleAt(this.clock);
    if (this.hasDrift(this.runCycleId)) fail('RD', `${this.runCycleId} 边界已漂移仍写入`);
    if (patch.cycle && patch.cycle !== currentId) fail('R8', `时钟已在 ${currentId} 周仍写 ${patch.cycle}`);
    if (last?.op !== 'read' || !last.state) return fail('R9', '发送前没有本轮可读的新前读（盲重放）');
    if (patch.cycle && CYCLE_ORDER[last.state.cycleId] > CYCLE_ORDER[patch.cycle]) {
      fail('R8', `前读已在 ${last.state.cycleId}，仍写回 ${patch.cycle}`);
    }
    if (!needed(patch, last.state)) fail('R9', `前读已符合仍发送 ${JSON.stringify(patch)}`);
  }
}

// patch 每个字段都会改变 state 才算必要；空 patch 不必要
export function needed(patch, state) {
  const checks = [];
  if ('cycle' in patch) checks.push(state.cycleId !== patch.cycle);
  for (const l of patch.addLabels ?? []) checks.push(!state.labels.includes(l));
  for (const l of patch.removeLabels ?? []) checks.push(state.labels.includes(l));
  return checks.length > 0 && checks.every(Boolean);
}
