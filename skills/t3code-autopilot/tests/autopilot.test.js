'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli, defaultDeps } = require('../scripts/autopilot.js');
const { execFileSync, spawnSync } = require('node:child_process');
const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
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

const HEAD = 'a'.repeat(40);
const ids = ['S1', 'S2', 'S3'];
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const read = file => JSON.parse(fs.readFileSync(file));
function evidence(h, { issue = 'DD-850', tickets = [issue], head = HEAD, reviewThreads = {} } = {}) {
  const base = path.dirname(h.ledger);
  const plan = path.join(base, 'mmf.json');
  const compare = path.join(base, 'compare', 'plan.json');
  const inbox = path.join(path.dirname(compare), '.live-inbox');
  const approval = path.join(inbox, 'approved-v3.md');
  fs.mkdirSync(inbox, { recursive: true });
  write(compare, { stage: 'done', version: 3, title: '实现对比' });
  const dispatch = tickets[0] === issue ? { mode: 'waived', decision: '确认整票交付' }
    : { mode: 'split', briefs: tickets.map(ticket => ({ ticket })) };
  write(plan, { input: { mmf: issue, dispatch } });
  const files = {}, prompts = {};
  for (const axis of ['standards', 'spec']) {
    const id = 'review-' + axis;
    const args = ['--stage', 'review', '--issue', issue, '--epic', h.deps.parentOf(issue) ?? issue];
    const p = h.runAs('mmf-2', 'plan', ...args, '--label', '独立审查', '--review-scope', 'whole-change', '--axis', axis).output;
    prompts[axis] = p.review_prompt;
    const thread = reviewThreads[axis] || id;
    h.threads[thread] = subThread('mmf-2', p.group.id, p.title, p.launch_args.target);
    const lane = h.runAs('mmf-2', 'register', ...args, '--id', id, '--task-id', id, '--child', thread,
      '--read-only', '--plan-id', p.plan_id).output;
    files[axis] = lane.result_file;
    write(lane.result_file, { lane: id, axis, outcome: 'pass', head, openFindings: 0 });
    h.runAs('mmf-2', 'set-stage', '--id', id, '--stage', 'done');
  }
  const approve = (at = Date.now() + 1000) => {
    fs.writeFileSync(approval, '# 方案已确认 (v3)\n');
    fs.utimesSync(approval, at / 1000, at / 1000);
  };
  const stage = (target, ...args) => h.run('set-stage', '--id', 'm2', '--stage', target, ...args).output;
  const submit = () => stage('awaiting_merge', '--mmf-plan', plan, '--compare', compare);
  const confirm = () => stage('merge_confirmed');
  const close = () => stage('done');
  return { submit, confirm, close, approve, files, prompts, plan, compare, approval };
}

function harness(threads = {}, owner = EPIC_OWNER) {
  const ledger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't3ap-')), 'ledger.json');
  const calls = { sync: [], retire: [], sentinelEnsure: [], sentinelRetire: [] };
  let sentinelAlive = false;
  const deps = {
    showThread: (id) => threads[id] || null,
    syncIssue: (issue, target) => { calls.sync.push([issue, target]); return { issue, target }; },
    childIssues: () => [],
    gitHead: () => ({ head: HEAD, branch: 'feat/delivery' }),
    landed: () => true,
    parentOf: () => 'DD-725',
    issueState: issue => calls.sync.findLast(([id]) => id === issue)?.[1],
    specChain: spec => {
      const tickets = deps.childIssues(spec);
      return { version: 2, planSha: 'b'.repeat(64), specSha: 'c'.repeat(64), scenarios: ids,
        mode: tickets.length ? 'sliced' : 'waived', tickets: tickets.length ? tickets : [spec] };
    },
    verdict: () => ({ head: HEAD, planDigest: 'd'.repeat(64), verdict: 'pass', gaps: [],
      scenarios: ids.map(id => ({ id })), checks: ['Standards', 'Spec'].map(name => ({ name, status: 'pass', source: 'receipt' })) }),
    mapFrontier: () => ({ frontier: [] }),
    resolveRole: (key) => key.split('.').reduce((object, part) => object?.[part], ROLES),
    ownedTree: (repo, worktree, base) => ({ repo, path: worktree, ref: 'refs/heads/feat/delivery', target: `refs/heads/${base}` }),
    retireTree: (tree) => { calls.retire.push(tree.path); },
    ensureSentinel: (opts) => { sentinelAlive = true; calls.sentinelEnsure.push(opts); return { label: `com.dverity.t3code-autopilot.t3code.${opts.threadId}`, log: '/tmp/s.log', already_running: false, pid: 42 }; },
    sentinelRegistered: () => sentinelAlive,
    retireSentinel: (opts) => { sentinelAlive = false; calls.sentinelRetire.push(opts); },
  };
  const runAs = (asOwner, ...argv) => runCli([...argv, '--ledger', ledger], { XDG_CACHE_HOME: path.dirname(ledger), T3CODE_THREAD_ID: asOwner, T3CODE_CLI_PATH: '/bin/sh' }, deps);
  const run = (...argv) => runAs(owner, ...argv);
  const writes = () => calls.sync.filter(([, target]) => target !== 'started');
  return { run, runAs, calls, deps, threads, ledger, writes, setSentinelAlive: (v) => { sentinelAlive = v; } };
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
  const args = ['--stage', 'dev', '--issue', issue, '--epic', mmf.group.key];
  const plan = h.runAs(thread, 'plan', ...args, '--task', 'backend', '--label', '整票开发').output;
  const id = 'dev-' + issue.toLowerCase();
  h.threads[id] = subThread(thread, mmf.group.id, plan.title);
  h.runAs(thread, 'register', ...args, '--id', id, '--plan-id', plan.plan_id, '--task-id', id,
    '--child', id, '--repo', '/repo', '--base', 'mmf');
  h.runAs(thread, 'set-stage', '--id', id, '--stage', 'done', '--keep-tree', '--reason', '已集成并保留证据');
}

function planAndRegisterMmf(h, { id = 'm2', issue = 'DD-778', threadId = 'mmf-2', seq = '2', extra = {}, readOnly = false, repo = '/repo' } = {}) {
  const epic = h.deps.parentOf(issue) ?? issue;
  const plan = h.run('plan', '--stage', 'mmf', '--seq', seq, '--issue', issue, '--epic', epic, '--label', 'Bot与总线', '--group-label', '经营MVP').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, `[Coord] ${epic} 经营MVP`);
  h.threads[threadId] = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt, ...extra });
  const where = readOnly ? ['--read-only'] : ['--repo', repo, '--base', 'main'];
  h.run('register', '--plan-id', plan.plan_id, '--id', id, '--task-id', 't1', '--child', threadId, '--issue', issue, '--epic', epic, '--stage', 'mmf', '--seq', seq, ...where);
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
  evidence(h, { issue: 'DD-778' }).submit();
  const pendingMmf = h.run('poll').output;
  assert.equal(pendingMmf.watching, 1);
  assert.equal(pendingMmf.needs_attention[0].stage, 'awaiting_merge');
  assert.equal(h.run('poll').output.status, 'quiet');
  assert.equal(h.runAs('mmf-2', 'plan', '--stage', 'merge', '--issue', 'DD-778',
    '--epic', 'DD-725', '--label', '合入验证').output.launch, 'subagent');
  assert.deepEqual(h.calls.sync.filter(([, target]) => target !== 'started'), [['DD-778', 'review']]);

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

