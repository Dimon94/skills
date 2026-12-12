'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli } = require('../scripts/autopilot.js');
const { groupId } = require('../scripts/lanes.js');
const { runSentinel } = require('../../herdr-autopilot/scripts/watch.js');

const EPIC_OWNER = 'epic-controller';
const MAP_OWNER = 'map-controller';
const ROLES = {
  work: {
    planning: { agent: 'claude', model: 'claude-opus-5-5', effort: 'medium' },
    backend: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'xhigh' },
    testing: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'low' },
    research: { agent: 'codex', model: 'gpt-6.2-astra', effort: 'high' },
    design: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
    odd: { agent: 'mystery', model: 'x' },
  },
  review: {
    'whole-change': {
      standards: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'high' },
      spec: { agent: 'antigravity', model: 'gemini-4-neon', effort: 'medium' },
    },
  },
};

function harness(threads = {}, owner = EPIC_OWNER) {
  const ledger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't3ap-')), 'ledger.json');
  const calls = { sync: [], retire: [], sentinelEnsure: [], sentinelRetire: [] };
  let sentinelAlive = false;
  const deps = {
    showThread: (id) => threads[id] || null,
    syncIssue: (issue, target) => { calls.sync.push([issue, target]); return { issue, target }; },
    childIssues: () => [],
    mapFrontier: () => ({ frontier: [] }),
    resolveRole: (key) => key.split('.').reduce((object, part) => object?.[part], ROLES),
    ownedTree: (repo, worktree, base) => ({ repo, path: worktree, ref: 'refs/heads/t3/x', target: `refs/heads/${base}` }),
    retireTree: (tree) => { calls.retire.push(tree.path); },
    ensureSentinel: (opts) => { sentinelAlive = true; calls.sentinelEnsure.push(opts); return { label: `com.dverity.t3code-autopilot.t3code.${opts.threadId}`, log: '/tmp/s.log', already_running: false, pid: 42 }; },
    sentinelRegistered: () => sentinelAlive,
    retireSentinel: (opts) => { sentinelAlive = false; calls.sentinelRetire.push(opts); },
  };
  const runAs = (asOwner, ...argv) => runCli([...argv, '--ledger', ledger], { T3CODE_THREAD_ID: asOwner, T3CODE_CLI_PATH: '/bin/sh' }, deps);
  const run = (...argv) => runAs(owner, ...argv);
  return { run, runAs, calls, deps, threads, ledger, setSentinelAlive: (v) => { sentinelAlive = v; } };
}

function topThread(gid, title, extra = {}) {
  const owner = extra._owner || EPIC_OWNER;
  const firstUserText = Object.prototype.hasOwnProperty.call(extra, 'firstUserText')
    ? extra.firstUserText
    : `完成后必须调用 t3_thread_send({ threadId: "${owner}", message: "..." }) 汇报`;
  return { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: null, worktreePath: '/wt/a', group: gid ? { id: gid } : null, title, pendingRequestCount: 0, firstUserText, providerInstanceId: 'claudeAgent', model: 'claude-opus-5-5', ...extra };
}

function subThread(parent, gid, title, extra = {}) {
  return { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: parent, worktreePath: '/wt/sub', group: gid ? { id: gid } : null, title, pendingRequestCount: 0, providerInstanceId: 'codex', model: 'gpt-6.2-sol', ...extra };
}

function approveSpecSignoff(h, laneId = 'm2') {
  h.run('escalate', '--id', laneId, '--kind', 'spec_signoff', '--preview', 'http://127.0.0.1:4321', '--no-proxy-decisions', '--reason', 'Spec 已对齐 Epic');
  h.run('resolve', '--id', laneId);
}

function deliverUnsplit(h, mmf, issue = 'DD-778', thread = 'mmf-2', laneId = 'm2') {
  approveSpecSignoff(h, laneId);
  h.runAs(thread, 'dispatch', '--spec', issue, '--waves', JSON.stringify([[issue]]));
  const args = ['--stage', 'dev', '--issue', issue, '--epic', 'DD-725'];
  const plan = h.runAs(thread, 'plan', ...args, '--task', 'backend', '--label', '整票开发').output;
  const id = 'dev-' + issue.toLowerCase();
  h.threads[id] = subThread(thread, mmf.group.id, plan.title);
  h.runAs(thread, 'register', ...args, '--id', id, '--plan-id', plan.plan_id, '--task-id', id,
    '--child', id, '--repo', '/repo', '--base', 'mmf');
  h.runAs(thread, 'set-stage', '--id', id, '--stage', 'done', '--keep-tree', '--reason', '已集成并保留证据');
}

function planAndRegisterMmf(h, { id = 'm2', issue = 'DD-778', threadId = 'mmf-2', seq = '2', extra = {}, readOnly = false } = {}) {
  const plan = h.run('plan', '--stage', 'mmf', '--seq', seq, '--issue', issue, '--epic', 'DD-725', '--label', 'Bot与总线', '--group-label', '经营MVP').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-725 经营MVP');
  h.threads[threadId] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt, ...extra });
  const where = readOnly ? ['--read-only'] : ['--repo', '/repo', '--base', 'main'];
  h.run('register', '--plan-id', plan.plan_id, '--id', id, '--task-id', 't1', '--child', threadId, '--issue', issue, '--epic', 'DD-725', '--stage', 'mmf', '--seq', seq, ...where);
  return plan;
}

