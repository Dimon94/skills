'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli } = require('../scripts/autopilot.js');
const { epicGroupId } = require('../scripts/lanes.js');

const OWNER = 'controller-thread';
const ROLES = {
  work: {
    planning: { agent: 'claude', model: 'claude-opus-5-5', effort: 'medium' },
    backend: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'xhigh' },
    odd: { agent: 'mystery', model: 'x' },
  },
};

function harness(threads = {}) {
  const ledger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't3ap-')), 'ledger.json');
  const calls = { sync: [], retire: [] };
  const deps = {
    showThread: (id) => threads[id] || null,
    syncIssue: (issue, target) => { calls.sync.push([issue, target]); return { issue, target }; },
    mapFrontier: () => ({ frontier: [] }),
    modelRoles: () => ROLES,
    ownedTree: (repo, worktree, base) => ({ repo, path: worktree, ref: 'refs/heads/t3/x', target: `refs/heads/${base}` }),
    retireTree: (tree) => { calls.retire.push(tree.path); },
  };
  const env = { T3CODE_THREAD_ID: OWNER };
  const run = (...argv) => runCli([...argv, '--ledger', ledger], env, deps);
  return { run, calls, deps, threads };
}

function child(groupId, extra = {}) {
  return { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: OWNER, worktreePath: '/wt/a', group: { id: groupId }, pendingRequestCount: 0, ...extra };
}

function planAndRegister(h, { id = 'a1', issue = 'JB-2', threadId = 'c1', extra = {}, readOnly = false } = {}) {
  const plan = h.run('plan', '--stage', 'spec', '--issue', issue, '--epic', 'JB-1', '--label', '写规格', '--group-label', '零停机').output;
  h.threads[threadId] = child(plan.group.id, extra);
  const where = readOnly ? ['--read-only'] : ['--repo', '/repo', '--base', 'main'];
  h.run('register', '--id', id, '--task-id', 't1', '--child', threadId, '--issue', issue, '--epic', 'JB-1', '--stage', 'spec', ...where);
  return plan;
}

test('同一 Epic 在任何账本里都得到同一个 UUID 分组', () => {
  const a = harness().run('plan', '--stage', 'epic', '--issue', 'JB-1', '--label', '零停机', '--group-label', '零停机').output;
  const b = harness().run('plan', '--stage', 'epic', '--issue', 'JB-1', '--label', '零停机', '--group-label', '零停机').output;
  assert.equal(a.group.id, b.group.id);
  assert.equal(a.group.id, epicGroupId('JB-1'));
  assert.match(a.group.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(epicGroupId('JB-1'), epicGroupId('JB-9'));
  assert.equal(a.group.name, 'JB-1 零停机');
});

test('plan 按模型配置给出 delegate_task 目标与技能前缀', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'bugfix', '--task', 'backend', '--issue', 'JB-3', '--label', '修复', '--group-label', '修复').output;
  assert.deepEqual(plan.target, { providerInstanceId: 'codex', model: 'gpt-6.2-sol', options: { reasoningEffort: 'xhigh' } });
  assert.equal(plan.skill_prefix, '$');
  assert.throws(() => h.run('plan', '--stage', 'bugfix', '--issue', 'JB-4', '--label', '修复', '--group-label', '修复'), /显式 --task/);
  assert.throws(() => h.run('plan', '--stage', 'bugfix', '--task', 'odd', '--issue', 'JB-4', '--label', '修复', '--group-label', '修复'), /没有 T3 provider/);
});

test('Epic 首条 lane 必须给分组名，后续 lane 复用', () => {
  const h = harness();
  assert.throws(() => h.run('plan', '--stage', 'spec', '--issue', 'JB-2', '--epic', 'JB-1', '--label', '写规格'), /--group-label/);
  const first = planAndRegister(h);
  const second = h.run('plan', '--stage', 'spec', '--issue', 'JB-5', '--epic', 'JB-1', '--label', '再写').output;
  assert.deepEqual(second.group, first.group);
});

