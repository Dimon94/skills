'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runCli, defaultDeps } = require('../scripts/autopilot.js');
const { execFileSync, spawnSync } = require('node:child_process');
const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const { groupId, ackHandoff, pollLanes, STAGE_SPEC } = require('../scripts/lanes.js');
const { runSentinel } = require('../../herdr-autopilot/scripts/watch.js');

const EPIC_OWNER = 'epic-controller';
const MAP_OWNER = 'map-controller';
const EXECUTORS = {};
const ROLES = {
  work: {
    planning: { agent: 'claude', model: 'claude-opus-5-5', effort: 'medium' },
    backend: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'xhigh' },
    testing: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'low' },
    research: { agent: 'codex', model: 'gpt-6.2-astra', effort: 'high' },
    design: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
    implement: {
      agent: 'antigravity',
      model: 'gemini-4-hydrogen',
      effort: 'high',
      recovery_plan: {
        fallbacks: [
          { agent: 'codex', model: 'gpt-6.2-sol', effort: 'low' },
          { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
        ],
      },
    },
    'bad-fallback': {
      agent: 'antigravity',
      model: 'gemini-4-hydrogen',
      effort: 'high',
      fallbacks: [{ agent: 'mystery', model: 'x', effort: 'low' }],
    },
    odd: { agent: 'mystery', model: 'x' },
  },
  review: {
    'whole-change': {
      standards: { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'high' },
      spec: { agent: 'antigravity', model: 'gemini-4-neon', effort: 'medium' },
      verifier: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'high' },
    },
  },
};

const { bindingLine, sha256 } = require('../../smyw/scripts/approval.mjs');
const HEAD = 'a'.repeat(40);
const ids = ['S1', 'S2', 'S3'];
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const read = file => JSON.parse(fs.readFileSync(file));
function evidence(h, { issue = 'DD-850', tickets = [issue], head = HEAD, reviewThreads = {}, axes = ['standards', 'spec'] } = {}) {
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
  for (const axis of axes) {
    const id = 'review-' + axis;
    const args = ['--stage', 'review', '--issue', issue, '--epic', h.deps.parentOf(issue) ?? issue];
    const p = h.runAs('mmf-2', 'plan', ...args, '--label', '独立审查', '--review-scope', 'whole-change', '--axis', axis).output;
    prompts[axis] = p.review_prompt;
    const thread = reviewThreads[axis] || id;
    h.threads[thread] = subThread('mmf-2', p.group.id, p.title, p.launch_args.target);
    const lane = h.runAs('mmf-2', 'register', ...args, '--id', id, '--task-id', id, '--child', thread,
      '--read-only', '--plan-id', p.plan_id).output;
    files[axis] = lane.result_file;
    const { base, prior } = JSON.parse(p.review_prompt.split('\n').find(line => line.startsWith('{')));
    write(lane.result_file, { lane: id, axis, outcome: 'pass', head, openFindings: 0, base, prior });
    h.runAs('mmf-2', 'set-stage', '--id', id, '--stage', 'done');
  }
  const approve = (at = Date.now() + 1000) => {
    fs.writeFileSync(approval, `# 方案已确认 (v3)\n${bindingLine(sha256(fs.readFileSync(compare)))}\n`);
    fs.utimesSync(approval, at / 1000, at / 1000);
  };
  const stage = (target, ...args) => h.run('set-stage', '--id', 'm2', '--stage', target, ...args).output;
  const submit = () => stage('awaiting_merge', '--mmf-plan', plan, '--compare', compare);
  const confirm = () => stage('merge_confirmed');
  const close = () => stage('done');
  return { submit, confirm, close, approve, files, prompts, plan, compare, approval };
}

function harness(threads = {}, owner = EPIC_OWNER, overrides = {}) {
  const ledger = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't3ap-')), 'ledger.json');
  const calls = { sync: [], retire: [], sentinelEnsure: [], sentinelRetire: [], notifications: [], closeout: [] };
  let sentinelAlive = false;
  const deps = {
    showThread: (id) => threads[id] || null,
    activeChildOwners: () => new Set(),
    unsettledThreads: () => new Set(),
    threadCreator: (id) => threads[id]?.createdBy ?? 'user',
    notifyHuman: (...args) => calls.notifications.push(args),
    syncIssue: (issue, target) => { calls.sync.push([issue, target]); return { issue, target }; },
    childIssues: () => [],
    closeoutTree: (root) => { calls.closeout.push(root); return { root, closed: false, pending: ['open-child'] }; },
    gitHead: () => ({ head: HEAD, branch: 'feat/delivery' }),
    requiredChecks: () => [],
    landed: () => true,
    merged: () => null,
    specDigest: () => 'a'.repeat(64),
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
    readCatalog: () => Object.keys(ROLES.work).map(id => ({ id, label: id, hint: id, ...(EXECUTORS[id] && { executor: EXECUTORS[id] }) })),
    ownedTree: (repo, worktree, base) => ({ repo, path: worktree, ref: 'refs/heads/feat/delivery', target: `refs/heads/${base}` }),
    retireTree: (tree) => { calls.retire.push(tree.path); },
    ensureSentinel: (opts) => { sentinelAlive = true; calls.sentinelEnsure.push(opts); return { label: `com.dverity.autopilot.t3code.${opts.threadId}`, log: '/tmp/s.log', already_running: false, pid: 42 }; },
    sentinelRegistered: () => sentinelAlive,
    retireSentinel: (opts) => { sentinelAlive = false; calls.sentinelRetire.push(opts); },
  };
  const runAs = (asOwner, ...argv) => runCli([...argv, '--ledger', ledger],
    { XDG_CACHE_HOME: path.dirname(ledger), T3CODE_CLI_PATH: '/bin/sh', ...overrides, T3CODE_THREAD_ID: asOwner }, deps);
  const run = (...argv) => runAs(owner, ...argv);
  const writes = () => calls.sync.filter(([, target]) => target !== 'started');
  return { run, runAs, calls, deps, threads, ledger, writes, setSentinelAlive: (v) => { sentinelAlive = v; } };
}

function topThread(gid, title, extra = {}) {
  const owner = extra._owner || EPIC_OWNER;
  const firstUserText = Object.prototype.hasOwnProperty.call(extra, 'firstUserText')
    ? extra.firstUserText
    : `需要父总控 "${owner}" 处理时执行 ap handoff --reason blocked --summary "开发受阻"`;
  return { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: null, worktreePath: '/wt/a', group: gid ? { id: gid } : null, title, pendingRequestCount: 0, firstUserText, providerInstanceId: 'claudeAgent', model: 'claude-opus-5-5', runtimeMode: 'full-access', ...extra };
}

function subThread(parent, gid, title, extra = {}) {
  return { status: 'running', updatedAt: new Date().toISOString(), parentThreadId: parent, worktreePath: '/wt/sub', group: gid ? { id: gid } : null, title, pendingRequestCount: 0, providerInstanceId: 'codex', model: 'gpt-6.2-sol', runtimeMode: 'full-access', ...extra };
}

function approveSpecSignoff(h, laneId = 'm2') {
  h.run('escalate', '--id', laneId, '--kind', 'mmf_signoff', '--preview', 'http://127.0.0.1:4321', '--no-proxy-decisions', '--reason', 'Spec 已对齐 Epic');
  h.run('resolve', '--id', laneId);
}

function deliverUnsplit(h, mmf, issue = 'DD-778', thread = 'mmf-2', laneId = 'm2') {
  approveSpecSignoff(h, laneId);
  dispatchUnsplit(h, mmf, issue, thread);
}

function dispatchUnsplit(h, mmf, issue, thread) {
  h.runAs(thread, 'dispatch', '--spec', issue, '--waves', JSON.stringify([[issue]]));
  const args = ['--stage', 'dev', '--issue', issue, '--epic', mmf.group.key];
  const plan = h.runAs(thread, 'plan', ...args, '--task', 'backend', '--label', '整票开发').output;
  const id = 'dev-' + issue.toLowerCase();
  h.threads[id] = subThread(thread, mmf.group.id, plan.title);
  h.runAs(thread, 'register', ...args, '--id', id, '--plan-id', plan.plan_id, '--task-id', id,
    '--child', id, '--repo', '/repo', '--base', 'mmf');
  h.runAs(thread, 'set-stage', '--id', id, '--stage', 'done', '--keep-tree', '--reason', '已集成并保留证据');
}

function planAndRegisterMmf(h, { id = 'm2', issue = 'DD-778', threadId = 'mmf-2', seq = '2', task = 'backend', extra = {}, readOnly = false, repo = '/repo' } = {}) {
  const epic = h.deps.parentOf(issue) ?? issue;
  const plan = h.run('plan', '--stage', 'mmf', '--task', task, '--seq', seq, '--issue', issue, '--epic', epic, '--label', 'Bot与总线', '--group-label', '经营MVP').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, `[Coord] ${epic} 经营MVP`);
  h.threads[threadId] = topThread(plan.group.id, plan.title, {
    firstUserText: plan.callback_prompt,
    providerInstanceId: plan.launch_args.modelSelection.instanceId,
    model: plan.launch_args.modelSelection.model,
    ...extra,
  });
  const where = readOnly ? ['--read-only'] : ['--repo', repo, '--base', 'main'];
  h.run('register', '--plan-id', plan.plan_id, '--id', id, '--task-id', 't1', '--child', threadId, '--issue', issue, '--epic', epic, '--stage', 'mmf', '--seq', seq, ...where);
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
  const a = harness().run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
  const b = harness().run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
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