test('同一分组键在任何账本里都得到同一个确定性 UUID 与规范分组名', () => {
  const a = harness().run('plan', '--stage', 'mmf', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
  const b = harness().run('plan', '--stage', 'mmf', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
  assert.equal(a.group.id, b.group.id);
  assert.equal(a.group.id, groupId('epic', 'DD-725'));
  assert.match(a.group.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(groupId('epic', 'DD-725'), groupId('map', 'DD-725'));
  assert.equal(a.group.name, 'Epic DD-725 经营MVP');
  assert.equal(a.title, '[M1] DD-766 宿主能力面');
  assert.equal(a.launch, 'top');
});

test('Map 分组与 SubAgent 命名规则：Search 走 subagent，Grill/Proto 走 top', () => {
  const h = harness({}, MAP_OWNER);
  const s = h.run('plan', '--stage', 'search', '--issue', 'https://github.com/Dimon94/keyveil/issues/158', '--map', 'https://github.com/Dimon94/keyveil/issues/157', '--label', '竞品对标', '--group-label', '路线图').output;
  assert.equal(s.group.name, 'Map #157 路线图');
  assert.equal(s.title, '[Search] #158 竞品对标');
  assert.equal(s.launch, 'subagent');

  const g = h.run('plan', '--stage', 'grill', '--issue', 'https://github.com/Dimon94/keyveil/issues/162', '--map', 'https://github.com/Dimon94/keyveil/issues/157', '--label', '目标架构').output;
  assert.equal(g.group.id, s.group.id);
  assert.equal(g.title, '[Grill] #162 目标架构');
  assert.equal(g.launch, 'top');
});

test('顶层 plan 给出原生 modelSelection 与技能前缀；fix 要求显式 --task', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'JB-3', '--label', '终态修复', '--group-label', '终态修复').output;
  assert.equal(plan.group.name, 'Fix JB-3 终态修复');
  assert.equal(plan.title, '[Fix] JB-3 终态修复');
  assert.equal(plan.launch, 'top');
  assert.deepEqual(plan.launch_args, {
    modelSelection: { instanceId: 'codex', provider: 'codex', model: 'gpt-6.2-sol', options: { reasoningEffort: 'xhigh' } },
  });
  assert.equal(plan.skill_prefix, '$');
  assert.throws(() => h.run('plan', '--stage', 'fix', '--issue', 'JB-4', '--label', '终态修复', '--group-label', '终态修复'), /显式 --task/);
  assert.throws(() => h.run('plan', '--stage', 'fix', '--task', 'odd', '--issue', 'JB-4', '--label', '终态修复', '--group-label', '终态修复'), /没有 T3 provider/);
});

test('Spec 会话派测试与跨 Harness 开发时使用各自配置，拒绝继承 Spec 模型的线程', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h);
  const plan = (stage, issue, ...args) => h.runAs('mmf-2', 'plan', '--stage', stage, '--issue', issue,
    '--epic', 'DD-725', '--label', '验证行为', ...args).output;
  const testing = plan('test', 'DD-785');
  assert.deepEqual(testing.launch_args, {
    target: { providerInstanceId: 'codex', model: 'gpt-6.2-sol', options: { reasoningEffort: 'low' } },
  });
  const dev = plan('dev', 'DD-786', '--task', 'backend');
  const register = () => h.runAs('mmf-2', 'register', '--plan-id', dev.plan_id, '--id', 'dd-786', '--task-id', 't2', '--child', 'dev',
    '--issue', 'DD-786', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'mmf');
  h.threads.dev = subThread('mmf-2', mmf.group.id, dev.title, { providerInstanceId: 'claudeAgent', model: 'claude-opus-5-5' });
  assert.throws(register, /work\.backend.*claudeAgent\/claude-opus-5-5/);
  assert.deepEqual(h.calls.sync, [['DD-778', 'started']]);
  Object.assign(h.threads.dev, { providerInstanceId: 'codex', model: 'gpt-6.2-sol' });
  h.deps.resolveRole = () => { throw new Error('登记不得重选已启动线程的模型'); };
  assert.equal(register().output.model_route.key, 'work.backend');
});

