'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli, defaultDeps } = require('../scripts/autopilot.js');
const { groupId, ackHandoff, pollLanes } = require('../scripts/lanes.js');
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

function harness(threads = {}, owner = EPIC_OWNER, overrides = {}) {
  const ledger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't3ap-')), 'ledger.json');
  const calls = { sync: [], retire: [], sentinelEnsure: [], sentinelRetire: [], notifications: [] };
  let sentinelAlive = false;
  const deps = {
    showThread: (id) => threads[id] || null,
    activeChildOwners: () => new Set(),
    notifyHuman: (...args) => calls.notifications.push(args),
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
  const runAs = (asOwner, ...argv) => runCli([...argv, '--ledger', ledger],
    { T3CODE_CLI_PATH: '/bin/sh', ...overrides, T3CODE_THREAD_ID: asOwner }, deps);
  const run = (...argv) => runAs(owner, ...argv);
  return { run, runAs, calls, deps, threads, ledger, setSentinelAlive: (v) => { sentinelAlive = v; } };
}

function topThread(gid, title, extra = {}) {
  const owner = extra._owner || EPIC_OWNER;
  const firstUserText = Object.prototype.hasOwnProperty.call(extra, 'firstUserText')
    ? extra.firstUserText
    : `需要父总控 "${owner}" 处理时执行 ap handoff --reason blocked --summary "开发受阻"`;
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
  dispatchUnsplit(h, mmf, issue, thread);
}