test('Coord #116/#129 回放：Epic 总控合入后发现缺陷，Fix 挂进原 Epic 分组由同一总控派发收口', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h);
  const fix = (...extra) => h.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'DD-779', '--label', '账本校验', ...extra).output;
  assert.throws(() => fix('--group-label', '账本校验'), /--epic DD-725 挂进原分组/, '拒绝时指明挂载路径');
  const plan = fix('--epic', 'DD-725');
  assert.equal(plan.group.id, mmf.group.id, 'Fix 不另起分组，也不被“本线程已持有分组”拒绝');
  assert.equal(plan.group_key, 'epic:DD-725');
  assert.equal(plan.title, '[Fix] DD-779 账本校验');
  h.threads.fix = topThread(mmf.group.id, plan.title, { firstUserText: plan.callback_prompt,
    providerInstanceId: plan.launch_args.modelSelection.instanceId, model: plan.launch_args.modelSelection.model });
  const args = ['--stage', 'fix', '--issue', 'DD-779', '--epic', 'DD-725'];
  const lane = h.run('register', ...args, '--plan-id', plan.plan_id, '--id', 'fix-779', '--task-id', 'f1', '--child', 'fix', '--repo', '/repo', '--base', 'main').output;
  assert.equal(lane.group_key, 'epic:DD-725');
  assert.equal(lane.owner_thread, EPIC_OWNER);
  const done = h.run('set-stage', '--id', 'fix-779', '--stage', 'done').output;
  assert.deepEqual(done.thread_actions.map(a => a.threadId), ['fix'], 'MMF 仍活跃，总控不收口');
  assert.deepEqual(h.calls.closeout, ['DD-779']);
});

test('Spec 会话派测试与跨 Harness 开发时使用各自配置，拒绝继承 Spec 模型的线程', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h);
  const plan = (stage, issue, ...args) => h.runAs('mmf-2', 'plan', '--stage', stage, '--issue', issue,
    '--epic', 'DD-725', '--label', '验证行为', ...args).output;
  const testing = plan('test', 'DD-785');
  assert.deepEqual(testing.launch_args, {
    target: { providerInstanceId: 'codex', model: 'gpt-6.2-sol', options: { reasoningEffort: 'low' } },
    runtimeMode: 'inherit',
  });
  const dev = plan('dev', 'DD-786', '--task', 'backend');
  const register = () => h.runAs('mmf-2', 'register', '--plan-id', dev.plan_id, '--id', 'dd-786', '--task-id', 't2', '--child', 'dev',
    '--issue', 'DD-786', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'mmf');
  h.threads.dev = subThread('mmf-2', mmf.group.id, dev.title, { providerInstanceId: 'claudeAgent', model: 'claude-opus-5-5' });
  assert.throws(register, /work\.backend.*claudeAgent\/claude-opus-5-5/);
  assert.deepEqual(h.calls.sync, [['DD-778', 'started']]);
  // DD-974 回放：总控 full-access，委派时显式传 runtimeMode: auto。
  Object.assign(h.threads.dev, { providerInstanceId: 'codex', model: 'gpt-6.2-sol', runtimeMode: 'auto' });
  assert.throws(register, /子线程权限 auto 低于总控 full-access/);
  h.threads.dev.runtimeMode = 'full-access';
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
    target: { providerInstanceId: 'antigravity', model: 'gemini-4-neon', options: { thought_level: 'medium' } }, runtimeMode: 'inherit',
  });
  assert.deepEqual(spec.launch_args, selection.launch_args);
  h.threads.review = subThread('mmf-2', mmf.group.id, standards.title, { providerInstanceId: 'claudeAgent', model: 'claude-sonnet-5-5' });
  const args = ['register', '--id', 'standards', '--task-id', 't2', '--child', 'review', '--issue', 'DD-785', '--epic', 'DD-725', '--stage', 'review', '--read-only'];
  assert.throws(() => h.runAs('mmf-2', ...args), /缺少.*模型计划/);
  assert.equal(h.runAs('mmf-2', ...args, '--plan-id', standards.plan_id).output.model_route.key, 'review.whole-change.standards');
});

test('ap catalog 与 ap model 返回工作目录与映射后的 fallbacks，非法 fallback agent fail-close', () => {
  const h = harness();
  const cat = h.run('catalog').output;
  assert.deepEqual(cat.catalog.map(item => item.id), Object.keys(ROLES.work));

  const sel = h.run('model', '--launch', 'subagent', '--task', 'implement').output;
  assert.deepEqual(sel.launch_args, {
    target: { providerInstanceId: 'antigravity', model: 'gemini-4-hydrogen', options: { thought_level: 'high' } }, runtimeMode: 'inherit',
  });
  assert.deepEqual(sel.fallbacks, [
    {
      model_route: { key: 'work.implement', agent: 'codex', model: 'gpt-6.2-sol', effort: 'low' },
      skill_prefix: '$',
      launch_args: { target: { providerInstanceId: 'codex', model: 'gpt-6.2-sol', options: { reasoningEffort: 'low' } }, runtimeMode: 'inherit' },
    },
    {
      model_route: { key: 'work.implement', agent: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' },
      skill_prefix: '/',
      launch_args: { target: { providerInstanceId: 'claudeAgent', model: 'claude-sonnet-5-5', options: { effort: 'medium' } }, runtimeMode: 'inherit' },
    },
  ]);

  assert.throws(() => h.run('model', '--launch', 'subagent', '--task', 'bad-fallback'), /work\.bad-fallback\.fallbacks\[0\].*没有 T3 provider/);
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
    () => h.runAs('second-controller', 'plan', '--stage', 'mmf', '--task', 'backend', '--seq', '3', '--issue', 'DD-790', '--epic', 'DD-725', '--label', '第二总控'),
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
  const plan = h.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '1', '--issue', 'DD-766', '--epic', 'DD-725', '--label', '宿主能力面', '--group-label', '经营MVP').output;
  // 历史反例：keyveil 总控 a1fd85a8 group: null
  h.threads[EPIC_OWNER] = topThread(null, '[Coord] DD-725 经营MVP');
  h.threads['mmf-1'] = topThread(plan.group.id, plan.title, {
    firstUserText: plan.callback_prompt,
    providerInstanceId: plan.launch_args.modelSelection.instanceId,
    model: plan.launch_args.modelSelection.model,
  });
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
  const plan = h.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '2', '--issue', 'DD-778', '--epic', 'DD-725', '--label', 'Bot与总线', '--group-label', '经营MVP').output;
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
  h.threads['mmf-2'] = topThread(plan.group.id, plan.title, {
    firstUserText: plan.callback_prompt,
    providerInstanceId: plan.launch_args.modelSelection.instanceId,
    model: plan.launch_args.modelSelection.model,
  });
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
  evidence(h, { issue: 'DD-778' }).submit();
  const pendingMmf = h.run('poll').output;
  assert.equal(pendingMmf.watching, 1);
  assert.equal(pendingMmf.awaiting_merge[0].stage, 'awaiting_merge');
  assert.equal(pendingMmf.status, 'quiet');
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

test('DD-911 顶层 lane 收口后要求 settle，会话被重新激活时巡检持续报出直到读回已搞定', (t) => {
  const h = harness();
  const plan = h.run('plan', '--stage', 'fix', '--task', 'backend', '--issue', 'DD-911',
    '--label', '取证渠道', '--group-label', '取证渠道').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Coord] DD-911 取证渠道');
  h.threads.fix = topThread(plan.group.id, plan.title, { firstUserText: plan.callback_prompt, ...plan.launch_args.modelSelection,
    providerInstanceId: 'codex' });
  h.run('register', '--plan-id', plan.plan_id, '--id', 'fix', '--task-id', 't1',
    '--child', 'fix', '--issue', 'DD-911', '--stage', 'fix', '--repo', '/repo', '--base', 'main');
  const settle = { tool: 't3_thread_organize', action: 'settle', threadId: 'fix' };
  const ownerSettle = { ...settle, threadId: EPIC_OWNER };
  assert.deepEqual(h.run('set-stage', '--id', 'fix', '--stage', 'done').output.thread_actions, [settle, ownerSettle]);

  const root = path.dirname(h.ledger);
  fs.mkdirSync(path.join(root, 'userdata'));
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(root, 'userdata', 'statev2.sqlite'));
  t.after(() => db.close());
  db.exec('CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT, archived_at TEXT, deleted_at TEXT)');
  db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?,?,NULL,NULL)')
    .run('fix', JSON.stringify({ settledOverride: null, settledAt: null, unsettledAt: '2026-12-16T16:44:57.954Z' }));
  const { unsettledThreads } = defaultDeps();
  h.deps.unsettledThreads = ids => unsettledThreads(ids, { T3CODE_HOME: root });
  const reactivated = h.run('poll').output;
  assert.equal(reactivated.status, 'attention');
  assert.deepEqual(reactivated.unsettled_done, [{ lane_id: 'fix', issue: 'DD-911', thread_id: 'fix', action: settle }]);
  assert.deepEqual(h.run('poll').output.unsettled_done, [{ lane_id: 'fix', issue: 'DD-911', thread_id: 'fix', action: settle }]);

  db.prepare('UPDATE orchestration_v2_projection_threads SET payload_json = ?')
    .run(JSON.stringify({ settledOverride: 'settled', settledAt: '2026-12-16T17:08:46.415Z', unsettledAt: null }));
  assert.deepEqual(h.run('poll').output.unsettled_done, []);
  db.prepare('UPDATE orchestration_v2_projection_threads SET payload_json = ?, archived_at = ?')
    .run(JSON.stringify({ settledAt: null }), '2026-12-16T18:00:00.000Z');
  assert.deepEqual(h.run('poll').output.unsettled_done, []);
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
  assert.equal(h.runAs('new-owner', 'plan', '--stage', 'mmf', '--task', 'backend', '--seq', '3', '--issue', 'DD-800', '--epic', 'DD-725', '--label', '后续切片').output.group.owner_thread, 'new-owner');
});