test('同票审查双轴各自冻结模型；临时跨 Harness task 使用同一配置项', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h);
  const review = ['--review-scope', 'whole-change'];
  const plan = (axis) => h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-785', '--epic', 'DD-725',
    '--label', '双轴审查', ...review, '--axis', axis).output;
  const standards = plan('standards');
  const spec = plan('spec');
  const selection = h.run('model', '--launch', 'subagent', ...review, '--axis', 'spec').output;
  assert.deepEqual(selection.launch_args, {
    target: { providerInstanceId: 'antigravity', model: 'gemini-4-neon', options: { thought_level: 'medium' } },
  });
  assert.deepEqual(spec.launch_args, selection.launch_args);
  h.threads.review = subThread('mmf-2', mmf.group.id, standards.title, { providerInstanceId: 'claudeAgent', model: 'claude-sonnet-5-5' });
  const args = ['register', '--id', 'standards', '--task-id', 't2', '--child', 'review', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'review', '--read-only'];
  assert.throws(() => h.runAs('mmf-2', ...args), /缺少.*模型计划/);
  assert.equal(h.runAs('mmf-2', ...args, '--plan-id', standards.plan_id).output.model_route.key, 'review.whole-change.standards');
});

test('[反例1] 拒绝 SubAgent 再派生 SubAgent（最大深度 1）', () => {
  const h = harness();
  const plan = planAndRegisterMmf(h);
  // 历史反例：子线程 ap-dd-778-tickets-1（有 parentThreadId）试图再登记孙线程 DD-785
  h.threads['sub-parent'] = subThread(EPIC_OWNER, plan.group.id, '[Dev] DD-778 拆票');
  h.threads['grandchild'] = subThread('sub-parent', plan.group.id, '[Dev] DD-785 路由总线');
  assert.throws(
    () => h.runAs('sub-parent', 'register', '--id', 'dd-785', '--task-id', 't2', '--child', 'grandchild', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'main'),
    /子线程不能再派生/,
  );
});

test('[反例2] 拒绝同一 Epic 出现第二个总控线程，但允许已登记的 MMF 顶层会话派生自己的 ticket SubAgent', () => {
  const h = harness();
  const plan = planAndRegisterMmf(h);
  // 历史反例：第二个总控线程（mcp:launch:3a68...）试图对同一 Epic DD-725 派发
  assert.throws(
    () => h.runAs('second-controller', 'plan', '--stage', 'mmf', '--seq', '3', '--issue', 'DD-790', '--epic', 'DD-725', '--label', '第二总控'),
    /已由总控/,
  );
  // 正例：已登记的 MMF 顶层会话 mmf-2 在同一 Epic 分组内派生 Dev SubAgent
  const devPlan = h.runAs('mmf-2', 'plan', '--stage', 'dev', '--task', 'backend', '--issue', 'DD-785', '--epic', 'DD-725', '--label', '路由总线').output;
  assert.equal(devPlan.launch, 'subagent');
  assert.equal(devPlan.title, '[Dev] DD-785 路由总线');
  h.threads['dev-785'] = subThread('mmf-2', plan.group.id, devPlan.title);
  h.runAs('mmf-2', 'register', '--plan-id', devPlan.plan_id, '--id', 'dd-785', '--task-id', 't2', '--child', 'dev-785', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'main');
  assert.equal(h.runAs('mmf-2', 'poll').output.working, 1);
});

test('[反例3] 拒绝总控自身未入组，或单总控混跑两个分组', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'mmf', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
  // 历史反例：keyveil 总控 a1fd85a8 group: null
  h.threads[EPIC_OWNER] = topThread(null, '[Coord] DD-725 经营MVP');
  h.threads['mmf-1'] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt });
  assert.throws(
    () => h.run('register', '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'DD-766', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '1', '--read-only'),
    /总控线程.*不在分组/,
  );
  // 历史反例：同一总控既跑 DD-725 又跑独立 Fix #166
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-725 经营MVP');
  h.run('register', '--plan-id', plan.plan_id, '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'DD-766', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '1', '--read-only');
  assert.throws(
    () => h.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'https://github.com/Dimon94/keyveil/issues/166', '--label', '终态修复', '--group-label', '终态修复'),
    /已持有分组/,
  );
});

test('[反例4] 拒绝错用启动方式（MMF 用 delegate_task / Dev 用 t3_thread_launch）和自由发挥命名', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'mmf', '--seq', '2', '--issue', 'DD-778', '--epic', 'DD-725', '--label', 'Bot与总线', '--group-label', '经营MVP').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-725 经营MVP');

  // MMF 错用 delegate_task（有 parentThreadId）
  h.threads['mmf-as-sub'] = subThread(EPIC_OWNER, plan.group.id, plan.title);
  assert.throws(
    () => h.run('register', '--id', 'bad-mmf', '--task-id', 't1', '--child', 'mmf-as-sub', '--issue', 'DD-778', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '2', '--read-only'),
    /顶层会话/,
  );

  // 自由发挥命名（未带 [M2] 前缀）
  h.threads['bad-title'] = topThread(plan.group.id, 'DD-778 M2 拆票', { firstUserText: plan.callback_prompt });
  assert.throws(
    () => h.run('register', '--id', 'bad-name', '--task-id', 't1', '--child', 'bad-title', '--issue', 'DD-778', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '2', '--read-only'),
    /未按规范命名/,
  );

  // 登记正常 MMF 后，Dev 错用顶层会话（parentThreadId 为 null）
  h.threads['mmf-2'] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt });
  h.run('register', '--plan-id', plan.plan_id, '--id', 'm2', '--task-id', 't1', '--child', 'mmf-2', '--issue', 'DD-778', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '2', '--read-only');
  h.threads['dev-as-top'] = topThread(plan.group.id, '[Dev] DD-785 路由总线');
  assert.throws(
    () => h.runAs('mmf-2', 'register', '--id', 'bad-dev', '--task-id', 't2', '--child', 'dev-as-top', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'dev', '--read-only'),
    /delegate_task/,
  );
});

