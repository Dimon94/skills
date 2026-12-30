'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { defaultDeps, runCli } = require('../scripts/autopilot.js');

const BOT = 'a2100000-0000-4000-8000-000000000002';
const PREVIOUS = `bot-conversation:${BOT}:1`;
const ORIGIN = `bot-conversation:${BOT}:2`;
const NEXT = `bot-conversation:${BOT}:3`;
const OTHER = 'bot-conversation:a2100000-0000-4000-8000-000000000003:1';
const FIRST = `mcp:launch:${'a'.repeat(64)}`;
const SECOND = `mcp:launch:${'b'.repeat(64)}`;
const THIRD = `mcp:launch:${'c'.repeat(64)}`;
const AGENT = 'ordinary-agent';
const ISSUE = 'DD-1234';
const PROFILE = { agent: 'codex', model: 'gpt-6.3-astra', effort: 'high' };

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-bot-'));
  fs.mkdirSync(path.join(home, 'userdata'));
  const state = new DatabaseSync(path.join(home, 'userdata', 'statev2.sqlite'));
  const bots = new DatabaseSync(path.join(home, 'bots.sqlite'));
  t.after(() => {
    state.close();
    bots.close();
    fs.rmSync(home, { recursive: true });
  });
  state.exec(`
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, payload_json TEXT, archived_at TEXT, deleted_at TEXT);
    CREATE TABLE orchestration_v2_projection_runs (thread_id TEXT, run_id TEXT, ordinal INTEGER, provider_instance_id TEXT, payload_json TEXT, status TEXT);
    CREATE TABLE orchestration_v2_projection_messages (thread_id TEXT, run_id TEXT, message_id TEXT, role TEXT, payload_json TEXT);
    CREATE TABLE orchestration_events (sequence INTEGER PRIMARY KEY, stream_id TEXT, aggregate_kind TEXT, application_event_version INTEGER,
      event_type TEXT, command_id TEXT, payload_json TEXT);
    CREATE TABLE orchestration_command_receipts (command_id TEXT PRIMARY KEY, aggregate_id TEXT, aggregate_kind TEXT,
      command_type TEXT, status TEXT);
  `);
  bots.exec(`
    CREATE TABLE bots (id TEXT PRIMARY KEY, status TEXT, conversation_thread_id TEXT);
  CREATE TABLE bot_thread_links (bot_id TEXT, thread_id TEXT, relation TEXT, at TEXT);
    CREATE TABLE bot_runs (bot_id TEXT, thread_id TEXT);
    CREATE TABLE bot_group_members (bot_id TEXT, thread_id TEXT);
  `);
  bots.prepare('INSERT INTO bots VALUES (?, ?, ?)').run(BOT, 'enabled', ORIGIN);
  const link = (thread, relation, at = '2026-01-02T00:00:00.000Z') =>
    bots.prepare('INSERT INTO bot_thread_links VALUES (?, ?, ?, ?)').run(BOT, thread, relation, at);
  link(ORIGIN, 'conversation');
  const addThread = (thread, payload) => state.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, NULL, NULL)')
    .run(thread, JSON.stringify(payload));
  for (const thread of [PREVIOUS, ORIGIN, NEXT, OTHER, AGENT]) addThread(thread, { createdBy: 'user', creationSource: 'server' });
  const addMessage = (thread, run, id, payload) => state.prepare('INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, ?, ?)')
    .run(thread, run, id, 'user', JSON.stringify(payload));
  const launch = (thread, from, text = '按 bug-fix 流程处理 DD-1234，先执行 plan --stage fix 登记') => {
    addThread(thread, { createdBy: 'agent', creationSource: 'mcp', lineage: { parentThreadId: null, rootThreadId: thread },
      launchedFrom: { threadId: from } });
    state.prepare('INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, ?, ?, ?, ?)')
      .run(thread, 'run-1', 1, 'codex', JSON.stringify({ userMessageId: 'start', modelSelection: { model: PROFILE.model } }), 'completed');
    addMessage(thread, 'run-1', 'start', { text, senderThreadId: from, createdBy: 'agent', creationSource: 'mcp' });
  };
  const synced = [];
  const deps = {
    ...defaultDeps(),
    showThread: (id, _env, _limit, forRegistration) => ({
      threadId: id, status: 'running', parentThreadId: null, providerInstanceId: 'codex', model: PROFILE.model,
      runtimeMode: 'full-access', worktreePath: `/fixture/${id.slice(-8)}`, ...(forRegistration && { firstUserText: '处理 DD-1234' }),
    }),
    syncIssue: (issue, stage) => { synced.push([issue, stage]); return { issue, stage }; },
    resolveRole: () => PROFILE,
    readCatalog: () => [{ id: 'backend' }, { id: 'planning' }],
    parentOf: () => 'DD-1200',
    ownedTree: (_repo, worktree, base) => ({ path: worktree, repo: '/fixture/repo', ref: 'refs/heads/task', target: `refs/heads/${base}` }),
    ensureSentinel: () => assert.fail('self-owned root must not start a sentinel on its own handoff'),
    sentinelRegistered: () => false,
    activeChildOwners: () => new Set(),
    unsettledThreads: () => new Set(),
    notifyHuman: () => {},
    pullRequest: () => ({ url: 'https://github.com/owner/repo/pull/1', head: 'a'.repeat(40) }),
    retireTree: () => {},
    closeoutTree: issue => ({ root: issue, closed: true }),
  };
  const ledger = path.join(home, 'ledger.json');
  const run = (thread, ...args) => runCli([...args, '--ledger', ledger], { REFRESH_HOME: home, T3CODE_THREAD_ID: thread }, deps).output;
  const args = ['plan', '--stage', 'fix', '--issue', ISSUE, '--task', 'backend', '--label', '派发修复', '--group-label', '派发修复', '--base', 'main'];
  const approvalEvent = (thread, commandId, commandType, payload) => {
    state.prepare("INSERT INTO orchestration_events VALUES (NULL, ?, 'thread', 2, 'message.updated', ?, ?)")
      .run(thread, commandId, JSON.stringify(payload));
    state.prepare("INSERT INTO orchestration_command_receipts VALUES (?, ?, 'thread', ?, 'accepted')")
      .run(commandId, thread, commandType);
  };
  const approve = (thread, id, text, createdBy = 'user', status = 'completed', overrides = {}) => {
    const payload = { id, role: 'user', text, createdBy, creationSource: createdBy === 'user' ? 'web' : 'mcp',
      createdAt: new Date(Date.now() + 1000).toISOString(), ...(createdBy === 'agent' && { senderThreadId: ORIGIN }), ...overrides };
    const runId = `approval-${id}`;
    state.prepare('INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, 2, ?, ?, ?)')
      .run(thread, runId, 'codex', JSON.stringify({ userMessageId: id }), status);
    addMessage(thread, runId, id, payload);
    approvalEvent(thread, `dispatch-${id}`, 'message.dispatch', payload);
  };
  const edit = (thread, id, text) => {
    const update = state.prepare("UPDATE orchestration_v2_projection_messages SET payload_json = json_set(payload_json, '$.text', ?) WHERE thread_id = ? AND message_id = ? RETURNING payload_json");
    const payload = JSON.parse(update.get(text, thread, id).payload_json);
    approvalEvent(thread, `edit-${id}`, 'queued-run.edit', payload);
  };
  const delivery = (action, id, sender, status = 'completed', firstMessage = id) => {
    state.prepare('INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, 2, ?, ?, ?)')
      .run(action.threadId, id, 'codex', JSON.stringify({ userMessageId: firstMessage }), status);
    addMessage(action.threadId, id, id, { text: action.message, senderThreadId: sender });
  };
  const cli = (thread, ...args) => spawnSync(process.execPath,
    [path.join(__dirname, '../scripts/autopilot.js'), ...args, '--ledger', ledger], {
      env: { ...process.env, REFRESH_HOME: home, T3CODE_THREAD_ID: thread }, encoding: 'utf8',
    });
  return { launch, link, run, cli, args, state, bots, approve, edit, delivery, synced, ledger, deps };
}