test('Architectural Fitness Function: 写代码阶段不得隐式默认绑定 planning，mmf 必须显式传 Execution Profile', () => {
  for (const stage of ['mmf', 'dev', 'fix', 'repair']) {
    assert.equal(STAGE_SPEC[stage].task, null, `${stage} 不得隐式默认绑定模型角色`);
  }
  const h = harness();
  assert.throws(
    () => h.run('plan', '--stage', 'mmf', '--seq', '1', '--issue', 'JB-972', '--epic', 'JB-959', '--label', '真实视频模型', '--group-label', '海外首单'),
    /需要显式 --task/,
  );
  const plan = h.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '1', '--issue', 'JB-972', '--epic', 'JB-959', '--label', '真实视频模型', '--group-label', '海外首单').output;
  assert.equal(plan.model_route.key, 'work.backend');
  assert.equal(plan.model_route.agent, 'codex');
  assert.equal(plan.model_route.model, 'gpt-6.2-sol');
});

test('S7 MMF 与 Fix 计划只要求 handoff，拒绝旧启动消息，接受新合同', () => {
  for (const stage of ['mmf', 'fix']) {
    const h = harness();
    const args = ['--stage', stage, '--issue', 'DD-778', '--task', 'backend',
      ...(stage === 'mmf' ? ['--epic', 'DD-725'] : [])];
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
    assert.equal(h.calls.sentinelEnsure[0].namespace, 'autopilot');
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
    tag: 'autopilot',
    poll: async () => {
      if (++tick > 3) throw new Error('已超过预期的三次巡检');
      if (tick === 3) {
        const e = evidence(h, { issue: 'DD-778' });
        e.submit();
        e.approve();
        e.confirm();
        e.close();
      }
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
  assert.match(header, /^\[autopilot WAKE\]/);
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

test('DD-974 Epic 最后一个 MMF 收口：自动归档 MMF 与 Epic 票树并 settle 总控，归档失败落账后可重跑', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h, { extra: { status: 'waiting' } });
  const preview = 'http://127.0.0.1:4321/spec';
  h.runAs('mmf-2', 'handoff', '--reason', 'mmf_signoff', '--summary', '预览已就绪', '--preview', preview);
  h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--preview', preview, '--no-proxy-decisions', '--reason', '终审');
  h.run('resolve', '--id', 'm2');
  dispatchUnsplit(h, mmf, 'DD-778', 'mmf-2');
  const e = evidence(h, { issue: 'DD-778' });
  e.submit();
  e.approve();
  e.confirm();
  h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '已合入');
  let fail = true;
  h.deps.closeoutTree = (root) => {
    h.calls.closeout.push(root);
    if (fail) throw new Error('credential_unavailable');
    return { root, closed: true, pending: [], archived: [root], skipped: [] };
  };
  assert.throws(() => e.close(), /m2 票树归档失败：credential_unavailable；修好后重跑 ap set-stage --id m2 --stage done/);
  assert.deepEqual(h.run('list').output.lanes.find(l => l.id === 'm2').closeout, [{ error: 'credential_unavailable' }]);
  fail = false;
  const done = e.close();
  assert.deepEqual(h.calls.closeout.slice(-2), ['DD-778', 'DD-725']);
  assert.deepEqual(done.thread_actions, [
    { tool: 't3_thread_organize', action: 'settle', threadId: 'mmf-2' },
    { tool: 't3_thread_organize', action: 'settle', threadId: EPIC_OWNER },
  ]);
  assert.equal(done.closeout.at(-1).root, 'DD-725');
});

test('S6 分诊、终审待办、重复巡检、解除与收口只有首次升级通知', () => {
  const h = harness();
  const mmf = planAndRegisterMmf(h, { extra: { status: 'waiting' } });
  const preview = 'http://127.0.0.1:4321/spec';
  h.runAs('mmf-2', 'handoff', '--reason', 'coordinator-review', '--summary', '草稿待审');
  assert.equal(h.run('poll').output.needs_attention[0].event_seq, 1);
  h.run('record-reply', '--id', 'm2', '--note', '确认进入终审');
  assert.deepEqual(h.calls.notifications, []);
  h.runAs('mmf-2', 'handoff', '--reason', 'mmf_signoff', '--summary', '预览已就绪', '--preview', preview);
  const escalate = () => h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--preview', preview,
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
      kind: 'mmf_signoff', reason: '终审', preview, decisions: [],
    }]);
  }
  assert.equal(h.run('resolve', '--id', 'm2').output.status, 'active');
  dispatchUnsplit(h, mmf, 'DD-778', 'mmf-2');
  const e = evidence(h, { issue: 'DD-778' });
  e.submit();
  e.approve();
  e.confirm();
  h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '已合入');
  const done = e.close();
  assert.equal(done.status, 'done');
  assert.deepEqual(done.thread_actions, [{ tool: 't3_thread_organize', action: 'settle', threadId: 'mmf-2' }]);
  assert.equal(done.wake.acked_seq, 3);
  assert.equal(done.wake.pending_handoff, null);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '已合入'), /活跃/);
  const poll = h.run('poll').output;
  assert.equal(poll.watching, 0);
  assert.deepEqual(poll.escalated, []);
  assert.equal(h.calls.notifications.length, 1);
  const [[message, title]] = h.calls.notifications;
  assert.match(title, /autopilot/);
  for (const expected of ['m2', 'mmf_signoff', '终审', preview]) assert.ok(message.includes(expected));
});