test('[反例5] 禁止 set-stage 把子线程原地改成顶层阶段', () => {
  const h = harness();
  const plan = planAndRegisterMmf(h);
  const devPlan = h.runAs('mmf-2', 'plan', '--stage', 'dev', '--task', 'backend', '--issue', 'DD-785', '--epic', 'DD-725', '--label', '路由总线').output;
  h.threads['dev-785'] = subThread('mmf-2', plan.group.id, '[Dev] DD-785 路由总线');
  h.runAs('mmf-2', 'register', '--plan-id', devPlan.plan_id, '--id', 'dd-785', '--task-id', 't2', '--child', 'dev-785', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'mmf');
  assert.throws(() => h.runAs('mmf-2', 'set-stage', '--id', 'dd-785', '--stage', 'mmf'), /不能跨拓扑/);
});

test('poll 每个状态只报一次，长时间无更新判 stalled，且提示心跳', () => {
  const h = harness();
  planAndRegisterMmf(h, { extra: { status: 'completed' } });
  assert.equal(h.run('poll').output.needs_attention[0].lane_id, 'm2');
  const again = h.run('poll').output;
  assert.equal(again.status, 'quiet');
  assert.equal(again.unchanged.length, 1);
  assert.equal(again.heartbeat_needed, true);
  h.run('heartbeat', '--set', 'sched-1');
  assert.equal(h.run('poll').output.heartbeat_needed, false);
  h.threads['mmf-2'] = { ...h.threads['mmf-2'], status: 'running', updatedAt: new Date(Date.now() - 30 * 60000).toISOString() };
  assert.equal(h.run('poll').output.stalled[0].lane_id, 'm2');
});

test('MMF 待合入时继续巡检并可派合入子任务，独立 Fix 继续等待人工确认', () => {
  const h = harness();
  deliverUnsplit(h, planAndRegisterMmf(h, { extra: { status: 'completed' } }));
  h.run('poll');
  h.run('set-stage', '--id', 'm2', '--stage', 'awaiting_merge');
  const pendingMmf = h.run('poll').output;
  assert.equal(pendingMmf.watching, 1);
  assert.equal(pendingMmf.needs_attention[0].stage, 'awaiting_merge');
  assert.equal(h.run('poll').output.status, 'quiet');
  assert.equal(h.runAs('mmf-2', 'plan', '--stage', 'merge', '--issue', 'DD-778',
    '--epic', 'DD-725', '--label', '合入验证').output.launch, 'subagent');
  assert.deepEqual(h.calls.sync, [['DD-778', 'started'], ['DD-778', 'started'], ['DD-778', 'review']]);

  const fix = harness();
  const plan = fix.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'DD-780',
    '--label', '终态修复', '--group-label', '终态修复').output;
  fix.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-780 终态修复');
  fix.threads['fix-780'] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt, providerInstanceId: 'codex', model: 'gpt-6.2-sol', status: 'completed' });
  fix.run('register', '--plan-id', plan.plan_id, '--id', 'fix', '--task-id', 't1',
    '--child', 'fix-780', '--issue', 'DD-780', '--stage', 'fix', '--read-only');
  fix.run('set-stage', '--id', 'fix', '--stage', 'awaiting_merge');
  const pendingFix = fix.run('poll').output;
  assert.equal(pendingFix.watching, 0);
  assert.equal(pendingFix.awaiting_merge[0].lane_id, 'fix');
  assert.deepEqual(pendingFix.needs_attention, []);
});

test('set-stage done 先回收工作树再关 Issue；回收失败进 escalated 且 Issue 不前进', () => {
  const h = harness();
  deliverUnsplit(h, planAndRegisterMmf(h));
  deliverUnsplit(h, planAndRegisterMmf(h, { id: 'm3', issue: 'DD-799', threadId: 'mmf-3', seq: '3', readOnly: true }), 'DD-799', 'mmf-3', 'm3');
  h.run('set-stage', '--id', 'm2', '--stage', 'done');
  h.run('set-stage', '--id', 'm3', '--stage', 'done');
  assert.deepEqual(h.calls.retire, ['/wt/a']);
  assert.deepEqual(h.calls.sync.slice(4), [['DD-778', 'done'], ['DD-799', 'done']]);

  const h2 = harness();
  deliverUnsplit(h2, planAndRegisterMmf(h2));
  h2.deps.retireTree = () => { throw new Error('工作树有未清理文件'); };
  assert.throws(() => h2.run('set-stage', '--id', 'm2', '--stage', 'done'), /未清理/);
  assert.equal(h2.run('list').output.lanes[0].status, 'escalated');
  assert.deepEqual(h2.calls.sync, [['DD-778', 'started'], ['DD-778', 'started']]);
});