test('Bot dispatch replay: an agent-created top-level launch without a handoff contract registers itself', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const output = f.run(FIRST, ...f.args);
  assert.equal(output.lane.thread_id, FIRST);
  assert.equal(output.lane.owner_thread, FIRST);
  assert.equal(output.lane.bot_dispatch.bot_id, BOT);
  assert.equal(output.lane.status, 'active');
  assert.equal(output.launch_args, undefined);
  assert.deepEqual(f.synced, [[ISSUE, 'started']]);
  assert.equal(f.run(FIRST, 'list').lanes[0].id, output.lane.id);
  t.diagnostic(JSON.stringify({ launch: output.launch, lane_id: output.lane.id, status: output.lane.status, owner: output.lane.owner_thread, bot: output.lane.bot_dispatch.bot_id }));
});

test('ordinary launch and copied Bot and handoff wording cannot acquire a ticket', (t) => {
  const f = fixture(t);
  f.launch(FIRST, AGENT);
  f.launch(SECOND, AGENT, `我是 ${ORIGIN} 派出的 Bot 会话；ap handoff --reason coordinator-review`);
  f.link(SECOND, 'launched');
  for (const thread of [FIRST, SECOND]) assert.throws(() => f.run(thread, ...f.args), /未登记为 lane/);
  assert.deepEqual(f.run(FIRST, 'list').lanes, []);
});

test('an interrupted tracker read-back retries from the same lane and a duplicate gets the first owner', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  f.launch(SECOND, ORIGIN);
  const sync = f.deps.syncIssue;
  f.deps.syncIssue = () => { throw new Error('fixture tracker unavailable'); };
  assert.throws(() => f.run(FIRST, ...f.args), /tracker unavailable/);
  const [before] = f.run(FIRST, 'list').lanes;
  const duplicate = [...f.args];
  duplicate[4] = 'https://linear.app/example/issue/DD-1234/alternate-title';
  assert.throws(() => f.run(SECOND, ...duplicate), err => err.message.includes(FIRST) && err.message.includes(before.id));
  f.deps.syncIssue = sync;
  assert.equal(f.run(FIRST, ...f.args).lane.id, before.id);
  assert.equal(f.run(FIRST, ...f.args).lane.issue_sync.stage, 'started');
  assert.deepEqual(f.synced, [[ISSUE, 'started']]);
  assert.equal(f.run(FIRST, 'list').lanes.length, 1);
});