test('S6 仅五类强制升级可通知，换类各一次，熔断后同类升级不重复', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const kinds = ['scope_drift', 'irreversible', 'merge_signoff', 'mmf_signoff', 'circuit_breaker'];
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
  const plan = h.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--label', '命令行 M2-CLI', '--group-label', 'M2并行替换').output;
  assert.equal(plan.owner_title, '[Coord] #182 M2并行替换');
  assert.doesNotMatch(plan.callback_prompt, /spec_review:\s*auto/);
  assert.doesNotMatch(plan.callback_prompt, /自动合入|Epic 最终 Review/);
  assert.match(plan.callback_prompt, /smyw.*人工确认/);
  assert.match(plan.callback_prompt, /compare\/plan\.json/);
  assert.match(plan.callback_prompt, /awaiting_merge/);

  // 真实旧错误重放：总控入组但仍保留默认标题 "Resolve Wayfinder Issue 182..."
  h.threads[EPIC_OWNER] = topThread(plan.group.id, 'Resolve Wayfinder Issue 182');
  h.threads['mmf-1'] = topThread(plan.group.id, plan.title, {
    firstUserText: plan.callback_prompt,
    providerInstanceId: plan.launch_args.modelSelection.instanceId,
    model: plan.launch_args.modelSelection.model,
  });
  assert.throws(
    () => h.run('register', '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'mmf', '--seq', '1', '--read-only'),
    /t3_thread_update/,
  );

  // 本身已带 [Epic] 角色前缀的总控直接放行，无需强改成 [Coord]
  h.threads[EPIC_OWNER] = topThread(plan.group.id, '[Epic] #182 M2并行替换');
  h.run('register', '--plan-id', plan.plan_id, '--id', 'm1', '--task-id', 't1', '--child', 'mmf-1', '--issue', 'https://github.com/Dimon94/keyveil/issues/182', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--stage', 'mmf', '--seq', '1', '--read-only');

  // 纯调度会话改名为 [Coord] 后同样放行
  const plan2 = h.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '2', '--issue', 'https://github.com/Dimon94/keyveil/issues/189', '--epic', 'https://github.com/Dimon94/keyveil/issues/182', '--label', '远端引擎 M2-SSH').output;
  h.threads[EPIC_OWNER] = topThread(plan.group.id, plan2.owner_title);
  h.threads['mmf-2'] = topThread(plan.group.id, plan2.title, {
    firstUserText: plan2.callback_prompt,
    providerInstanceId: plan2.launch_args.modelSelection.instanceId,
    model: plan2.launch_args.modelSelection.model,
  });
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
  assert.throws(() => wave(['DD-785'], ['DD-786']), /mmf_signoff/);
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
  const review = child('review', 'DD-785', true);
  assert.throws(() => close('awaiting_merge'), /DD-785/);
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
  const plan = h.run('plan', '--stage', 'mmf', '--task', 'planning', '--seq', '3', '--issue', 'DD-807',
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
  h.leaf = (stage, id = stage, axis, ...extra) => {
    const args = ['--stage', stage, '--issue', 'DD-850', '--epic', 'DD-725'];
    const route = axis ? ['--review-scope', 'whole-change', '--axis', axis] : ['--task', 'backend'];
    const plan = h.runAs('mmf-2', 'plan', ...args, ...route, '--label', '独立检查', ...extra).output;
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
    ['open-leaf', 'review', ({ h }) => {
      const real = h.deps.gitHead;
      h.deps.gitHead = () => ({ head: 'f'.repeat(40), branch: 'feat/delivery' });
      h.leaf('review', 'extra', 'spec');
      h.deps.gitHead = real;
    }],
    ['open-leaf', 'mmf', ({ h }) => h.leaf('test')],
    ['branch-name', 'mmf', ({ h }) => { h.deps.gitHead = () => ({ head: HEAD, branch: 'feat/dd-725-x' }); }],
    ...['missing', 'stale', 'invalid'].map(status => ['required-check', 'implement', ({ h }) => {
      h.deps.requiredChecks = () => [{ name: 'formal-verify-core', status, reason: status }];
    }]),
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
  h.runAs('mmf-2', 'handoff', '--reason', 'done', '--summary', '目标分支已包含送审提交');
  assert.equal(h.run('poll').output.needs_attention[0].reason, 'done');
  assert.equal(e.close().stage, 'done');
  assert.equal(h.run('poll').output.status, 'quiet');
  assert.deepEqual(h.writes(), [['DD-850', 'review'], ['DD-850', 'done']]);
});

test('UI MMF 会话内确认经 merge_signoff resolve 即可登记 merge_confirmed，送审前的确认不算', async () => {
  const h = startMmf();
  const e = evidence(h);
  e.approve(Date.now() - 60_000);
  h.run('escalate', '--id', 'm2', '--kind', 'merge_signoff', '--reason', '送审前预确认');
  h.run('resolve', '--id', 'm2');
  assert.equal(e.submit().stage, 'awaiting_merge');
  blocked(e.confirm, 'merge-confirmed');
  await new Promise(resolve => setTimeout(resolve, 5));
  h.run('escalate', '--id', 'm2', '--kind', 'merge_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', '对比页已探活');
  h.run('resolve', '--id', 'm2');
  assert.equal(e.confirm().stage, 'merge_confirmed');
});

test('a recorded Bot merge approval cannot confirm an MMF after its remote PR head moves', () => {
  const h = startMmf();
  const e = evidence(h);
  const submitted = e.submit();
  const pr = { url: 'https://github.com/owner/repo/pull/1', head: HEAD };
  const ledger = read(h.ledger);
  Object.assign(ledger.lanes.m2, {
    bot_managed: true,
    merge_signoff: { status: 'approved', approved_at: new Date(Date.parse(submitted.delivery.reviewedAt) + 1).toISOString(), pr },
  });
  write(h.ledger, ledger);
  h.deps.pullRequest = () => pr;
  assert.equal(e.confirm().stage, 'merge_confirmed');
  h.deps.pullRequest = () => ({ ...pr, head: 'b'.repeat(40) });
  blocked(e.confirm, 'merge-confirmed');
  assert.equal(h.run('list').output.lanes.find(lane => lane.id === 'm2').stage, 'mmf');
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

test('S7 合入门禁与 smyw 页面同源：旧格式或绑定其他字节的确认不放行', () => {
  const h = startMmf();
  const e = evidence(h);
  e.submit();
  const later = (Date.now() + 1000) / 1000;
  fs.writeFileSync(e.approval, '# 方案已确认 (v3)\n');
  fs.utimesSync(e.approval, later, later);
  blocked(e.confirm, 'merge-confirmed');
  fs.writeFileSync(e.approval, `# 方案已确认 (v3)\n${bindingLine(sha256('送审前的字节'))}\n`);
  fs.utimesSync(e.approval, later, later);
  blocked(e.confirm, 'merge-confirmed');
  e.approve();
  assert.equal(e.confirm().stage, 'merge_confirmed');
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
    specChain: real.specChain, verdict: real.verdict, gitHead: real.gitHead,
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

test('S2 旧锁单跑 check-tickets 通过，开工仍拒旧锁、漏票、无拆票依据和父键分支', t => {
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
  blocked(() => dispatch(), 'dispatch', 'mmf', /mmf_signoff/);
  assert.equal(readText(h.ledger), beforeSignoff);
  approveSpecSignoff(h);
  const before = readText(h.ledger);
  blocked(() => dispatch(), 'spec-lock', 'spec', /PreviewLockMismatch/);
  issues['DD-850'].description = current;
  blocked(() => dispatch([['DD-851']]), 'tickets');
  blocked(() => dispatch([['DD-851', 'DD-851', 'DD-852']]), 'tickets');
  blocked(() => dispatch(), 'tickets', 'spec', /缺「拆票依据/);
  issues['DD-850'].description = publish(3, spec.replace('Repo: stop-turn-example', 'Repo: stop-turn-example\n\n拆票依据: parallel 停止回合与接口写集不相交'));
  git('branch', '-m', 'feat/dd-841-x');
  assert.match(blocked(() => dispatch(), 'branch-name').recover, /git branch -m/);
  assert.equal(readText(h.ledger), before);
  assert.deepEqual(h.calls.sync, [['DD-850', 'started']]);
  git('branch', '-m', 'feat/dd-850');
  assert.deepEqual(dispatch().output.missing_dev, ['DD-851', 'DD-852']);
});

test('S2 不拆是默认：无子票不要免拆确认，整份 Spec 由 MMF 线程自己实现', t => {
  const { h, repo, issues, publish, commit } = project(t);
  issues['DD-850'] = { description: publish(2, readText(path.join(sample, 'spec.md'))) };
  fs.writeFileSync(path.join(repo, 'fixture.txt'), 'single-lane');
  commit();
  approveSpecSignoff(h);
  const bound = h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850', '--waves', '[["DD-850"]]').output;
  assert.deepEqual(bound.waves, [['DD-850']]);
  assert.deepEqual(bound.missing_dev, []);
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
  assert.deepEqual(dispatch().output.missing_dev, []);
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
  assert.deepEqual(dispatch('DD-850').output.missing_dev, []);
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
  const input = ['--test', '--test-reporter=tap', '--test-name-pattern=^' + scenario + ' ', 'skills/autopilot/tests/autopilot.test.js'];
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
if (process.env.DD851_ARCHIVE) test('S11 DD-851 v3 真实归档无免拆确认也能开工，整份 Spec 由 MMF 自己实现', t => {
  const { h, issue, repo, commit } = archivedMmf(t, process.env.DD851_ARCHIVE, 3);
  fs.writeFileSync(path.join(repo, 'fixture.txt'), 'v3');
  commit();
  approveSpecSignoff(h);
  const bound = h.runAs('mmf-2', 'dispatch', '--spec', issue, '--waves', JSON.stringify([[issue]])).output;
  assert.deepEqual(bound.missing_dev, []);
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

  for (const dir of ['autopilot', 'herdr-autopilot', 'spec-preview', 'to-mmf', 'to-tickets', 'implement', 'delegate-ticket']) {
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
    ['run-scenario.cjs', 'skills/autopilot/tests/autopilot.test.js'], frozen);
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

test('Escalation Policy 强制 --kind 分类；mmf_signoff 要求预览地址与代决摘要，且阻断未放行的 dispatch', () => {
  const h = harness();
  planAndRegisterMmf(h);

  assert.throws(() => h.run('escalate', '--id', 'm2', '--reason', '选哪个字段名'), /--kind/);
  assert.throws(() => h.run('escalate', '--id', 'm2', '--kind', 'reversible', '--reason', '可逆细节'), /--kind/);

  assert.throws(
    () => h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--reason', '对齐完成'),
    /--preview/,
  );
  assert.throws(
    () => h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', '对齐完成'),
    /代决摘要/,
  );

  const r1 = h.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', 'v1', '--decision', '采用深 Module 收敛状态', '--note', '补齐 R1');
  assert.equal(r1.exitCode, 0);
  assert.equal(r1.output.proxy_decisions_count, 1);

  const esc = h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--preview', 'http://127.0.0.1:4321', '--reason', 'Spec 已对齐 Epic');
  assert.equal(esc.exitCode, 0);
  assert.equal(esc.output.escalated_kind, 'mmf_signoff');
  assert.deepEqual(esc.output.mmf_signoff.decisions, ['采用深 Module 收敛状态']);

  const polled = h.run('poll', '--full').output;
  assert.equal(polled.escalated[0].kind, 'mmf_signoff');
  assert.equal(polled.escalated[0].preview, 'http://127.0.0.1:4321');
  assert.deepEqual(polled.escalated[0].decisions, ['采用深 Module 收敛状态']);

  assert.throws(() => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']])), /mmf_signoff/);

  h.run('resolve', '--id', 'm2');
  const dispatched = h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']]));
  assert.equal(dispatched.exitCode, 0);
  assert.deepEqual(dispatched.output.missing_dev, []);
});

test('Spec 对齐循环支持 6 轮有进展迭代不误熔断，第 7 轮或连续 2 轮无进展触发 circuit_breaker', () => {
  const h = harness();
  planAndRegisterMmf(h);

  for (let i = 1; i <= 6; i += 1) {
    const res = h.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', `v${i}`, '--note', `对齐第 ${i} 轮`);
    assert.equal(res.exitCode, 0);
    assert.equal(res.output.mmf_align_replies, i);
  }
  const overLimit = h.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', 'v7', '--note', '第 7 轮');
  assert.equal(overLimit.exitCode, 2);
  assert.equal(overLimit.output.reason, 'circuit_breaker');
  assert.equal(overLimit.output.escalated_kind, 'circuit_breaker');

  const h2 = harness();
  planAndRegisterMmf(h2);
  assert.equal(h2.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', 'v1', '--note', '首轮').exitCode, 0);
  assert.equal(h2.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', 'v1', '--note', '无变化1').exitCode, 0);
  const stalled = h2.run('record-reply', '--id', 'm2', '--mode', 'mmf-align', '--progress', 'v1', '--note', '无变化2');
  assert.equal(stalled.exitCode, 2);
  assert.equal(stalled.output.reason, 'circuit_breaker');
  assert.equal(stalled.output.stall_count, 2);
});

test('旧格式 ledger.json（无 mmf_signoff / mmf_align 字段）保持向后兼容', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const raw = JSON.parse(fs.readFileSync(h.ledger, 'utf8'));
  delete raw.lanes.m2.mmf_signoff;
  delete raw.lanes.m2.mmf_align;
  delete raw.lanes.m2.proxy_decisions;
  delete raw.lanes.m2.escalated_kind;
  fs.writeFileSync(h.ledger, JSON.stringify(raw, null, 2));

  assert.equal(h.run('poll', '--full').exitCode, 0);
  const dispatched = h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']]));
  assert.equal(dispatched.exitCode, 0);
  assert.deepEqual(dispatched.output.missing_dev, []);
});

test('独立 MMF（--epic 与 --issue 相同）在 mmf_signoff 放行后可直接 dispatch 自身 Spec 与原生子票', () => {
  const h = harness();
  h.deps.parentOf = () => null;
  planAndRegisterMmf(h, { id: 'm862', issue: 'DD-862', threadId: 'mmf-standalone', seq: '1' });
  approveSpecSignoff(h, 'm862');
  h.deps.childIssues = (ref) => (ref === 'DD-862' ? ['DD-863', 'DD-864'] : []);

  const dispatched = h.runAs('mmf-standalone', 'dispatch', '--spec', 'DD-862', '--waves', JSON.stringify([['DD-863'], ['DD-864']]));
  assert.equal(dispatched.exitCode, 0);
  assert.equal(dispatched.output.spec, 'DD-862');
  assert.deepEqual(dispatched.output.missing_dev, ['DD-863']);
});

function reviewRound(h, id, axis, record, extra = []) {
  const finish = h.leaf('review', id, axis, ...extra);
  const outcome = record.outcome ?? 'block';
  const payload = { lane: id, axis, outcome, openFindings: outcome === 'block' ? 1 : 0, ...record };
  if (axis === 'verifier' && payload.outcome === 'pass' && !('attestation' in record)) {
    const traceFile = `${path.resolve(h.ledger)}.${id}.trace.json`;
    write(traceFile, { parent: '2'.repeat(40), head: payload.head, steps: [{ action: 'verify', ok: true }] });
    payload.attestation = {
      parent: '2'.repeat(40),
      head: payload.head,
      charter: { paths: ['S1: 主路径'], uncovered: [] },
      artifacts: [{ path: path.basename(traceFile), sha256: digestOf(traceFile) }],
      assertions: { visible: ['结果符合预期'], sideEffects: ['none: test fixture'] },
    };
  }
  write(`${path.resolve(h.ledger)}.${id}.json`, payload);
  finish();
}

const digestOf = (file) => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('S3 结论与未处理数矛盾的结果无效：pass 带 openFindings 不能当通过，ap plan 要求补正结果文件', () => {
  const h = startMmf();
  const e = evidence(h, { axes: ['spec'] });
  reviewRound(h, 'std-r1', 'standards', { head: HEAD, outcome: 'pass', openFindings: 2 });
  assert.throws(() => h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
    '--review-scope', 'whole-change', '--axis', 'standards', '--label', '独立审查'), /std-r1[\s\S]*pass 须 openFindings=0[\s\S]*deferred/);
  blocked(e.submit, 'review', 'review', /std-r1 缺可核实[\s\S]*pass 须 openFindings=0/);
});

test('S3 两轮 block 之间夹一轮 pass 带未处理项：仍算连续 block，停止派 Repair', () => {
  const h = startMmf();
  const file = id => `${path.resolve(h.ledger)}.${id}.json`;
  reviewRound(h, 'spec-r1', 'spec', { head: 'h1', outcome: 'block', openFindings: 1 });
  reviewRound(h, 'spec-r2', 'spec', { head: 'h2', base: 'h1', prior: digestOf(file('spec-r1')), outcome: 'pass', openFindings: 1 });
  reviewRound(h, 'spec-r3', 'spec', { head: 'h3', base: 'h1', prior: digestOf(file('spec-r1')), outcome: 'block', openFindings: 1 });
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /连续 2 轮 block/);
});

test('S3 增量复审经 base 与 prior 接回上一轮时放行', () => {
  const h = startMmf();
  const e = evidence(h);
  write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'block', openFindings: 1 });
  reviewRound(h, 'spec-r2', 'spec', { head: HEAD, base: 'old', prior: digestOf(e.files.spec), outcome: 'pass', openFindings: 0 });
  assert.equal(e.submit().stage, 'awaiting_merge');
});

for (const [title, rounds] of [
  ['base 指向不存在的轮次', (first) => [{ head: HEAD, base: 'missing', prior: digestOf(first) }]],
  ['缺 prior 摘要', () => [{ head: HEAD, base: 'old' }]],
  ['跳过未关闭的阻塞轮直接接回更早一轮', (first, h) => {
    reviewRound(h, 'spec-r2', 'spec', { head: 'mid', base: 'old', prior: digestOf(first), outcome: 'block', openFindings: 1 });
    h.deps.specDigest = () => 'e'.repeat(64);
    return [{ id: 'spec-r3', head: HEAD, base: 'old', prior: digestOf(first) }];
  }],
]) {
  test(`S3 增量复审断链阻断：${title}`, () => {
    const h = startMmf();
    const e = evidence(h);
    write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'block', openFindings: 1 });
    for (const { id = 'spec-r2', extra = [], ...r } of rounds(e.files.spec, h)) reviewRound(h, id, 'spec', { outcome: 'pass', openFindings: 0, ...r }, extra);
    blocked(e.submit, 'review', 'review', /base/);
  });
}

test('S3 首轮缺结论或 Spec 首轮 skipped：后续 pass 也不能放行', () => {
  for (const outcome of [undefined, 'skipped']) {
    const h = startMmf();
    const e = evidence(h);
    const first = { ...read(e.files.spec), head: 'old', outcome, openFindings: 0 };
    if (outcome === undefined) delete first.outcome;
    write(e.files.spec, first);
    reviewRound(h, 'spec-r2', 'spec', { head: HEAD, base: 'old', prior: digestOf(e.files.spec), outcome: 'pass', openFindings: 0 });
    blocked(e.submit, 'review', 'review', /base/);
  }
});

test('S3 送审后改写上一轮结果：摘要不符即断链', () => {
  const h = startMmf();
  const e = evidence(h);
  write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'pass', openFindings: 0 });
  reviewRound(h, 'spec-r2', 'spec', { head: HEAD, base: 'old', prior: digestOf(e.files.spec), outcome: 'pass', openFindings: 0 });
  write(e.files.spec, { ...read(e.files.spec), outcome: 'block', openFindings: 1 });
  blocked(e.submit, 'review', 'review', /base/);
});

test('S3 断链后同 head 改派整段审查重起一条链，送审只认接得上的那条', () => {
  const h = startMmf();
  const e = evidence(h);
  write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'pass', openFindings: 0 });
  reviewRound(h, 'spec-r2', 'spec', { head: HEAD, base: 'old', prior: digestOf(e.files.spec), outcome: 'pass', openFindings: 0 });
  write(e.files.spec, { ...read(e.files.spec), outcome: 'block', openFindings: 1 });
  blocked(e.submit, 'review', 'review', /base/);
  const plan = h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
    '--review-scope', 'whole-change', '--axis', 'spec', '--label', '独立审查').output;
  assert.doesNotMatch(plan.review_prompt, /增量复审/);
  reviewRound(h, 'spec-full', 'spec', { head: HEAD, outcome: 'pass', openFindings: 0 });
  assert.equal(e.submit().stage, 'awaiting_merge');
});

test('S3 无新提交不重复派审，有新提交只派增量复审', () => {
  const h = startMmf();
  const plan = () => h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
    '--review-scope', 'whole-change', '--axis', 'spec', '--label', '独立审查').output;
  assert.doesNotMatch(plan().review_prompt, /增量复审/);
  reviewRound(h, 'spec-r1', 'spec', { head: 'h1' });
  const second = plan().review_prompt;
  assert.match(second, /增量复审[\s\S]*"base":"h1","prior":"[0-9a-f]{64}"/);
  reviewRound(h, 'spec-r2', 'spec', { head: HEAD, base: 'h1', prior: digestOf(`${path.resolve(h.ledger)}.spec-r1.json`) });
  assert.throws(plan, /已审过当前 head[\s\S]*先修复/);
  assert.doesNotThrow(() => h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
    '--review-scope', 'whole-change', '--axis', 'standards', '--label', '独立审查'));
});