test('连续自动回复第 4 次熔断，别的总控线程的 lane 只计数不可操作，adopt 同步迁移分组 owner', () => {
  const h = harness();
  planAndRegisterMmf(h);
  for (let i = 0; i < 3; i += 1) assert.equal(h.run('record-reply', '--id', 'm2', '--note', 'ok').exitCode, 0);
  const tripped = h.run('record-reply', '--id', 'm2', '--note', 'ok');
  assert.equal(tripped.exitCode, 2);
  assert.equal(tripped.output.reason, 'circuit_breaker');

  assert.equal(h.runAs('other', 'poll').output.other_threads, 1);
  assert.throws(() => h.runAs('other', 'escalate', '--id', 'm2', '--kind', 'irreversible', '--reason', 'x'), /不归本线程/);

  h.runAs('new-owner', 'adopt', '--id', 'm2', '--from', EPIC_OWNER);
  assert.equal(h.runAs('new-owner', 'plan', '--stage', 'mmf', '--seq', '3', '--issue', 'DD-800', '--epic', 'DD-725', '--label', '后续切片').output.group.owner_thread, 'new-owner');
});

test('[反例6] 顶层会话缺少 t3_thread_send 回报合同时 register 拒绝；plan 为顶层 stage 输出 callback_prompt 并自动确保哨兵', () => {
  const h = harness();
  const epicPlan = h.run('plan', '--stage', 'epic', '--issue', 'https://github.com/Dimon94/keyveil/issues/157', '--label', 'M2并行替换', '--group-label', 'M2并行替换').output;
  assert.equal(epicPlan.launch, 'top');
  assert.match(epicPlan.callback_prompt, /t3_thread_send/);
  assert.match(epicPlan.callback_prompt, new RegExp(EPIC_OWNER));

  h.threads[EPIC_OWNER] = topThread(epicPlan.group.id, '[Coord] #157 M2并行替换');
  // 真实旧错误重放（mcp:1cf12d2a）：只写“向父总控汇报，最后一条消息写…”，没写 t3_thread_send
  h.threads['epic-bad'] = topThread(epicPlan.group.id, epicPlan.title, {
    firstUserText: `/to-epic 完成后向父总控线程 ${EPIC_OWNER} 汇报，最后一条消息写：结果、Epic issue URL`,
  });
  assert.throws(
    () => h.run('register', '--id', 'epic-m2', '--task-id', 't-e', '--child', 'epic-bad', '--issue', 'https://github.com/Dimon94/keyveil/issues/157', '--stage', 'epic', '--read-only'),
    /t3_thread_send/,
  );

  // 贴入 callback_prompt 后登记成功，并自动启动 15s 哨兵
  h.threads['epic-ok'] = topThread(epicPlan.group.id, epicPlan.title, {
    firstUserText: `/to-epic ...\n${epicPlan.callback_prompt}`,
  });
  const reg = h.run('register', '--plan-id', epicPlan.plan_id, '--id', 'epic-m2', '--task-id', 't-e', '--child', 'epic-ok', '--issue', 'https://github.com/Dimon94/keyveil/issues/157', '--stage', 'epic', '--read-only').output;
  assert.equal(reg.sentinel.pid, 42);
  assert.equal(h.calls.sentinelEnsure.length, 1);
  assert.equal(h.calls.sentinelEnsure[0].namespace, 't3code-autopilot');
});

test('[反例7] 顶层会话 completed 且漏调 t3_thread_send 时，代码哨兵唤醒父总控；归零后 --managed 自动注销', async () => {
  const h = harness();
  const epicPlan = h.run('plan', '--stage', 'epic', '--issue', 'https://github.com/Dimon94/keyveil/issues/157', '--label', 'M2并行替换', '--group-label', 'M2并行替换').output;
  h.threads[EPIC_OWNER] = topThread(epicPlan.group.id, '[Coord] #157 M2并行替换');
  h.threads['epic-ok'] = topThread(epicPlan.group.id, epicPlan.title, {
    firstUserText: epicPlan.callback_prompt,
    status: 'completed',
    tail: '已完成 Epic 2 立项，NEXT: to-spec M2-CLI, M2-SSH',
  });
  h.run('register', '--plan-id', epicPlan.plan_id, '--id', 'epic-m2', '--task-id', 't-e', '--child', 'epic-ok', '--issue', 'https://github.com/Dimon94/keyveil/issues/157', '--stage', 'epic', '--read-only');

  // 哨兵掉线时 poll 报 sentinel_needed，watch 可恢复
  h.setSentinelAlive(false);
  const need = h.run('poll', '--full').output;
  assert.equal(need.watching, 1);
  assert.equal(need.sentinel_needed, true);
  assert.equal(h.run('watch').output.watching, 1);

  // 模拟哨兵跑两拍：第 1 拍发现 completed 并唤醒父总控；第 2 拍 lane done 后 watching=0 自动退出并注销
  const wakes = [];
  let tick = 0;
  const exit = await runSentinel({
    threadId: EPIC_OWNER,
    tag: 't3code-autopilot',
    hint: '按 t3code-autopilot 主循环第 3 步分诊处理。',
    stallMinutes: 20,
    poll: async () => {
      tick += 1;
      if (tick === 2) h.run('set-stage', '--id', 'epic-m2', '--stage', 'done');
      return h.run('poll', '--full', '--managed').output;
    },
    wake: async (payload) => { wakes.push(payload); },
    sleep: async () => {},
  });
  assert.equal(exit.reason, 'nothing_watched');
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].threadId, EPIC_OWNER);
  assert.match(wakes[0].message, /^\[t3code-autopilot WAKE\]/);
  assert.match(wakes[0].message, /epic-m2/);
  assert.match(wakes[0].message, /NEXT: to-spec M2-CLI/);
  assert.equal(h.calls.sentinelRetire.length, 1);
});