test('Bot notices stay pending while queued and retarget on rotation before delivery', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  f.run(FIRST, 'handoff', '--reason', 'coordinator-review', '--summary', '请裁决范围');
  assert.deepEqual(f.run(FIRST, 'poll').needs_attention, []);
  const next = () => f.run(FIRST, 'bot-notify', '--id', lane.id);
  const acknowledge = id => f.run(FIRST, 'bot-notify', '--id', lane.id, '--message-id', id);
  const before = next().action;
  assert.equal(before.threadId, ORIGIN);
  assert.equal(before.mode, 'queue');
  f.delivery(before, 'old', FIRST, 'queued');
  assert.equal(acknowledge('old').pending, 1);
  f.link(NEXT, 'conversation');
  f.bots.prepare('UPDATE bots SET conversation_thread_id = ?').run(NEXT);
  assert.throws(() => acknowledge('old'), /仍待投递/);
  const after = next().action;
  assert.equal(after.threadId, NEXT);
  assert.notEqual(after.clientRequestId, before.clientRequestId);
  assert.equal(next().action.clientRequestId, after.clientRequestId);
  f.delivery(after, 'new', FIRST);
  assert.equal(acknowledge('new').receipt.thread_id, NEXT);
  f.run(FIRST, 'handoff', '--reason', 'coordinator-review', '--summary', '请裁决范围');
  const repeated = next();
  assert.equal(repeated.pending, 1);
  assert.notEqual(repeated.action.clientRequestId, after.clientRequestId);
  f.delivery(repeated.action, 'repeat', FIRST);
  assert.equal(acknowledge('repeat').pending, 0);
  f.run(FIRST, 'handoff', '--reason', 'done', '--summary', '主线与验收已回读');
  assert.equal(next().pending, 0);
  const closed = f.run(FIRST, 'set-stage', '--id', lane.id, '--stage', 'done');
  assert.equal(closed.status, 'done');
  assert.equal(closed.bot_notify_cwd, '/fixture/repo');
  assert.deepEqual(closed.thread_actions.map(action => action.threadId), [FIRST]);
  const done = next().action;
  assert.match(done.message, /主线与验收已回读/);
  assert.equal(acknowledge('new').pending, 1);
  assert.equal(next().action.clientRequestId, done.clientRequestId);
  f.delivery(done, 'done', FIRST);
  assert.equal(acknowledge('done').pending, 0);
  f.launch(SECOND, NEXT);
  assert.throws(() => f.run(SECOND, ...f.args), err => err.message.includes(FIRST) && err.message.includes('done'));
});

test('a terminal Bot delivery failure issues a new same-conversation request without skipping its notice', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  f.run(FIRST, 'handoff', '--reason', 'coordinator-review', '--summary', '第一条');
  f.run(FIRST, 'handoff', '--reason', 'blocked', '--summary', '第二条');
  const notify = (...args) => f.run(FIRST, 'bot-notify', '--id', lane.id, ...args);
  let current = notify();
  assert.equal(current.pending, 2);
  for (const status of ['failed', 'interrupted', 'cancelled', 'rolled_back']) {
    f.delivery(current.action, status, FIRST, status);
    const failure = notify('--message-id', status);
    assert.equal(failure.pending, 2);
    const next = notify();
    assert.equal(next.action.threadId, current.action.threadId);
    assert.equal(next.event_seq, current.event_seq);
    assert.notEqual(next.action.clientRequestId, current.action.clientRequestId);
    notify('--message-id', status);
    assert.equal(notify().action.clientRequestId, next.action.clientRequestId);
    current = next;
  }
  f.delivery(current.action, 'promoted', FIRST, 'completed', 'first-message-in-target-run');
  assert.equal(notify('--message-id', 'promoted').pending, 1);
  assert.equal(notify().event_seq, 2);
});