test('S3 必需检查由编排器在当前 head 上求解，全部通过时不阻断送审', () => {
  const h = startMmf();
  const e = evidence(h);
  let asked;
  h.deps.requiredChecks = (_tree, head) => { asked = head; return [{ name: 'formal-verify-core', status: 'pass', reason: '' }]; };
  assert.equal(e.submit().stage, 'awaiting_merge');
  assert.equal(asked, HEAD);
});

for (const [status, owner, reason] of [
  ['fail', 'implement', '退出码 1'], ['stale', 'implement', '覆盖代码在最近一次确认后改过'],
  ['invalid', 'human', '覆盖记录被削弱（run 命令被改动），需人工确认（Type 1）'],
]) {
  test(`S3 必需检查 ${status} 阻断送审，归 ${owner}`, () => {
    const h = startMmf();
    const e = evidence(h);
    h.deps.requiredChecks = () => [{ name: 'formal-verify-core', status, reason }];
    blocked(e.submit, 'required-check', owner, /formal-verify-core/);
  });
}

test('S3 增量轮漏写 base 与 prior：不能冒充整段审查', () => {
  const h = startMmf();
  const e = evidence(h);
  write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'block', openFindings: 1 });
  reviewRound(h, 'spec-r2', 'spec', { head: HEAD, outcome: 'pass', openFindings: 0 });
  blocked(e.submit, 'review', 'review', /spec-r2 缺可核实/);
});