test('[反例8] 调度者发起调度前未按规范改名时 register 拒绝；plan 输出 owner_title，改名后放行，已登记 MMF 派 SubAgent 不受影响', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'mmf', '--seq', '1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--label', '命令行 M2-CLI', '--group-label', 'M2并行替换').output;
  assert.equal(plan.owner_title, '[Coord] #182 M2并行替换');
  assert.doesNotMatch(plan.callback_prompt, /spec_review:\s*auto/);
  assert.doesNotMatch(plan.callback_prompt, /自动合入|Epic 最终 Review/);
  assert.match(plan.callback_prompt, /smyw.*人工确认/);
  assert.match(plan.callback_prompt, /compare\/plan\.json/);
  assert.match(plan.callback_prompt, /awaiting_merge/);

  // 真实旧错误重放：总控入组但仍保留默认标题 "Resolve Wayfinder Issue 182..."
  h.threads[EPIC_OWNER] = topThread(plan.group.id, 'Resolve Wayfinder Issue 182');
  h.threads['mmf-1'] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt });
  assert.throws(
    () => h.run('register', '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'mmf', '--seq', '1', '--read-only'),
    /t3_thread_update/,
  );

  // 本身已带 [Epic] 角色前缀的总控直接放行，无需强改成 [Coord]
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Epic] #182 M2并行替换');
  h.run('register', '--plan-id', plan.plan_id, '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'mmf', '--seq', '1', '--read-only');

  // 纯调度会话改名为 [Coord] 后同样放行
  const plan2 = h.run('plan', '--stage', 'mmf', '--seq', '2', '--issue', 'https://github.com/Dimon94/keyveil/issues/189', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--label', '远端引擎 M2-SSH').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, plan2.owner_title);
  h.threads['mmf-2'] = topThread(plan.group.id, plan2.title, { firstUserText: plan2.callback_prompt });
  h.run('register', '--plan-id', plan2.plan_id, '--id', 'm2', '--task-id', 't2', '--child', 'mmf-2', '--issue', 'https://github.com/Dimon94/keyveil/issues/189', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'mmf', '--seq', '2', '--read-only');

  // 已登记的 MMF 顶层会话（[M1] ...）派生 Dev SubAgent 时，owner_title 为 null 且不要求改名为 [Epic]
  const devPlan = h.runAs('mmf-1', 'plan', '--stage', 'dev', '--task', 'backend', '--issue', 'https://github.com/Dimon94/keyveil/issues/183', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--label', '命令解析').output;
  assert.equal(devPlan.owner_title, null);
  h.threads['dev-183'] = subThread('mmf-1', plan.group.id, devPlan.title);
  h.runAs('mmf-1', 'register', '--plan-id', devPlan.plan_id, '--id', 'd183', '--task-id', 't2', '--child', 'dev-183', '--issue', 'https://github.com/Dimon94/keyveil/issues/183', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'dev', '--repo', '/repo', '--base', 'mmf');
});

test('MMF 按真实子票核对开发派发，漏派、只读审查和其他 MMF 的工作均不能放行', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h);
  h.deps.childIssues = () => ['DD-785', 'DD-786'];
  assert.equal(h.run('poll').output.needs_attention[0].dispatch_needed, true);
  const wave = (...waves) => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify(waves));
  assert.throws(() => wave(['DD-785'], ['DD-786']), /spec_signoff/);
  approveSpecSignoff(h, 'm2');
  const close = (stage) => h.run('set-stage', '--id', 'm2', '--stage', stage);
  assert.throws(() => close('awaiting_merge'), /dispatch/);
  assert.throws(() => wave(['DD-785']), /DD-786/);
  assert.deepEqual(wave(['DD-785'], ['DD-786']).output.missing_dev, ['DD-785']);
  assert.deepEqual(h.runAs('mmf-2', 'poll').output.needs_attention[0].missing_dev, ['DD-785']);
  assert.deepEqual(h.run('poll', '--full').output.needs_attention[0].missing_dev, ['DD-785']);
  const child = (stage, issue, readOnly, thread = 'mmf-2') => {
    const route = stage === 'review' ? ['--review-scope', 'whole-change', '--axis', 'standards'] : ['--task', 'backend'];
    const args = ['--stage', stage, '--issue', issue, '--epic', 'DD-725'];
    const p = h.runAs(thread, 'plan', ...args, '--label', '行为实现', ...route).output;
    const key = thread + stage + issue;
    h.threads[key] = subThread(thread, mmf.group.id, p.title, p.launch_args.target);
    h.runAs(thread, 'register', ...args, '--id', key.toLowerCase(), '--plan-id', p.plan_id,
      '--child', key, '--task-id', key, ...(readOnly ? ['--read-only'] : ['--repo', '/repo', '--base', 'mmf']));
    return key.toLowerCase();
  };
  planAndRegisterMmf(h, { id: 'm3', issue: 'DD-799', threadId: 'mmf-3', seq: '3' });
  child('dev', 'DD-785', false, 'mmf-3');
  child('review', 'DD-785', true);
  assert.throws(() => close('done'), /DD-785/);
  assert.deepEqual(h.calls.retire, []);
  assert.ok(h.calls.sync.every(([, target]) => target === 'started'));
  const dev = child('dev', 'DD-785', false);
  h.runAs('mmf-2', 'set-stage', '--id', dev, '--stage', 'done');
  assert.deepEqual(h.run('poll', '--full').output.needs_attention[0].missing_dev, ['DD-786']);
  const last = child('dev', 'DD-786', false);
  h.runAs('mmf-2', 'set-stage', '--id', last, '--stage', 'done');
  h.deps.childIssues = () => ['DD-785', 'DD-786', 'DD-787'];
  assert.throws(() => close('awaiting_merge'), /DD-787/);
  h.deps.childIssues = () => ['DD-785', 'DD-786'];
  close('awaiting_merge');
  assert.deepEqual(h.calls.sync.at(-1), ['DD-778', 'review']);
});