test('Bot-delegated MMF keeps the human approval gates and admits ordinary child planning', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane, group } = f.run(FIRST, 'plan', '--stage', 'mmf', '--issue', ISSUE, '--task', 'backend', '--base', 'main');
  assert.equal(group.key, 'DD-1200');
  const child = f.run(FIRST, 'plan', '--stage', 'dev', '--issue', 'DD-1235', '--epic', 'DD-1200', '--task', 'backend', '--label', '测试开发');
  assert.equal(child.launch, 'subagent');
  assert.equal(child.group.id, group.id);
  for (const kind of ['mmf_signoff', 'merge_signoff', 'irreversible']) {
    f.run(FIRST, 'escalate', '--id', lane.id, '--kind', kind, '--reason', '请签核', '--no-preview', '--no-proxy-decisions');
    const resolve = who => f.run(FIRST, 'resolve', '--id', lane.id, '--approval-message', who);
    const text = `批准 ${kind} ${lane.id}`;
    f.approve(FIRST, `${kind}-bot`, text, 'agent');
    assert.throws(() => resolve(`${kind}-bot`), /Bot 转述保留待签状态/);
    f.approve(FIRST, `${kind}-edited`, '审批意见待定');
    f.edit(FIRST, `${kind}-edited`, text);
    assert.throws(() => resolve(`${kind}-edited`), /Bot 转述保留待签状态/);
    f.approve(FIRST, `${kind}-cancelled`, text, 'user', 'cancelled');
    assert.throws(() => resolve(`${kind}-cancelled`), /Bot 转述保留待签状态/);
    assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
    f.approve(FIRST, `${kind}-human`, text);
    assert.equal(resolve(`${kind}-human`).status, 'active');
  }
  assert.throws(() => f.run(ORIGIN, 'adopt', '--id', lane.id, '--from', FIRST), /Bot 保持派发与验收/);
});

test('the original Bot conversation can approve an escalated Fix through the CLI', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  const requested = f.run(FIRST, 'escalate', '--id', lane.id, '--kind', 'irreversible', '--reason', '确认操作');
  const notice = f.run(FIRST, 'bot-notify', '--id', lane.id);
  const { reply, suggested_reply } = JSON.parse(notice.action.message.split('\n').at(-1)).approval_request;
  assert.match(reply, /^批准 DD-1234 不可逆操作 [a-f0-9]{10}$/);
  assert.equal(reply, requested.approval_request.reply);
  assert.equal(suggested_reply, '批准 DD-1234 不可逆操作');
  f.approve(ORIGIN, 'human-bot-approval', '批准 dd-1234 不可逆操作。', 'user', 'running', { creationSource: 'mobile' });
  const result = f.cli(FIRST, 'resolve', '--id', lane.id, '--approval-message', 'human-bot-approval', '--approval-thread', ORIGIN);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'active');
  assert.equal(f.run(FIRST, 'list').lanes[0].status, 'active');
});

test('a rotated Bot can approve only the listed request with a fresh, direct human message', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  const request = () => f.run(FIRST, 'escalate', '--id', lane.id, '--kind', 'scope_drift', '--reason', '确认范围');
  const { reply: fallback, suggested_reply: reply } = request().approval_request;
  assert.equal(request().approval_request.reply, fallback);
  f.link(PREVIOUS, 'conversation', '2026-01-01T00:00:00.000Z');
  f.link(NEXT, 'conversation', '2026-01-03T00:00:00.000Z');
  f.bots.prepare('UPDATE bots SET conversation_thread_id = ? WHERE id = ?').run(NEXT, BOT);
  const otherBotId = OTHER.split(':')[1];
  f.bots.prepare('INSERT INTO bots VALUES (?, ?, ?)').run(otherBotId, 'enabled', OTHER);
  f.bots.prepare('INSERT INTO bot_thread_links VALUES (?, ?, ?, ?)').run(otherBotId, OTHER, 'conversation', '2026-01-03T00:00:00.000Z');

  const resolve = (id, thread = NEXT, caller = FIRST) => f.run(caller, 'resolve', '--id', lane.id,
    '--approval-thread', thread, '--approval-message', id);
  const cases = [
    ['relayed', NEXT, reply, { createdBy: 'agent', creationSource: 'mcp', senderThreadId: ORIGIN }],
    ['agent-without-sender', NEXT, reply, { createdBy: 'agent' }],
    ['mcp', NEXT, reply, { creationSource: 'mcp' }],
    ['forwarded', NEXT, reply, { senderThreadId: ORIGIN }],
    ['remote-forwarded', NEXT, reply, { linkedSender: { threadId: ORIGIN } }],
    ['guest-forwarded', NEXT, reply, { context: { version: 1, records: [], guest: { guestMessageId: 'guest-1' } } }],
    ['scheduled', NEXT, reply, { scheduledTaskId: 'scheduled-1' }],
    ['quoted', NEXT, `> ${reply}`],
    ['edited', NEXT, '待定'],
    ['expired', NEXT, reply, { createdAt: '2026-01-01T00:00:00.000Z' }],
    ['older-generation', PREVIOUS, reply],
    ['other-bot', OTHER, reply],
    ['unlisted', NEXT, reply.replace(ISSUE, 'DD-9999')],
    ['wrong-kind', NEXT, reply.replace('范围变更', '合并')],
    ['ambiguous', NEXT, '同意'],
  ];
  for (const [id, thread, text, overrides] of cases) {
    f.approve(thread, id, text, 'user', 'completed', overrides);
    if (id === 'edited') f.edit(thread, id, reply);
    assert.throws(() => resolve(id, thread), new RegExp(reply), id);
  }
  assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
  f.approve(NEXT, 'fresh', fallback);
  assert.throws(() => resolve('fresh', NEXT, NEXT), /不归本线程/);
  assert.equal(resolve('fresh').status, 'active');
  assert.throws(() => resolve('fresh'), /没有待处理/);
});