test('S3 派审后改写上一轮 head 并让本轮接到改写值：与登记范围不符即无效', () => {
  const h = startMmf();
  const e = evidence(h);
  write(e.files.spec, { ...read(e.files.spec), head: 'old', outcome: 'block', openFindings: 1 });
  const finish = h.leaf('review', 'spec-r2', 'spec');
  write(e.files.spec, { ...read(e.files.spec), head: 'later', outcome: 'pass', openFindings: 0 });
  write(`${path.resolve(h.ledger)}.spec-r2.json`, { lane: 'spec-r2', axis: 'spec', head: HEAD, base: 'later',
    prior: digestOf(e.files.spec), outcome: 'pass', openFindings: 0 });
  finish();
  blocked(e.submit, 'review', 'review', /spec-r2 缺可核实/);
});

test('S3 同轴审查在途时不再派同一轮', () => {
  const h = startMmf();
  h.leaf('review', 'spec-r1', 'spec');
  assert.throws(() => h.runAs('mmf-2', 'plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
    '--review-scope', 'whole-change', '--axis', 'spec', '--label', '独立审查'), /spec-r1 仍在进行/);
});

function blockTwice(h, axis = 'spec') {
  reviewRound(h, `${axis}-r1`, axis, { head: 'h1', outcome: 'block', openFindings: 1 });
  reviewRound(h, `${axis}-r2`, axis, { head: 'h2', base: 'h1', prior: digestOf(`${path.resolve(h.ledger)}.${axis}-r1.json`), outcome: 'block', openFindings: 1 });
}
const REVIEW_PLAN = ['plan', '--stage', 'review', '--issue', 'DD-850', '--epic', 'DD-725',
  '--review-scope', 'whole-change', '--axis', 'spec', '--label', '独立审查'];
const REPAIR_PLAN = ['plan', '--stage', 'repair', '--issue', 'DD-850', '--epic', 'DD-725', '--task', 'backend', '--label', '修复'];

test('S3 同轴在同一份 Spec 下连续两轮 block：第 3 轮复审和 Repair 都拒绝，Spec 改过才放行', () => {
  const h = startMmf();
  blockTwice(h);
  for (const args of [REVIEW_PLAN, REPAIR_PLAN]) {
    assert.throws(() => h.runAs('mmf-2', ...args), /spec 轴在同一份 Spec 下已连续 2 轮 block[\s\S]*to-mmf/);
  }
  h.deps.specDigest = () => 'e'.repeat(64);
  assert.doesNotThrow(() => h.runAs('mmf-2', ...REPAIR_PLAN));
  const third = h.runAs('mmf-2', ...REVIEW_PLAN).output;
  assert.match(third.review_prompt, /增量复审[\s\S]*"base":"h2"/);
  assert.match(third.review_prompt, /超出边界/);
});

test('S3 Spec 改过后又连续两轮 block：再次停下，旧 Spec 下的轮次不重复计入', () => {
  const h = startMmf();
  blockTwice(h);
  h.deps.specDigest = () => 'e'.repeat(64);
  reviewRound(h, 'spec-r3', 'spec', { head: 'h3', base: 'h2', prior: digestOf(`${path.resolve(h.ledger)}.spec-r2.json`), outcome: 'block', openFindings: 1 });
  assert.doesNotThrow(() => h.runAs('mmf-2', ...REPAIR_PLAN));
  reviewRound(h, 'spec-r4', 'spec', { head: 'h4', base: 'h3', prior: digestOf(`${path.resolve(h.ledger)}.spec-r3.json`), outcome: 'block', openFindings: 1 });
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /连续 2 轮 block/);
});

test('S3 裸 --premise-reviewed 不再放行：模型自报的开关不算证据', () => {
  const h = startMmf();
  blockTwice(h);
  assert.throws(() => h.runAs('mmf-2', ...REVIEW_PLAN, '--premise-reviewed'), /连续 2 轮 block/);
});

test('S3 MMF 分支已合入即冻结：拒绝 Repair，已合入 head 可补审；分支重置到主线后仍冻结，新提交不能送审', () => {
  const h = startMmf();
  h.deps.merged = () => HEAD;
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /已合入[\s\S]*Fix/);
  assert.doesNotThrow(() => h.runAs('mmf-2', ...REVIEW_PLAN));
  h.deps.merged = () => null;
  h.deps.landed = () => false;
  assert.throws(() => h.runAs('mmf-2', ...REVIEW_PLAN), /合入后又有新提交[\s\S]*Fix/);
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /已合入[\s\S]*Fix/);
});

test('S3 审过的 head 已进目标分支即冻结：分支合入后重置到主线再开发也拒绝 Repair', () => {
  const h = startMmf();
  reviewRound(h, 'spec-r1', 'spec', { head: 'h1', outcome: 'pass', openFindings: 0 });
  h.deps.merged = (_tree, heads) => heads.find(head => head === 'h1') ?? null;
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /h1[\s\S]*已合入|已合入[\s\S]*h1/);
});

test('S3 MMF 已确认合入（merge_confirmed）后拒绝 Repair', () => {
  const h = startMmf();
  const ledger = read(h.ledger);
  ledger.lanes.m2.status = 'merge_confirmed';
  write(h.ledger, ledger);
  assert.throws(() => h.runAs('mmf-2', ...REPAIR_PLAN), /已合入[\s\S]*Fix/);
});

test('旧账本无 review_scope 的历史 spec/standards 回执：当前头单轴 verifier 通过时放行，缺 verifier 或新版坏回执仍阻断', () => {
  const h = startMmf();
  const e = evidence(h, { axes: [] });
  const ledger = read(h.ledger);
  const legacyFile = (id) => `${path.resolve(h.ledger)}.${id}.json`;
  for (const [id, axis, head, prior] of [
    ['legacy-spec-1', 'spec', 'old-1', undefined],
    ['legacy-standards-1', 'standards', 'old-1', { closed: 10, scope: 'legacy object prior' }],
  ]) {
    const file = legacyFile(id);
    ledger.lanes[id] = {
      id,
      tag: 'Review',
      stage: 'review',
      status: 'done',
      group_key: 'epic-725',
      issue: 'DD-850',
      thread_id: `thread-${id}`,
      owner_thread: 'mmf-2',
      created_at: '2026-12-12T16:33:40.000Z',
      model_route: { key: `review.whole-change.${axis}` },
      result_file: file,
    };
    write(file, {
      lane: id,
      axis,
      head,
      base: '1d8560aa7e4cd0bcf61906962ff0a5c9448eaa47',
      ...(prior ? { prior } : {}),
      outcome: 'block',
      openFindings: 1,
    });
  }
  write(h.ledger, ledger);

  blocked(e.submit, 'review', 'review', /legacy-spec-1|verifier|spec/);

  reviewRound(h, 'verifier-v1', 'verifier', { head: HEAD, outcome: 'pass', openFindings: 0 });
  assert.equal(e.submit().stage, 'awaiting_merge');

  const h2 = startMmf();
  const e2 = evidence(h2, { axes: [] });
  reviewRound(h2, 'verifier-v1', 'verifier', { head: HEAD, outcome: 'pass', openFindings: 0 });
  const badFinish = h2.leaf('review', 'modern-spec-bad', 'spec');
  write(`${path.resolve(h2.ledger)}.modern-spec-bad.json`, {
    lane: 'modern-spec-bad',
    axis: 'spec',
    head: 'old-head',
    base: 'unexpected-base',
    outcome: 'pass',
    openFindings: 0,
  });
  badFinish();
  blocked(e2.submit, 'review', 'review', /modern-spec-bad 缺可核实/);
});