function dispatchUnsplit(h, mmf, issue, thread) {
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

function seedFix(h, wake) {
  fs.writeFileSync(h.ledger, JSON.stringify({
    version: 1, session: 't3code', lanes: {
      a: { id: 'a', stage: 'fix', issue: 'DD-862', status: 'active', owner_thread: EPIC_OWNER,
        thread_id: 'fix', consecutive_replies: 0, max_consecutive_replies: 3, wake },
    },
  }));
}

test('DD-862 st-single-flight delivers each replacement question once and ignores timestamp churn', async (t) => {
  for (const native of [true, false]) {
    await t.test(native ? 'T3 request IDs' : 'legacy snapshot without IDs', async () => {
      const h = harness();
      seedFix(h);
      const seen = [];
      const request = (letter, ms, tail = 'question_' + letter) => ({
        status: 'waiting', pendingRequestCount: 1, updatedAt: new Date(ms).toISOString(), tail,
        ...(native ? { pendingRequestIds: ['runtime-' + letter] } : {}),
      });
      const snapshots = [request('A', 0), request('A', 5000, native ? 'other progress text' : 'question_A'),
        request('B', 15000, native ? 'other progress text' : 'question_B'), request('B', 15000, native ? 'other progress text' : 'question_B')];
      let tick = 0;
      await runSentinel({
        threadId: EPIC_OWNER,
        poll: () => {
          if (tick === snapshots.length) return { watching: 0 };
          h.threads.fix = snapshots[tick];
          return h.run('poll').output;
        },
        isOwnerBusy: () => tick === 2,
        wake: ({ message }) => {
          assert.doesNotMatch(message, /question_[AB]|other progress text|runtime-[AB]|"tail"/);
          seen.push(tick);
        },
        notify: assert.fail,
        sleep: () => { tick += 1; },
      });
      assert.deepEqual(seen, [0, 3]);
    });
  }
});

test('DD-862 st-ack-watermark a repeated resolve leaves a new handoff and other states intact', () => {
  const h = harness({ fix: { status: 'waiting' } });
  seedFix(h);
  const submit = (reason, summary) => h.runAs('fix', 'handoff', '--reason', reason, '--summary', summary);
  const resolve = () => h.run('resolve', '--id', 'a').output;
  submit('blocked', '1');
  assert.equal(h.run('poll').output.needs_attention[0].event_seq, 1);
  h.run('escalate', '--id', 'a', '--kind', 'scope_drift', '--reason', '范围');
  assert.equal(resolve().status, 'active');
  submit('done', '2');
  const previous = h.run('list').output.lanes[0];
  assert.deepEqual(resolve(), previous);
  assert.equal(h.run('poll').output.needs_attention[0].event_seq, 2);
  h.run('set-stage', '--id', 'a', '--stage', 'awaiting_merge');
  assert.equal(resolve().status, 'awaiting_merge');
  h.run('set-stage', '--id', 'a', '--stage', 'done');
  assert.equal(resolve().status, 'done');
});

test('DD-862 st-human-notify invalid keep flags leave the lane and notification channel untouched', () => {
  const h = harness();
  seedFix(h);
  h.runAs('fix', 'handoff', '--reason', 'done', '--summary', '待确认');
  const before = fs.readFileSync(h.ledger, 'utf8');
  for (const flag of ['--keep-tree', '--keep-issue-open']) {
    assert.throws(() => h.run('set-stage', '--id', 'a', '--stage', 'done', flag), /需要 --reason/);
    assert.deepEqual(h.calls.notifications, []);
    assert.deepEqual(h.calls.retire, []);
    assert.deepEqual(h.calls.sync, []);
    assert.equal(fs.readFileSync(h.ledger, 'utf8'), before);
  }
});

test('DD-862 mod-wake-gating-ledger rediscovers an unsent stall after child activity and restart', async (t) => {
  const tail = 'old';
  const snap = { status: 'completed', updatedAt: new Date(0).toISOString(), pendingRequestCount: 0 };
  const { env, db } = fakeT3(t, snap, tail);
  const h = harness({ fix: { ...snap, tail } }, EPIC_OWNER, env);
  seedFix(h);
  const wakes = [];
  const notices = [];
  const observations = [];
  let tick = 0;
  let receiptAttempts = 0;
  h.deps.runSentinel = (options) => runSentinel({
    ...options,
    poll: async () => {
      if ([8, 10].includes(tick)) return { watching: 0 };
      if (tick >= 3 && tick <= 5) throw new Error('fixture poll unavailable');
      db.prepare('UPDATE orchestration_v2_projection_runs SET status = ?').run(tick === 1 ? 'running' : 'completed');
      const result = await options.poll();
      observations.push(result.stalled.length);
      return result;
    },
    isOwnerBusy: () => tick < 3,
    wake: ({ message }) => wakes.push([tick, JSON.parse(message.slice(message.indexOf('\n'))).stalled[0].tail]),
    acknowledgeStalls: async (receipts) => {
      receiptAttempts += 1;
      if (receiptAttempts === 1) throw new Error('fixture lock error');
      await options.acknowledgeStalls(receipts);
    },
    notify: (message) => notices.push(message),
    sleep: () => { tick += 1; },
  });
  const run = () => h.run('sentinel');
  assert.equal((await run()).output.reason, 'poll_failed');
  assert.deepEqual(wakes, []);
  assert.equal(notices.length, 1);
  tick = 6;
  assert.equal((await run()).output.reason, 'nothing_watched');
  assert.deepEqual(wakes, [[6, tail]]);
  assert.equal(receiptAttempts, 2);
  assert.match(notices[1], /fixture lock error/);
  assert.equal(h.run('list').output.lanes[0].wake.stalled_delivered_update, snap.updatedAt);
  tick = 9;
  assert.equal((await run()).output.reason, 'nothing_watched');
  assert.deepEqual(wakes, [[6, tail]]);
  assert.deepEqual(observations, [1, 0, 1, 1, 0, 0]);
});

test('DD-862 mod-wake-gating-ledger sends when child activity ends and the parent becomes idle', async () => {
  const ledger = { lanes: { a: { id: 'a', status: 'active', owner_thread: EPIC_OWNER, thread_id: 'fix' } } };
  const snap = { status: 'completed', updatedAt: new Date(0).toISOString(), pendingRequestCount: 0, tail: 'old' };
  const wakes = [];
  let tick = 0;
  await runSentinel({
    threadId: EPIC_OWNER,
    poll: () => tick === 4 ? { watching: 0 } : {
      ...pollLanes(ledger, EPIC_OWNER, { fix: { ...snap, hasActiveChildren: tick === 1 } }, { now: 1800000 + tick * 15000 }),
      watching: 1,
    },
    isOwnerBusy: () => tick < 2,
    wake: () => wakes.push(tick),
    notify: assert.fail,
    sleep: () => { tick += 1; },
  });
  assert.deepEqual(wakes, [2]);
});

function fakeT3(t, thread, tail) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dd862-t3-'));
  fs.mkdirSync(path.join(home, 'userdata'));
  const cli = path.join(home, 't3');
  const output = JSON.stringify({ thread, messages: [{ text: tail }] });
  fs.writeFileSync(cli, `#!/bin/sh
[ "$1 $2" = "thread show" ] || exit 9
cat <<'T3_FIXTURE'
${output}
T3_FIXTURE
`, { mode: 0o700 });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(home, 'userdata', 'statev2.sqlite'));
  db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT, archived_at TEXT, deleted_at TEXT);
    CREATE TABLE orchestration_v2_projection_runs (thread_id TEXT, status TEXT);
    CREATE TABLE orchestration_v2_projection_runtime_requests (runtime_request_id TEXT PRIMARY KEY, thread_id TEXT, status TEXT);
    INSERT INTO orchestration_v2_projection_threads VALUES ('child', '{"lineage":{"parentThreadId":"fix","relationshipToParent":"subagent"}}', NULL, NULL);
    INSERT INTO orchestration_v2_projection_runs VALUES ('child', 'completed');`);
  t.after(() => { db.close(); fs.rmSync(home, { recursive: true }); });
  return { env: { REFRESH_HOME: home, T3CODE_CLI_PATH: cli }, db };
}

test('DD-862 st-single-flight reads only pending IDs for the target thread from the T3 projection', async (t) => {
  const thread = { status: 'waiting', updatedAt: new Date(0).toISOString(), pendingRequestCount: 1 };
  const { env, db } = fakeT3(t, thread, 'private transcript');
  const h = harness({}, EPIC_OWNER, env);
  h.deps.showThread = defaultDeps().showThread;
  seedFix(h);
  db.exec("INSERT INTO orchestration_v2_projection_runtime_requests VALUES ('request-1','fix','pending')");
  const wakes = [];
  let tick = 0;
  await runSentinel({
    threadId: EPIC_OWNER,
    poll: () => {
      if (tick === 1) db.exec(`INSERT INTO orchestration_v2_projection_runtime_requests
        VALUES ('other-thread','unrelated','pending'), ('old-answer','fix','resolved');`);
      if (tick === 2) db.exec(`UPDATE orchestration_v2_projection_runtime_requests SET status = 'resolved'
        WHERE runtime_request_id = 'request-1';
        INSERT INTO orchestration_v2_projection_runtime_requests VALUES ('request-2','fix','pending');`);
      return tick === 4 ? { watching: 0 } : h.run('poll').output;
    },
    isOwnerBusy: () => tick === 2,
    wake: ({ message }) => {
      assert.doesNotMatch(message, /private transcript|request-[12]|pending_request_key/);
      wakes.push(tick);
    },
    notify: assert.fail,
    sleep: () => { tick += 1; },
  });
  assert.deepEqual(wakes, [0, 3]);
});

test('DD-862 malformed-watermark rejects damaged reads and writes, including sequence overflow', () => {
  const h = harness({ fix: { status: 'waiting' } });
  const pending = { seq: 2, reason: 'done', summary: '就绪', preview: null, at: new Date(0).toISOString() };
  const valid = { event_seq: 2, acked_seq: 1, pending_handoff: pending, stalled_reported_at: null };
  for (const damaged of [null, {}, { ...valid, acked_seq: 3 }, { ...valid, pending_handoff: null },
    { ...valid, pending_handoff: { ...pending, seq: 1 } }, { ...valid, pending_handoff: { ...pending, summary: '' } }]) {
    seedFix(h, damaged);
    const before = fs.readFileSync(h.ledger, 'utf8');
    for (const [owner, args] of [
      [EPIC_OWNER, ['list']], [EPIC_OWNER, ['poll']], [EPIC_OWNER, ['record-reply', '--id', 'a']],
      ['fix', ['handoff', '--reason', 'blocked', '--summary', '待确认']],
    ]) assert.throws(() => h.runAs(owner, ...args), /wake/);
    assert.equal(fs.readFileSync(h.ledger, 'utf8'), before);
  }
  seedFix(h, valid);
  const ledger = JSON.parse(fs.readFileSync(h.ledger));
  assert.deepEqual(ackHandoff(ledger, 'a', 1).wake, valid);
  assert.throws(() => ackHandoff(ledger, 'a', 3), /未签发/);
  seedFix(h, { ...valid, event_seq: Number.MAX_SAFE_INTEGER, acked_seq: Number.MAX_SAFE_INTEGER, pending_handoff: null });
  const before = fs.readFileSync(h.ledger, 'utf8');
  assert.throws(() => h.runAs('fix', 'handoff', '--reason', 'blocked', '--summary', '待确认'), /序号/);
  assert.equal(fs.readFileSync(h.ledger, 'utf8'), before);
});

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

test('S1 旧 MMF 等待活跃 Dev 时静默，两次更新时间变化均不唤醒，未决提问可分诊', async () => {
  const h = harness();
  const plan = planAndRegisterMmf(h, { extra: { status: 'waiting', tail: 'NEXT: 旧自然语言报告' } });
  const args = ['--stage', 'dev', '--issue', 'DD-785', '--epic', 'DD-725'];
  const dev = h.runAs('mmf-2', 'plan', ...args, '--task', 'backend', '--label', '路由总线').output;
  h.threads['dev-785'] = subThread('mmf-2', plan.group.id, dev.title);
  h.runAs('mmf-2', 'register', ...args, '--id', 'dd-785', '--plan-id', dev.plan_id,
    '--task-id', 't2', '--child', 'dev-785', '--repo', '/repo', '--base', 'mmf');
  const raw = JSON.parse(fs.readFileSync(h.ledger));
  delete raw.lanes.m2.wake;
  raw.lanes.m2.seen = '旧巡检签名';
  fs.writeFileSync(h.ledger, JSON.stringify(raw));
  const observations = [];
  const wakes = [];
  await runSentinel({
    threadId: EPIC_OWNER,
    poll: async () => {
      if (observations.length === 2) return { watching: 0 };
      h.threads['mmf-2'].updatedAt = new Date(Date.now() - (30 * 60 + observations.length) * 1000).toISOString();
      const out = h.run('poll').output;
      observations.push(out);
      return out;
    },
    wake: payload => wakes.push(payload),
    sleep: async () => {},
    notify: assert.fail,
  });
  for (const out of observations) {
    assert.equal(out.status, 'quiet');
    assert.equal(out.working, 1);
    assert.deepEqual(out.needs_attention, []);
    assert.deepEqual(out.stalled, []);
    assert.equal(out.heartbeat_needed, true);
  }
  assert.deepEqual(wakes, []);
  assert.deepEqual(h.run('list').output.lanes[0].wake,
    { event_seq: 0, acked_seq: 0, pending_handoff: null, stalled_reported_at: null });
  h.run('heartbeat', '--set', 'sched-1');
  assert.equal(h.run('poll').output.heartbeat_needed, false);
  h.threads['mmf-2'].pendingRequestCount = 1;
  const attention = h.run('poll').output;
  assert.equal(attention.status, 'attention');
  assert.equal(attention.needs_attention[0].lane_id, 'm2');
  assert.equal(attention.needs_attention[0].pending, 1);
  assert.equal(Object.hasOwn(attention.needs_attention[0], 'tail'), false);
});

test('MMF 待合入时继续巡检并可派合入子任务，独立 Fix 继续等待人工确认', () => {
  const h = harness();
  deliverUnsplit(h, planAndRegisterMmf(h, { extra: { status: 'completed' } }));
  h.run('poll');
  h.run('set-stage', '--id', 'm2', '--stage', 'awaiting_merge');
  const pendingMmf = h.run('poll').output;
  assert.equal(pendingMmf.watching, 1);
  assert.equal(pendingMmf.awaiting_merge[0].stage, 'awaiting_merge');
  assert.equal(pendingMmf.status, 'quiet');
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

test('S7 MMF 与 Fix 计划只要求 handoff，拒绝旧启动消息，接受新合同', () => {
  for (const stage of ['mmf', 'fix']) {
    const h = harness();
    const args = ['--stage', stage, '--issue', 'DD-778',
      ...(stage === 'mmf' ? ['--epic', 'DD-725'] : ['--task', 'backend'])];
    const plan = h.run('plan', ...args, '--label', '变更审查', '--group-label', '变更审查').output;
    assert.match(plan.callback_prompt, /ap handoff --reason/);
    assert.doesNotMatch(plan.callback_prompt, /t3_thread_send/);
    h.threads[EPIC_OWNER] = topThread(plan.group.id, plan.owner_title);
    h.threads.child = topThread(plan.group.id, plan.title, {
      firstUserText: `完成后用 t3_thread_send 向 ${EPIC_OWNER} 汇报`,
      providerInstanceId: plan.launch_args.modelSelection.instanceId,
      model: plan.launch_args.modelSelection.model,
    });
    const register = () => h.run('register', ...args, '--id', stage, '--plan-id', plan.plan_id,
      '--task-id', 't1', '--child', 'child', '--read-only');
    assert.throws(register, /handoff/);
    assert.deepEqual(h.run('list').output.lanes, []);
    assert.deepEqual(h.calls.sync, []);
    h.threads.child.firstUserText = plan.callback_prompt + '\n' + h.threads.child.firstUserText;
    assert.throws(register, /handoff/);
    h.threads.child.firstUserText = plan.callback_prompt;
    assert.equal(register().output.sentinel.pid, 42);
    assert.equal(h.run('list').output.lanes[0].thread_id, 'child');
    assert.equal(h.calls.sentinelEnsure[0].namespace, 't3code-autopilot');
  }
});

test('S2 空闲父级收到一次结构化 MMF 交接，哨兵恢复且归零后注销', async () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h, { extra: { status: 'completed', tail: '旧尾段不可进入正常交接' } });
  deliverUnsplit(h, mmf);
  h.setSentinelAlive(false);
  const quiet = h.run('poll', '--full').output;
  assert.equal(quiet.status, 'quiet');
  assert.equal(quiet.sentinel_needed, true);
  assert.equal(h.run('watch').output.watching, 1);

  const notices = h.calls.notifications.length;
  assert.deepEqual(h.runAs('mmf-2', 'handoff', '--reason', 'coordinator-review',
    '--summary', '草稿待审').output, { lane_id: 'm2', event_seq: 1, reason: 'coordinator-review' });
  assert.equal(h.calls.notifications.length, notices);
  const wakes = [];
  let tick = 0;
  const exit = await runSentinel({
    threadId: EPIC_OWNER,
    tag: 't3code-autopilot',
    poll: async () => {
      if (++tick === 3) h.run('set-stage', '--id', 'm2', '--stage', 'done');
      return h.run('poll', '--managed').output;
    },
    isOwnerBusy: () => false,
    wake: payload => wakes.push(payload),
    sleep: async () => {},
    notify: assert.fail,
  });
  assert.equal(exit.reason, 'nothing_watched');
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].threadId, EPIC_OWNER);
  const [header, ...body] = wakes[0].message.split('\n');
  assert.match(header, /^\[t3code-autopilot WAKE\]/);
  assert.deepEqual(JSON.parse(body.join('\n')).needs_attention, [{
    lane_id: 'm2', issue: 'DD-778', stage: 'mmf', event_seq: 1,
    reason: 'coordinator-review', summary: '草稿待审', preview: null,
  }]);
  assert.equal(h.calls.sentinelRetire.length, 1);
});

test('S2 handoff 只接受真实调用线程的活跃 lane，非法输入不改账', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const before = fs.readFileSync(h.ledger, 'utf8');
  const handoff = ['handoff', '--reason', 'blocked', '--summary', '复现受阻'];
  assert.throws(() => h.run(...handoff, '--id', 'm2'), /本线程/);
  assert.throws(() => h.run(...handoff, '--thread', 'mmf-2'), /不符/);
  assert.throws(() => runCli([...handoff, '--ledger', h.ledger, '--thread', 'mmf-2'], {}, h.deps), /T3CODE_THREAD_ID/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'other', '--summary', '复现受阻'), /--reason/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'blocked', '--summary', ' '), /--summary/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'blocked', '--summary'), /--summary/);
  assert.throws(() => h.runAs('mmf-2', ...handoff, '--preview', 'file:///tmp/test'), /--preview/);
  assert.equal(fs.readFileSync(h.ledger, 'utf8'), before);
  assert.equal(h.runAs('mmf-2', ...handoff, '--id', 'm2').output.event_seq, 1);
  h.run('escalate', '--id', 'm2', '--kind', 'scope_drift', '--reason', '范围需确认');
  assert.throws(() => h.runAs('mmf-2', ...handoff), /活跃/);
});

test('S2 唤醒正文只为异常保留尾段', async () => {
  const handoff = { lane_id: 'm2', event_seq: 1, reason: 'blocked', summary: '需要分诊' };
  const missing = { lane_id: 'm3', tail: '缺失前的尾段' };
  const ticks = [
    { status: 'attention', watching: 2, needs_attention: [{ ...handoff, tail: '额外原文' }], missing: [missing] },
    { watching: 0 },
  ];
  const wakes = [];
  await runSentinel({
    threadId: EPIC_OWNER,
    poll: () => ticks.shift(),
    wake: ({ message }) => wakes.push(JSON.parse(message.split('\n').slice(1).join('\n'))),
    sleep: () => {},
    notify: assert.fail,
  });
  assert.deepEqual(wakes, [{ needs_attention: [handoff], missing: [missing] }]);
});

test('S3 两条 lane 忙三拍后合并最新水位，随后已消费交接不重放', async () => {
  const h = harness();
  planAndRegisterMmf(h);
  planAndRegisterMmf(h, { id: 'm3', issue: 'DD-799', threadId: 'mmf-3', seq: '3' });
  const submit = (thread, summary) => h.runAs(thread, 'handoff', '--reason', 'coordinator-review', '--summary', summary).output.event_seq;
  const owner = h.threads[EPIC_OWNER];
  const wakes = [];
  const wakeCounts = [];
  const issued = [];
  let tick = 0;
  const exit = await runSentinel({
    threadId: EPIC_OWNER,
    poll: () => {
      if (tick === 0) issued.push(submit('mmf-2', '旧版本'));
      if (tick === 1) issued.push(submit('mmf-2', '当前版本'));
      if (tick === 2) issued.push(submit('mmf-3', '另一份'));
      if (tick === 3) owner.status = 'completed';
      if (tick === 5) {
        owner.status = 'running';
        issued.push(submit('mmf-2', '父级已自行处理'));
      }
      if (tick === 6) {
        for (const id of ['m2', 'm3']) h.run('record-reply', '--id', id, '--note', '已分诊');
        owner.status = 'completed';
      }
      return tick === 7 ? { watching: 0 } : h.run('poll').output;
    },
    isOwnerBusy: async (id) => h.threads[id].status === 'running',
    wake: (payload) => wakes.push(payload),
    sleep: () => { wakeCounts.push(wakes.length); tick += 1; },
    notify: assert.fail,
  });
  assert.equal(exit.reason, 'nothing_watched');
  assert.deepEqual(issued, [1, 2, 1, 3]);
  assert.deepEqual(wakeCounts, [0, 0, 0, 1, 1, 1, 1]);
  assert.equal(wakes[0].threadId, EPIC_OWNER);
  const { needs_attention: events } = JSON.parse(wakes[0].message.split('\n').slice(1).join('\n'));
  assert.deepEqual(events.map(({ lane_id, event_seq, summary }) => [lane_id, event_seq, summary]),
    [['m2', 2, '当前版本'], ['m3', 1, '另一份']]);
  assert.ok(events.every(event => !Object.hasOwn(event, 'tail')));
  assert.deepEqual(h.run('list').output.lanes.map(lane => [lane.wake.acked_seq, lane.wake.pending_handoff]),
    [[3, null], [1, null]]);
});

test('S3 sentinel 将生产 T3 忙碌探针交给共享入口，读取失败时保持忙碌', async () => {
  const h = harness();
  const root = path.dirname(h.ledger);
  const cli = path.join(root, 't3');
  fs.writeFileSync(cli, '#!/bin/sh\n[ "$1 $2 $3 $4 $5 $6" = "thread show --json --messages 0 epic-controller" ] || exit 2\ncat "$0.json"\n', { mode: 0o755 });
  const env = { T3CODE_THREAD_ID: EPIC_OWNER, T3CODE_CLI_PATH: cli };
  const production = defaultDeps();
  for (const [status, pendingRequestCount, expected] of [
    ['running', 0, true], ['completed', 0, false], ['waiting', 1, true], ['unknown', 0, true],
  ]) {
    fs.writeFileSync(cli + '.json', JSON.stringify({ thread: { status, pendingRequestCount } }));
    assert.equal(production.isThreadBusy(EPIC_OWNER, env), expected);
  }
  fs.rmSync(cli + '.json');
  assert.equal(production.isThreadBusy(EPIC_OWNER, env), true);
  h.deps.isThreadBusy = (id, passedEnv) => id === EPIC_OWNER && passedEnv === env;
  h.deps.runSentinel = async ({ threadId, isOwnerBusy }) => {
    assert.equal(isOwnerBusy(threadId), true);
    assert.equal(isOwnerBusy('another-thread'), false);
    return { exit: 0, reason: 'nothing_watched' };
  };
  assert.equal((await runCli(['sentinel', '--ledger', h.ledger, '--thread', EPIC_OWNER], env, h.deps)).exitCode, 0);
});

test('S4 生产侧空闲超时只报一次并附尾段，自身忙或下级活跃均保持静默', () => {
  const h = harness();
  const updatedAt = new Date(Date.now() - 30 * 60000).toISOString();
  const tail = '等待下一步';
  planAndRegisterMmf(h, { extra: { updatedAt, tail } });
  const thread = h.threads['mmf-2'];
  const stalled = () => h.run('poll', '--full').output.stalled;
  assert.deepEqual(stalled(), []);
  thread.status = 'completed';
  h.deps.activeChildOwners = () => new Set(['mmf-2']);
  assert.deepEqual(stalled(), []);
  h.deps.activeChildOwners = () => new Set();
  const [first] = stalled();
  assert.equal(first.lane_id, 'm2');
  assert.equal(first.tail, tail);
  assert.deepEqual(stalled(), []);

  const ledger = JSON.parse(fs.readFileSync(h.ledger));
  ledger.lanes.m2.wake.stalled_reported_at = null;
  const snap = { ...thread, hasActiveChildren: false };
  const snapshot = { 'mmf-2': snap };
  const stallMs = 20 * 60_000;
  const atThreshold = Date.parse(updatedAt) + stallMs;
  const pollAt = (now) => pollLanes(ledger, EPIC_OWNER, snapshot, { now }).stalled;
  assert.deepEqual(pollAt(atThreshold - 1), []);
  assert.deepEqual([0, 1, 2].map(offset => pollAt(atThreshold + offset).length), [1, 0, 0]);
  snap.hasActiveChildren = true;
  assert.deepEqual(pollAt(atThreshold + 3), []);
  snap.hasActiveChildren = false;
  assert.equal(pollAt(atThreshold + 4).length, 1);
  assert.deepEqual(pollAt(atThreshold + 5), []);
  snap.updatedAt = new Date(atThreshold + 6).toISOString();
  assert.equal(pollAt(Date.parse(snap.updatedAt) + stallMs).length, 1);
  h.runAs('mmf-2', 'handoff', '--reason', 'blocked', '--summary', '仍需确认');
  assert.equal(h.run('list').output.lanes[0].wake.stalled_reported_at, null);
});

test('S4 哨兵只补发仍有效的一次性超时，投递失败后可重试', async (t) => {
  for (const [scenario, expectedCounts] of [
    ['仍静止', [0, 1, 1]],
    ['恢复下级工作', [0, 0, 0]],
    ['首次投递失败', [0, 1, 2, 2]],
  ]) {
    await t.test(scenario, async () => {
      const now = Date.parse('2026-12-12T13:00:00Z');
      const updatedAt = new Date(now - 21 * 60000).toISOString();
      const tail = '等待下一步\n$bdd';
      const h = harness();
      planAndRegisterMmf(h, { extra: { status: 'completed', updatedAt, tail } });
      const ledger = JSON.parse(fs.readFileSync(h.ledger));
      const snap = { ...h.threads['mmf-2'], hasActiveChildren: false };
      const reports = [];
      const wakes = [];
      const wakeCounts = [];
      const notices = [];
      let tick = 0;
      const exit = await runSentinel({
        threadId: EPIC_OWNER,
        stallMinutes: 20,
        poll: () => {
          if (tick === expectedCounts.length) return { watching: 0 };
          snap.hasActiveChildren = scenario === '恢复下级工作' && tick > 0;
          const result = pollLanes(ledger, EPIC_OWNER, { 'mmf-2': snap }, { now: now + tick * 15000 });
          reports.push(result.stalled.length);
          return { ...result, watching: 1 };
        },
        isOwnerBusy: () => tick === 0,
        wake: async ({ message }) => {
          wakes.push(JSON.parse(message.split('\n').slice(1).join('\n')));
          if (scenario === '首次投递失败' && wakes.length === 1) throw new Error('transport unavailable');
        },
        sleep: () => { wakeCounts.push(wakes.length); tick += 1; },
        notify: (text) => notices.push(text),
      });
      assert.equal(exit.reason, 'nothing_watched');
      assert.deepEqual(reports, [1, ...Array(expectedCounts.length - 1).fill(0)]);
      assert.deepEqual(wakeCounts, expectedCounts);
      for (const wake of wakes) {
        assert.deepEqual(wake.stalled.map(lane => [lane.lane_id, lane.tail]), [['m2', tail]]);
      }
      assert.equal(notices.length, scenario === '首次投递失败' ? 1 : 0);
      if (notices.length) assert.match(notices[0], /transport unavailable/);
    });
  }
});

test('S4 只读 T3 投影识别账本外的活跃委派，子线程完成后可报告超时', (t) => {
  const h = harness();
  const root = path.dirname(h.ledger);
  fs.mkdirSync(path.join(root, 'userdata'));
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(root, 'userdata', 'statev2.sqlite'));
  t.after(() => db.close());
  db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT, archived_at TEXT, deleted_at TEXT);
    CREATE TABLE orchestration_v2_projection_runs (thread_id TEXT, status TEXT);`);
  db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?,?,NULL,NULL)')
    .run('unregistered-dev', JSON.stringify({ lineage: { parentThreadId: 'mmf-2', relationshipToParent: 'subagent' } }));
  db.prepare('INSERT INTO orchestration_v2_projection_runs VALUES (?,?)').run('unregistered-dev', 'running');
  const { activeChildOwners } = defaultDeps();
  h.deps.activeChildOwners = ids => activeChildOwners(ids, { T3CODE_HOME: root });
  planAndRegisterMmf(h, { extra: { status: 'completed', updatedAt: new Date(Date.now() - 30 * 60000).toISOString() } });
  assert.equal(h.run('poll').output.status, 'quiet');
  db.prepare('UPDATE orchestration_v2_projection_runs SET status = ?').run('completed');
  assert.equal(h.run('poll').output.stalled[0].lane_id, 'm2');
});