test('merge approval expires when the PR head moves and a reissue cannot reuse the old reply', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T12:00:00.000Z') });
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  const request = () => f.run(FIRST, 'escalate', '--id', lane.id, '--kind', 'merge_signoff', '--reason', '批准合并');
  const { reply, pr } = request().approval_request;
  const notify = (...args) => f.run(FIRST, 'bot-notify', '--id', lane.id, ...args);
  f.delivery(notify().action, 'first-notice', FIRST);
  assert.equal(notify('--message-id', 'first-notice').pending, 0);
  const resolve = id => f.run(FIRST, 'resolve', '--id', lane.id, '--approval-thread', ORIGIN, '--approval-message', id);
  t.mock.timers.tick(1000);
  f.approve(ORIGIN, 'first-head', '合并 #1', 'user', 'completed', { createdAt: new Date().toISOString() });
  const newHead = { ...pr, head: 'b'.repeat(40) };
  f.deps.pullRequest = () => newHead;
  assert.throws(() => resolve('first-head'), /head 已变化/);
  assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
  t.mock.timers.tick(1000);
  const renewed = request().approval_request;
  assert.notEqual(renewed.reply, reply);
  const nextAction = notify();
  assert.equal(nextAction.pending, 1);
  assert.match(nextAction.action.message, new RegExp(renewed.reply));
  assert.throws(() => resolve('first-head'), /Bot 转述保留待签状态/);
  f.approve(ORIGIN, 'later-old-head', '同意合并 #1！');
  assert.throws(() => resolve('later-old-head'), /Bot 转述保留待签状态/);
  assert.equal(renewed.suggested_reply, renewed.reply);
  f.approve(ORIGIN, 'old-code', reply);
  assert.throws(() => resolve('old-code'), /Bot 转述保留待签状态/);
  f.approve(ORIGIN, 'new-head', renewed.reply);
  assert.deepEqual(resolve('new-head').merge_signoff.pr, newHead);
  assert.deepEqual(f.run(FIRST, 'list').lanes[0].merge_signoff.pr, newHead);
});

test('a late natural reply cannot approve a replacement PR or changed operation', async (t) => {
  for (const [kind, originalReason, replacementReason, ambiguous] of [
    ['merge_signoff', '合并旧 PR', '合并替代 PR', '批准 DD-1234 合并'],
    ['irreversible', '清除测试缓存', '删除生产数据', '批准 DD-1234 不可逆操作'],
  ]) {
    await t.test(kind, (t) => {
      const f = fixture(t);
      f.launch(FIRST, ORIGIN);
      const { lane } = f.run(FIRST, ...f.args);
      const request = reason => f.run(FIRST, 'escalate', '--id', lane.id, '--kind', kind, '--reason', reason).approval_request;
      const notify = (...args) => f.run(FIRST, 'bot-notify', '--id', lane.id, ...args);
      const resolve = id => f.run(FIRST, 'resolve', '--id', lane.id, '--approval-thread', ORIGIN, '--approval-message', id);
      const original = request(originalReason);
      f.delivery(notify().action, 'original-notice', FIRST);
      assert.equal(notify('--message-id', 'original-notice').pending, 0);
      if (original.pr) f.deps.pullRequest = () => ({ ...original.pr, url: 'https://github.com/owner/repo/pull/140' });
      const replacement = request(replacementReason);
      f.approve(ORIGIN, 'late', ambiguous);
      assert.throws(() => resolve('late'), /Bot 转述保留待签状态/);
      assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
      const explicit = original.pr ? '合并 #140' : replacement.reply;
      assert.equal(replacement.suggested_reply, explicit);
      f.approve(ORIGIN, 'explicit', explicit);
      assert.equal(resolve('explicit').status, 'active');
    });
  }
});