test('mmf_signoff 升级后子 MMF 收到人工确认可通过 handoff 唤醒总控，resolve 后消费水位且不破坏 scope_drift 禁交接', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const preview = 'http://127.0.0.1:4321';
  h.runAs('mmf-2', 'handoff', '--reason', 'mmf_signoff', '--summary', '预览已就绪', '--preview', preview);
  h.run('escalate', '--id', 'm2', '--kind', 'mmf_signoff', '--preview', preview, '--no-proxy-decisions', '--reason', '等待终审');

  // 尚未有新交接时保持静默（仅在 escalated 卡片出现，不进 needs_attention / stalled）
  const before = h.run('poll').output;
  assert.equal(before.escalated.length, 1);
  assert.deepEqual(before.needs_attention, []);

  // 用户在 MMF 线程直接确认后，MMF 必须能 handoff 唤醒总控，但账本仍保持 escalated / pending 直到总控 resolve
  const handed = h.runAs('mmf-2', 'handoff', '--reason', 'mmf_signoff', '--summary', '用户已在 MMF 线程确认 v1，请 resolve').output;
  assert.equal(handed.event_seq, 2);
  const afterHandoff = h.run('poll').output;
  assert.equal(afterHandoff.needs_attention.length, 1);
  assert.equal(afterHandoff.needs_attention[0].lane_id, 'm2');
  assert.equal(afterHandoff.needs_attention[0].event_seq, 2);
  assert.equal(afterHandoff.escalated.length, 1);
  assert.throws(() => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-778', '--waves', JSON.stringify([['DD-778']])), /mmf_signoff/);

  // 总控核验后执行 resolve，消费 handoff 水位并放行 mmf_signoff
  h.run('resolve', '--id', 'm2');
  const afterResolve = h.run('poll').output;
  assert.deepEqual(afterResolve.needs_attention, []);
  assert.deepEqual(afterResolve.escalated, []);
  const lane = h.run('list').output.lanes.find((l) => l.id === 'm2');
  assert.equal(lane.mmf_signoff.status, 'approved');
  assert.equal(lane.wake.acked_seq, 2);
  assert.equal(lane.wake.pending_handoff, null);
});

test('AEL 薄合同即使混带旧 Preview 双锁行，collectSpecChain 仍走 AEL 分支不误触发 SpecBodyDrift', () => {
  const { collectSpecChain } = require('../scripts/dev-dispatch.js');
  const specBody = [
    '## Problem Statement',
    'TempoLoom 首站闭环交付。',
    '',
    '## Done Means',
    '- done means 端到端测试通过并可在公开入口验收。',
    '',
    '## Dependencies',
    '- Repo: overseas-ai-loop',
    '- AEL: .ael/changes/mmf-1.k',
    `- UI: confirmed smyw-v3-index-b sha256:${'a'.repeat(64)}`,
    `- Preview: v1 sha256:${'b'.repeat(64)} spec-sha256:${'c'.repeat(64)}`,
    '- Blocked by: None',
    '- Blocks: None',
    '- 拆票依据: relay 契约票先冻结接口，行为票跨会话接力',
  ].join('\n');
  const contractBody = [
    'Kind: contract',
    'Owns: None',
    'Blocked by: None',
    '### What to build',
    '冻结数据库表与模块接口。',
    '### Acceptance criteria',
    '- [ ] 迁移与类型检查通过',
  ].join('\n');
  const behaviorBody = [
    'Kind: behavior',
    'Owns: None',
    'Blocked by: <issue id="f95443ce-10b6-4bad-a3b6-cf37f653282e" label="JB-962" href="https://linear.app/erplus/issue/JB-962/contract" />',
    '### What to build',
    '实现首站登录与账本隔离。',
    '### Acceptance criteria',
    '- [ ] 登录与跨产品拒读测试通过',
  ].join('\n');
  const issues = {
    'JB-960': { title: 'MMF-1', description: specBody, parent: 'JB-959', state: { type: 'started', name: 'In Progress' } },
    'JB-962': { title: 'Contract', description: contractBody, parent: 'JB-960', state: { type: 'started', name: 'Todo' } },
    'JB-963': { title: 'Auth', description: behaviorBody, parent: 'JB-960', state: { type: 'started', name: 'Todo' } },
  };
  const out = collectSpecChain('JB-960', { repo: '/tmp/nonexistent-repo' }, process.env, {
    readIssue: (id) => issues[id],
    childIssues: () => ['JB-962', 'JB-963'],
  });
  assert.equal(out.elastic, true);
  assert.equal(out.ael, '.ael/changes/mmf-1.k');
  assert.equal(out.hasUi, true);
  assert.deepEqual(out.waves, [['JB-962'], ['JB-963']]);
});

test('dispatch 核对历史子票的 Done 与落地提交后仅返回下一张待派发票', t => {
  const { h, git } = project(t);
  const contract = 'DD-851';
  const next = 'DD-852';
  h.deps.childIssues = () => [contract, next];
  h.deps.specChain = () => ({ elastic: true, ael: '.ael/changes/mmf.k',
    mode: 'sliced', tickets: [contract, next], waves: [[contract], [next]] });
  let completedState = { type: 'completed', name: 'Done' };
  h.deps.readIssue = issue => ({ state: issue === contract ? completedState : { type: 'started', name: 'In Progress' } });
  h.deps.landed = defaultDeps().landed;
  git('commit', '--allow-empty', '-qm', '完成 ' + contract);
  const completed = git('rev-parse', 'HEAD');
  git('branch', 'main');
  git('commit', '--allow-empty', '-qm', '仅集成分支 ' + contract);
  const unlanded = git('rev-parse', 'HEAD');
  approveSpecSignoff(h);
  const dispatch = (...args) => h.runAs('mmf-2', 'dispatch', '--spec', 'DD-850',
    '--waves', JSON.stringify([[contract], [next]]), ...args).output;
  assert.deepEqual(dispatch().missing_dev, [contract]);
  const before = readText(h.ledger);
  const receipt = (key, commit) => ['--completed', JSON.stringify({ [key]: commit })];
  assert.throws(() => dispatch(...receipt(contract, unlanded)), /DD-851/);
  assert.throws(() => dispatch(...receipt(next, completed)), /DD-852/);
  assert.throws(() => dispatch(...receipt('DD-999', completed)), /DD-999/);
  assert.equal(readText(h.ledger), before);
  const recovered = dispatch(...receipt(contract, completed));
  assert.deepEqual(recovered.completed, { [contract]: completed });
  assert.deepEqual(recovered.missing_dev, [next]);
  assert.deepEqual(dispatch().missing_dev, [next]);
  assert.deepEqual(h.run('poll', '--full').output.dispatch_diagnostics[0].missing_dev, [next]);
  assert.throws(() => h.runAs('mmf-2', 'plan', '--stage', 'dev', '--issue', contract), /已核对落地/);
  completedState = { type: 'backlog', name: 'Backlog' };
  assert.throws(() => dispatch(), /DD-851.*Backlog/);
  assert.deepEqual(dispatch('--completed', '{}').missing_dev, [contract]);
  assert.deepEqual(h.calls.sync, [['DD-850', 'started']]);
});

test('ACL: 历史 ledger.json 含旧 spec_signoff / spec_align 字段时无损归一化并可正常 poll 与 resolve', () => {
  const h = harness();
  planAndRegisterMmf(h);
  const raw = read(h.ledger);
  const lane = raw.lanes.m2;
  delete lane.mmf_signoff;
  delete lane.mmf_align;
  lane.status = 'escalated';
  lane.escalated_kind = 'spec_signoff';
  lane.escalated_reason = '历史在途账本';
  lane.spec_signoff = { status: 'pending', preview: 'http://127.0.0.1:50254/__smyw/', decisions: ['d1'], requested_at: '2026-12-15T05:45:27.747Z' };
  lane.spec_align = { replies: 1, max_replies: 6, stall_count: 1, max_stalls: 2, last_progress: 'v1' };
  lane.proxy_decisions = [{ round: 1, mode: 'spec-align', decision: 'd1', note: null, at: '2026-12-15T05:41:18.240Z' }];
  write(h.ledger, raw);

  const polled = h.run('poll').output;
  assert.equal(polled.escalated.length, 1);
  assert.equal(polled.escalated[0].kind, 'mmf_signoff');
  assert.equal(polled.escalated[0].preview, 'http://127.0.0.1:50254/__smyw/');

  h.run('resolve', '--id', 'm2');
  const resolved = h.run('list').output.lanes.find((l) => l.id === 'm2');
  assert.equal(resolved.status, 'active');
  assert.equal(resolved.mmf_signoff.status, 'approved');
  assert.equal(resolved.mmf_align.stall_count, 0);
  assert.equal(resolved.proxy_decisions[0].mode, 'mmf-align');
  assert.equal('spec_signoff' in resolved, false);
  assert.equal('spec_align' in resolved, false);
});