test('独立 Fix 仍先回收工作树，失败时 escalated 且 issue 不前进', () => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'DD-780',
    '--label', '终态修复', '--group-label', '终态修复').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-780 终态修复');
  h.threads.fix = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt, ...plan.launch_args.modelSelection,
    providerInstanceId: 'codex' });
  h.run('register', '--plan-id', plan.plan_id, '--id', 'fix', '--task-id', 't1',
    '--child', 'fix', '--issue', 'DD-780', '--stage', 'fix', '--repo', '/repo', '--base', 'main');
  const done = () => h.run('set-stage', '--id', 'fix', '--stage', 'done');
  const retire = h.deps.retireTree;
  h.deps.retireTree = () => { throw new Error('工作树有未清理文件'); };
  assert.throws(done, /未清理/);
  assert.equal(h.run('list').output.lanes[0].status, 'escalated');
  assert.deepEqual(h.calls.sync, [['DD-780', 'started']]);
  h.deps.retireTree = retire;
  done();
  assert.deepEqual(h.calls.retire, ['/wt/a']);
  assert.deepEqual(h.calls.sync.at(-1), ['DD-780', 'done']);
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
  const review = child('review', 'DD-785', true);
  assert.throws(() => close('awaiting_merge'), /DD-785/);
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
  const record = h.run('list').output.lanes.find(l => l.id === review);
  write(record.result_file, { lane: review, axis: 'standards', outcome: 'pass', head: 'old', openFindings: 0 });
  h.runAs('mmf-2', 'set-stage', '--id', review, '--stage', 'done');
  const e = evidence(h, { issue: 'DD-778', tickets: ['DD-785', 'DD-786'] });
  const full = read(e.plan);
  const partial = read(e.plan);
  partial.input.dispatch.briefs.pop();
  write(e.plan, partial);
  blocked(e.submit, 'dispatch', 'mmf', /DD-786/);
  assert.ok(h.calls.sync.every(([issue, target]) => issue !== 'DD-778' || target === 'started'));
  write(e.plan, full);
  e.submit();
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

function startMmf() {
  const h = harness();
  const mmf = planAndRegisterMmf(h, { issue: 'DD-850' });
  deliverUnsplit(h, mmf, 'DD-850');
  h.lane = () => h.run('list').output.lanes.find(l => l.id === 'm2');
  h.stage = (stage, ...args) => h.run('set-stage', '--id', 'm2', '--stage', stage, ...args);
  h.leaf = (stage, id = stage, axis) => {
    const args = ['--stage', stage, '--issue', 'DD-850', '--epic', 'DD-725'];
    const route = axis ? ['--review-scope', 'whole-change', '--axis', axis] : ['--task', 'backend'];
    const plan = h.runAs('mmf-2', 'plan', ...args, ...route, '--label', '独立检查').output;
    h.threads[id] = subThread('mmf-2', mmf.group.id, plan.title, plan.launch_args.target);
    h.runAs('mmf-2', 'register', ...args, '--read-only', '--id', id, '--task-id', id, '--child', id, '--plan-id', plan.plan_id);
    return () => h.runAs('mmf-2', 'set-stage', '--id', id, '--stage', 'done');
  };
  return h;
}

test('S1 Test、Review、Repair 收尾与 sync-issue 不能代关直接 Spec，Epic 可关闭', () => {
  const h = startMmf();
  const close = [h.leaf('test'), h.leaf('review', 'review', 'spec'), h.leaf('repair')];
  for (const finish of close) assert.equal(finish().output.status, 'done');
  assert.deepEqual(h.writes(), []);
  for (const target of ['review', 'done']) {
    assert.throws(() => h.run('sync-issue', '--issue', 'https://linear.app/erplus/issue/DD-850', '--target', target), /set-stage/);
  }
  h.run('sync-issue', '--issue', 'DD-725', '--target', 'done');
  assert.deepEqual(h.writes(), [['DD-725', 'done']]);
});

test('S3 Dev 收齐但缺本次裁决，禁止送审', () => {
  const h = startMmf();
  h.deps.verdict = () => null;
  assert.throws(() => h.stage('awaiting_merge'), /verdict/);
  assert.deepEqual(h.writes(), []);
  assert.equal(h.lane().stage, 'mmf');
});

test('S8 已关闭 MMF 重放 done 不再写 issue 或回收工作树', () => {
  const h = startMmf();
  const ledger = JSON.parse(fs.readFileSync(h.ledger));
  Object.assign(ledger.lanes.m2, { stage: 'done', status: 'done', delivery: { closedAt: new Date().toISOString() } });
  fs.writeFileSync(h.ledger, JSON.stringify(ledger));
  h.stage('done');
  assert.deepEqual(h.writes(), []);
  assert.deepEqual(h.calls.retire, []);
});

function blocked(run, gate, owner, match) {
  let block;
  assert.throws(run, error => {
    block = error.blocks?.find(b => b.gate === gate && (!owner || b.owner === owner) && (!match || match.test(b.missing)));
    return !!block?.missing && !!block.owner && !!block.recover;
  });
  return block;
}