test('S5 分诊确认序号 2，重放序号 1 保持静默且水位不回退', () => {
  const h = harness();
  planAndRegisterMmf(h, { extra: { status: 'waiting' } });
  for (const summary of ['旧版本', '新版本']) h.runAs('mmf-2', 'handoff', '--reason', 'coordinator-review', '--summary', summary);
  const event = h.run('poll').output.needs_attention[0];
  assert.equal(event.event_seq, 2);
  h.run('record-reply', '--id', 'm2', '--note', '已分诊');
  assert.deepEqual(h.run('list').output.lanes[0].wake,
    { event_seq: 2, acked_seq: 2, pending_handoff: null, stalled_reported_at: null });
  assert.equal(h.run('poll').output.status, 'quiet');

  const persisted = JSON.parse(fs.readFileSync(h.ledger));
  const stale = ackHandoff(persisted, 'm2', 1);
  assert.equal(stale.wake.acked_seq, 2);
  assert.equal(stale.wake.pending_handoff, null);
  assert.equal(pollLanes(persisted, EPIC_OWNER, { 'mmf-2': h.threads['mmf-2'] }).status, 'quiet');
});

test('S6 分诊、终审待办、重复巡检、解除与收口只有首次升级通知', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h, { extra: { status: 'waiting' } });
  const preview = 'http://127.0.0.1:4321/spec';
  h.runAs('mmf-2', 'handoff', '--reason', 'coordinator-review', '--summary', '草稿待审');
  assert.equal(h.run('poll').output.needs_attention[0].event_seq, 1);
  h.run('record-reply', '--id', 'm2', '--note', '确认进入终审');
  assert.deepEqual(h.calls.notifications, []);
  h.runAs('mmf-2', 'handoff', '--reason', 'spec_signoff', '--summary', '预览已就绪', '--preview', preview);
  const escalate = () => h.run('escalate', '--id', 'm2', '--kind', 'spec_signoff', '--preview', preview,
    '--no-proxy-decisions', '--reason', '终审');
  h.deps.notifyHuman = (message, title) => {
    const lane = h.run('list').output.lanes[0];
    assert.equal(lane.status, 'escalated');
    assert.equal(lane.wake.acked_seq, 2);
    h.calls.notifications.push([message, title]);
  };
  escalate();
  escalate();
  for (let i = 0; i < 2; i += 1) {
    const out = h.run('poll').output;
    assert.equal(out.status, 'quiet');
    assert.deepEqual(out.escalated, [{
      lane_id: 'm2', issue: 'DD-778', stage: 'mmf', launch: 'top', thread_id: 'mmf-2',
      kind: 'spec_signoff', reason: '终审', preview, decisions: [],
    }]);
  }
  assert.equal(h.run('resolve', '--id', 'm2').output.status, 'active');
  h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '已合入');
  dispatchUnsplit(h, mmf, 'DD-778', 'mmf-2');
  const done = h.run('set-stage', '--id', 'm2', '--stage', 'done').output;
  assert.equal(done.status, 'done');
  assert.equal(done.wake.acked_seq, 3);
  assert.equal(done.wake.pending_handoff, null);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '已合入'), /活跃/);
  const poll = h.run('poll').output;
  assert.equal(poll.watching, 0);
  assert.deepEqual(poll.escalated, []);
  assert.equal(h.calls.notifications.length, 1);
  const [[message, title]] = h.calls.notifications;
  assert.match(title, /t3code-autopilot/);
  for (const expected of ['m2', 'spec_signoff', '终审', preview]) assert.ok(message.includes(expected));
});