test('register 拒绝未入分组或非本线程派出的子线程', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'spec', '--issue', 'JB-2', '--epic', 'JB-1', '--label', '写规格', '--group-label', '零停机').output;
  const reg = (threadId) => h.run('register', '--id', 'a1', '--task-id', 't1', '--child', threadId, '--issue', 'JB-2', '--epic', 'JB-1', '--stage', 'spec', '--read-only');
  h.threads.ungrouped = child('other-group');
  h.threads.foreign = child(plan.group.id, { parentThreadId: 'someone-else' });
  assert.throws(() => reg('ungrouped'), /不在分组/);
  assert.throws(() => reg('foreign'), /不是本总控/);
  assert.throws(() => reg('nope'), /读不到子线程/);
  assert.deepEqual(h.calls.sync, []);
});

test('register 登记工作树并把 Issue 推进到 started', () => {
  const h = harness();
  planAndRegister(h);
  const lane = h.run('list').output.lanes[0];
  assert.equal(lane.tree.path, '/wt/a');
  assert.equal(lane.thread_id, 'c1');
  assert.deepEqual(h.calls.sync, [['JB-2', 'started']]);
});

test('poll 每个状态只报一次，长时间无更新判 stalled', () => {
  const h = harness();
  planAndRegister(h, { extra: { status: 'completed' } });
  const first = h.run('poll').output;
  assert.equal(first.needs_attention[0].lane_id, 'a1');
  const again = h.run('poll').output;
  assert.equal(again.status, 'quiet');
  assert.equal(again.unchanged.length, 1);
  assert.equal(h.run('poll', '--full').output.needs_attention.length, 1);
  h.threads.c1 = { ...h.threads.c1, status: 'running', updatedAt: new Date(Date.now() - 30 * 60000).toISOString() };
  assert.equal(h.run('poll').output.stalled[0].lane_id, 'a1');
  h.threads.c1 = { ...h.threads.c1, updatedAt: new Date().toISOString() };
  const working = h.run('poll').output;
  assert.equal(working.status, 'quiet');
  assert.equal(working.working, 1);
});

test('poll 提示心跳：有活跃 lane 缺心跳，无活跃 lane 留着心跳', () => {
  const h = harness();
  planAndRegister(h);
  assert.equal(h.run('poll').output.heartbeat_needed, true);
  h.run('heartbeat', '--set', 'sched-1');
  assert.equal(h.run('poll').output.heartbeat_needed, false);
  h.run('set-stage', '--id', 'a1', '--stage', 'awaiting_merge');
  assert.equal(h.run('poll').output.heartbeat_idle, true);
});

test('set-stage done 先回收工作树再关 Issue；只读 lane 只关 Issue', () => {
  const h = harness();
  planAndRegister(h);
  planAndRegister(h, { id: 'r1', issue: 'JB-6', threadId: 'c2', readOnly: true });
  h.run('set-stage', '--id', 'a1', '--stage', 'done');
  h.run('set-stage', '--id', 'r1', '--stage', 'done');
  assert.deepEqual(h.calls.retire, ['/wt/a']);
  assert.deepEqual(h.calls.sync.slice(2), [['JB-2', 'done'], ['JB-6', 'done']]);
});

test('回收失败时 lane 进 escalated，Issue 不前进', () => {
  const h = harness();
  planAndRegister(h);
  h.deps.retireTree = () => { throw new Error('工作树有未清理文件'); };
  assert.throws(() => h.run('set-stage', '--id', 'a1', '--stage', 'done'), /未清理/);
  const lane = h.run('list').output.lanes[0];
  assert.equal(lane.status, 'escalated');
  assert.deepEqual(h.calls.sync, [['JB-2', 'started']]);
});

test('连续自动回复第 4 次熔断，退出码 2', () => {
  const h = harness();
  planAndRegister(h);
  for (let i = 0; i < 3; i += 1) assert.equal(h.run('record-reply', '--id', 'a1', '--note', 'ok').exitCode, 0);
  const tripped = h.run('record-reply', '--id', 'a1', '--note', 'ok');
  assert.equal(tripped.exitCode, 2);
  assert.equal(tripped.output.reason, 'circuit_breaker');
});

test('别的总控线程的 lane 只计数，不可操作', () => {
  const h = harness();
  planAndRegister(h);
  const other = (...argv) => runCli([...argv, '--ledger', h.run('list').output.ledger], { T3CODE_THREAD_ID: 'other' }, h.deps);
  assert.equal(other('poll').output.other_threads, 1);
  assert.throws(() => other('escalate', '--id', 'a1', '--reason', 'x'), /不归本线程/);
});