test('补登记用首轮的提示与选定模型，后续切换模型仍保留原工作树', () => {
  const h = harness();
  const root = path.dirname(h.ledger);
  const plan = h.run('plan', '--stage', 'mmf', '--seq', '3', '--issue', 'DD-807',
    '--epic', 'DD-725', '--label', '经营工作台', '--group-label', '经营').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Epic] DD-725 经营');
  const child = topThread(plan.group.id, plan.title, { threadId: 'child', runCount: 8,
    model: 'later-model', providerInstanceId: 'codex' });
  const cli = path.join(root, 't3');
  fs.writeFileSync(cli, '#!/bin/sh\ncat "$0.json"\n', { mode: 0o755 });
  fs.writeFileSync(cli + '.json', JSON.stringify({ thread: child, messages: [{ role: 'user', text: '继续' }] }));
  fs.mkdirSync(path.join(root, 'userdata'));
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(root, 'userdata', 'statev2.sqlite'));
  db.exec(`CREATE TABLE orchestration_v2_projection_runs
    (run_id TEXT, thread_id TEXT, ordinal INTEGER, provider_instance_id TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages
    (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, payload_json TEXT);`);
  db.prepare('INSERT INTO orchestration_v2_projection_messages VALUES (?,?,?,?,?)')
    .run('msg1', 'child', 'run1', 'user', JSON.stringify({ text: plan.callback_prompt }));
  const record = model => JSON.stringify({ modelSelection: { model }, userMessageId: 'msg1' });
  db.prepare('INSERT INTO orchestration_v2_projection_runs VALUES (?,?,?,?,?)')
    .run('run1', 'child', 1, 'claudeAgent', record('wrong-launch-model'));
  const showThread = require('../scripts/autopilot.js').defaultDeps().showThread;
  h.deps.showThread = (id, env, ...args) => id === EPIC_OWNER ? h.threads[id]
    : showThread(id, { ...env, T3CODE_CLI_PATH: cli, T3CODE_HOME: root }, ...args);
  const register = () => h.run('register', '--id', 'm3', '--plan-id', plan.plan_id, '--task-id', 'run1',
    '--child', 'child', '--issue', 'DD-807', '--epic', 'DD-725', '--stage', 'mmf', '--seq', '3',
    '--repo', '/repo', '--base', 'main');
  try {
    assert.throws(register, /wrong-launch-model/);
    assert.equal(h.calls.sync.length, 0);
    db.prepare('UPDATE orchestration_v2_projection_runs SET payload_json=?').run(record('claude-opus-5-5'));
    const { output } = register();
    assert.equal(output.thread_id, 'child');
    assert.equal(output.tree.path, child.worktreePath);
  } finally {
    db.close();
  }
});