test('S6 仅五类强制升级可通知，换类各一次，熔断后同类升级不重复', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const kinds = ['scope_drift', 'irreversible', 'merge_signoff', 'spec_signoff', 'circuit_breaker'];
  for (const kind of kinds) {
    const args = ['escalate', '--id', 'm2', '--kind', kind, '--reason', '需要裁决',
      '--preview', 'http://127.0.0.1:4321', '--no-proxy-decisions'];
    h.run(...args);
    h.run(...args);
    assert.equal(h.run('poll').output.escalated[0].preview, 'http://127.0.0.1:4321');
  }
  assert.throws(() => h.run('escalate', '--id', 'm2', '--kind', 'reversible', '--reason', '可逆'), /--kind/);
  assert.equal(h.calls.notifications.length, 5);
  h.run('resolve', '--id', 'm2');
  for (let i = 0; i < 4; i += 1) h.run('record-reply', '--id', 'm2');
  h.run('escalate', '--id', 'm2', '--kind', 'circuit_breaker', '--reason', '中断自动回复');
  assert.equal(h.calls.notifications.length, 6);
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
  assert.equal(h.run('poll').output.dispatch_diagnostics[0].dispatch_needed, true);
  const wave = (...waves) => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify(waves));
  assert.throws(() => wave(['DD-785'], ['DD-786']), /spec_signoff/);
  approveSpecSignoff(h, 'm2');
  const close = (stage) => h.run('set-stage', '--id', 'm2', '--stage', stage);
  assert.throws(() => close('awaiting_merge'), /dispatch/);
  assert.throws(() => wave(['DD-785']), /DD-786/);
  assert.deepEqual(wave(['DD-785'], ['DD-786']).output.missing_dev, ['DD-785']);
  assert.deepEqual(h.runAs('mmf-2', 'poll').output.dispatch_diagnostics[0].missing_dev, ['DD-785']);
  assert.deepEqual(h.run('poll', '--full').output.dispatch_diagnostics[0].missing_dev, ['DD-785']);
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
  assert.deepEqual(h.run('poll', '--full').output.dispatch_diagnostics[0].missing_dev, ['DD-786']);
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