test('worker-dispatch bridge: 单张子票拆为多个并行 Dev 切片时，先完工切片不提前关闭父子票，全部完工后才置 done', () => {
  const h = harness();
  const mmfPlan = planAndRegisterMmf(h, { issue: 'DD-850' });
  assert.match(mmfPlan.callback_prompt, /worker-dispatch/);
  assert.match(mmfPlan.callback_prompt, /Local Action Check/);

  const p1 = h.runAs('mmf-2', 'plan', '--stage', 'dev', '--issue', 'DD-965', '--epic', 'DD-725',
    '--task', 'implement', '--label', '样式令牌').output;
  const p2 = h.runAs('mmf-2', 'plan', '--stage', 'dev', '--issue', 'DD-965', '--epic', 'DD-725',
    '--task', 'implement', '--label', '主体交互').output;
  h.threads['dev-s1'] = subThread('mmf-2', p1.group.id, p1.title, p1.launch_args.target, { worktreePath: '/wt/s1' });
  h.threads['dev-s2'] = subThread('mmf-2', p2.group.id, p2.title, p2.launch_args.target, { worktreePath: '/wt/s2' });

  h.runAs('mmf-2', 'register', '--id', 'dd965-s1', '--plan-id', p1.plan_id, '--task-id', 'task-s1', '--child', 'dev-s1',
    '--issue', 'DD-965', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'feat/m2');
  h.runAs('mmf-2', 'register', '--id', 'dd965-s2', '--plan-id', p2.plan_id, '--task-id', 'task-s2', '--child', 'dev-s2',
    '--issue', 'DD-965', '--epic', 'DD-725', '--stage', 'dev', '--repo', '/repo', '--base', 'feat/m2');

  const doneCount = () => h.calls.sync.filter(([issue, target]) => issue === 'DD-965' && target === 'done').length;
  const beforeDone = doneCount();
  h.runAs('mmf-2', 'set-stage', '--id', 'dd965-s1', '--stage', 'done');
  assert.equal(doneCount(), beforeDone);

  h.runAs('mmf-2', 'set-stage', '--id', 'dd965-s2', '--stage', 'done');
  assert.equal(doneCount(), beforeDone + 1);
});

test('MMF awaiting_merge 交接强制校验 --mmf-plan 并透传结构化路径给 set-stage，已送审重交接允许省略', () => {
  const h = harness();
  const mmfPlan = planAndRegisterMmf(h, { issue: 'DD-850' });
  assert.match(mmfPlan.callback_prompt, /--mmf-plan/);
  deliverUnsplit(h, mmfPlan, 'DD-850');
  const { plan, compare } = evidence(h);
  const badPlan = path.join(path.dirname(plan), 'bad-plan.json');
  write(badPlan, { input: {} });

  const before = readText(h.ledger);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--summary', 'MR #17 已就绪'), /--mmf-plan/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--mmf-plan', '/tmp/nonexistent-plan.json', '--summary', 'MR #17'), /input\.mmf/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--mmf-plan', badPlan, '--summary', 'MR #17'), /input\.mmf/);
  assert.throws(() => h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--mmf-plan', plan, '--compare', '/tmp/nonexistent-compare.json', '--summary', 'MR #17'), /--compare/);
  assert.equal(readText(h.ledger), before);

  const handed = h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--mmf-plan', plan, '--compare', compare, '--summary', 'MR #17 待送审').output;
  assert.equal(handed.mmf_plan, path.resolve(plan));
  assert.equal(handed.compare, path.resolve(compare));

  const polled = h.run('poll').output;
  assert.equal(polled.needs_attention[0].mmf_plan, path.resolve(plan));
  assert.equal(polled.needs_attention[0].compare, path.resolve(compare));

  const submitted = h.run('set-stage', '--id', 'm2', '--stage', 'awaiting_merge').output;
  assert.equal(submitted.stage, 'awaiting_merge');
  assert.equal(submitted.dispatch.planFile, path.resolve(plan));

  h.run('escalate', '--id', 'm2', '--kind', 'merge_signoff', '--reason', '等待人工合入确认');
  const rehanded = h.runAs('mmf-2', 'handoff', '--reason', 'awaiting_merge', '--summary', '用户已在页面确认，请 resolve').output;
  assert.equal(rehanded.reason, 'awaiting_merge');
  assert.equal('mmf_plan' in rehanded, false);
});

test('独立 Fix awaiting_merge 交接不要求 --mmf-plan', () => {
  const h = harness();
  seedFix(h);
  const handed = h.runAs('fix', 'handoff', '--reason', 'awaiting_merge', '--summary', '修复已就绪').output;
  assert.equal(handed.reason, 'awaiting_merge');
});

test('配置 executor 时 MMF 计划强制转发：回调写入执行合同，登记校验合同，开发切片只接受执行 task', () => {
  EXECUTORS.backend = 'implement';
  try {
    const h = harness();
    const plan = planAndRegisterMmf(h);
    assert.deepEqual(plan.execution, { mode: 'delegate', task: 'implement' });
    assert.match(plan.callback_prompt, /执行转发合同/);
    assert.match(plan.callback_prompt, /--task implement/);
    assert.doesNotMatch(plan.callback_prompt, /只有 plan\.json 的 breakeven/);
    const args = ['--stage', 'dev', '--issue', 'DD-778', '--epic', plan.group.key];
    assert.throws(() => h.runAs('mmf-2', 'plan', ...args, '--task', 'backend', '--label', '切片'), /必须用 --task implement/);
    const dev = h.runAs('mmf-2', 'plan', ...args, '--task', 'implement', '--label', '切片').output;
    assert.equal(dev.model_route.key, 'work.implement');

    const bare = harness();
    const again = bare.run('plan', '--stage', 'mmf', '--task', 'backend', '--seq', '3', '--issue', 'DD-779', '--epic', 'DD-725', '--label', '无合同', '--group-label', '经营MVP').output;
    bare.threads[EPIC_OWNER] = topThread(again.group.id, '[Coord] DD-725 经营MVP');
    bare.threads['mmf-3'] = topThread(again.group.id, again.title, {
      firstUserText: again.callback_prompt.replace(/ 执行转发合同.*?不得改由自己实现。/, ''),
      providerInstanceId: again.launch_args.modelSelection.instanceId, model: again.launch_args.modelSelection.model,
    });
    assert.throws(() => bare.run('register', '--plan-id', again.plan_id, '--id', 'm3', '--task-id', 't3', '--child', 'mmf-3', '--issue', 'DD-779',
      '--epic', 'DD-725', '--stage', 'mmf', '--seq', '3', '--repo', '/repo', '--base', 'main'), /缺少执行转发合同/);
  } finally {
    delete EXECUTORS.backend;
  }
});

test('未配置 executor 时 MMF 自己执行，保留 breakeven 判断', () => {
  const plan = planAndRegisterMmf(harness());
  assert.deepEqual(plan.execution, { mode: 'direct' });
  assert.doesNotMatch(plan.callback_prompt, /执行转发合同/);
  assert.match(plan.callback_prompt, /只有 plan\.json 的 breakeven/);
});

test('被 agent 派出却未登记的线程不能再 plan 顶层 Fix，杜绝一票两会话（DD-976 回放）', () => {
  const h = harness();
  const plan = () => h.runAs('coord-976', 'plan', '--stage', 'fix', '--issue', 'DD-976', '--task', 'backend', '--label', '桌面兼容', '--group-label', '部署桌面');
  h.threads['coord-976'] = { ...topThread(null, 'DD-976', { firstUserText: '按 bug-fix 流程处理 DD-976，先执行 plan --stage fix 登记' }), createdBy: 'agent' };
  assert.throws(plan, /未登记为 lane.*直接在本线程完成工作/);
  h.threads['coord-976'].createdBy = 'user';
  assert.equal(plan().output.stage, 'fix');
});

test('Epic 规划不再起独立会话：plan --stage epic 指回总控本线程（epic-91 回放）', () => {
  const h = harness();
  assert.throws(() => h.run('plan', '--stage', 'epic', '--issue', '#91', '--label', '搜索进攻', '--group-label', '搜索进攻'),
    /总控在本线程直接执行 to-epic/);
});

test('reads Refresh state from the home declared by the CLI shim when no home env is set', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-home-'));
  t.after(() => fs.rmSync(home, { recursive: true }));
  fs.mkdirSync(path.join(home, 'bin'));
  fs.mkdirSync(path.join(home, 'userdata'));
  const cli = path.join(home, 'bin', 'refresh');
  fs.writeFileSync(cli, `#!/bin/sh\nexport T3CODE_CLI_PATH='${cli}'\nhome='${home}'\nexport T3CODE_HOME="\${T3CODE_HOME:-$home}"\n`);
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(home, 'userdata', 'statev2.sqlite'));
  t.after(() => db.close());
  db.exec('CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT, archived_at TEXT, deleted_at TEXT)');
  db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?,?,NULL,NULL)')
    .run('fix', JSON.stringify({ settledOverride: null, settledAt: null, unsettledAt: '2026-12-16T16:44:57.954Z' }));
  assert.deepEqual([...defaultDeps().unsettledThreads(['fix'], { T3CODE_CLI_PATH: cli })], ['fix']);
});