test('Escalation Policy 强制 --kind 分类；spec_signoff 要求预览地址与代决摘要，且阻断未放行的 dispatch', () => {
  const h = harness();
  planAndRegisterMmf(h);

  assert.throws(() => h.run('escalate', '--id', 'm2', '--reason', '选哪个字段名'), /--kind/);
  assert.throws(() => h.run('escalate', '--id', 'm2', '--kind', 'reversible', '--reason', '可逆细节'), /--kind/);

  assert.throws(
    () => h.run('escalate', '--id', 'm2', '--kind', 'spec_signoff', '--reason', '对齐完成'),
    /--preview/,
  );
  assert.throws(
    () => h.run('escalate', '--id', 'm2', '--kind', 'spec_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', '对齐完成'),
    /代决摘要/,
  );

  const r1 = h.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', 'v1', '--decision', '采用深 Module 收敛状态', '--note', '补齐 R1');
  assert.equal(r1.exitCode, 0);
  assert.equal(r1.output.proxy_decisions_count, 1);

  const esc = h.run('escalate', '--id', 'm2', '--kind', 'spec_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', 'Spec 已对齐 Epic');
  assert.equal(esc.exitCode, 0);
  assert.equal(esc.output.escalated_kind, 'spec_signoff');
  assert.deepEqual(esc.output.spec_signoff.decisions, ['采用深 Module 收敛状态']);

  const polled = h.run('poll', '--full').output;
  assert.equal(polled.escalated[0].kind, 'spec_signoff');
  assert.equal(polled.escalated[0].preview, 'http://127.0.0.1:4321');
  assert.deepEqual(polled.escalated[0].decisions, ['采用深 Module 收敛状态']);

  assert.throws(() => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']])), /spec_signoff/);

  h.run('resolve', '--id', 'm2');
  const dispatched = h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']]));
  assert.equal(dispatched.exitCode, 0);
  assert.deepEqual(dispatched.output.missing_dev, ['DD-778']);
});

test('Spec 对齐循环支持 6 轮有进展迭代不误熔断，第 7 轮或连续 2 轮无进展触发 circuit_breaker', () => {
  const h = harness();
  planAndRegisterMmf(h);

  for (let i = 1; i <= 6; i += 1) {
    const res = h.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', `v${i}`, '--note', `对齐第 ${i} 轮`);
    assert.equal(res.exitCode, 0);
    assert.equal(res.output.spec_align_replies, i);
  }
  const overLimit = h.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', 'v7', '--note', '第 7 轮');
  assert.equal(overLimit.exitCode, 2);
  assert.equal(overLimit.output.reason, 'circuit_breaker');
  assert.equal(overLimit.output.escalated_kind, 'circuit_breaker');

  const h2 = harness();
  planAndRegisterMmf(h2);
  assert.equal(h2.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', 'v1', '--note', '首轮').exitCode, 0);
  assert.equal(h2.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', 'v1', '--note', '无变化1').exitCode, 0);
  const stalled = h2.run('record-reply', '--id', 'm2', '--mode', 'spec-align', '--progress', 'v1', '--note', '无变化2');
  assert.equal(stalled.exitCode, 2);
  assert.equal(stalled.output.reason, 'circuit_breaker');
  assert.equal(stalled.output.stall_count, 2);
});

test('旧格式 ledger.json（无 spec_signoff / spec_align 字段）保持向后兼容', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const raw = JSON.parse(fs.readFileSync(h.ledger, 'utf8'));
  delete raw.lanes.m2.spec_signoff;
  delete raw.lanes.m2.spec_align;
  delete raw.lanes.m2.proxy_decisions;
  delete raw.lanes.m2.escalated_kind;
  fs.writeFileSync(h.ledger, JSON.stringify(raw, null, 2));

  assert.equal(h.run('poll', '--full').exitCode, 0);
  const dispatched = h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']]));
  assert.equal(dispatched.exitCode, 0);
  assert.deepEqual(dispatched.output.missing_dev, ['DD-778']);
});

test('独立 MMF（--epic 与 --issue 相同）在 spec_signoff 放行后可直接 dispatch 自身 Spec 与原生子票', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'mmf', '--issue', 'DD-862', '--epic', 'DD-862', '--seq', '1', '--label', '唤醒门控', '--group-label', '唤醒门控').output;
  h.threads['epic-controller'] = { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: null, group: { id: plan.group.id }, title: plan.owner_title };
  h.threads['mmf-standalone'] = {
    status: 'running',
    updatedAt: new Date().toISOString(),
    parentThreadId: null,
    worktreePath: '/wt/mmf-862',
    group: { id: plan.group.id },
    title: plan.title,
    firstUserText: plan.callback_prompt,
    pendingRequestCount: 0,
    providerInstanceId: plan.launch_args.modelSelection.instanceId,
    model: plan.launch_args.modelSelection.model,
  };
  h.run('register', '--id', 'm862', '--plan-id', plan.plan_id, '--task-id', 'launch-862', '--child', 'mmf-standalone',
    '--issue', 'DD-862', '--epic', 'DD-862', '--stage', 'mmf', '--seq', '1', '--repo', '/repo', '--base', 'main');
  approveSpecSignoff(h, 'm862');
  h.deps.childIssues = (ref) => (ref === 'DD-862' ? ['DD-863', 'DD-864'] : []);

  const dispatched = h.runAs('mmf-standalone', 'dispatch', '--spec', 'DD-862', '--waves', JSON.stringify([['DD-863'], ['DD-864']]));
  assert.equal(dispatched.exitCode, 0);
  assert.equal(dispatched.output.spec, 'DD-862');
  assert.deepEqual(dispatched.output.missing_dev, ['DD-863']);
});