test('S3 缺口、错提交、场景或清单不等、无独立审查及未收尾叶子均阻断送审', () => {
  const gaps = [{ kind: 'claim-mismatch', scenario: 'S1', rerun: ['node', 'check.cjs'] }];
  const review = (axis, patch) => ({ files }) => write(files[axis], { ...read(files[axis]), ...patch });
  const cases = [
    ['verdict', 'implement', ({ verdict }) => Object.assign(verdict, { verdict: 'return', gaps })],
    ['verdict', 'implement', ({ verdict }) => { verdict.gaps = gaps; }],
    ['verdict', 'implement', ({ verdict }) => { verdict.head = 'old'; }],
    ['scenarios', 'implement', ({ verdict }) => verdict.scenarios.pop()],
    ['scenarios', 'implement', ({ verdict }) => { verdict.scenarios[2].id = 'S99'; }],
    ['verdict', 'implement', ({ plan }) => {
      const payload = read(plan);
      payload.input.mmf = 'DD-999';
      write(plan, payload);
    }],
    ['dispatch', 'mmf', ({ plan }) => write(plan, { input: { dispatch: { mode: 'split', briefs: [] } } })],
    ['review', 'review', ({ files }) => fs.unlinkSync(files.spec)],
    ['review', 'review', review('standards', { head: 'old' })],
    ['review', 'review', review('spec', { openFindings: 1 })],
    ['review', 'review', review('standards', { outcome: 'skipped', reason: ' ' })],
    ['review', 'review', review('spec', { outcome: 'skipped', reason: '有回执' })],
    ['review', 'review', review('spec', { lane: 'another-mmf' })],
    ['open-leaf', 'repair', ({ h }) => h.leaf('repair')],
    ['open-leaf', 'review', ({ h }) => h.leaf('review', 'extra', 'spec')],
    ['open-leaf', 'mmf', ({ h }) => h.leaf('test')],
    ['branch-name', 'mmf', ({ h }) => { h.deps.gitHead = () => ({ head: HEAD, branch: 'feat/dd-725-x' }); }],
  ];
  for (const [gate, owner, change] of cases) {
    const h = startMmf();
    const e = evidence(h);
    const verdict = h.deps.verdict();
    h.deps.verdict = () => verdict;
    change({ ...e, h, verdict });
    const result = blocked(e.submit, gate, owner);
    if (verdict.gaps.length) assert.deepEqual(result.gaps, gaps);
    assert.deepEqual(h.writes(), []);
    assert.deepEqual(h.calls.retire, []);
    assert.equal(h.lane().stage, 'mmf');
    assert.equal(read(e.compare).head, undefined);
  }
});