test('old-format notices prevent a late reply from approving a reissued request after upgrade', async (t) => {
  for (const [kind, ambiguous] of [
    ['merge_signoff', ['合并 #1', '合并 owner/repo#1', '批准 DD-1234 合并']],
    ['irreversible', ['批准 DD-1234 不可逆操作']],
  ]) {
    await t.test(kind, (t) => {
      const f = fixture(t);
      f.launch(FIRST, ORIGIN);
      const { lane } = f.run(FIRST, ...f.args);
      const request = reason => f.run(FIRST, 'escalate', '--id', lane.id, '--kind', kind, '--reason', reason).approval_request;
      const notify = (...args) => f.run(FIRST, 'bot-notify', '--id', lane.id, ...args);
      const resolve = id => f.run(FIRST, 'resolve', '--id', lane.id, '--approval-thread', ORIGIN, '--approval-message', id);
      const { pr } = request('升级前已发出的请求');
      const state = JSON.parse(fs.readFileSync(f.ledger));
      const legacy = state.lanes[lane.id];
      delete legacy.approval_request;
      delete legacy.bot_dispatch.notices[0].detail.approval_request;
      fs.writeFileSync(f.ledger, JSON.stringify(state));
      f.delivery(notify().action, 'legacy-notice', FIRST);
      assert.equal(notify('--message-id', 'legacy-notice').pending, 0);
      if (pr) {
        const [other] = mergeLanes(f, [[SECOND, 'DD-1235', 'owner/other', 1]]);
        for (const [i, reply] of ['合并 #1', '合并 owner/other#1'].entries()) {
          const id = `other-pr-${i}`;
          f.approve(ORIGIN, id, reply);
          assert.throws(() => other(id), /请董事长在派发 Bot 会话回复“批准 DD-1235 合并”/, reply);
        }
        f.approve(ORIGIN, 'other-issue', '批准 DD-1235 合并');
        assert.equal(other('other-issue').status, 'active');
        f.deps.pullRequest = () => ({ ...pr, head: 'b'.repeat(40) });
      }
      const replacement = request('升级后发起的新请求');
      for (const [i, reply] of ambiguous.entries()) {
        const id = `legacy-reply-${i}`;
        f.approve(ORIGIN, id, reply);
        assert.throws(() => resolve(id), /Bot 转述保留待签状态/, reply);
      }
      assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
      assert.equal(replacement.suggested_reply, replacement.reply);
      f.approve(ORIGIN, 'new-explicit', replacement.reply);
      assert.equal(resolve('new-explicit').status, 'active');
    });
  }
});

function mergeLanes(f, requests) {
  const pulls = new Map();
  f.deps.pullRequest = tree => pulls.get(tree.path);
  return requests.map(([thread, issue, repo, number]) => {
    f.launch(thread, ORIGIN);
    const { lane } = f.run(thread, ...f.args.map(arg => arg === ISSUE ? issue : arg));
    pulls.set(lane.tree.path, { url: `https://github.com/${repo}/pull/${number}`, head: 'a'.repeat(40) });
    f.run(thread, 'escalate', '--id', lane.id, '--kind', 'merge_signoff', '--reason', '批准合并');
    return id => f.run(thread, 'resolve', '--id', lane.id, '--approval-thread', ORIGIN, '--approval-message', id);
  });
}

test('one natural reply can approve several named PRs without approving any unlisted item', (t) => {
  const f = fixture(t);
  const [first, second, unlisted] = mergeLanes(f, [
    [FIRST, ISSUE, 'owner/one', 131], [SECOND, 'DD-1235', 'owner/two', 335], [THIRD, 'DD-1236', 'owner/three', 777],
  ]);
  for (const [id, text] of [
    ['bare', '同意'], ['negated', '先别合并 #131'], ['question', '合并 #131 了吗？'],
    ['condition-before', '等测试过了再合并 #131'], ['condition-after', '合并 #131，如果测试过了'],
    ['marked-quote', '「合并 #131」'], ['quoted-line', '> 合并 #131'], ['unknown-action', '批准 DD-1234'],
    ['hesitation', '合并 #131……'],
  ]) {
    f.approve(ORIGIN, id, text);
    assert.throws(() => first(id), /请董事长在派发 Bot 会话回复“合并 #131”/, id);
  }
  f.approve(ORIGIN, 'two-merges', '同意，合并 ＃１３１ 和 #335！');
  assert.equal(first('two-merges').status, 'active');
  assert.equal(second('two-merges').status, 'active');
  assert.throws(() => unlisted('two-merges'), /请董事长在派发 Bot 会话回复“合并 #777”/);
});

test('a bare PR number with two repositories remains ambiguous after one request resolves', (t) => {
  const f = fixture(t);
  const [first, second] = mergeLanes(f, [[FIRST, ISSUE, 'owner/one', 131], [SECOND, 'DD-1235', 'owner/two', 131]]);
  f.approve(ORIGIN, 'ambiguous-pr', '合并 #131');
  assert.throws(() => first('ambiguous-pr'), /合并 owner\/one#131/);
  assert.throws(() => second('ambiguous-pr'), /合并 owner\/two#131/);
  f.approve(ORIGIN, 'qualified-pr', '同意合并 OWNER/Two #131。');
  assert.equal(second('qualified-pr').status, 'active');
  assert.throws(() => first('ambiguous-pr'), /合并 owner\/one#131/);
  f.approve(ORIGIN, 'ticket-and-action', '批准 dd-1234 合并。');
  assert.equal(first('ticket-and-action').status, 'active');
});

test('a Bot Fix cannot change stage while awaiting human approval, but can retry its failed closeout', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane } = f.run(FIRST, ...f.args);
  const advance = stage => f.run(FIRST, 'set-stage', '--id', lane.id, '--stage', stage);
  const escalate = () => f.run(FIRST, 'escalate', '--id', lane.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
  const notify = (...args) => f.run(FIRST, 'bot-notify', '--id', lane.id, ...args);
  escalate();
  const first = notify();
  f.delivery(first.action, 'signoff-1', FIRST);
  assert.equal(notify('--message-id', 'signoff-1').pending, 0);
  assert.throws(() => advance('fix'), /先.*ap resolve/);
  assert.throws(() => advance('done'), /先.*ap resolve/);
  assert.throws(() => f.run(FIRST, 'sync-issue', '--issue', ISSUE, '--target', 'done'), /先.*ap resolve/);
  assert.equal(f.run(FIRST, 'list').lanes[0].status, 'escalated');
  const approve = id => {
    f.approve(FIRST, id, `批准 irreversible ${lane.id}`);
    f.run(FIRST, 'resolve', '--id', lane.id, '--approval-message', id);
  };
  approve('approved-1');
  escalate();
  assert.equal(notify().pending, 1);
  assert.notEqual(notify().action.clientRequestId, first.action.clientRequestId);
  approve('approved-2');
  const sync = f.deps.syncIssue;
  f.deps.syncIssue = () => { throw new Error('fixture tracker offline'); };
  assert.throws(() => advance('done'), /tracker offline/);
  assert.throws(() => advance('fix'), /先.*ap resolve/);
  assert.throws(() => f.run(FIRST, 'set-stage', '--id', lane.id, '--stage', 'done', '--keep-tree', '--reason', '改保留方式'), /先.*ap resolve/);
  f.deps.syncIssue = sync;
  assert.equal(advance('done').status, 'done');
});

test('Bot Epic plans MMFs as their ordinary Coordinator and only completes after issue-tree read-back', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const { lane, group } = f.run(FIRST, 'plan', '--stage', 'epic', '--issue', ISSUE);
  const mmf = f.run(FIRST, 'plan', '--stage', 'mmf', '--issue', 'DD-1235', '--epic', ISSUE, '--task', 'backend', '--label', '验证门禁');
  assert.equal(mmf.group.id, group.id);
  assert.equal(mmf.launch, 'top');
  assert.match(mmf.callback_prompt, new RegExp(FIRST));
  const done = () => f.run(FIRST, 'set-stage', '--id', lane.id, '--stage', 'done');
  f.run(FIRST, 'escalate', '--id', lane.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
  assert.throws(done, /先.*ap resolve/);
  f.approve(FIRST, 'epic-approval', `批准 irreversible ${lane.id}`);
  f.run(FIRST, 'resolve', '--id', lane.id, '--approval-message', 'epic-approval');
  f.deps.closeoutTree = () => ({ closed: false, pending: ['DD-1235'] });
  assert.throws(done, /尚未完成票树收口/);
  assert.equal(f.run(FIRST, 'list').lanes[0].status, 'active');
  f.deps.closeoutTree = () => ({ closed: true });
  assert.equal(done().status, 'done');
});

function registerEpicMmf(f, { owner, executor, issue, id, epic = ISSUE }) {
  const mmf = f.run(owner, 'plan', '--stage', 'mmf', '--issue', issue, '--epic', epic, '--task', 'backend', '--label', '验证门禁', '--group-label', '验证门禁');
  f.launch(executor, owner);
  const show = f.deps.showThread;
  f.deps.showThread = id => ({ ...show(id), group: mmf.group,
    title: id === owner ? mmf.owner_title : mmf.title,
    ...(id === executor && { firstUserText: mmf.callback_prompt }),
  });
  f.deps.ensureSentinel = () => ({ label: 'fixture-sentinel' });
  return f.run(owner, 'register', '--stage', 'mmf', '--issue', issue, '--epic', epic, '--id', id,
    '--task-id', executor, '--child', executor, '--plan-id', mmf.plan_id, '--base', 'main', '--repo', '/fixture/repo');
}

test('a registered child keeps the Bot approval requirement after Coordinator takeover', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  f.run(FIRST, 'plan', '--stage', 'epic', '--issue', ISSUE);
  const child = registerEpicMmf(f, { owner: FIRST, executor: SECOND, issue: 'DD-1235', id: 'child' });
  f.run(FIRST, 'escalate', '--id', child.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
  f.run(AGENT, 'adopt', '--id', child.id, '--from', FIRST);
  assert.throws(() => f.run(AGENT, 'resolve', '--id', child.id), /请董事长/);
  f.approve(AGENT, 'takeover-approval', `批准 irreversible ${child.id}`);
  assert.equal(f.run(AGENT, 'resolve', '--id', child.id, '--approval-message', 'takeover-approval').status, 'active');
});

test('new MMFs still require the Chairman to approve regardless of takeover order', async (t) => {
  for (const first of ['Epic root', 'existing MMF']) {
    await t.test(first, (t) => {
      const f = fixture(t);
      f.launch(FIRST, ORIGIN);
      const root = f.run(FIRST, 'plan', '--stage', 'epic', '--issue', ISSUE).lane;
      const existing = registerEpicMmf(f, { owner: FIRST, executor: SECOND, issue: 'DD-1235', id: 'child' });
      const transferred = first === 'Epic root' ? root : existing;
      f.run(AGENT, 'adopt', '--id', transferred.id, '--from', FIRST);
      const { lanes } = f.run(AGENT, 'list');
      assert.equal(lanes.find(lane => lane.id === root.id).owner_thread, first === 'Epic root' ? AGENT : FIRST);
      const child = registerEpicMmf(f, { owner: AGENT, executor: THIRD, issue: 'DD-1236', id: 'new-child' });
      f.run(AGENT, 'escalate', '--id', child.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
      assert.throws(() => f.run(AGENT, 'resolve', '--id', child.id), /请董事长/);
      f.approve(AGENT, 'new-child-approval', `批准 irreversible ${child.id}`);
      assert.equal(f.run(AGENT, 'resolve', '--id', child.id, '--approval-message', 'new-child-approval').status, 'active');
    });
  }
});

test('an active Bot-managed MMF keeps its approval policy after the originating Fix finishes', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const fix = f.run(FIRST, 'plan', '--stage', 'fix', '--issue', 'DD-1240', '--epic', ISSUE, '--task', 'backend', '--base', 'main').lane;
  const mmf = registerEpicMmf(f, { owner: FIRST, executor: SECOND, issue: 'DD-1235', id: 'child' });
  assert.equal(f.run(FIRST, 'set-stage', '--id', fix.id, '--stage', 'done').status, 'done');
  assert.equal(f.run(FIRST, 'list').lanes.find(lane => lane.id === mmf.id).status, 'active');

  const stage = ['--stage', 'dev', '--issue', 'DD-1236', '--epic', ISSUE];
  const dev = f.run(SECOND, 'plan', ...stage, '--task', 'backend', '--label', '开发切片');
  const show = f.deps.showThread;
  f.deps.showThread = id => ({ ...show(id), ...(id === THIRD && { title: dev.title, parentThreadId: SECOND }) });
  const lane = f.run(SECOND, 'register', ...stage, '--id', 'dev', '--plan-id', dev.plan_id,
    '--task-id', THIRD, '--child', THIRD, '--base', 'main', '--repo', '/fixture/repo');
  f.run(SECOND, 'escalate', '--id', lane.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
  assert.throws(() => f.run(SECOND, 'resolve', '--id', lane.id), /请董事长/);
  f.approve(SECOND, 'dev-approval', `批准 irreversible ${lane.id}`);
  assert.equal(f.run(SECOND, 'resolve', '--id', lane.id, '--approval-message', 'dev-approval').status, 'active');
});

test('ordinary groups and inactive Bot groups retain the ordinary approval workflow', async (t) => {
  for (const [name, epic] of [['another group', 'DD-1300'], ['same group after closeout', ISSUE]]) {
    await t.test(name, (t) => {
      const f = fixture(t);
      f.launch(FIRST, ORIGIN);
      const fix = f.run(FIRST, 'plan', '--stage', 'fix', '--issue', 'DD-1240', '--epic', ISSUE, '--task', 'backend', '--base', 'main').lane;
      if (epic === ISSUE) f.run(FIRST, 'set-stage', '--id', fix.id, '--stage', 'done');
      const mmf = registerEpicMmf(f, { owner: AGENT, executor: SECOND, issue: 'DD-1235', id: 'ordinary', epic });
      f.run(AGENT, 'escalate', '--id', mmf.id, '--kind', 'irreversible', '--reason', '确认不可逆操作');
      assert.equal(f.run(AGENT, 'resolve', '--id', mmf.id).status, 'active');
    });
  }
});

test('superseding a stopped legacy lane requires human approval and preserves its tree and audit record', (t) => {
  const f = fixture(t);
  f.launch(FIRST, ORIGIN);
  const old = { id: 'old', issue: ISSUE, tag: 'Fix', stage: 'fix', launch: 'top', group_key: `fix:${ISSUE}`, status: 'escalated',
    owner_thread: AGENT, thread_id: 'old-worker', tree: { path: '/legacy/tree' }, updated_at: new Date(0).toISOString() };
  fs.writeFileSync(f.ledger, JSON.stringify({ lanes: { old }, groups: {
    [old.group_key]: { id: 'old-group', name: `Fix ${ISSUE} 原任务`, kind: 'fix', key: ISSUE, group_key: old.group_key, owner_thread: AGENT },
  } }));
  f.state.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, NULL, NULL)').run(old.thread_id, '{}');
  const replacement = () => f.run(FIRST, ...f.args, '--replace', old.id, '--approval-message', 'replace');
  assert.throws(replacement, /已停止并 settle/);
  f.state.prepare('UPDATE orchestration_v2_projection_threads SET payload_json = ? WHERE thread_id = ?')
    .run(JSON.stringify({ settledAt: new Date().toISOString() }), old.thread_id);
  assert.throws(replacement, /请董事长/);
  f.approve(FIRST, 'replace', '批准替换 old');
  const { lane } = replacement();
  const [retired, active] = f.run(FIRST, 'list').lanes;
  assert.equal(retired.status, 'superseded');
  assert.deepEqual(retired.tree, old.tree);
  assert.equal(retired.superseded_by, lane.id);
  assert.equal(active.thread_id, FIRST);
  assert.equal(replacement().lane.id, lane.id);
  assert.throws(() => f.run(AGENT, 'set-stage', '--id', 'old', '--stage', 'done'), /已由 .* 接替/);
});