test('PROBE-D2 结果文件缺失时按 Review 派发提示补同一 head，送审恢复', () => {
  const h = startMmf();
  const e = evidence(h);
  fs.unlinkSync(e.files.spec);
  const missing = blocked(e.submit, 'review', 'review', /review-spec/);
  assert.ok(missing.recover.includes(e.files.spec), missing.recover);
  assert.deepEqual(h.writes(), []);
  const prompt = e.prompts.spec.replaceAll('<lane_id>', 'review-spec').replaceAll('<head>', HEAD);
  assert.ok(prompt.includes(e.files.spec));
  const record = JSON.parse(prompt.split('\n').find(line => line.startsWith('{')));
  write(e.files.spec, record);
  assert.equal(e.submit().stage, 'awaiting_merge');
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('PROBE-D2 旧 Review 只有外部报告时可登记新的 Review JSON', () => {
  const h = startMmf();
  h.leaf('review', 'legacy-spec', 'spec')();
  const e = evidence(h);
  const ledger = read(h.ledger);
  delete ledger.lanes['legacy-spec'].result_file;
  write(h.ledger, ledger);
  const record = read(e.files.spec);
  fs.unlinkSync(e.files.spec);
  assert.match(blocked(e.submit, 'review', 'review', /legacy-spec/).recover, /登记.*Review lane/);
  write(e.files.spec, record);
  assert.equal(e.submit().stage, 'awaiting_merge');
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('PROBE-D1 先生成对比、带参数送审、人工确认后登记 merge_confirmed 再关闭', () => {
  const h = startMmf();
  const e = evidence(h);
  assert.equal(read(e.compare).head, undefined);
  assert.equal(e.submit().stage, 'awaiting_merge');
  assert.equal(read(e.compare).head, HEAD);
  h.run('escalate', '--id', 'm2', '--kind', 'merge_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', '对比页已探活');
  blocked(e.confirm, 'merge-confirmed');
  e.approve();
  h.run('resolve', '--id', 'm2');
  assert.equal(e.confirm().stage, 'merge_confirmed');
  assert.equal(e.close().stage, 'done');
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S3 q5 逐类核对当前 head 回执和独立 Review 的免查资格', () => {
  const noRisk = 'code-review: no-risk | README.md | 仅修文字';
  const covered = 'code-review: covered(persistent-state,external-contract) | check.cjs | S1 通过';
  const independent = 'code-review: covered(external-contract,persistent-state) | tests/close.test.js | 核对落地与状态迁移';
  const cases = [
    ['n/a', covered, 'pass', undefined, false],
    ['pass', '审查通过', 'skipped', covered, false],
    ['n/a', '没时间审', 'skipped', independent, false],
    ['n/a', covered, 'skipped', '没时间审', false],
    ['n/a', covered, 'skipped', 'code-review: covered(ocr-native) | check.cjs | 通过', false],
    ['n/a', covered, 'skipped', '涉及权限且缺机械检查', false],
    ['n/a', covered, 'skipped', 'code-review: covered(persistent-state) | check.cjs | 通过', false],
    ['n/a', noRisk, 'skipped', noRisk, true],
    ['n/a', covered, 'skipped', independent, true],
  ];
  for (const [status, detail, outcome, reason, allowed] of cases) {
    const h = startMmf();
    const e = evidence(h);
    const payload = read(e.plan);
    payload.record = { gates: [{ name: 'Standards', base: HEAD, status, detail }] };
    write(e.plan, payload);
    const verdict = h.deps.verdict();
    verdict.checks.find(g => g.name === 'Standards').status = status;
    h.deps.verdict = () => verdict;
    write(e.files.standards, { ...read(e.files.standards), outcome, reason });
    if (allowed) assert.equal(e.submit().stage, 'awaiting_merge');
    else blocked(e.submit, 'review', 'review', /standards/);
    assert.deepEqual(h.writes(), allowed ? [['DD-850', 'review']] : []);
  }
});

test('S3 真实 changes 返回空列表时禁止送审', t => {
  const { h, submit, issues, publish, spec } = stopTurn(t);
  issues['DD-850'] = { description: publish(3, spec, []) };
  blocked(submit, 'review', 'review', /changes=\[\]/);
  assert.deepEqual(h.writes(), []);
  assert.equal(h.run('list').output.lanes.find(l => l.id === 'm2').stage, 'mmf');
});

test('S3 当前 head 的 Review lane 不能复用 Dev 线程', () => {
  const h = startMmf();
  const e = evidence(h, { reviewThreads: { spec: 'dev-dd-850' } });
  blocked(e.submit, 'review', 'review', /review-spec/);
  assert.deepEqual(h.writes(), []);
  assert.equal(h.lane().stage, 'mmf');
});

test('S5 已送审后新增 Repair 或 Review 退回，同 head 也撤销送审', () => {
  for (const gate of ['open-leaf', 'review']) {
    const h = startMmf();
    const e = evidence(h);
    e.submit();
    if (gate === 'open-leaf') h.leaf('repair');
    else write(e.files.spec, { ...read(e.files.spec), outcome: 'block' });
    blocked(e.submit, gate);
    assert.equal(h.lane().stage, 'mmf');
    assert.equal(h.lane().delivery, undefined);
    assert.deepEqual(h.writes(), [['DD-850', 'review']]);
  }
});

test('S6 送审后和确认后变更 head、planDigest、specLock 或 reviews 均回开发中', () => {
  for (const confirmed of [false, true]) {
    for (const [field, gate] of [['head', 'verdict'], ['planDigest', 'verdict'], ['specLock', 'spec-lock'], ['reviews', 'review']]) {
      const h = startMmf();
      const e = evidence(h);
      e.submit();
      if (confirmed) { e.approve(); e.confirm(); }
      const verdict = h.deps.verdict();
      const spec = h.deps.specChain('DD-850');
      if (field === 'head') h.deps.gitHead = () => ({ head: 'b'.repeat(40), branch: 'feat/scope' });
      if (field === 'planDigest') h.deps.verdict = () => ({ ...verdict, planDigest: 'e'.repeat(64) });
      if (field === 'specLock') h.deps.specChain = () => ({ ...spec, version: 3 });
      if (field === 'reviews') write(e.files.spec, { ...read(e.files.spec), reason: '当前提交上的更新审查记录' });
      blocked(confirmed ? e.submit : e.confirm, gate, null, new RegExp(field));
      assert.equal(h.lane().stage, 'mmf');
      assert.equal(h.lane().delivery, undefined);
      blocked(e.close, 'verdict');
      assert.deepEqual(h.writes(), [['DD-850', 'review']]);
    }
  }
});

test('S6 瞬时读取失败保留送审与确认，同键重放只写一次 review', () => {
  for (const confirmed of [false, true]) {
    const h = startMmf();
    const e = evidence(h);
    e.submit();
    if (confirmed) { e.approve(); e.confirm(); }
    const old = readText(h.ledger);
    for (const source of ['gitHead', 'parentOf', 'specChain']) {
      const good = h.deps[source];
      h.deps[source] = () => { throw new Error('GraphQL ETIMEDOUT'); };
      const result = blocked(confirmed ? e.confirm : e.submit, 'spec-lock', 'spec', /ETIMEDOUT/);
      assert.doesNotMatch(result.missing, /已变化/);
      assert.equal(readText(h.ledger), old);
      h.deps[source] = good;
      assert.equal(e.submit().noop, true);
    }
    if (!confirmed) { e.approve(); e.confirm(); }
    assert.equal(e.close().stage, 'done');
    assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
  }
});

test('S9 review 已写且 pending 未清时，真实 Spec 链读取子票失败保留 checkpoint', t => {
  const { h, submit } = stopTurn(t);
  const sync = h.deps.syncIssue;
  h.deps.syncIssue = (issue, target) => {
    sync(issue, target);
    throw new Error('写 review 后中断');
  };
  assert.throws(submit, /中断/);
  h.deps.syncIssue = sync;
  const old = readText(h.ledger);
  const childIssues = h.deps.childIssues;
  h.deps.childIssues = () => { throw new Error('GraphQL 子票 ECONNRESET'); };
  blocked(submit, 'tickets', 'spec', /ECONNRESET/);
  assert.equal(readText(h.ledger), old);
  h.deps.childIssues = childIssues;
  assert.equal(submit().stage, 'awaiting_merge');
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('S7 确认须晚于送审且对比页原字节与页内三项均绑定', () => {
  const h = startMmf();
  const e = evidence(h);
  const { delivery } = e.submit();
  const bytes = fs.readFileSync(e.compare);
  const page = read(e.compare);
  assert.equal(page.head, HEAD);
  assert.equal(page.planDigest, delivery.key.planDigest);
  assert.equal(page.specLock, delivery.key.specLock);
  blocked(e.confirm, 'merge-confirmed');
  e.approve(Date.parse(delivery.reviewedAt) - 1000);
  blocked(e.confirm, 'merge-confirmed');
  e.approve();
  fs.appendFileSync(e.compare, ' ');
  blocked(e.submit, 'merge-confirmed', 'mmf', /对比页已替换/);
  blocked(e.confirm, 'merge-confirmed');
  write(e.compare, { ...page, planDigest: 'tampered' });
  blocked(e.confirm, 'merge-confirmed');
  assert.deepEqual(h.lane().delivery, delivery);
  fs.writeFileSync(e.compare, bytes);
  const confirmed = e.confirm();
  assert.equal(confirmed.stage, 'merge_confirmed');
  assert.equal(confirmed.delivery.approval.sha256, sha(fs.readFileSync(e.approval)));
  assert.equal(confirmed.delivery.approval.at, fs.statSync(e.approval).mtime.toISOString());
  fs.appendFileSync(e.compare, ' ');
  blocked(e.confirm, 'merge-confirmed');
  blocked(e.close, 'verdict');
  assert.equal(h.lane().stage, 'mmf');
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('S8 只在目标包含送审提交后关闭，重放零写入', () => {
  const h = startMmf();
  const e = evidence(h);
  e.submit();
  blocked(e.close, 'merge-confirmed');
  e.approve();
  e.confirm();
  fs.unlinkSync(e.approval);
  h.deps.verdict = h.deps.specChain = () => assert.fail('关闭不复审');
  h.deps.landed = () => false;
  blocked(e.close, 'landed');
  assert.deepEqual(h.calls.retire, []);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
  h.deps.landed = (tree, head) => head === HEAD && tree.target === 'refs/heads/main';
  assert.ok(e.close().delivery.closedAt);
  assert.equal(e.close().noop, true);
  assert.deepEqual(h.calls.retire, ['/wt/a']);
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S8 MMF 关闭保留项分别控制 issue 与树，delivery 读回理由且重放零写入', () => {
  const reason = '保留验收现场';
  for (const [flags, trees, issueWrites] of [
    [['--keep-issue-open'], ['/wt/a'], []],
    [['--keep-tree'], [], [['DD-850', 'done']]],
    [['--keep-issue-open', '--keep-tree'], [], []],
  ]) {
    const h = startMmf();
    const e = evidence(h);
    e.submit(); e.approve(); e.confirm();
    const keep = { issue: flags.includes('--keep-issue-open') ? reason : null, tree: flags.includes('--keep-tree') ? reason : null };
    blocked(() => h.stage('done', ...flags), 'landed', 'mmf', /reason/);
    blocked(() => h.stage('done', flags[0], 'false', '--reason', reason), 'landed', 'mmf', /不接受值/);
    const done = h.stage('done', ...flags, '--reason', reason).output;
    assert.equal(done.stage, 'done');
    assert.ok(done.delivery.closedAt);
    assert.deepEqual(h.lane().delivery.kept, keep);
    assert.deepEqual(done.kept, keep);
    assert.equal(e.close().noop, true);
    assert.deepEqual(h.calls.retire, trees);
    assert.deepEqual(h.writes(), [['DD-850', 'review'], ...issueWrites]);
  }
});

test('S8 done 一次列出缺合入确认与缺落地证据', () => {
  const h = startMmf();
  const e = evidence(h);
  e.submit();
  h.deps.landed = () => false;
  assert.throws(e.close, error => {
    assert.deepEqual(error.blocks.map(b => b.gate), ['merge-confirmed', 'landed']);
    return true;
  });
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
  assert.deepEqual(h.calls.retire, []);
});

test('S9 工作树提交或分支归属变化时拒绝写 done，恢复后可重放', t => {
  const { h, submit, approve, confirm, close, git, repo, head } = stopTurn(t);
  submit(); approve(); confirm();
  git('branch', 'main', head);
  h.deps.landed = defaultDeps().landed;
  fs.writeFileSync(path.join(repo, 'after-review'), 'new commit');
  git('add', 'after-review');
  git('commit', '-qm', 'change after confirmation');
  const before = readText(h.ledger);
  blocked(close, 'landed', 'mmf', /任务分支已变化/);
  assert.equal(readText(h.ledger), before);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
  assert.deepEqual(h.calls.retire, []);
  git('reset', '--hard', head);
  git('branch', '-m', 'feat/renamed');
  blocked(close, 'landed', 'mmf', /工作树或分支归属已变化/);
  assert.equal(readText(h.ledger), before);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
  git('branch', '-m', 'feat/delivery');
  assert.equal(close().stage, 'done');
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S9 写 done 后中断，重放保留原 keep-tree 决定', () => {
  const h = startMmf();
  const e = evidence(h);
  e.submit(); e.approve(); e.confirm();
  const sync = h.deps.syncIssue;
  h.deps.syncIssue = (issue, target) => {
    sync(issue, target);
    throw new Error('写出后中断');
  };
  assert.throws(() => h.stage('done', '--keep-tree', '--reason', '留树'), /写出后中断/);
  h.deps.syncIssue = sync;
  assert.deepEqual(e.close().delivery.kept, { tree: '留树', issue: null });
  assert.deepEqual(h.calls.retire, []);
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S9 送审与关闭中断后先回读，已写 issue 与已回收树不重复处理', () => {
  const h = startMmf();
  const e = evidence(h);
  const sync = h.deps.syncIssue;
  h.deps.syncIssue = (id, target) => {
    assert.equal(h.lane().delivery.pending.target, 'awaiting_merge');
    sync(id, target);
    throw new Error('写 review 后中断');
  };
  assert.throws(e.submit, /中断/);
  h.deps.syncIssue = sync;
  e.submit();
  e.approve();
  e.confirm();
  h.deps.retireTree = tree => {
    assert.equal(h.lane().delivery.pending.target, 'done');
    assert.deepEqual(h.writes().at(-1), ['DD-850', 'done']);
    h.calls.retire.push(tree.path);
    throw new Error('工作树消失后中断');
  };
  assert.throws(e.close, /中断/);
  assert.equal(h.lane().stage, 'merge_confirmed');
  e.close();
  assert.ok(h.lane().delivery.closedAt);
  assert.equal(h.lane().delivery.pending, undefined);
  assert.deepEqual(h.calls.retire, ['/wt/a']);
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S9 送审中断后计划变化不得补记旧 pending', () => {
  const h = startMmf();
  const e = evidence(h);
  const sync = h.deps.syncIssue;
  h.deps.syncIssue = () => { throw new Error('未写出'); };
  assert.throws(e.submit, /未写出/);
  const previous = h.lane().delivery.pending.key;
  const verdict = h.deps.verdict();
  h.deps.verdict = () => ({ ...verdict, planDigest: 'e'.repeat(64) });
  h.deps.syncIssue = sync;
  const { delivery } = e.submit();
  assert.notEqual(delivery.key.planDigest, previous.planDigest);
  assert.equal(delivery.key.planDigest, read(e.compare).planDigest);
  assert.equal(delivery.pending, undefined);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('S9 写 done 后未回收即中断，恢复时只回收仍存在的树', () => {
  const h = startMmf();
  const e = evidence(h);
  const ledger = read(h.ledger);
  const tree = path.join(path.dirname(h.ledger), 'still-present');
  fs.mkdirSync(tree);
  Object.assign(ledger.lanes.m2.tree, { path: tree, retired: true, tip: 'old' });
  write(h.ledger, ledger);
  e.submit();
  e.approve();
  e.confirm();
  const sync = h.deps.syncIssue;
  h.deps.syncIssue = (issue, state) => {
    sync(issue, state);
    throw new Error('已写 done');
  };
  assert.throws(e.close, /已写 done/);
  assert.equal(h.lane().delivery.pending.target, 'done');
  assert.deepEqual(h.calls.retire, []);
  const result = e.close();
  assert.ok(result.delivery.closedAt);
  assert.equal(result.delivery.pending, undefined);
  assert.deepEqual(h.calls.retire, [tree]);
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('S10 旧 Dev 回收与同步标记、缺交付记录的待合入均不能关闭', () => {
  const h = startMmf();
  const ledger = read(h.ledger);
  const dev = ledger.lanes['dev-dd-850'];
  Object.assign(dev.tree, { retired: true, tip: HEAD });
  dev.issue_sync = 'done';
  write(h.ledger, ledger);
  h.leaf('repair')();
  h.deps.verdict = () => null;
  blocked(evidence(h).submit, 'verdict');
  blocked(() => h.stage('done'), 'verdict');
  const old = read(h.ledger);
  Object.assign(old.lanes.m2, { status: 'awaiting_merge', stage: 'awaiting_merge' });
  write(h.ledger, old);
  assert.match(blocked(() => h.stage('done'), 'verdict').recover, /awaiting_merge/);
  assert.deepEqual(h.writes(), []);
  assert.deepEqual(h.calls.retire, []);
});

test('S10 旧 done lane 没有 delivery 也不能重新送审', () => {
  const h = startMmf();
  const e = evidence(h);
  const ledger = read(h.ledger);
  Object.assign(ledger.lanes.m2, { stage: 'done', status: 'done' });
  write(h.ledger, ledger);
  blocked(e.submit, 'dispatch', 'mmf', /已关闭/);
  assert.equal(h.lane().stage, 'done');
  assert.equal(h.lane().delivery, undefined);
  assert.deepEqual(h.writes(), []);
});

test('S5 MMF 送审后拒绝重新登记波次，保留当前交付', () => {
  const h = startMmf();
  const e = evidence(h);
  const { delivery } = e.submit();
  blocked(() => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', '[["DD-850"]]'),
    'dispatch', 'mmf', /送审后不能重新派发/);
  assert.deepEqual(h.lane().delivery, delivery);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

const sample = path.resolve(__dirname, '../../to-tickets/references/stop-turn');
const readText = file => fs.readFileSync(file, 'utf8');

function project(t, issue = 'DD-850', epic = 'DD-841') {
  const h = harness();
  const base = path.dirname(h.ledger);
  const repo = path.join(base, 'my-skills');
  const cache = path.join(base, 'dverity', 'spec-preview', 'my-skills', issue);
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(repo);
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feat/delivery');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  const commit = () => { git('add', '.'); git('commit', '-qm', '冻结场景'); return git('rev-parse', 'HEAD'); };
  const real = defaultDeps();
  const issues = {};
  Object.assign(h.deps, {
    specChain: real.specChain, waiver: real.waiver, verdict: real.verdict, gitHead: real.gitHead,
    parentOf: () => epic, readIssue: id => issues[id],
  });
  const mmf = planAndRegisterMmf(h, { issue, repo, extra: { worktreePath: repo } });
  const publish = (version, spec, flows = [{ id: 'stop', change: 'added' }]) => {
    const plan = JSON.stringify({ version, flows });
    for (const suffix of ['', '-v' + version]) {
      fs.writeFileSync(path.join(cache, 'plan' + suffix + '.json'), plan);
      fs.writeFileSync(path.join(cache, 'spec-draft' + suffix + '.md'), spec);
    }
    const lock = `Preview: v${version} sha256:${sha(plan)} spec-sha256:${sha(spec)}`;
    return spec.replace('## Dependencies', '## Dependencies\n' + lock);
  };
  return { h, repo, cache, issues, publish, commit, git, mmf };
}

test('S2 旧锁单跑 check-tickets 通过，开工仍拒旧锁、漏票、无依据免拆和父键分支', t => {
  const { h, repo, cache, issues, publish, commit, git } = project(t);
  const spec = readText(path.join(sample, 'spec.md'));
  const old = publish(1, spec);
  const current = publish(2, spec + '\n新版本\n');
  const ticket = readText(path.join(sample, 'ticket.md')).replace('Kind: behavior', 'Kind: behavior\n- Preview: stop');
  const draft = path.join(repo, 'tickets.md');
  const original = path.join(repo, 'old.md');
  fs.writeFileSync(draft, ticket);
  fs.writeFileSync(original, old);
  commit();
  const alone = spawnSync(process.execPath, [require.resolve('../../to-tickets/scripts/check-tickets.js'),
    '--require-scenarios', '--preview', path.join(cache, 'plan-v1.json'), '--confirmed', path.join(cache, 'spec-draft-v1.md'),
    original, draft], { encoding: 'utf8' });
  assert.equal(alone.status, 0, alone.stdout);
  assert.match(alone.stdout, /\nok\n$/);
  issues['DD-850'] = { description: old };
  issues['DD-851'] = { title: '停止回合', description: ticket };
  issues['DD-852'] = { title: '接口', description: 'Kind: contract\nBlocked by: None\n### What to build\nScenarios: N/A（只冻结接口）' };
  const children = () => ['DD-851', 'DD-852'];
  h.deps.childIssues = children;
  const dispatch = (waves = [['DD-851', 'DD-852']]) => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', JSON.stringify(waves));
  const beforeSignoff = readText(h.ledger);
  blocked(() => dispatch(), 'dispatch', 'mmf', /spec_signoff/);
  assert.equal(readText(h.ledger), beforeSignoff);
  approveSpecSignoff(h);
  const before = readText(h.ledger);
  blocked(() => dispatch(), 'spec-lock', 'spec', /PreviewLockMismatch/);
  issues['DD-850'].description = current;
  blocked(() => dispatch([['DD-851']]), 'tickets');
  blocked(() => dispatch([['DD-851', 'DD-851', 'DD-852']]), 'tickets');
  h.deps.childIssues = () => [];
  blocked(() => dispatch([['DD-850']]), 'tickets');
  h.deps.childIssues = children;
  git('branch', '-m', 'feat/dd-841-x');
  assert.match(blocked(() => dispatch(), 'branch-name').recover, /git branch -m/);
  assert.equal(readText(h.ledger), before);
  assert.deepEqual(h.calls.sync, [['DD-850', 'started']]);
  git('branch', '-m', 'feat/dd-850');
  assert.deepEqual(dispatch().output.missing_dev, ['DD-851', 'DD-852']);
});

test('S2 免拆只消费当前版本明确选择，旧确认和无关签版均拒绝', t => {
  const { h, repo, cache, issues, publish, commit } = project(t);
  const spec = readText(path.join(sample, 'spec.md'));
  issues['DD-850'] = { description: publish(2, spec) };
  fs.writeFileSync(path.join(repo, 'fixture.txt'), 'waiver');
  commit();
  approveSpecSignoff(h);
  const dispatch = () => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', '[["DD-850"]]');
  const inbox = path.join(cache, '.live-inbox');
  fs.mkdirSync(inbox);
  fs.writeFileSync(path.join(inbox, 'approved-v1.md'), '# 方案已确认 (v1)\n\n## 待确认问题决策\n- 是否拆票 → 整份 Spec 不拆票\n');
  blocked(dispatch, 'tickets', 'spec');
  const current = path.join(inbox, 'approved-v2.md');
  fs.writeFileSync(current, '# 方案已确认 (v2)\n\n## 待确认问题决策\n- 合入前是否检查 → 确认检查\n');
  blocked(dispatch, 'tickets', 'spec', /缺免拆票确认依据/);
  assert.deepEqual(h.calls.sync, [['DD-850', 'started']]);
  fs.writeFileSync(current, '# 方案已确认 (v2)\n\n## 待确认问题决策\n- 是否拆票 → 整份 Spec 不拆票\n');
  assert.deepEqual(dispatch().output.missing_dev, ['DD-850']);
});

test('S2 分支键匹配完整 issue 键，远端别名不代替当前本地分支', t => {
  const { h, repo, issues, publish, commit, git } = project(t, 'DD-850', 'DD-84');
  const spec = readText(path.join(sample, 'spec.md')).replace('Repo: stop-turn-example', '免拆票依据: 整票停止回合验收');
  issues['DD-850'] = { description: publish(2, spec) };
  fs.writeFileSync(path.join(repo, 'fixture.txt'), 'branch');
  const head = commit();
  approveSpecSignoff(h);
  const dispatch = () => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', '[["DD-850"]]');
  git('branch', '-m', 'feat/part-Dd-84-work');
  git('update-ref', 'refs/remotes/origin/feat/dd-850', head);
  blocked(dispatch, 'branch-name', 'mmf', /feat\/part-Dd-84-work/);
  git('branch', '-m', 'feat/dd-841-work');
  assert.deepEqual(dispatch().output.missing_dev, ['DD-850']);
  assert.deepEqual(h.writes(), []);
});

function approvedInput(issue, git, spec, check, sources, dispatch = { mode: 'waived', decision: '已确认整份 Spec 不拆票' }) {
  const base = git('rev-parse', 'HEAD');
  const scenarios = spec.split('\n').filter(line => /^\| S\d+ \|/.test(line)).map(line => {
    const [id, covers, given, when, then, source, seam] = line.split('|').slice(1, -1).map(cell => cell.trim());
    return { id, covers: covers.split(', '), given, when, then, source, seam };
  });
  const frozen = { at: base, sources: Object.fromEntries(sources.map(file => [file, git('rev-parse', 'HEAD:' + file)])) };
  const input = { mmf: issue, base, scenarios, frozen, dispatch, evidence: [],
    scenarioChecks: scenarios.map(({ id, seam, then, covers }) => ({
      id, seam, expected: then, covers, check: check(id), effect: 'local', sources, timeoutMs: 30000,
    })) };
  const gates = ['E2E', 'ablation', 'full', 'Standards', 'Spec'].map(name => ({
    name, status: 'pass', base, detail: '隔离联验回执 ' + name,
  }));
  return { input, record: { gates } };
}

function stopTurn(t, epic) {
  const issue = 'DD-850';
  const { h, repo, cache, issues, publish, commit, git, mmf } = project(t, issue, epic);
  const spec = readText(path.join(sample, 'spec.md')).replace('Repo: stop-turn-example', '免拆票依据: 整票停止回合验收');
  issues[issue] = { description: publish(2, spec) };
  if (epic === null) git('branch', '-m', 'feat/dd-850');
  fs.cpSync(path.join(sample, 'example'), repo, { recursive: true });
  fs.writeFileSync(path.join(repo, 'results.js'), 'module.exports = turn => [...turn.results];\n');
  fs.writeFileSync(path.join(repo, 'status.js'), "module.exports = () => 'stopped';\n");
  const head = commit();
  deliverUnsplit(h, mmf, 'DD-850');
  const e = evidence(h, { head });
  const plan = approvedInput('DD-850', git, spec, () => ['node', 'check.cjs', 'all'], ['check.cjs']);
  plan.record.gates[3] = { name: 'Standards', base: head, status: 'n/a', detail: 'code-review: covered(persistent-state,external-contract) | check.cjs | 停止回合 S1 实跑通过' };
  write(e.files.standards, { ...read(e.files.standards), outcome: 'skipped',
    reason: 'code-review: covered(external-contract,persistent-state) | check.cjs | 核对停止状态与结果保留' });
  write(e.plan, plan);
  return { ...e, h, head, issues, cache, git, repo, publish, spec };
}

test('独立 MMF（--epic 与 --issue 相同）用无父读回开工送审，父项异常时拒绝', t => {
  const { h, head, submit } = stopTurn(t, null);
  const dispatch = () => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', '[["DD-850"]]');
  const ledger = readText(h.ledger);
  for (const [readParent, gate, missing] of [
    [() => 'DD-841', 'dispatch', /父 Epic 与登记分组不符/],
    [() => 'https://linear.app/erplus/issue/DD-850', 'dispatch', /父 Epic 与登记分组不符/],
    [() => { throw new Error('父项读取超时'); }, 'spec-lock', /父项读取超时/],
    [() => undefined, 'spec-lock', /未读到.*原生父项/],
  ]) {
    h.deps.parentOf = readParent;
    blocked(dispatch, gate, undefined, missing);
    blocked(submit, gate, undefined, missing);
    assert.equal(readText(h.ledger), ledger);
    assert.deepEqual(h.writes(), []);
  }
  h.deps.parentOf = () => null;
  const delivery = submit();
  assert.equal(delivery.stage, 'awaiting_merge');
  assert.equal(delivery.delivery.key.head, head);
  assert.deepEqual(h.writes(), [['DD-850', 'review']]);
});

test('Epic 锚点派发仍须读回本组直接 Spec 与正确父项', () => {
  const h = harness();
  planAndRegisterMmf(h, { issue: 'DD-725' });
  approveSpecSignoff(h);
  h.deps.childIssues = issue => issue === 'DD-725' ? ['DD-850'] : [];
  const dispatch = issue => h.runAs('mmf-2', 'dispatch', '--spec', issue, '--waves', JSON.stringify([[issue]]));
  const before = readText(h.ledger);
  blocked(() => dispatch('DD-851'), 'dispatch', 'mmf', /不属于 MMF/);
  h.deps.parentOf = () => null;
  blocked(() => dispatch('DD-850'), 'dispatch', 'mmf', /父 Epic 与登记分组不符/);
  assert.equal(readText(h.ledger), before);
  h.deps.parentOf = () => 'DD-725';
  assert.deepEqual(dispatch('DD-850').output.missing_dev, ['DD-850']);
});

test('S4 停止回合实跑 implement 两次，同键只送审一次，登记对比页摘要', t => {
  const { h, submit, compare, head, git, confirm, approve, close } = stopTurn(t);
  const run = h.deps.verdict;
  const observations = [];
  h.deps.verdict = (...args) => {
    const result = run(...args);
    observations.push(result.scenarios[0].observation);
    return result;
  };
  const first = submit();
  assert.equal(first.delivery.key.head, head);
  assert.equal(first.delivery.compare.sha256, sha(fs.readFileSync(compare)));
  assert.equal(submit().noop, true);
  assert.deepEqual(observations.map(o => [o.head, o.source, o.exit]), [[head, 'executed', 0], [head, 'executed', 0]]);
  assert.deepEqual(h.calls.sync.filter(([, target]) => target === 'review'), [['DD-850', 'review']]);
  approve();
  confirm();
  h.deps.landed = defaultDeps().landed;
  blocked(close, 'landed');
  git('branch', 'main', head);
  assert.equal(close().stage, 'done');
});

test('S11 真实 changes、check-tickets 和 implement 各自失败均阻断送审', t => {
  const { h, submit, cache, plan, issues } = stopTurn(t);
  const current = path.join(cache, 'spec-draft.md');
  const initial = readText(current);
  fs.appendFileSync(current, '漂移');
  blocked(submit, 'spec-lock', 'spec', /PreviewLockMismatch/);
  fs.writeFileSync(current, initial);
  h.deps.childIssues = () => ['DD-852'];
  issues['DD-852'] = { title: '漏掉验收项', description: 'Kind: behavior\nBlocked by: None' };
  blocked(submit, 'tickets', 'spec', /owner-missing/);
  h.deps.childIssues = () => [];
  const payload = read(plan);
  payload.record.observations = [{ id: 'S1', observed: '与实跑不符' }];
  write(plan, payload);
  const missing = blocked(submit, 'verdict');
  assert.equal(missing.gaps[0].kind, 'claim-mismatch');
  write(plan, { verdict: 'pass', head: HEAD, gaps: [] });
  blocked(submit, 'verdict');
  assert.ok(h.calls.sync.every(([, target]) => target === 'started'));
});

// M1 分别在 Git 导出副本中运行每个场景的公开入口测试。未选中任何用例也算失败。
function runScenario(smyw) {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const scenario = process.argv[2];
  const input = ['--test', '--test-reporter=tap', '--test-name-pattern=^' + scenario + ' ', 'skills/t3code-autopilot/tests/autopilot.test.js'];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dd851-scenario-'));
  const skills = path.join(home, '.agents', 'skills');
  const env = { PATH: process.env.PATH, HOME: home, TMPDIR: home, XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data'), XDG_STATE_HOME: path.join(home, 'state'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  let result;
  try {
    fs.mkdirSync(skills, { recursive: true });
    fs.symlinkSync(smyw, path.join(skills, 'smyw'), 'dir');
    result = require('node:child_process').spawnSync(process.execPath, input, { encoding: 'utf8', env });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  const seen = result.stdout;
  const ok = result.status === 0 && /^# pass [1-9]/m.test(seen);
  console.log(JSON.stringify({ scenario, cases: [{ input, seen, ok }] }));
  if (!ok) process.exitCode = 1;
}

function archivedMmf(t, source, version) {
  const issue = 'DD-851';
  const fixture = project(t, issue);
  const { cache, issues } = fixture;
  const draft = `spec-draft-v${version}.md`;
  const plan = `plan-v${version}.json`;
  const approved = `.live-inbox/approved-v${version}.md`;
  const body = readText(path.join(source, `readback-v${version}.md`));
  issues[issue] = { description: body };
  fs.mkdirSync(path.join(cache, '.live-inbox'));
  for (const name of ['plan.json', plan, 'spec-draft.md', draft, approved]) {
    fs.copyFileSync(path.join(source, name), path.join(cache, name));
  }
  return { ...fixture, issue, body, spec: readText(path.join(cache, draft)), plan: path.join(cache, plan),
    approved: path.join(cache, approved) };
}

// 显式提供归档与 GraphQL 原文，账本、Git 提交和所有写入均落在临时目录。
if (process.env.DD851_ARCHIVE) test('S11 DD-851 v3 缺免拆确认，开工和旧派发后的送审均拒绝', t => {
  const { h, issue, repo, commit } = archivedMmf(t, process.env.DD851_ARCHIVE, 3);
  fs.writeFileSync(path.join(repo, 'fixture.txt'), 'v3');
  const head = commit();
  approveSpecSignoff(h);
  const before = readText(h.ledger);
  const binding = { spec: issue, waves: [[issue]] };
  blocked(() => h.runAs('mmf-2', 'dispatch', '--spec', issue, '--waves', JSON.stringify(binding.waves)),
    'tickets', 'spec', /DD-851 缺免拆票确认依据/);
  assert.equal(readText(h.ledger), before);
  const ledger = read(h.ledger);
  ledger.lanes.m2.dispatch = binding;
  write(h.ledger, ledger);
  const { submit } = evidence(h, { issue, head });
  blocked(submit, 'tickets', 'spec', /DD-851 缺免拆票确认依据/);
  assert.deepEqual(h.writes(), []);
});

if (process.env.DD851_V4_ARCHIVE) test('S11 DD-851 v4 用真实免拆确认和 M1/M2 证据开工送审', t => {
  const { h, issue, repo, body, spec, plan, approved, commit, git, mmf } = archivedMmf(t, process.env.DD851_V4_ARCHIVE, 4);
  const frozen = read(process.env.DD851_V4_DISPATCH);
  const approval = readText(approved);
  const question = read(plan).questions.find(q => q.id === 'q6');
  const choice = question.options.find(option => approval.includes(`- **${question.q}** → ${option}\n`));
  const lock = `v4 sha256:${sha(fs.readFileSync(plan))} spec-sha256:${sha(spec)}`;
  assert.ok(choice, '确认归档须包含 v4 拆票问题的原始选择');
  assert.equal(frozen.mode, 'waived');
  assert.ok(frozen.decision.startsWith(`${issue} v4 q6 → ${choice} | `));
  for (const evidence of [`approved-v4.md sha256:${sha(approval)}`, `Preview: ${lock}`, `readback-v4.md sha256:${sha(body)}`]) {
    assert.ok(frozen.decision.includes(evidence), `冻结派发缺归档绑定 ${evidence}`);
  }

  for (const dir of ['t3code-autopilot', 'herdr-autopilot', 'spec-preview', 'to-spec', 'to-tickets', 'implement', 'delegate-ticket']) {
    fs.cpSync(path.resolve(__dirname, '../..', dir), path.join(repo, 'skills', dir), { recursive: true });
  }
  const planChanges = 'skills/smyw/scripts/plan-changes.cjs';
  fs.mkdirSync(path.dirname(path.join(repo, planChanges)), { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, '../../..', planChanges), path.join(repo, planChanges));
  const smyw = path.resolve(__dirname, '../../smyw');
  fs.writeFileSync(path.join(repo, 'run-scenario.cjs'), '(' + runScenario.toString() + ')(' + JSON.stringify(smyw) + ');');
  const head = commit();
  approveSpecSignoff(h);
  fs.renameSync(approved, approved + '.parked');
  blocked(() => h.runAs('mmf-2', 'dispatch', '--spec', issue, '--waves', JSON.stringify([[issue]])), 'tickets', 'spec');
  assert.equal(read(h.ledger).lanes.m2.dispatch, undefined);
  fs.renameSync(approved + '.parked', approved);
  const chains = [];
  const specChain = h.deps.specChain;
  h.deps.specChain = (...args) => {
    const chain = specChain(...args);
    chains.push(chain);
    return chain;
  };
  deliverUnsplit(h, mmf, issue);
  const e = evidence(h, { issue, head });
  write(e.compare, { stage: 'done', version: 4, title: 'M3 实现对比' });
  const payload = approvedInput(issue, git, spec, id => ['node', 'run-scenario.cjs', id],
    ['run-scenario.cjs', 'skills/t3code-autopilot/tests/autopilot.test.js'], frozen);
  write(e.plan, payload);
  const collect = h.deps.verdict;
  let result;
  h.deps.verdict = (...args) => (result = collect(...args));
  const submission = e.submit();
  assert.equal(submission.stage, 'awaiting_merge');
  assert.equal(submission.delivery.key.head, head);
  assert.equal(submission.delivery.key.planDigest, result.planDigest);
  assert.equal(submission.delivery.key.specLock, lock);
  assert.deepEqual(chains.map(chain => [chain.version, chain.mode, chain.waves]), [
    [4, 'waived', [[issue]]], [4, 'waived', [[issue]]],
  ]);
  assert.equal(result.verdict, 'pass');
  assert.deepEqual(result.gaps, []);
  assert.deepEqual(result.scenarios.map(s => s.id).sort(), payload.input.scenarios.map(s => s.id).sort());
  assert.equal(result.scenarios.length, 11);
  assert.ok(result.scenarios.every(s => s.observation.source === 'executed' && s.observation.exit === 0));
  assert.deepEqual(h.writes(), [[issue, 'review']]);
  t.diagnostic(JSON.stringify({ head, lock, waves: chains[1].waves, verdict: result.verdict,
    planDigest: result.planDigest, scenarios: result.scenarios.map(s => s.id), stage: submission.stage }));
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
