'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validateSession, runCli: rawRunCli } = require('../scripts/autopilot.js');
const { syncIssueState, parseIssueRef } = require('../scripts/issue-sync.js');
const { displayWidth, formatVisualLabel } = require('../scripts/layout.js');
const { runSentinel, defaultT3Waker } = require('../scripts/watch.js');

function stubIssueSync(issue, target) {
  const map = {
    started: { state: 'In Progress', status_type: 'started' },
    review: { state: 'In Review', status_type: 'started' },
    done: { state: 'Done', status_type: 'completed' },
  };
  return { tracker: 'linear', issue, previous_state: 'Backlog', changed: true, parents_synced: [], ...map[target] };
}

// T3 Code 给线程的 shell 注入 T3CODE_CLI_PATH；唤醒走 `t3 thread send`。
const T3_ENV = { T3CODE_CLI_PATH: process.execPath, T3CODE_THREAD_ID: 'thread-a' };

function runCli(argv, runner, deps = {}) {
  return rawRunCli(argv, runner, { issueSync: stubIssueSync, env: T3_ENV, launchctl: fakeLaunchctl().launchctl, ...deps });
}

// 以某个 T3 总控线程的身份运行：T3 Code 给每个线程注入各自的 T3CODE_THREAD_ID。
function asThread(thread, deps = {}) {
  return { env: { ...T3_ENV, T3CODE_THREAD_ID: thread }, ...deps };
}

// 替身 planner 模拟 model_config.py：planning 配的是 claude / Opus 5.5。
function fakePlanner({ task, workerName, paneId }) {
  const triple = task === 'planning' ? ['claude', 'claude-opus-5-5', 'medium'] : ['pi', 'gpt-6.2-sol', 'high'];
  return { agent: triple[0], model: triple[1], effort: triple[2],
    argv: ['herdr', 'agent', 'start', workerName, '--kind', triple[0], '--pane', paneId, '--', '--model', triple[1]] };
}

function launched(ledger, pane, agent, extra = ['--stage', 'spec']) {
  const calls = [];
  const res = rawRunCli(['launch', '--ledger', ledger, '--pane', pane, '--agent', agent, ...extra],
    (_s, args) => { calls.push(args); return ''; }, { planner: fakePlanner });
  return { ...res, calls };
}

function makeTempLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-autopilot-'));
  return path.join(dir, 'autopilot.json');
}

test('validateSession accepts default and named sessions, rejects empty/invalid', () => {
  assert.equal(validateSession('default'), 'default');
  assert.equal(validateSession('autopilot'), 'autopilot');
  assert.throws(() => validateSession(''), /cannot be empty/);
  assert.throws(() => validateSession('bad session!'), /invalid session name/);
});

test('poll defaults to default session, ignores unmanaged agents, and only reads non-working managed lanes', () => {
  const ledgerPath = makeTempLedger();
  runCli([
    'register',
    '--issue', 'DD-1',
    '--ledger', ledgerPath,
    '--id', 'feat-a',
    '--agent', 'auto-feat-a',
    '--stage', 'spec',
    '--repo', '/tmp/repo-a',
  ]);
  runCli([
    'register',
    '--issue', 'DD-1',
    '--ledger', ledgerPath,
    '--id', 'feat-b',
    '--agent', 'auto-feat-b',
    '--stage', 'pipeline',
    '--repo', '/tmp/repo-b',
  ]);

  const calls = [];
  const fakeRunner = (session, args) => {
    calls.push([session, ...args]);
    if (args[0] === 'agent' && args[1] === 'list') {
      return JSON.stringify({
        result: {
          agents: [
            { name: 'manual-human-pane', pane_id: 'w1:p1', agent_status: 'idle' },
            { name: 'auto-feat-a', pane_id: 'w2:p1', agent_status: 'working' },
            { name: 'auto-feat-b', pane_id: 'w2:p2', agent_status: 'done' },
          ],
        },
      });
    }
    if (args[0] === 'agent' && args[1] === 'read' && args[2] === 'auto-feat-b') {
      return JSON.stringify({ result: { text: 'Spec ready. Run /to-tickets next.' } });
    }
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };

  const res = runCli(['poll', '--ledger', ledgerPath], fakeRunner);
  assert.equal(res.exitCode, 0);
  assert.equal(res.output.session, 'default');
  assert.equal(res.output.status, 'attention');
  assert.equal(res.output.working.length, 1);
  assert.equal(res.output.working[0].id, 'feat-a');
  assert.equal(res.output.needs_attention.length, 1);
  assert.equal(res.output.needs_attention[0].id, 'feat-b');
  assert.match(res.output.needs_attention[0].tail, /\/to-tickets/);
  // Must never read manual-human-pane or working auto-feat-a
  const readTargets = calls.filter((c) => c[2] === 'read').map((c) => c[3]);
  assert.deepEqual(readTargets, ['auto-feat-b']);
});

test('poll returns quiet when all managed lanes are working', () => {
  const ledgerPath = makeTempLedger();
  runCli([
    'register',
    '--issue', 'DD-1',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'feat-a',
    '--agent', 'auto-feat-a',
    '--stage', 'pipeline',
  ]);

  const fakeRunner = (_session, args) => {
    if (args[1] === 'list') {
      return JSON.stringify({ result: { agents: [{ name: 'auto-feat-a', pane_id: 'w1:p1', status: 'working' }] } });
    }
    throw new Error('should not read working agent');
  };

  const res = runCli(['poll', '--session', 'autopilot', '--ledger', ledgerPath], fakeRunner);
  assert.equal(res.exitCode, 0);
  assert.equal(res.output.status, 'quiet');
  assert.equal(res.output.working.length, 1);
  assert.equal(res.output.needs_attention.length, 0);
});

// 重放 2026-11-24/25 的真实现场：ads-links 停在 idle、另一条 lane 已升级等人，
// 164 次定时巡检没有一次 quiet，每次都重发整段尾部。
test('poll goes quiet on the second look at unchanged lanes and reports them once', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--session', 'autopilot', '--ledger', ledgerPath];
  runCli(['register', '--issue', 'DD-1', ...base, '--id', 'ads-links', '--agent', 'auto-links', '--stage', 'pipeline']);
  runCli(['register', '--issue', 'DD-2', ...base, '--id', 'ads-triage', '--agent', 'auto-triage', '--stage', 'bugfix']);
  runCli(['escalate', ...base, '--id', 'ads-triage', '--reason', 'write EPIPE twice']);

  let tail = 'Waiting for merge.';
  let seq = 7;
  const reads = [];
  const fakeRunner = (_session, args) => {
    if (args[1] === 'list') {
      const agent = { name: 'auto-links', pane_id: 'w1:p1', agent_status: 'idle', state_change_seq: seq };
      return JSON.stringify({ result: { agents: [agent] } });
    }
    if (args[1] === 'read') {
      reads.push(args[2]);
      return JSON.stringify({ result: { text: tail } });
    }
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };
  const poll = (...extra) => runCli(['poll', ...base, ...extra], fakeRunner).output;

  const first = poll();
  assert.equal(first.status, 'attention');
  assert.deepEqual(first.needs_attention.map((l) => l.id), ['ads-links']);
  assert.deepEqual(first.escalated.map((l) => l.id), ['ads-triage']);

  const second = poll();
  assert.equal(second.status, 'quiet');
  assert.deepEqual(second.needs_attention, []);
  assert.deepEqual(second.escalated, []);
  assert.deepEqual(second.unchanged.map((l) => l.id).sort(), ['ads-links', 'ads-triage']);
  assert.equal(reads.length, 1, 'unchanged lanes must not be read again');

  // 屏幕在动但状态没变（后台子代理的进度条），仍然不报。
  tail = 'worker running 43%';
  assert.equal(poll().status, 'quiet');

  // 状态序号一变就重新上报；--full 给换了上下文的总控补全量。
  tail = 'Merged. What next?';
  seq = 9;
  const third = poll();
  assert.equal(third.status, 'attention');
  assert.match(third.needs_attention[0].tail, /What next/);

  const full = poll('--full');
  assert.equal(full.status, 'attention');
  assert.deepEqual(full.unchanged, []);
  assert.equal(full.needs_attention.length, 1);
  assert.equal(full.escalated.length, 1);
});

test('poll keeps reporting a lane when Herdr gives no state_change_seq', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--session', 'autopilot', '--ledger', ledgerPath];
  runCli(['register', '--issue', 'DD-1', ...base, '--id', 'feat-a', '--agent', 'auto-feat-a', '--stage', 'pipeline']);
  const fakeRunner = (_session, args) => (args[1] === 'list'
    ? JSON.stringify({ result: { agents: [{ name: 'auto-feat-a', pane_id: 'w1:p1', agent_status: 'idle' }] } })
    : JSON.stringify({ result: { text: 'Need input.' } }));

  runCli(['poll', ...base], fakeRunner);
  const second = runCli(['poll', ...base], fakeRunner).output;
  assert.equal(second.status, 'attention');
  assert.match(second.needs_attention[0].tail, /Need input/);
});

test('circuit breaker trips after max consecutive replies and escalates lane', () => {
  const ledgerPath = makeTempLedger();
  runCli([
    'register',
    '--issue', 'DD-1',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'bug-1',
    '--agent', 'auto-bug-1',
    '--stage', 'bugfix',
    '--max-replies', '2',
  ]);

  const r1 = runCli(['record-reply', '--session', 'autopilot', '--ledger', ledgerPath, '--id', 'bug-1', '--note', 'try 1']);
  assert.equal(r1.exitCode, 0);
  assert.equal(r1.output.allowed, true);
  assert.equal(r1.output.remaining, 1);

  const r2 = runCli(['record-reply', '--session', 'autopilot', '--ledger', ledgerPath, '--id', 'bug-1', '--note', 'try 2']);
  assert.equal(r2.exitCode, 0);
  assert.equal(r2.output.allowed, true);
  assert.equal(r2.output.remaining, 0);

  const r3 = runCli(['record-reply', '--session', 'autopilot', '--ledger', ledgerPath, '--id', 'bug-1', '--note', 'try 3']);
  assert.equal(r3.exitCode, 2);
  assert.equal(r3.output.allowed, false);
  assert.equal(r3.output.reason, 'circuit_breaker');

  // Escalated lane is reported under escalated, not needs_attention
  const pollRes = runCli(
    ['poll', '--session', 'autopilot', '--ledger', ledgerPath],
    () => JSON.stringify({ result: { agents: [{ name: 'auto-bug-1', pane_id: 'w1:p1', status: 'idle' }] } })
  );
  assert.equal(pollRes.output.needs_attention.length, 0);
  assert.equal(pollRes.output.escalated.length, 1);
  assert.match(pollRes.output.escalated[0].reason, /circuit_breaker/);

  // Human resolves -> counter resets and lane becomes active again
  const resolved = runCli(['resolve', '--session', 'autopilot', '--ledger', ledgerPath, '--id', 'bug-1']);
  assert.equal(resolved.exitCode, 0);
  assert.equal(resolved.output.status, 'active');
  assert.equal(resolved.output.consecutive_replies, 0);
});

test('set-stage advances stage and resets reply counter', () => {
  const ledgerPath = makeTempLedger();
  runCli([
    'register',
    '--issue', 'DD-1',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'feat-c',
    '--agent', 'auto-feat-c',
    '--stage', 'spec',
  ]);
  runCli(['record-reply', '--session', 'autopilot', '--ledger', ledgerPath, '--id', 'feat-c']);
  const advanced = runCli([
    'set-stage',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'feat-c',
    '--stage', 'awaiting_merge',
  ]);
  assert.equal(advanced.exitCode, 0);
  assert.equal(advanced.output.stage, 'awaiting_merge');
  assert.equal(advanced.output.status, 'awaiting_merge');
  assert.equal(advanced.output.consecutive_replies, 0);
});

test('poll reads real Herdr agent_status field for working and idle lanes', () => {
  const ledgerPath = makeTempLedger();
  runCli([
    'register',
    '--issue', 'DD-1',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'triage',
    '--agent', 'ads-triage',
    '--stage', 'spec',
  ]);
  runCli([
    'register',
    '--issue', 'DD-1',
    '--session', 'autopilot',
    '--ledger', ledgerPath,
    '--id', 'ready',
    '--agent', 'ads-ready',
    '--stage', 'pipeline',
  ]);

  const fakeRunner = (_session, args) => {
    if (args[0] === 'agent' && args[1] === 'list') {
      return JSON.stringify({
        result: {
          agents: [
            { name: 'ads-triage', pane_id: 'w2:p1', agent_status: 'idle' },
            { name: 'ads-ready', pane_id: 'w3:p1', agent_status: 'working' },
          ],
        },
      });
    }
    if (args[0] === 'agent' && args[1] === 'read' && args[2] === 'ads-triage') {
      return JSON.stringify({ result: { text: 'Triage complete.' } });
    }
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };

  const res = runCli(['poll', '--session', 'autopilot', '--ledger', ledgerPath], fakeRunner);
  assert.equal(res.exitCode, 0);
  assert.equal(res.output.working.length, 1);
  assert.equal(res.output.working[0].id, 'ready');
  assert.equal(res.output.working[0].state, 'working');
  assert.equal(res.output.needs_attention.length, 1);
  assert.equal(res.output.needs_attention[0].id, 'triage');
  assert.equal(res.output.needs_attention[0].state, 'idle');
  assert.equal(res.output.needs_attention[0].tail, 'Triage complete.');
});

test('register enforces compact visual naming on workspace, tab, and pane', () => {
  const calls = [];
  const runner = (session, args) => {
    assert.equal(session, 'default');
    calls.push(args);
    if (args[0] === 'pane' && args[1] === 'get') {
      return JSON.stringify({ result: { pane: { workspace_id: 'wA1', pane_id: 'wA1:p1', tab_id: 'wA1:t1' } } });
    }
    return '';
  };
  const ledger = makeTempLedger();
  launched(ledger, 'wA1:p1', 'jb548');
  // Reject missing label or bare ASCII slug without Chinese short name.
  assert.throws(
    () => runCli(['register', '--issue', 'JB-548', '--ledger', ledger, '--id', 'jb548', '--stage', 'spec', '--agent', 'jb548', '--workspace', 'wA1', '--pane', 'wA1:p1'], runner),
    /缺少可视化命名/
  );
  assert.throws(
    () => runCli(['register', '--issue', 'JB-548', '--ledger', ledger, '--id', 'jb548', '--stage', 'spec', '--agent', 'jb548', '--workspace', 'wA1', '--pane', 'wA1:p1', '--label', 'jb548-worker'], runner),
    /缺少中文简写/
  );
  // workspace 命名归 place，register 拒收 --workspace-label。
  assert.throws(
    () => runCli(['register', '--issue', 'JB-548', '--ledger', ledger, '--id', 'jb548', '--stage', 'spec', '--agent', 'jb548', '--workspace', 'wA1', '--pane', 'wA1:p1', '--label', '扩表Job', '--workspace-label', 'JB-512 零停机 M3'], runner),
    /workspace 由 place 按 Epic 命名/
  );
  // Valid compact visual label auto-prepends issue key and renames tab and pane.
  runCli([
    'register', '--issue', 'JB-548', '--ledger', ledger, '--id', 'jb548', '--stage', 'spec',
    '--agent', 'jb548', '--workspace', 'wA1', '--pane', 'wA1:p1', '--epic', 'JB-512',
    '--label', '扩表Job',
  ], runner);
  assert.deepEqual(calls.slice(-2), [
    ['tab', 'rename', 'wA1:t1', 'JB-548 扩表Job'],
    ['pane', 'rename', 'wA1:p1', 'JB-548 扩表Job'],
  ]);
});

test('DD-741 send translates line-leading skills only for the frozen Codex harness', () => {
  const message = '/dimon-mode DD-741\n参考 /to-mmf\n/to-mmf\r\n/tmp/draft\n$bdd';
  for (const [kind, expected] of [
    ['claude', message],
    ['codex', '$dimon-mode DD-741\n参考 /to-mmf\n$to-mmf\r\n/tmp/draft\n$bdd'],
  ]) {
    const ledger = makeTempLedger();
    const pane = { pane_id: 'p1', tab_id: 't1', terminal_id: 'term' };
    const sent = [];
    const runner = (_session, args) => {
      if (args[0] === 'pane' && args[1] === 'get') return JSON.stringify({ result: { pane } });
      if (args[0] === 'agent' && args[1] === 'prompt') sent.push(args.slice(2));
      return '';
    };
    const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, ...args], runner);
    runCli(['launch', '--ledger', ledger, '--stage', 'spec', '--pane', 'p1', '--agent', 'worker'], runner, {
      planner: () => ({ agent: kind, model: 'fixture-model', effort: 'medium',
        argv: ['herdr', 'agent', 'start', 'worker', '--kind', kind, '--pane', 'p1'] }),
    });
    cli('register', '--id', 'dd-741', '--issue', 'DD-741', '--stage', 'spec', '--agent', 'worker',
      '--pane', 'p1', '--pane-only', '--label', '技能前缀');
    assert.equal(cli('send', '--id', 'dd-741', '--text', message).output.sent, true);
    assert.deepEqual(sent, [['worker', expected]], kind);
  }
});

test('DD-741 done preserves dirty trees and retires trees with only shared dependencies and Python caches', (t) => {
  const { execFileSync } = require('node:child_process');
  const ledger = makeTempLedger();
  const repo = fs.realpathSync(path.dirname(ledger));
  const tree = path.join(repo, 'feature');
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  git(repo, 'init', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\n__pycache__/\nignored.txt\ndist/\n.gen/\n');
  git(repo, 'add', '.gitignore');
  git(repo, 'commit', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'feature', tree);
  git(tree, 'commit', '--allow-empty', '-m', 'feature');
  const pane = { pane_id: 'p1', tab_id: 't1', terminal_id: 'term', agent_status: 'done', cwd: tree };
  let attempts = 0;
  function runner(session, args) {
    switch (args.slice(0, 2).join(' ')) {
      case 'pane get': return JSON.stringify({ result: { pane } });
      case 'tab rename': return '';
      case 'pane rename': return '';
      case 'pane list': return JSON.stringify({ result: { panes: [pane] } });
      case 'agent list': return JSON.stringify({ result: { agents: [{ name: 'fix', pane_id: 'p1' }] } });
      case 'pane close':
        assert.equal(fs.existsSync(tree), false);
        assert.equal(git(repo, 'branch', '--list', 'feature').length, 0);
        if (++attempts === 1) throw new Error('close failed');
        return '';
      default: throw new Error('unexpected command');
    }
  }
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, '--id', 'fix', ...args], runner);
  launched(ledger, 'p1', 'fix', ['--stage', 'bugfix', '--task', 'backend']);
  cli('register', '--issue', 'DD-1', '--agent', 'fix', '--stage', 'bugfix', '--repo', repo, '--worktree', tree,
    '--base', 'main', '--pane', 'p1', '--label', '修复回归');
  const done = () => cli('set-stage', '--stage', 'done');
  assert.throws(done, /merge-base/);
  git(repo, 'merge', '--ff-only', 'feature');
  const dependencyPaths = ['node_modules', '.venv', 'apps/x space/node_modules'];
  for (const rel of dependencyPaths) {
    fs.mkdirSync(path.join(repo, rel), { recursive: true });
    fs.writeFileSync(path.join(repo, rel, 'shared'), '保留主工作树内容');
    fs.mkdirSync(path.dirname(path.join(tree, rel)), { recursive: true });
    fs.symlinkSync(path.join(repo, rel), path.join(tree, rel));
  }
  const installed = path.join(tree, 'packages/a/node_modules/pkg');
  fs.mkdirSync(installed, { recursive: true });
  fs.writeFileSync(path.join(installed, 'index.js'), 'installed');
  // DD-974 回放：被忽略的构建产物 .ael/.gen 与 plugin/dist 不应阻塞 done。
  const builds = ['plugin/dist', '.ael/.gen'].map(rel => path.join(tree, rel));
  for (const dir of builds) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'out.js'), 'built');
  }
  const cache = path.join(tree, 'apps/x space/__pycache__');
  fs.mkdirSync(cache);
  fs.writeFileSync(path.join(cache, 'mod.cpython-314.pyc'), 'cache');
  for (const name of ['draft', 'ignored.txt', 'misplaced/node_modules']) {
    const other = path.join(tree, name);
    if (name.includes('/')) {
      fs.mkdirSync(path.dirname(other));
      fs.symlinkSync(path.join(repo, 'node_modules'), other);
    } else {
      fs.writeFileSync(other, 'work');
    }
    assert.throws(done, /工作树有未清理文件/);
    assert.ok(fs.lstatSync(other));
    assert.ok(fs.existsSync(cache));
    assert.equal(attempts, 0);
    fs.unlinkSync(other);
  }
  assert.throws(done, /close failed/);
  assert.equal(cli('list').output.lanes[0].escalated_reason, 'close failed');
  assert.equal(done().output.status, 'done');
  done();
  assert.equal(attempts, 2);
  for (const rel of dependencyPaths) {
    assert.equal(fs.readFileSync(path.join(repo, rel, 'shared'), 'utf8'), '保留主工作树内容');
  }
});

test('done --keep-tree keeps an unmerged evidence tree but still closes the pane', () => {
  const { execFileSync } = require('node:child_process');
  const ledger = makeTempLedger();
  const repo = fs.realpathSync(path.dirname(ledger));
  const tree = path.join(repo, 'evidence');
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  git(repo, 'init', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'evidence', tree);
  git(tree, 'commit', '--allow-empty', '-m', 'squashed elsewhere');
  const pane = { pane_id: 'p1', tab_id: 't1', terminal_id: 'term', agent_status: 'done', cwd: tree };
  const closed = [];
  function runner(session, args) {
    switch (args.slice(0, 2).join(' ')) {
      case 'pane get': return JSON.stringify({ result: { pane } });
      case 'tab rename': case 'pane rename': return '';
      case 'pane list': return JSON.stringify({ result: { panes: closed.length ? [] : [pane] } });
      case 'agent list': return JSON.stringify({ result: { agents: [{ name: 'ev', pane_id: 'p1' }] } });
      case 'pane close': closed.push(args[2]); return '';
      default: throw new Error('unexpected command');
    }
  }
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, '--id', 'ev', ...args], runner, { issueSync: () => ({ ok: true, state: 'Done', status_type: 'completed' }) });
  launched(ledger, 'p1', 'ev', ['--stage', 'bugfix', '--task', 'backend']);
  cli('register', '--issue', 'DD-1', '--agent', 'ev', '--stage', 'bugfix', '--repo', repo, '--worktree', tree,
    '--base', 'main', '--pane', 'p1', '--label', '证据保留');
  assert.throws(() => cli('set-stage', '--stage', 'done', '--keep-tree'), /--keep-tree requires --reason/);
  const lane = cli('set-stage', '--stage', 'done', '--keep-tree', '--reason', 'squash 合入，留作证据').output;
  assert.deepEqual(closed, ['p1']);
  assert.equal(fs.existsSync(tree), true);
  assert.equal(lane.tree_kept_reason, 'squash 合入，留作证据');
  assert.ok(lane.closed_at);
});

test('poll reports a done lane whose pane is still open as unreleased', () => {
  const ledger = makeTempLedger();
  const pane = { pane_id: 'p1', tab_id: 't1', terminal_id: 'term', agent_status: 'idle' };
  const runner = (session, args) => JSON.stringify({ result: { pane, panes: [pane], agents: [] } });
  launched(ledger, 'p1', 'hand');
  runCli(['register', '--ledger', ledger, '--id', 'hand', '--issue', 'DD-1', '--agent', 'hand', '--stage', 'spec',
    '--pane', 'p1', '--pane-only', '--label', '手改账本'], runner);
  const data = JSON.parse(fs.readFileSync(ledger, 'utf8'));
  Object.assign(data.lanes.hand, { stage: 'done', status: 'done' });  // 绕过 set-stage done 的手改
  fs.writeFileSync(ledger, JSON.stringify(data));
  const out = runCli(['poll', '--ledger', ledger], runner).output;
  assert.equal(out.status, 'attention');
  assert.deepEqual(out.unreleased.map((l) => l.id), ['hand']);
});

test('pane-only closeout checks terminal identity and keeps legacy lanes intact', () => {
  const ledger = makeTempLedger();
  const pane = { pane_id: 'p1', terminal_id: 'one', tab_id: 't1', agent_status: 'idle' };
  const calls = [];
  function runner(session, args) {
    calls.push(args.join(' '));
    return JSON.stringify({ result: { pane, panes: [pane], agents: [{ name: 'reader', pane_id: 'p1' }] } });
  }
  const cli = (cmd, id, ...args) => runCli([cmd, '--ledger', ledger, '--id', id, ...args], runner);
  cli('register', 'old', '--issue', 'DD-1', '--agent', 'legacy', '--stage', 'spec');
  assert.throws(() => cli('set-stage', 'old', '--stage', 'done'), /缺少登记/);
  launched(ledger, 'p1', 'reader');
  cli('register', 'read', '--issue', 'DD-1', '--agent', 'reader', '--stage', 'spec', '--pane', 'p1', '--pane-only', '--label', '只读核对');
  pane.terminal_id = 'two';
  assert.throws(() => cli('set-stage', 'read', '--stage', 'done'), /身份/);
  assert.equal(calls.includes('pane close p1'), false);
  pane.terminal_id = 'one';
  cli('set-stage', 'read', '--stage', 'done');
  assert.equal(calls.at(-1), 'pane close p1');
});

// 期望值来源：用户纠正“调度完找不到智能体工作的痕迹”；lane 必须能按所服务的 issue 找回。
test('register 必须登记所服务的 issue；poll 各栏带出 issue', () => {
  const ledgerPath = makeTempLedger();
  const register = (...extra) => runCli(['register', '--ledger', ledgerPath, '--stage', 'spec', ...extra]);
  assert.throws(() => register('--id', 'orphan', '--agent', 'orphan'), /--issue/);
  assert.throws(() => register('--id', 'orphan', '--agent', 'orphan', '--issue', 'JB 512'), /--issue/);
  register('--id', 'm3', '--agent', 'm3', '--issue', 'JB-512');
  register('--id', 'm4', '--agent', 'm4', '--issue', 'https://linear.app/erplus/issue/JB-515/spec');
  runCli(['escalate', '--ledger', ledgerPath, '--id', 'm4', '--reason', '缺权限']);
  const agents = [{ name: 'm3', pane_id: 'p1', agent_status: 'working' }];
  const res = runCli(['poll', '--ledger', ledgerPath], () => JSON.stringify({ result: { agents } }));
  assert.deepEqual(res.output.working.map((lane) => lane.issue), ['JB-512']);
  assert.deepEqual(res.output.escalated.map((lane) => lane.issue), ['https://linear.app/erplus/issue/JB-515/spec']);
});

// 期望值来源：用户纠正“只靠 4–5 分钟定时巡检导致等回复延迟与空转”；
// ─── 哨兵：代码巡检，变化才唤醒 ───────────────────────────────────────────────
// 现场：2026-11-24/25 四个总控会话被定时任务唤醒 178 次，每次约 57 万输入 token，
// 其中 70 次总控什么都没说。没有变化的巡检不该进模型。

function liveAgents(agents) {
  return (_session, args) => {
    if (args[1] === 'list') return JSON.stringify({ result: { agents: agents() } });
    if (args[1] === 'read') return JSON.stringify({ result: { text: `tail of ${args[2]}` } });
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };
}

function editLedger(ledgerPath, edit) {
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  edit(ledger.lanes);
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger));
}

function fakeLaunchctl() {
  const jobs = new Map();
  function launchctl([command, ...args]) {
    if (command === 'submit') {
      assert.equal(args[0], '-l');
      assert.ok(!jobs.has(args[1]), 'duplicate launchd job');
      jobs.set(args[1], { pid: 101, program: args.slice(args.indexOf('--') + 1) });
    } else if (command === 'list') {
      const job = jobs.get(args[0]);
      if (!job) return { status: 113 };
      return { status: 0, stdout: job.pid === null ? '' : `"PID" = ${job.pid};\n` };
    } else {
      assert.equal(command, 'remove');
      assert.ok(jobs.delete(args[0]), 'only the registered job can be removed');
    }
    return { status: 0 };
  }
  return { jobs, launchctl };
}

test('DD-758 registered sentinel recovers after being killed without replaying the ledger baseline', async () => {
  const { launchctl, jobs } = fakeLaunchctl();
  const ledgerPath = makeTempLedger();
  const base = ['--session', 'recovery', '--ledger', ledgerPath];
  const deps = { launchctl };
  const live = { name: 'auto-a', agent_status: 'idle', state_change_seq: 5 };
  const runner = liveAgents(() => [live]);
  const cli = (command, ...args) => runCli([command, ...base, ...args], runner, deps).output;
  cli('register', '--issue', 'DD-758', '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline');
  const { sentinel } = cli('watch', '--id', 'a');
  const label = 'com.dverity.herdr-autopilot.recovery.thread-a';
  assert.ok(jobs.has(label), 'watch must leave a launchd job that can restart the sentinel');
  assert.equal(sentinel.label, label);
  assert.ok(jobs.get(label).program.includes('sentinel'));
  assert.ok(jobs.get(label).program.includes(ledgerPath));

  const tick = () => cli('poll', '--thread', 'thread-a', '--managed');
  const wakes = [];
  async function runProcess() {
    return runSentinel({
      threadId: 'thread-a',
      poll: tick,
      wake: ({ message }) => wakes.push(message),
      sleep: () => { throw new Error('end test process'); },
    });
  }
  live.state_change_seq = 6;
  await assert.rejects(runProcess(), /end test process/);
  assert.equal(wakes.length, 1);
  jobs.get(label).pid = null;
  assert.deepEqual(cli('poll').unwatched, [], 'launchd still owns a job during its restart delay');
  jobs.get(label).pid = 102;
  await assert.rejects(runProcess(), /end test process/);
  assert.equal(wakes.length, 1, 'an acknowledged ledger signature survives process loss');
  live.state_change_seq = 7;
  await assert.rejects(runProcess(), /end test process/);
  assert.equal(wakes.length, 2, 'a new state still wakes the coordinator');
  jobs.delete(label);
  assert.deepEqual(cli('poll').unwatched.map(({ id }) => id), ['a']);
});

test('DD-758 the managed tick unregisters its job after the last lane unsubscribes', () => {
  const { launchctl, jobs } = fakeLaunchctl();
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  const deps = { launchctl };
  const runner = liveAgents(() => [{ name: 'auto-a', agent_status: 'working' }]);
  const cli = (command, ...args) => runCli([command, ...base, ...args], runner, deps).output;
  cli('register', '--issue', 'DD-758', '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline');
  cli('watch', '--id', 'a');
  const label = 'com.dverity.herdr-autopilot.default.thread-a';
  const tick = () => cli('poll', '--thread', 'thread-a', '--managed');
  assert.equal(tick().watching, 1);
  assert.ok(jobs.has(label));
  cli('set-stage', '--id', 'a', '--stage', 'awaiting_merge');
  assert.equal(tick().watching, 0);
  assert.ok(!jobs.has(label), 'nothing_watched must remove the launchd job');
  cli('set-stage', '--id', 'a', '--stage', 'pipeline');
  cli('watch', '--id', 'a');
  assert.ok(jobs.has(label), 'a new subscription can start the same job again');
});

test('watch subscribes a lane with its current state as baseline and keeps one sentinel per thread', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-1', ...base, '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline']);
  runCli(['register', '--issue', 'JB-2', ...base, '--id', 'b', '--agent', 'auto-b', '--stage', 'pipeline']);
  const runner = liveAgents(() => [
    { name: 'auto-a', agent_status: 'idle', state_change_seq: 5 },
    { name: 'auto-b', agent_status: 'working', state_change_seq: 8 },
  ]);
  const { jobs, launchctl } = fakeLaunchctl();
  const watch = (id, thread) => runCli(['watch', ...base, '--id', id, '--thread', thread], runner, { launchctl }).output;

  const first = watch('a', 'thread-a');
  assert.equal(first.watching, true);
  assert.equal(first.baseline, 'idle@5');
  assert.equal(first.sentinel.already_running, false);

  const second = watch('b', 'thread-a');
  assert.equal(second.baseline, null, 'a working lane has nothing to remember yet');
  assert.equal(second.sentinel.already_running, true);
  assert.deepEqual([...jobs.keys()], [first.sentinel.label], 'one launchd job per thread');
  assert.equal(second.sentinel.label, first.sentinel.label);

  const lanes = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')).lanes;
  assert.equal(lanes.a.wake_thread, 'thread-a');
  assert.equal(lanes.a.woken_sig, 'idle@5');
});

// 现场：default.watch.jb348-carousel.log 第一行。watcher 等到终态才发现缺 T3 环境，那次唤醒丢了。
test('watch refuses to subscribe when it could never wake the thread or tell a change', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-348', ...base, '--id', 'carousel', '--agent', 'carousel', '--stage', 'pipeline']);
  let spawns = 0;
  const launchctl = () => { spawns += 1; assert.fail('watch should fail before querying launchd'); };
  const idle = liveAgents(() => [{ name: 'carousel', agent_status: 'idle', state_change_seq: 1 }]);
  const argv = ['watch', ...base, '--id', 'carousel', '--thread', 'thread-a'];

  assert.throws(() => runCli(argv, idle, { env: {}, launchctl }), /T3CODE_CLI_PATH/);
  assert.throws(() => runCli(argv, idle, { env: { T3CODE_CLI_PATH: '/nonexistent/t3' }, launchctl }), /T3CODE_CLI_PATH/);
  assert.throws(() => runCli(['watch', ...base, '--id', 'carousel'], idle,
    { env: { T3CODE_CLI_PATH: process.execPath }, launchctl }), /缺少总控线程身份/);
  assert.throws(() => runCli(argv, liveAgents(() => []), { launchctl }), /不在 Herdr/);
  const noSeq = liveAgents(() => [{ name: 'carousel', agent_status: 'idle' }]);
  assert.throws(() => runCli(argv, noSeq, { launchctl }), /state_change_seq/);
  runCli(['escalate', ...base, '--id', 'carousel', '--reason', 'needs human']);
  assert.throws(() => runCli(argv, idle, { launchctl }), /not active/);

  assert.equal(spawns, 0, 'no sentinel may be left running for a subscription that failed');
  assert.equal(JSON.parse(fs.readFileSync(ledgerPath, 'utf8')).lanes.carousel.wake_thread, undefined);
});

test('sentinel poll reports only changes after subscription, only for its thread, and another poll cannot eat them', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-1', ...base, '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline'], undefined, asThread('t1'));
  runCli(['register', '--issue', 'JB-2', ...base, '--id', 'b', '--agent', 'auto-b', '--stage', 'pipeline'], undefined, asThread('t2'));
  const seq = { a: 5, b: 3 };
  let agents = () => [
    { name: 'auto-a', agent_status: 'idle', state_change_seq: seq.a },
    { name: 'auto-b', agent_status: 'idle', state_change_seq: seq.b },
  ];
  const runner = (...args) => liveAgents(agents)(...args);
  const { launchctl } = fakeLaunchctl();
  runCli(['watch', ...base, '--id', 'a'], runner, asThread('t1', { launchctl }));
  runCli(['watch', ...base, '--id', 'b'], runner, asThread('t2', { launchctl }));
  const tick = (thread) => runCli(['poll', ...base, '--thread', thread], runner, asThread(thread)).output;
  const manual = (thread) => runCli(['poll', ...base], runner, asThread(thread, { launchctl })).output;

  // 订阅时的状态总控已经知道：不唤醒。
  const quiet = tick('t1');
  assert.equal(quiet.status, 'quiet');
  assert.equal(quiet.watching, 1);

  // 共用账本的另一个总控先 poll 了一轮，t1 的哨兵照样要报。
  seq.a = 7;
  assert.deepEqual(manual('t2').needs_attention.map((l) => l.id), ['b']);
  const changed = tick('t1');
  assert.equal(changed.status, 'attention');
  assert.deepEqual(changed.needs_attention.map((l) => l.id), ['a'], 'lane b belongs to another thread');
  assert.match(changed.needs_attention[0].tail, /tail of auto-a/);
  assert.equal(tick('t1').status, 'quiet', 'the same state wakes once');

  // 哨兵报过的，总控手动 poll 不再重报。
  seq.a = 9;
  assert.equal(tick('t1').status, 'attention');
  assert.deepEqual(manual('t1').unchanged.map((l) => l.id), ['a']);

  // agent 消失也是变化；回到 working 后再消失要再报。
  const all = agents;
  agents = () => [];
  assert.deepEqual(tick('t1').missing.map((l) => l.id), ['a']);
  assert.equal(tick('t1').status, 'quiet');
  agents = () => all().map((agent) => ({ ...agent, agent_status: 'working' }));
  assert.equal(tick('t1').status, 'quiet');
  agents = () => [];
  assert.deepEqual(tick('t1').missing.map((l) => l.id), ['a']);

  // escalated 不唤醒，但哨兵仍要等它恢复。
  runCli(['escalate', ...base, '--id', 'a', '--reason', 'needs human'], undefined, asThread('t1'));
  const parked = tick('t1');
  assert.equal(parked.status, 'quiet');
  assert.equal(parked.watching, 1);
  editLedger(ledgerPath, (lanes) => { lanes.a.status = 'done'; lanes.a.stage = 'done'; });
  assert.equal(tick('t1').watching, 0);

  // 读不到状态序号就分不清变没变：失败，不能每拍都唤醒。
  agents = () => [{ name: 'auto-b', agent_status: 'idle' }];
  assert.throws(() => tick('t2'), /state_change_seq/);
});

// 现场：2026-12-08 coyava #133 总控 1d80b420。子票 #140 输出 LANE_DONE 后，Driver 在 watcher 里同步跑的
// swift test 挂死，协调者 t13 从 5:06 停在 done 没人叫；序号不变，哨兵一直不唤醒，用户只能手动催。
// 另一次协调者提问后挂着后台 shell，一直报 working，同样没人叫。
test('sentinel wakes once when a lane sits still for 10 minutes, whether done or stuck working', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-1', ...base, '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline']);
  const live = { status: 'done', seq: 5, tail: 'waiting for driver' };
  const runner = (_session, args) => {
    if (args[1] === 'list') return JSON.stringify({ result: { agents: [{ name: 'auto-a', agent_status: live.status, state_change_seq: live.seq }] } });
    if (args[1] === 'read') return JSON.stringify({ result: { text: live.tail } });
    throw new Error(`unexpected call: ${args.join(' ')}`);
  };
  runCli(['watch', ...base, '--id', 'a'], runner);
  const minute = 60 * 1000;
  const tick = (at) => runCli(['poll', ...base, '--thread', 'thread-a'], runner, { now: () => at * minute }).output;

  assert.equal(tick(0).status, 'quiet');
  assert.equal(tick(9).status, 'quiet', 'nine still minutes is not a stall yet');
  const stalled = tick(10);
  assert.equal(stalled.status, 'attention');
  assert.deepEqual(stalled.stalled.map((l) => [l.id, l.state, l.stalled_minutes]), [['a', 'done', 10]]);
  assert.match(stalled.stalled[0].tail, /waiting for driver/);
  assert.equal(tick(30).status, 'quiet', 'one stall wakes once');

  // 协调者被催动后，指纹变了重新计时；之后挂着后台 shell 报 working 却不动，也算卡住。
  Object.assign(live, { status: 'working', seq: 6, tail: '1 shell still running · 选 A 还是 B？' });
  assert.equal(tick(31).status, 'quiet');
  assert.deepEqual(tick(41).stalled.map((l) => [l.id, l.state]), [['a', 'working']]);

  // 真在干活的 working，尾部计时器一直在走，不算卡住。
  for (let at = 42; at <= 70; at += 1) {
    live.tail = `Cooked for ${at}m`;
    assert.equal(tick(at).status, 'quiet');
  }
});

// 现场：2026-12-01 folbi 总控 1bc07b94 与 JB-661 总控 c1131d57 共用 default 账本。
// folbi 总控跑 poll --full 看到 JB-661 等批复，把用户给 folbi 的「通过」转给了 JB-661，
// 又 watch 了 JB-661，之后 JB-661 的 WAKE 全进了 folbi 线程，并替它合了 PR。
test('两个总控共用账本时，各自只看得见、只碰得到自己登记的 lane', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  const folbi = 'folbi-thread';
  const jb = 'jb661-thread';
  runCli(['register', '--issue', 'JB-661', ...base, '--id', 'jb661', '--agent', 'jb661', '--stage', 'pipeline'], undefined, asThread(jb));
  runCli(['register', '--issue', 'DD-60', ...base, '--id', 'folbi60', '--agent', 'folbi60', '--stage', 'tickets'], undefined, asThread(folbi));
  const runner = liveAgents(() => [
    { name: 'jb661', agent_status: 'idle', state_change_seq: 4 },
    { name: 'folbi60', agent_status: 'working', state_change_seq: 2 },
  ]);
  const { launchctl } = fakeLaunchctl();
  runCli(['watch', ...base, '--id', 'jb661'], runner, asThread(jb, { launchctl }));

  // folbi 总控的全量巡检里没有 JB-661，只知道别的线程还有 1 条在跑。
  const seen = runCli(['poll', ...base, '--full'], runner, asThread(folbi)).output;
  const ids = ['working', 'needs_attention', 'escalated', 'awaiting_merge', 'missing', 'unchanged', 'unwatched', 'unreleased']
    .flatMap((bucket) => seen[bucket].map((l) => l.id));
  assert.deepEqual(ids, ['folbi60']);
  assert.equal(seen.other_threads, 1);

  // 回复、改阶段、升级、恢复、改订阅，碰 JB-661 一律失败，账本不变。
  const before = fs.readFileSync(ledgerPath, 'utf8');
  for (const argv of [
    ['record-reply', '--id', 'jb661', '--note', '通过'],
    ['set-stage', '--id', 'jb661', '--stage', 'awaiting_merge'],
    ['escalate', '--id', 'jb661', '--reason', 'x'],
    ['resolve', '--id', 'jb661'],
    ['watch', '--id', 'jb661'],
  ]) {
    assert.throws(() => runCli([...argv.slice(0, 1), ...base, ...argv.slice(1)], runner, asThread(folbi, { launchctl })),
      /归线程 jb661-thread，不归本线程 folbi-thread/, argv[0]);
  }
  // 冒用别的线程 ID 也不行：--thread 必须和本线程注入的身份一致。
  assert.throws(() => runCli(['watch', ...base, '--id', 'jb661', '--thread', jb], runner, asThread(folbi, { launchctl })), /不符/);
  assert.equal(fs.readFileSync(ledgerPath, 'utf8'), before);

  // JB-661 的变化只唤醒它自己的总控。
  assert.equal(runCli(['poll', ...base, '--thread', folbi], runner, asThread(folbi)).output.watching, 0);

  // 确属交接：新线程用 adopt 显式接手，--from 必须写对原线程；旧订阅随之作废。
  assert.throws(() => runCli(['adopt', ...base, '--id', 'jb661', '--from', 'someone'], runner, asThread(folbi)), /与 --from someone 不符/);
  const adopted = runCli(['adopt', ...base, '--id', 'jb661', '--from', jb], runner, asThread(folbi)).output;
  assert.equal(adopted.owner_thread, folbi);
  assert.equal(runCli(['poll', ...base, '--thread', jb], runner, asThread(jb)).output.watching, 0);
  assert.throws(() => runCli(['record-reply', ...base, '--id', 'jb661'], runner, asThread(jb)), /归线程 folbi-thread/);
});

// 旧账本的 lane 没有 owner_thread：沿用当时的唤醒线程；无主 lane 谁都不报，只能 adopt --from none。
test('旧账本 lane 按唤醒线程认主，无主 lane 须显式 adopt', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-1', ...base, '--id', 'watched', '--agent', 'auto-a', '--stage', 'pipeline']);
  runCli(['register', '--issue', 'JB-2', ...base, '--id', 'orphan', '--agent', 'auto-b', '--stage', 'pipeline']);
  editLedger(ledgerPath, (lanes) => {
    delete lanes.watched.owner_thread;
    lanes.watched.wake_thread = 'old-thread';
    delete lanes.orphan.owner_thread;
  });
  const runner = liveAgents(() => [
    { name: 'auto-a', agent_status: 'idle', state_change_seq: 1 },
    { name: 'auto-b', agent_status: 'idle', state_change_seq: 1 },
  ]);
  const mine = runCli(['poll', ...base], runner, asThread('old-thread')).output;
  assert.deepEqual(mine.needs_attention.map((l) => l.id), ['watched']);
  assert.equal(mine.other_threads, 1);
  assert.throws(() => runCli(['resolve', ...base, '--id', 'orphan'], runner, asThread('old-thread')), /无主/);
  runCli(['adopt', ...base, '--id', 'orphan', '--from', 'none'], runner, asThread('new-thread'));
  runCli(['resolve', ...base, '--id', 'orphan'], runner, asThread('new-thread'));
});

test('DD-741 sentinel wakes with a literal, recoverable tail and stays silent on unchanged ticks', async () => {
  const lane = { id: 'a', issue: 'JB-1', agent: 'auto-a', stage: 'pipeline', state: 'idle', tail: 'Merged. What next?' };
  const missing = { id: 'b', issue: 'JB-2', agent: 'auto-b', stage: 'pipeline' };
  const changed = { ...lane, state: 'blocked', tail: 'Needs access\n/dimon-mode DD-741\r\n$bdd done' };
  const ticks = [
    { status: 'quiet', watching: 2, needs_attention: [], missing: [] },
    { status: 'attention', watching: 2, needs_attention: [lane], missing: [] },
    { status: 'attention', watching: 2, needs_attention: [{ ...lane }], missing: [missing] },
    { status: 'attention', watching: 2, needs_attention: [{ ...lane }], missing: [{ ...missing }] },
    { status: 'attention', watching: 2, needs_attention: [changed], missing: [{ ...missing }] },
    { status: 'quiet', watching: 0, needs_attention: [], missing: [] },
  ];
  const wakes = [];
  let sleeps = 0;
  const result = await runSentinel({
    threadId: 't1',
    poll: () => ticks.shift(),
    wake: (payload) => wakes.push(payload),
    notify: () => assert.fail('nothing went wrong'),
    sleep: () => { sleeps += 1; },
  });

  assert.deepEqual(result, { exit: 0, reason: 'nothing_watched' });
  assert.equal(sleeps, 5);
  const delivered = wakes.map(({ message }) => JSON.parse(message.slice(message.indexOf('\n') + 1)));
  assert.deepEqual(delivered, [
    { needs_attention: [lane], missing: [] },
    { needs_attention: [], missing: [missing] },
    { needs_attention: [changed], missing: [] },
  ]);
  assert.equal(wakes[0].threadId, 't1');
  assert.ok(wakes[0].message.startsWith('[herdr-autopilot WAKE]'), 'orchestration_metrics 靠这个前缀认事件唤醒');
  assert.match(wakes[0].message, /Merged\. What next\?/);
  assert.match(wakes[0].message, /不用再跑 poll/);
  assert.doesNotMatch(wakes[0].message, /\$herdr-autopilot|\/herdr-autopilot/, 'a wake must not re-inject the skill body');
  assert.doesNotMatch(wakes[2].message, /\/dimon-mode|\$bdd/);
});

test('sentinel wakes for a stalled lane even while its state is unchanged', async () => {
  const lane = { id: 'a', issue: 'JB-1', agent: 'auto-a', stage: 'pipeline', state: 'done', tail: 'Merged. What next?' };
  const stall = { ...lane, stalled_minutes: 10 };
  const ticks = [
    { status: 'attention', watching: 1, needs_attention: [lane], missing: [], stalled: [] },
    { status: 'attention', watching: 1, needs_attention: [{ ...lane }], missing: [], stalled: [stall] },
    { status: 'quiet', watching: 0, needs_attention: [], missing: [], stalled: [] },
  ];
  const wakes = [];
  await runSentinel({ threadId: 't1', poll: () => ticks.shift(), wake: (p) => wakes.push(p.message), notify: () => {}, sleep: () => {} });
  assert.equal(wakes.length, 2);
  const second = JSON.parse(wakes[1].slice(wakes[1].indexOf('\n') + 1));
  assert.deepEqual(second, { needs_attention: [], missing: [], stalled: [stall] });
  assert.match(wakes[1], /stalled/);
});

test('S8 shared sentinel coalesces Herdr deltas with a busy probe and preserves default delivery', async () => {
  for (const withProbe of [true, false]) {
    const base = ['--ledger', makeTempLedger()];
    const agents = ['a', 'b'].map(name => ({ name, agent_status: 'working', state_change_seq: 1 }));
    const runner = liveAgents(() => agents);
    const { launchctl } = fakeLaunchctl();
    const cli = (command, ...args) => runCli([command, ...base, ...args], runner, { launchctl }).output;
    for (const [index, { name }] of agents.entries()) {
      cli('register', '--issue', `JB-${index + 1}`, '--id', name, '--agent', name, '--stage', 'pipeline');
      cli('watch', '--id', name);
    }
    const wakes = [];
    const wakeCounts = [];
    const polled = [];
    let tick = 0;
    const result = await runSentinel({
      threadId: T3_ENV.T3CODE_THREAD_ID,
      ...(withProbe ? { isOwnerBusy: () => tick < 2 } : {}),
      poll: () => {
        if (tick < 2) Object.assign(agents[tick], { agent_status: 'idle', state_change_seq: 2 });
        if (tick === 3) {
          for (const { name } of agents) cli('set-stage', '--id', name, '--stage', 'awaiting_merge');
        }
        const snapshot = cli('poll', '--thread', T3_ENV.T3CODE_THREAD_ID);
        polled.push(snapshot.needs_attention.map(lane => lane.id));
        return snapshot;
      },
      wake: (payload) => wakes.push(payload),
      notify: assert.fail,
      sleep: () => { wakeCounts.push(wakes.length); tick += 1; },
    });
    assert.deepEqual(result, { exit: 0, reason: 'nothing_watched' });
    assert.deepEqual(polled, [['a'], ['b'], [], []]);
    const delivered = wakes.map(({ threadId, message }) => {
      assert.equal(threadId, T3_ENV.T3CODE_THREAD_ID);
      return JSON.parse(message.split('\n').slice(1).join('\n')).needs_attention.map(lane => lane.id);
    });
    assert.deepEqual(wakeCounts, withProbe ? [0, 0, 1] : [1, 2, 2]);
    assert.deepEqual(delivered, withProbe ? [['a', 'b']] : [['a'], ['b']]);
  }
});

test('DD-862 mod-single-flight-sentinel drops Herdr pending lanes that recover, unsubscribe or lose identity', async (t) => {
  for (const scenario of ['working', 'unsubscribe', 'identity']) {
    await t.test(scenario, async () => {
      const base = ['--ledger', makeTempLedger()];
      const agents = ['a', 'b'].map(name => ({ name, pane_id: name, terminal_id: 'term-' + name, cwd: '/cwd',
        agent_status: 'working', state_change_seq: 1 }));
      const runner = liveAgents(() => agents);
      const { launchctl } = fakeLaunchctl();
      const cli = (command, ...args) => runCli([command, ...base, ...args], runner, { launchctl }).output;
      for (const name of ['a', 'b']) {
        cli('register', '--issue', 'DD-862', '--id', name, '--agent', name, '--stage', 'pipeline');
        cli('watch', '--id', name);
      }
      editLedger(base[1], lanes => Object.assign(lanes.a, { pane: 'a', terminal_id: 'term-a', cwd: '/cwd' }));
      let tick = 0;
      const sent = [];
      await runSentinel({
        threadId: T3_ENV.T3CODE_THREAD_ID,
        poll: () => {
          if (tick === 3) return { watching: 0 };
          if (tick === 0) for (const agent of agents) Object.assign(agent, { agent_status: 'idle', state_change_seq: 2 });
          if (tick === 1 && scenario === 'working') Object.assign(agents[0], { agent_status: 'working', state_change_seq: 3 });
          if (tick === 1 && scenario === 'unsubscribe') cli('set-stage', '--id', 'a', '--stage', 'awaiting_merge');
          if (tick === 1 && scenario === 'identity') Object.assign(agents[0], { terminal_id: 'other-terminal', cwd: '/other' });
          return cli('poll', '--thread', T3_ENV.T3CODE_THREAD_ID);
        },
        isOwnerBusy: () => tick === 0,
        wake: ({ message }) => sent.push(JSON.parse(message.slice(message.indexOf('\n'))).needs_attention.map(lane => lane.id)),
        notify: assert.fail,
        sleep: () => { tick += 1; },
      });
      assert.deepEqual(sent, [['b']]);
    });
  }
});

test('DD-862 extra:herdr-retry-alerts default sentinel attempts a failed delta and alerts only once', async () => {
  const attention = { status: 'attention', watching: 1, needs_attention: [{ id: 'a', state: 'idle' }], missing: [], stalled: [] };
  const quiet = { status: 'quiet', watching: 1, needs_attention: [], missing: [], stalled: [] };
  const ticks = [attention, quiet, quiet, { watching: 0 }];
  const attempts = [];
  const alerts = [];
  await runSentinel({
    threadId: 'fixture-owner',
    poll: () => ticks.shift(),
    wake: (payload) => { attempts.push(payload); throw new Error('offline'); },
    notify: text => alerts.push(text),
    sleep: () => {},
  });
  assert.equal(attempts.length, 1);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /offline/);
});

test('sentinel tells the human when it cannot wake the thread, and gives up after three failed polls', async () => {
  const attention = { status: 'attention', watching: 1, needs_attention: [{ id: 'a' }], missing: [] };
  const notes = [];
  const ticks = [attention, { status: 'quiet', watching: 0 }];
  const lost = await runSentinel({
    threadId: 't1',
    poll: () => ticks.shift(),
    wake: () => { throw new Error('401 unauthorized'); },
    notify: (text) => notes.push(text),
    sleep: () => {},
  });
  assert.equal(lost.exit, 0, 'a failed wake does not stop the sentinel');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /401 unauthorized/);

  notes.length = 0;
  const flaky = [new Error('lock busy'), new Error('lock busy'), { status: 'quiet', watching: 1 },
    new Error('herdr down'), new Error('herdr down'), new Error('herdr down')];
  const dead = await runSentinel({
    threadId: 't1',
    poll: () => { const next = flaky.shift(); if (next instanceof Error) throw next; return next; },
    wake: () => assert.fail('nothing to wake for'),
    notify: (text) => notes.push(text),
    sleep: () => {},
  });
  assert.equal(dead.exit, 1);
  assert.equal(flaky.length, 0, 'two failures followed by a good poll do not count toward the limit');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /herdr down/);
});

test('poll flags only subscribed lanes whose launchd job is absent as unwatched', () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  runCli(['register', '--issue', 'JB-1', ...base, '--id', 'a', '--agent', 'auto-a', '--stage', 'pipeline']);
  runCli(['register', '--issue', 'JB-2', ...base, '--id', 'b', '--agent', 'auto-b', '--stage', 'pipeline']);
  const runner = liveAgents(() => [
    { name: 'auto-a', agent_status: 'working', state_change_seq: 5 },
    { name: 'auto-b', agent_status: 'working', state_change_seq: 6 },
  ]);
  const { launchctl, jobs } = fakeLaunchctl();
  const { sentinel } = runCli(['watch', ...base, '--id', 'a', '--thread', 'thread-a'], runner, { launchctl }).output;
  const poll = () => runCli(['poll', ...base], runner, { launchctl }).output;

  const healthy = poll();
  assert.equal(healthy.status, 'quiet');
  assert.deepEqual(healthy.unwatched, []);

  jobs.delete(sentinel.label);
  const orphaned = poll();
  assert.equal(orphaned.status, 'attention');
  assert.deepEqual(orphaned.unwatched.map((l) => [l.id, l.thread]), [['a', 'thread-a']]);
});

// 期望值来源：用户纠正 e9bf46be-d564-4ec6-b871-31f573a5970a 调度期间 JB-512/JB-542/JB-548 全程留在 Backlog；
// register 必须把直接 issue 与未开始父链置为 In Progress 并回读，awaiting_merge 推至 In Review，done 仅关闭直接 issue。
test('Linear issue sync promotes ticket and unstarted parents on register, moves to In Review and Done with readback', () => {
  const statuses = [
    { id: 'st-backlog', type: 'backlog', name: 'Backlog' },
    { id: 'st-todo', type: 'unstarted', name: 'Todo' },
    { id: 'st-progress', type: 'started', name: 'In Progress' },
    { id: 'st-review', type: 'started', name: 'In Review' },
    { id: 'st-done', type: 'completed', name: 'Done' },
    { id: 'st-canceled', type: 'canceled', name: 'Canceled' },
  ];
  const db = {
    'JB-512': { id: 'JB-512', status: 'Backlog', statusType: 'backlog', teamId: 'team-jb', parentId: null },
    'JB-542': { id: 'JB-542', status: 'Backlog', statusType: 'backlog', teamId: 'team-jb', parentId: 'JB-512' },
    'JB-548': { id: 'JB-548', status: 'Backlog', statusType: 'backlog', teamId: 'team-jb', parentId: 'JB-542' },
  };
  const mutations = [];
  const callLinear = (tool, args) => {
    if (tool === 'get_issue') return { ...db[args.id] };
    if (tool === 'list_issue_statuses') return statuses;
    if (tool === 'save_issue') {
      mutations.push(args);
      const next = statuses.find((s) => s.id === args.state || s.name === args.state);
      db[args.id].status = next.name;
      db[args.id].statusType = next.type;
      return { id: args.id };
    }
    throw new Error(`unexpected tool ${tool}`);
  };
  const realSync = (issue, target) => syncIssueState(issue, target, { callLinear });

  const ledgerPath = makeTempLedger();
  const reg = runCli(
    ['register', '--ledger', ledgerPath, '--id', 'jb548', '--issue', 'https://linear.app/erplus/issue/JB-548/demo', '--agent', 'jb548', '--stage', 'pipeline'],
    undefined,
    { issueSync: realSync }
  );
  assert.equal(reg.exitCode, 0);
  assert.equal(reg.output.issue_state, 'In Progress');
  assert.equal(db['JB-548'].status, 'In Progress');
  assert.equal(db['JB-542'].status, 'In Progress');
  assert.equal(db['JB-512'].status, 'In Progress');

  // Re-running sync-issue --target started is idempotent (zero mutations).
  const beforeCount = mutations.length;
  const noop = runCli(['sync-issue', '--issue', 'JB-548', '--target', 'started'], undefined, { issueSync: realSync });
  assert.equal(noop.output.changed, false);
  assert.equal(mutations.length, beforeCount);

  // Poll surfaces synced issue_state.
  const poll = runCli(
    ['poll', '--ledger', ledgerPath],
    () => JSON.stringify({ result: { agents: [{ name: 'jb548', pane_id: 'p1', agent_status: 'working' }] } }),
    { issueSync: realSync }
  );
  assert.equal(poll.output.working[0].issue_state, 'In Progress');

  // awaiting_merge moves direct issue to In Review; parents stay In Progress.
  const review = runCli(
    ['set-stage', '--ledger', ledgerPath, '--id', 'jb548', '--stage', 'awaiting_merge'],
    undefined,
    { issueSync: realSync }
  );
  assert.equal(review.output.issue_state, 'In Review');
  assert.equal(db['JB-548'].status, 'In Review');
  assert.equal(db['JB-542'].status, 'In Progress');

  // sync-issue --target done closes only JB-548, never parent Spec/Epic.
  const closed = runCli(['sync-issue', '--issue', 'JB-548', '--target', 'done'], undefined, { issueSync: realSync });
  assert.equal(closed.output.state, 'Done');
  assert.equal(db['JB-548'].status, 'Done');
  assert.equal(db['JB-542'].status, 'In Progress');
  assert.equal(db['JB-512'].status, 'In Progress');
});

// 期望值来源：$correct 证明旧错误会失败——若 issue 写入后回读仍留在 Backlog，register 与 set-stage --stage done 必须 fail-close。
test('register and set-stage done fail-close when issue readback remains Backlog, and done retry is idempotent', () => {
  const { execFileSync } = require('node:child_process');
  const statuses = [
    { id: 'st-backlog', type: 'backlog', name: 'Backlog' },
    { id: 'st-progress', type: 'started', name: 'In Progress' },
    { id: 'st-review', type: 'started', name: 'In Review' },
    { id: 'st-done', type: 'completed', name: 'Done' },
  ];
  let dropWrites = true;
  const issue = { id: 'JB-548', status: 'Backlog', statusType: 'backlog', teamId: 'team-jb', parentId: null };
  const callLinear = (tool, args) => {
    if (tool === 'get_issue') return { ...issue };
    if (tool === 'list_issue_statuses') return statuses;
    if (tool === 'save_issue') {
      if (!dropWrites) {
        const next = statuses.find((s) => s.id === args.state || s.name === args.state);
        issue.status = next.name;
        issue.statusType = next.type;
      }
      return { id: args.id };
    }
    throw new Error(`unexpected tool ${tool}`);
  };
  const realSync = (raw, target) => syncIssueState(raw, target, { callLinear });

  // 1) Old error on register: issue stays Backlog -> register fails and writes nothing to ledger.
  const ledger = makeTempLedger();
  assert.throws(
    () => runCli(['register', '--ledger', ledger, '--id', 'jb548', '--issue', 'JB-548', '--agent', 'jb548', '--stage', 'pipeline'], undefined, { issueSync: realSync }),
    /状态回读校验失败/
  );
  assert.equal(runCli(['list', '--ledger', ledger]).output.lanes.length, 0);

  // 2) Normal register with real worktree + pane, then simulate failure on done.
  dropWrites = false;
  const repo = fs.realpathSync(path.dirname(ledger));
  const tree = path.join(repo, 'jb548-tree');
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=test',
    '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  git(repo, 'init', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'jb548-branch', tree);
  git(tree, 'commit', '--allow-empty', '-m', 'work');
  git(repo, 'merge', '--ff-only', 'jb548-branch');

  const pane = { pane_id: 'p1', tab_id: 't1', terminal_id: 'term', agent_status: 'done', cwd: tree };
  let closeCalls = 0;
  const runner = (_session, args) => {
    const key = args.slice(0, 2).join(' ');
    if (key === 'pane get') return JSON.stringify({ result: { pane } });
    if (key === 'tab rename' || key === 'pane rename') return '';
    if (key === 'pane list') return JSON.stringify({ result: { panes: closeCalls ? [] : [pane] } });
    if (key === 'agent list') return JSON.stringify({ result: { agents: [{ name: 'jb548', pane_id: 'p1' }] } });
    if (key === 'pane close') { closeCalls += 1; return ''; }
    throw new Error(`unexpected ${key}`);
  };
  launched(ledger, 'p1', 'jb548', ['--stage', 'pipeline']);
  runCli(
    ['register', '--ledger', ledger, '--id', 'jb548', '--issue', 'JB-548', '--agent', 'jb548', '--stage', 'pipeline', '--repo', repo, '--worktree', tree, '--base', 'main', '--pane', 'p1', '--label', '扩表Job'],
    runner,
    { issueSync: realSync }
  );
  assert.equal(issue.status, 'In Progress');

  // Old error on done: write silently dropped -> done fails-close and escalates lane.
  dropWrites = true;
  assert.throws(
    () => runCli(['set-stage', '--ledger', ledger, '--id', 'jb548', '--stage', 'done'], runner, { issueSync: realSync }),
    /状态回读校验失败/
  );
  const escalated = runCli(['list', '--ledger', ledger]).output.lanes[0];
  assert.equal(escalated.status, 'escalated');
  assert.match(escalated.escalated_reason, /状态回读校验失败/);

  // Retry once Linear recovers: closeout is idempotent (no second pane close), issue transitions to Done.
  dropWrites = false;
  const finished = runCli(['set-stage', '--ledger', ledger, '--id', 'jb548', '--stage', 'done'], runner, { issueSync: realSync });
  assert.equal(finished.output.status, 'done');
  assert.equal(finished.output.issue_state, 'Done');
  assert.equal(issue.status, 'Done');
  assert.equal(closeCalls, 1);
});

test('keep-issue-open requires reason, pane-only skips auto-close, terminal issues reject register, and GitHub URLs sync', () => {
  assert.deepEqual(parseIssueRef('https://github.com/Dimon94/skills/issues/42'), {
    tracker: 'github',
    repo: 'Dimon94/skills',
    number: '42',
  });

  // Terminal issue rejects register.
  const doneIssue = { id: 'JB-999', status: 'Done', statusType: 'completed', teamId: 't1', parentId: null };
  assert.throws(
    () => syncIssueState('JB-999', 'started', {
      callLinear: (tool) => (tool === 'get_issue' ? doneIssue : [{ id: 's1', type: 'started', name: 'In Progress' }]),
    }),
    /已处于终态/
  );

  // pane-only lane skips auto-closing issue on done; --keep-issue-open requires --reason and keeps issue at In Review.
  const ledger = makeTempLedger();
  const panes = [
    { pane_id: 'p1', terminal_id: 't1', tab_id: 'tab1', agent_status: 'idle' },
    { pane_id: 'p2', terminal_id: 't2', tab_id: 'tab2', agent_status: 'idle' },
  ];
  const agents = [
    { name: 'r1', pane_id: 'p1' },
    { name: 'r2', pane_id: 'p2' },
  ];
  const runner = (_session, args) => {
    const pane = args[0] === 'pane' && args[1] === 'get' ? panes.find((p) => p.pane_id === args[2]) : panes[0];
    return JSON.stringify({ result: { pane, panes, agents } });
  };
  const targets = [];
  const spySync = (issue, target) => {
    targets.push([issue, target]);
    return stubIssueSync(issue, target);
  };
  launched(ledger, 'p1', 'r1');
  runCli(['register', '--ledger', ledger, '--id', 'ro', '--issue', 'JB-512', '--agent', 'r1', '--stage', 'spec', '--pane', 'p1', '--pane-only', '--label', '巡检只读'], runner, { issueSync: spySync });
  runCli(['set-stage', '--ledger', ledger, '--id', 'ro', '--stage', 'done'], runner, { issueSync: spySync });
  assert.deepEqual(targets, [['JB-512', 'started']]);

  launched(ledger, 'p2', 'r2');
  runCli(['register', '--ledger', ledger, '--id', 'w1', '--issue', 'JB-513', '--agent', 'r2', '--stage', 'spec', '--pane', 'p2', '--pane-only', '--label', '留门验收'], runner, { issueSync: spySync });
  assert.throws(
    () => runCli(['set-stage', '--ledger', ledger, '--id', 'w1', '--stage', 'done', '--keep-issue-open'], runner, { issueSync: spySync }),
    /--reason/
  );
  const kept = runCli(
    ['set-stage', '--ledger', ledger, '--id', 'w1', '--stage', 'done', '--keep-issue-open', '--reason', '等待生产发布验收'],
    runner,
    { issueSync: spySync }
  );
  assert.equal(kept.output.status, 'done');
  assert.equal(kept.output.issue_state, 'In Review');
  assert.equal(kept.output.issue_kept_open_reason, '等待生产发布验收');

  // GitHub issue close + readback.
  let ghState = 'OPEN';
  const ghRes = syncIssueState('https://github.com/Dimon94/skills/issues/42', 'done', {
    runGh: (args) => {
      if (args[1] === 'view') return JSON.stringify({ state: ghState });
      if (args[1] === 'close') { ghState = 'CLOSED'; return ''; }
      throw new Error(`unexpected gh ${args.join(' ')}`);
    },
  });
  assert.equal(ghRes.state, 'CLOSED');
  assert.equal(ghRes.changed, true);
});

// 期望值来源：用户纠正 Herdr 调度未按 2x2 四格落位、未按“中文简写+英文+issue号”命名 workspace/tab/pane。
test('place enforces 2x2 four-quadrant grid, overflows to -2 tab on 5th pane, and validates CJK display width', () => {
  const ledger = makeTempLedger();
  assert.equal(displayWidth('JB-512 零停机 M3'), 16);
  assert.throws(
    () => formatVisualLabel({ issue: 'JB-512', label: '生产分层零停机发布体系全量方案', maxCols: 20, kind: 'workspace' }),
    /显示宽度.*超过上限 20/
  );

  const tabs = [{ tab_id: 'w1:t0', label: 'JB-512 零停机 M3', pane_count: 1 }];
  const panes = [{ pane_id: 'w1:p0', tab_id: 'w1:t0', workspace_id: 'w1' }];
  const calls = [];
  let nextTab = 1;
  let nextPane = 1;

  const runner = (_session, args) => {
    calls.push(args);
    const cmd = args.slice(0, 2).join(' ');
    if (cmd === 'workspace rename' || cmd === 'pane rename') return '';
    if (cmd === 'tab list') return JSON.stringify({ result: { tabs } });
    if (cmd === 'workspace list') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'JB-512 零停机' }] } });
    if (cmd === 'pane list') return JSON.stringify({ result: { panes } });
    if (cmd === 'tab create') {
      const label = args[args.indexOf('--label') + 1];
      const tabId = `w1:t${nextTab++}`;
      const paneId = `w1:p${nextPane++}`;
      tabs.push({ tab_id: tabId, label, pane_count: 1 });
      panes.push({ pane_id: paneId, tab_id: tabId, workspace_id: 'w1' });
      return JSON.stringify({ result: { pane_id: paneId, tab_id: tabId, workspace_id: 'w1' } });
    }
    if (cmd === 'pane split') {
      const anchorId = args[args.indexOf('--pane') + 1];
      const anchor = panes.find((p) => p.pane_id === anchorId);
      const paneId = `w1:p${nextPane++}`;
      panes.push({ pane_id: paneId, tab_id: anchor.tab_id, workspace_id: 'w1' });
      tabs.find((t) => t.tab_id === anchor.tab_id).pane_count += 1;
      return JSON.stringify({ result: { pane_id: paneId, tab_id: anchor.tab_id, workspace_id: 'w1' } });
    }
    if (cmd === 'pane get') {
      const p = panes.find((item) => item.pane_id === args[2]);
      return JSON.stringify({ result: { pane: p } });
    }
    throw new Error(`unexpected herdr ${args.join(' ')}`);
  };

  const placeOne = (issue, paneLabel, extra = []) => runCli([
    'place', '--ledger', ledger, '--epic', 'JB-512', '--cwd', '/tmp/wt', '--issue', issue,
    '--tab-prefix', 'JB-512 实施', '--pane-label', paneLabel, '--exclude-tab', 'w1:t0', ...extra,
  ], runner).output;

  const r1 = placeOne('JB-546', '双向门禁', ['--workspace-label', '零停机 M3']);
  const r2 = placeOne('JB-547', 'PG连接池');
  const r3 = placeOne('JB-548', '扩表Job');
  const r4 = placeOne('JB-549', '滚动引擎');
  const r5 = placeOne('JB-550', 'API切流');

  assert.equal(r1.tab_label, 'JB-512 实施');
  assert.equal(r1.workspace_label, 'JB-512 零停机 M3');
  assert.equal(r1.pane_label, 'JB-546 双向门禁');
  assert.equal(r2.tab_id, r1.tab_id);
  assert.equal(r3.tab_id, r1.tab_id);
  assert.equal(r4.tab_id, r1.tab_id);
  assert.equal(r4.pane_count, 4);
  assert.equal(r5.tab_label, 'JB-512 实施-2');
  assert.equal(r5.pane_count, 1);

  // Verify exact 2x2 split geometry: 2nd -> right(p1), 3rd -> down(p1), 4th -> down(p2).
  const splits = calls.filter((c) => c[0] === 'pane' && c[1] === 'split').map((c) => [
    c[c.indexOf('--pane') + 1],
    c[c.indexOf('--direction') + 1],
  ]);
  assert.deepEqual(splits, [
    ['w1:p1', 'right'],
    ['w1:p1', 'down'],
    ['w1:p2', 'down'],
  ]);
});

// 期望值来源：$correct 重放旧错误——计划配 claude/Opus 5.5，lane 却被手写 `herdr agent start --kind pi` 启动后直接登记。
test('launch starts planning lanes from model config and register rejects panes not launched that way', () => {
  const ledger = makeTempLedger();
  const runner = (_s, args) => (args[0] === 'pane' && args[1] === 'get'
    ? JSON.stringify({ result: { pane: { pane_id: 'p1', tab_id: 't1' } } }) : '');
  const register = (agent) => runCli(['register', '--ledger', ledger, '--id', 'jb574', '--issue', 'JB-574',
    '--agent', agent, '--stage', 'tickets', '--pane', 'p1', '--label', '分发拆票'], runner);

  // 旧错误：pane 不经 launch 启动，register 必须拒绝。
  assert.throws(() => register('jb574'), /不是经 launch 按模型配置启动的/);

  // tickets 属 planning：按配置启动 claude / Opus 5.5，不落到默认 pi。
  const res = launched(ledger, 'p1', 'jb574', ['--stage', 'tickets']);
  assert.deepEqual(res.calls.filter((c) => c[0] === 'agent'), [
    ['agent', 'start', 'jb574', '--kind', 'claude', '--pane', 'p1', '--', '--model', 'claude-opus-5-5'],
  ]);
  assert.equal(res.output.task, 'planning');

  assert.throws(() => register('other'), /与 --agent "other" 不符/);
  const lane = register('jb574').output;
  assert.deepEqual([lane.launch.kind, lane.launch.model, lane.launch.task], ['claude', 'claude-opus-5-5', 'planning']);
  // 记录只能消费一次：同一 pane 不能再登记第二条 lane。
  assert.throws(() => runCli(['register', '--ledger', ledger, '--id', 'again', '--issue', 'JB-574', '--agent', 'jb574',
    '--stage', 'tickets', '--pane', 'p1', '--label', '分发拆票'], runner), /不是经 launch/);
});

test('launch requires an explicit task type for bugfix and rejects non-start plans', () => {
  const ledger = makeTempLedger();
  assert.throws(() => launched(ledger, 'p1', 'fix', ['--stage', 'bugfix']), /需要显式 --task/);
  assert.throws(() => rawRunCli(['launch', '--ledger', ledger, '--pane', 'p1', '--agent', 'fix', '--stage', 'spec'],
    () => '', { planner: () => ({ argv: ['herdr', 'pane', 'close', 'p1'] }) }), /不是 herdr agent start/);
});

function launchScenario() {
  const ledger = path.join(path.dirname(makeTempLedger()), 'lane ledger.json');
  const argv = ['launch', '--session', 'retry-test', '--ledger', ledger, '--pane', 'w1:p1', '--agent', 'retry', '--stage', 'spec'];
  const agent = { name: 'retry', pane_id: 'w1:p1', terminal_id: 'term-1', agent: 'claude', agent_status: 'blocked' };
  let live = null;
  let starts = 0;
  const error = (code) => Object.assign(new Error(`Command failed: ${code}`), {
    stderr: JSON.stringify({ id: 'cli:agent', error: { code, message: code } }),
  });
  const reply = (key, value) => JSON.stringify({ result: { [key]: value } });
  const runner = (session, [entity, action]) => {
    assert.equal(session, 'retry-test');
    if (entity === 'pane' && action === 'get') {
      return reply('pane', { pane_id: 'w1:p1', terminal_id: 'term-1', tab_id: 'w1:t1' });
    }
    if (entity === 'pane' && action === 'rename') return '';
    if (entity === 'agent' && action === 'get') {
      if (!live) throw error('agent_not_found');
      return reply('agent', live);
    }
    if (entity === 'agent' && action === 'wait' && live?.agent_status === 'unknown') {
      live = { ...live, agent_status: 'idle', interactive_ready: true };
      return reply('agent', live);
    }
    assert.equal(`${entity} ${action}`, 'agent start');
    starts += 1;
    if (live) throw error('agent_name_taken');
    live = agent;
    throw error('agent_not_ready');
  };
  return {
    ledger, runner,
    launch: () => runCli(argv, runner, { planner: fakePlanner }),
    setLive: (fields) => { live = { ...agent, ...fields }; },
    starts: () => starts,
  };
}

test('launch retry waits for its existing agent and preserves the original launch for register', () => {
  const { ledger, runner, launch, setLive, starts } = launchScenario();
  let firstError;
  assert.throws(launch, (err) => { firstError = err.message; return /agent_not_ready/.test(firstError); });
  const register = () => runCli(['register', '--session', 'retry-test', '--ledger', ledger, '--id', 'retry',
    '--issue', 'JB-574', '--agent', 'retry', '--stage', 'spec', '--pane', 'w1:p1', '--pane-label', '重试'], runner);
  assert.throws(register, /launch/);

  setLive({ agent_status: 'unknown' });
  const resumed = launch().output;
  assert.equal(resumed.agent_name, 'retry');
  assert.equal(resumed.pane, 'w1:p1');
  assert.deepEqual(launch().output, resumed);
  assert.equal(starts(), 1);
  assert.equal(register().output.launch.model, 'claude-opus-5-5');
  assert.ok(firstError.includes(`launch --session retry-test --ledger '${ledger}' --pane w1:p1 --agent retry --stage spec`));
});

test('launch retry rejects its name on another pane without adopting that agent', () => {
  const { ledger, launch, setLive, starts } = launchScenario();
  assert.throws(launch, /agent_not_ready/);
  const pending = fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8') : null;
  setLive({ pane_id: 'w2:p1', terminal_id: 'term-2', agent_status: 'idle', interactive_ready: true });

  assert.throws(launch, /agent_name_taken/);
  assert.equal(starts(), 1);
  assert.equal(fs.readFileSync(ledger, 'utf8'), pending);
});

// 期望值来源：setup 合同（delivery-pipeline-setup SKILL.md 第 2 步）——probe 的 stdin 必须是网关清单原始来源。
// 旧错误：launch 传 '{}'，pi 经网关的模型全被丢弃，backend/testing lane 报 "pi model is absent from capability evidence"。
test('default planner hands the gateway catalog to probe, or status unknown when unreachable', () => {
  const { defaultPlanner } = require('../scripts/launch.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-probe-'));
  const seen = path.join(dir, 'stdin.json');
  const startArgv = path.join(dir, 'start-argv.json');
  const script = path.join(dir, 'model_config.py');
  fs.writeFileSync(script, [
    'import json, sys',
    `if sys.argv[1] == 'probe': open(${JSON.stringify(seen)}, 'w').write(sys.stdin.read()); print('{"capabilities": {}}')`,
    `elif sys.argv[1] == 'resolve': print('{"agent": "pi", "model": "m", "effort": "high"}')`,
    `else: open(${JSON.stringify(startArgv)}, 'w').write(json.dumps(sys.argv[1:])); print('["herdr", "agent", "start"]')`,
  ].join('\n'));
  const catalog = path.join(dir, 'models.json');
  fs.writeFileSync(catalog, JSON.stringify({ data: [{ id: 'auto/gpt-6.2-sol' }] }));
  const saved = { ...process.env };
  try {
    process.env.HERDR_AUTOPILOT_MODEL_CONFIG = script;
    process.env.HERDR_AUTOPILOT_GATEWAY_MODELS = `file://${catalog}`;
    defaultPlanner({ task: 'backend', workerName: 'w', paneId: 'p1', cwd: '/repo/.wt/07' });
    assert.deepEqual(JSON.parse(fs.readFileSync(seen, 'utf8')),
      { gateway: { status: 'ok', data: [{ id: 'auto/gpt-6.2-sol' }] } });
    const passed = JSON.parse(fs.readFileSync(startArgv, 'utf8'));
    assert.ok(passed.includes('--cwd') && passed[passed.indexOf('--cwd') + 1] === '/repo/.wt/07');
    assert.ok(passed.includes('--pretrust'));
    process.env.HERDR_AUTOPILOT_GATEWAY_MODELS = `file://${path.join(dir, 'missing.json')}`;
    defaultPlanner({ task: 'backend', workerName: 'w', paneId: 'p1' });
    assert.deepEqual(JSON.parse(fs.readFileSync(seen, 'utf8')), { gateway: { status: 'unknown' } });
  } finally {
    process.env = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('launch reads pane cwd via herdr pane get and forwards it to planner for workspace pretrust', () => {
  const ledger = makeTempLedger();
  let seenCwd = null;
  const runner = (_s, args) => {
    if (args[0] === 'pane' && args[1] === 'get') {
      return JSON.stringify({ result: { pane: { pane_id: 'w1:p2', foreground_cwd: '/repo/.wt/07', cwd: '/repo' } } });
    }
    return '';
  };
  rawRunCli(['launch', '--ledger', ledger, '--pane', 'w1:p2', '--agent', 'jb575', '--stage', 'spec'], runner, {
    planner: (req) => {
      seenCwd = req.cwd;
      return fakePlanner(req);
    },
  });
  assert.equal(seenCwd, '/repo/.wt/07');
});

// 期望值来源：用户要求 /herdr-autopilot 一个 Epic 独占一个 workspace，两个 Epic 不共用同一 space。
test('one Epic owns one workspace: place and register reject cross-Epic sharing', () => {
  const ledger = makeTempLedger();
  const panes = { 'wA:p1': 'wA', 'wA:p2': 'wA', 'wB:p1': 'wB' };
  const runner = (session, args) => {
    if (args[0] === 'pane' && args[1] === 'get') {
      return JSON.stringify({ result: { pane: { workspace_id: panes[args[2]], pane_id: args[2], tab_id: `${panes[args[2]]}:t1` } } });
    }
    return '';
  };
  const reg = (id, pane, epic) => {
    launched(ledger, pane, id);
    return runCli(['register', '--ledger', ledger, '--id', id, '--issue', `JB-${id.slice(2)}`, '--epic', epic,
      '--stage', 'spec', '--agent', id, '--pane', pane, '--label', '扩表Job'], runner, { issueSync: () => ({}) });
  };
  assert.equal(reg('jb601', 'wA:p1', 'JB-600').output.epic, 'JB-600');
  // 同 Epic 同 space：允许
  reg('jb602', 'wA:p2', 'JB-600');
  // 另一 Epic 进同一 space：拒绝
  assert.throws(() => reg('jb701', 'wA:p2', 'JB-700'), /已由 Epic JB-600/);
  assert.throws(
    () => runCli(['place', '--ledger', ledger, '--workspace', 'wA', '--cwd', '/tmp', '--issue', 'JB-701', '--epic', 'JB-700',
      '--tab-prefix', '扩表', '--pane-label', '扩表Job'], runner),
    /place 不接受 --workspace/
  );
  // 同 Epic 分到第二个 space：拒绝
  assert.throws(() => reg('jb603', 'wB:p1', 'JB-600'), /已落在 workspace "wA"/);
  // 另一 Epic 独占新 space：允许
  assert.equal(reg('jb702', 'wB:p1', 'JB-700').output.workspace, 'wB');
});

// 期望值来源：同上；Epic 没有 workspace 时由 place 新建，已有时复用，agent 不选 workspace。
test('place resolves the Epic workspace: reuse by ledger or label, else create one', () => {
  const ledger = makeTempLedger();
  const calls = [];
  const workspaces = [{ workspace_id: 'wOld', label: 'JB-500 旧需求' }];
  const runner = (_session, args) => {
    calls.push(args);
    const cmd = args.slice(0, 2).join(' ');
    if (cmd === 'workspace list') return JSON.stringify({ result: { workspaces } });
    if (cmd === 'workspace create') {
      workspaces.push({ workspace_id: 'wNew', label: args[args.indexOf('--label') + 1] });
      return JSON.stringify({ result: { workspace: { workspace_id: 'wNew' }, tab: { tab_id: 'wNew:t1' }, root_pane: { pane_id: 'wNew:p1' } } });
    }
    if (cmd === 'pane get') return JSON.stringify({ result: { pane: { pane_id: args[2], tab_id: 'wNew:t1', workspace_id: 'wNew' } } });
    if (cmd === 'tab list') return JSON.stringify({ result: { tabs: [{ tab_id: 'wNew:t1', label: 'JB-600 实施', pane_count: 1 }] } });
    if (cmd === 'pane list') return JSON.stringify({ result: { panes: [{ pane_id: 'wNew:p1', tab_id: 'wNew:t1', workspace_id: 'wNew' }] } });
    if (cmd === 'pane split') return JSON.stringify({ result: { pane: { pane_id: 'wNew:p2' } } });
    return '';
  };
  const place = (issue, extra = []) => runCli(['place', '--ledger', ledger, '--epic', 'JB-600', '--cwd', '/tmp', '--issue', issue,
    '--tab-prefix', 'JB-600 实施', '--pane-label', '扩表Job', ...extra], runner).output;
  assert.throws(() => place('JB-601'), /需要 --workspace-label 来新建/);
  assert.throws(() => place('JB-601', ['--workspace-label', 'JB-512 零停机']), /须以所属 Epic 号 JB-600 开头/);
  const first = place('JB-601', ['--workspace-label', '分销']);
  assert.equal(first.workspace_id, 'wNew');
  assert.equal(first.pane_id, 'wNew:p1');
  assert.deepEqual(calls.find((c) => c[1] === 'create'), ['workspace', 'create', '--cwd', '/tmp', '--label', 'JB-600 分销', '--no-focus']);
  // 第二张票：凭 Epic 号认出 wNew，不再新建。
  const second = place('JB-602');
  assert.equal(second.workspace_id, 'wNew');
  assert.equal(calls.filter((c) => c[1] === 'create' && c[0] === 'workspace').length, 1);
});

// 现场：2026-11-26 T3 不再给 shell 注入 T3_ACP_MCP_*，哨兵每次唤醒都报 missing environment。
test('default waker sends the wake message through the t3 CLI on stdin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3cli-'));
  const out = path.join(dir, 'call.json');
  const cli = path.join(dir, 't3');
  fs.writeFileSync(cli, `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(out)}.args\ncat > ${JSON.stringify(out)}\n`, { mode: 0o755 });
  defaultT3Waker({ threadId: 'thread-9', message: '[herdr-autopilot WAKE] 多行\n正文' }, { T3CODE_CLI_PATH: cli });
  assert.deepEqual(fs.readFileSync(`${out}.args`, 'utf8').trim().split('\n'), ['thread', 'send', 'thread-9', '-']);
  assert.equal(fs.readFileSync(out, 'utf8'), '[herdr-autopilot WAKE] 多行\n正文');

  fs.writeFileSync(cli, '#!/bin/sh\necho "thread not found" >&2\nexit 1\n', { mode: 0o755 });
  assert.throws(() => defaultT3Waker({ threadId: 'x', message: 'm' }, { T3CODE_CLI_PATH: cli }), /thread not found/);
});

test('done and awaiting_merge lanes unsubscribe and the sentinel exits after the last subscription', async () => {
  const ledgerPath = makeTempLedger();
  const base = ['--ledger', ledgerPath];
  const pane = { pane_id: 'p1', tab_id: 'tab', terminal_id: 'terminal', agent_status: 'idle' };
  const agents = [
    { name: 'auto-a', pane_id: 'p1', agent_status: 'working', state_change_seq: 5 },
    { name: 'auto-b', agent_status: 'working', state_change_seq: 7 },
  ];
  const runner = () => JSON.stringify({ result: { pane, panes: [pane], agents } });
  const { launchctl } = fakeLaunchctl();
  launched(ledgerPath, 'p1', 'auto-a');
  runCli(['register', ...base, '--id', 'a', '--issue', 'JB-1', '--agent', 'auto-a', '--stage', 'pipeline',
    '--pane', 'p1', '--pane-only', '--label', '验收'], runner);
  runCli(['register', ...base, '--id', 'b', '--issue', 'JB-2', '--agent', 'auto-b', '--stage', 'pipeline']);
  for (const id of ['a', 'b']) {
    runCli(['watch', ...base, '--id', id, '--thread', 'thread-a'], runner, { launchctl });
  }
  const setStage = (id, stage) => runCli(['set-stage', ...base, '--id', id, '--stage', stage], runner);
  const poll = () => runCli(['poll', ...base, '--thread', 'thread-a'], runner).output;
  const changes = [];
  const result = await runSentinel({
    threadId: 'thread-a',
    poll: () => {
      const snapshot = poll();
      changes.push(snapshot.watching);
      return snapshot;
    },
    wake: () => assert.fail('terminal lanes must not wake the thread'),
    notify: () => assert.fail('terminal lanes must not trigger an error'),
    sleep: () => {
      if (changes.length === 1) setStage('a', 'done');
      else if (changes.length === 2) setStage('b', 'awaiting_merge');
      else assert.fail('sentinel kept running after both lanes reached terminal stages');
      agents.shift();
    },
  });

  assert.equal(result.exit, 0);
  assert.deepEqual(changes, [2, 1, 0]);
  const manual = runCli(['poll', ...base, '--full'], runner).output;
  assert.deepEqual(manual.awaiting_merge.map(({ id }) => id), ['b']);
  assert.deepEqual(manual.unwatched, []);
  setStage('b', 'pipeline');
  assert.equal(poll().watching, 0, 'resuming a lane requires a new watch');
});

// 期望值来源：2026-12-07 Coyava Epic #106 lane 106-ui3 现场缺陷。
// Herdr 重启后 pane_id、agent 名和 cwd 未变，但 terminal_id 变更；
// 三项全匹配时 watch / poll / set-stage 必须刷新 ledger.terminal_id 并在输出中说明。
test('herdr restart refreshes terminal_id on poll, watch, and set-stage done when pane, agent, and cwd match', () => {
  const { execFileSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-restart-ok-'));
  const repo = path.join(root, 'repo');
  const tree = path.join(root, 'wt-ui3');
  const ledger = makeTempLedger();
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=test',
    '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' });
  fs.mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'feat-106-ui3', tree);

  const realTree = fs.realpathSync(tree);
  const pane = {
    pane_id: 'w1:p1',
    tab_id: 'w1:t1',
    workspace_id: 'w1',
    terminal_id: 'term_662035385428610e',
    agent_status: 'done',
    cwd: realTree,
  };
  const agent = {
    name: 'coyava-ui3',
    pane_id: 'w1:p1',
    terminal_id: 'term_662035385428610e',
    agent_status: 'idle',
    state_change_seq: 3,
    cwd: realTree,
  };
  const closed = [];
  function runner(_session, args) {
    switch (args.slice(0, 2).join(' ')) {
      case 'pane get': return JSON.stringify({ result: { pane } });
      case 'pane list': return JSON.stringify({ result: { panes: closed.length ? [] : [pane] } });
      case 'agent list': return JSON.stringify({ result: { agents: closed.length ? [] : [agent] } });
      case 'agent read': return JSON.stringify({ result: { text: 'done' } });
      case 'tab rename': case 'pane rename': return '';
      case 'pane close': closed.push(args[2]); return '';
      default: throw new Error(`unexpected command: ${args.join(' ')}`);
    }
  }
  const { launchctl } = fakeLaunchctl();
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, ...args], runner, { launchctl });

  launched(ledger, 'w1:p1', 'coyava-ui3', ['--stage', 'bugfix', '--task', 'frontend']);
  cli('register', '--id', '106-ui3', '--issue', 'COY-106', '--agent', 'coyava-ui3', '--stage', 'bugfix',
    '--repo', repo, '--worktree', tree, '--base', 'main', '--pane', 'w1:p1', '--label', '界面修复');

  // 1) Herdr 重启后 poll 刷新 terminal_id
  pane.terminal_id = 'term_after_poll';
  agent.terminal_id = 'term_after_poll';
  const polled = cli('poll').output;
  assert.deepEqual(polled.terminal_id_refreshed, [{
    lane_id: '106-ui3',
    pane: 'w1:p1',
    previous_terminal_id: 'term_662035385428610e',
    terminal_id: 'term_after_poll',
  }]);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_after_poll');

  // 2) Herdr 再次重启后 watch 刷新 terminal_id
  pane.terminal_id = 'term_after_watch';
  agent.terminal_id = 'term_after_watch';
  const watched = cli('watch', '--id', '106-ui3').output;
  assert.deepEqual(watched.terminal_id_refreshed, {
    lane_id: '106-ui3',
    pane: 'w1:p1',
    previous_terminal_id: 'term_after_poll',
    terminal_id: 'term_after_watch',
  });
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_after_watch');

  // 3) Herdr 第三次重启后直接 set-stage done：刷新 terminal_id 并正常关闭 pane
  pane.terminal_id = 'term_66203bc0eb4acb';
  agent.terminal_id = 'term_66203bc0eb4acb';
  const doneOut = cli('set-stage', '--id', '106-ui3', '--stage', 'done').output;
  assert.deepEqual(doneOut.terminal_id_refreshed, {
    lane_id: '106-ui3',
    pane: 'w1:p1',
    previous_terminal_id: 'term_after_watch',
    terminal_id: 'term_66203bc0eb4acb',
  });
  assert.equal(doneOut.terminal_id, 'term_66203bc0eb4acb');
  assert.deepEqual(closed, ['w1:p1']);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_66203bc0eb4acb');
});

test('terminal_id drift stays fail-close when agent name or cwd does not match ledger', () => {
  const { execFileSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-restart-deny-'));
  const repo = path.join(root, 'repo');
  const tree = path.join(root, 'wt-ui3');
  const otherDir = path.join(root, 'other-cwd');
  const ledger = makeTempLedger();
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=test',
    '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' });
  fs.mkdirSync(repo);
  fs.mkdirSync(otherDir);
  git(repo, 'init', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-m', 'base');
  git(repo, 'worktree', 'add', '-b', 'feat-106-deny', tree);

  const realTree = fs.realpathSync(tree);
  const realOther = fs.realpathSync(otherDir);
  const pane = {
    pane_id: 'w1:p1',
    tab_id: 'w1:t1',
    workspace_id: 'w1',
    terminal_id: 'term_orig',
    agent_status: 'done',
    cwd: realTree,
  };
  let liveAgent = {
    name: 'coyava-ui3',
    pane_id: 'w1:p1',
    terminal_id: 'term_orig',
    agent_status: 'idle',
    state_change_seq: 2,
    cwd: realTree,
  };
  const closed = [];
  function runner(_session, args) {
    switch (args.slice(0, 2).join(' ')) {
      case 'pane get': return JSON.stringify({ result: { pane } });
      case 'pane list': return JSON.stringify({ result: { panes: [pane] } });
      case 'agent list': return JSON.stringify({ result: { agents: [liveAgent] } });
      case 'agent read': return JSON.stringify({ result: { text: 'output' } });
      case 'tab rename': case 'pane rename': return '';
      case 'pane close': closed.push(args[2]); return '';
      default: throw new Error(`unexpected command: ${args.join(' ')}`);
    }
  }
  const { launchctl } = fakeLaunchctl();
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, ...args], runner, { launchctl });

  launched(ledger, 'w1:p1', 'coyava-ui3', ['--stage', 'bugfix', '--task', 'frontend']);
  cli('register', '--id', '106-ui3', '--issue', 'COY-106', '--agent', 'coyava-ui3', '--stage', 'bugfix',
    '--repo', repo, '--worktree', tree, '--base', 'main', '--pane', 'w1:p1', '--label', '界面修复');

  // 情况 1：terminal_id 变了且 cwd 不一致 → poll 不刷新，watch 与 set-stage done 拒绝
  pane.terminal_id = 'term_reused_cwd';
  pane.cwd = realOther;
  liveAgent = { ...liveAgent, terminal_id: 'term_reused_cwd', cwd: realOther };
  const pollCwd = cli('poll').output;
  assert.equal(pollCwd.terminal_id_refreshed, undefined);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_orig');
  assert.throws(() => cli('watch', '--id', '106-ui3'), /身份/);
  assert.throws(() => cli('set-stage', '--id', '106-ui3', '--stage', 'done'), /身份/);
  assert.deepEqual(closed, []);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_orig');

  // 恢复 lane 为 active，测情况 2：cwd 一致但 pane 上换成了别的 agent → 依旧拒绝
  cli('resolve', '--id', '106-ui3');
  pane.terminal_id = 'term_reused_agent';
  pane.cwd = realTree;
  liveAgent = { ...liveAgent, name: 'other-agent', terminal_id: 'term_reused_agent', cwd: realTree };
  const pollAgent = cli('poll', '--full').output;
  assert.equal(pollAgent.terminal_id_refreshed, undefined);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_orig');
  assert.throws(() => cli('watch', '--id', '106-ui3'), /身份/);
  assert.throws(() => cli('set-stage', '--id', '106-ui3', '--stage', 'done'), /身份/);
  assert.deepEqual(closed, []);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).lanes['106-ui3'].terminal_id, 'term_orig');
});

test('backend resolution follows flag > env > epic > project_config > default_config > single probe, and fails close on ambiguity', () => {
  const { resolveBackend } = require('../scripts/backend.js');
  const ledger = makeTempLedger();
  const repoA = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-repo-a-'));
  const repoB = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-repo-b-'));

  // 1. 双后端同时在跑且无配置 → fail-close
  assert.throws(
    () => resolveBackend({ repo: repoA, configPath: path.join(path.dirname(ledger), 'config.json'), probe: () => ['tui', 'core'], env: {} }),
    /同时运行了多个后端/
  );
  // 2. 无后端运行且无配置 → fail-close
  assert.throws(
    () => resolveBackend({ repo: repoA, configPath: path.join(path.dirname(ledger), 'config.json'), probe: () => [], env: {} }),
    /未检测到运行中/
  );
  // 3. 只有一个后端在跑 → 自动命中
  assert.deepEqual(
    resolveBackend({ repo: repoA, configPath: path.join(path.dirname(ledger), 'config.json'), probe: () => ['core'], env: {} }),
    { backend: 'core', source: 'auto_probe' }
  );

  // 4. 通过 CLI 写入全局默认与按仓库覆盖
  runCli(['config', '--ledger', ledger, '--backend', 'tui']);
  runCli(['config', '--ledger', ledger, '--backend', 'core', '--repo', repoA]);
  const configPath = path.join(path.dirname(ledger), 'config.json');

  assert.deepEqual(
    resolveBackend({ repo: repoA, configPath, probe: () => ['tui', 'core'], env: {} }),
    { backend: 'core', source: 'project_config' }
  );
  assert.deepEqual(
    resolveBackend({ repo: repoB, configPath, probe: () => ['tui', 'core'], env: {} }),
    { backend: 'tui', source: 'default_config' }
  );

  // 5. 同 Epic 继承与跨后端冲突拒绝
  assert.deepEqual(
    resolveBackend({ epicBackend: 'core', repo: repoB, configPath, probe: () => ['tui'], env: {} }),
    { backend: 'core', source: 'epic' }
  );
  assert.throws(
    () => resolveBackend({ flag: 'tui', epicBackend: 'core', repo: repoA, configPath, probe: () => ['tui'], env: {} }),
    /拆散同一 Epic/
  );
  assert.deepEqual(
    resolveBackend({ env: { HERDR_AUTOPILOT_BACKEND: 'core' }, repo: repoB, configPath, probe: () => ['tui'] }),
    { backend: 'core', source: 'env' }
  );
});

test('core backend runs full lifecycle (place -> launch -> register -> send -> poll -> watch -> done) without open App window', () => {
  const ledger = makeTempLedger();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-core-cwd-'));
  const realCwd = fs.realpathSync(workDir);
  const coreCalls = [];
  const terminals = new Map();

  function coreRunner(args) {
    coreCalls.push(args);
    const cmd = args[0];
    if (cmd === 'run') {
      const name = args[args.indexOf('--name') + 1];
      const cwd = args[args.indexOf('--cwd') + 1];
      const labels = {};
      for (let i = 0; i < args.length; i += 1) {
        if (args[i] === '--label') {
          const [k, ...rest] = args[i + 1].split('=');
          labels[k] = rest.join('=');
        }
      }
      const sep = args.indexOf('--');
      const argv = args.slice(sep + 1);
      const t = {
        address: 't7',
        name,
        cwd,
        argv,
        labels,
        state: 'live',
        reported: true,
        status: { state: 'idle' },
        status_ms: 1700000001000,
        turn: 1,
      };
      terminals.set('t7', t);
      return JSON.stringify(t);
    }
    if (cmd === 'ls') {
      return JSON.stringify({ terminals: [...terminals.values()] });
    }
    if (cmd === 'get') {
      const addr = args[args.length - 1];
      const t = terminals.get(addr);
      if (!t) throw new Error('terminal not found');
      return JSON.stringify(t);
    }
    if (cmd === 'read') {
      return JSON.stringify({ text: 'Core agent waiting for review.', complete: true, how: 'screen' });
    }
    if (cmd === 'send') {
      return JSON.stringify({ ok: true });
    }
    if (cmd === 'kill') {
      const addr = args[args.length - 1];
      const t = terminals.get(addr);
      if (t) t.state = 'finished';
      return JSON.stringify({ ok: true });
    }
    if (cmd === 'rm') {
      const addr = args[args.length - 1];
      terminals.delete(addr);
      return JSON.stringify({ ok: true });
    }
    throw new Error(`unexpected hc command: ${args.join(' ')}`);
  }

  const { launchctl } = fakeLaunchctl();
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, ...args], undefined, {
    coreRunner,
    appRunner: () => null, // 模拟 Mac App 窗口关闭
    planner: fakePlanner,
    launchctl,
  });

  // 1. place --backend core
  const placed = cli('place', '--backend', 'core', '--epic', 'DD-900', '--issue', 'DD-901', '--cwd', realCwd,
    '--workspace-label', '核心适配', '--tab-prefix', '核心实施', '--pane-label', '只读验证').output;
  assert.equal(placed.backend, 'core');
  assert.equal(placed.workspace_id, 'epic-dd-900');
  assert.match(placed.pane_id, /^core-slot:epic-dd-900:tab-dd-901-/);

  // 2. launch（自动从 placement 识别 core，提取 claude CLI 参数并附带 herdr.space / herdr.tab 标签）
  const launchedOut = cli('launch', '--stage', 'spec', '--agent', 'core-worker-1', '--pane', placed.pane_id).output;
  assert.equal(launchedOut.backend, 'core');
  assert.equal(launchedOut.pane, 't7');
  assert.equal(launchedOut.terminal_id, 't7');
  const runCall = coreCalls.find((c) => c[0] === 'run');
  assert.ok(runCall.includes(`herdr.space=${placed.workspace_id}`));
  assert.ok(runCall.includes(`herdr.tab=${placed.tab_id}`));
  const spawned = runCall.slice(runCall.indexOf('--') + 1);
  assert.equal(path.basename(spawned[0]), 'claude');
  assert.deepEqual(spawned.slice(1), ['--model', 'claude-opus-5-5']);

  // 3. register（消费 launch 并冻结 backend=core）
  const reg = cli('register', '--id', 'dd-901', '--issue', 'DD-901', '--epic', 'DD-900',
    '--repo', realCwd, '--stage', 'spec', '--agent', 'core-worker-1', '--pane', 't7',
    '--workspace', placed.workspace_id, '--label', '只读验证', '--pane-only').output;
  assert.equal(reg.backend, 'core');
  assert.equal(reg.terminal_id, 't7');

  // 4. send（走统一入口校验归属与终端身份后调用 hc send）
  const sent = cli('send', '--id', 'dd-901', '--text', '/to-mmf DD-901').output;
  assert.deepEqual(sent, { sent: true, lane_id: 'dd-901', backend: 'core', agent: 'core-worker-1', pane: 't7' });
  assert.throws(
    () => runCli(['send', '--ledger', ledger, '--id', 'dd-901', '--text', 'hijack'], undefined, {
      ...asThread('thread-b'),
      coreRunner,
      appRunner: () => null,
    }),
    /不归本线程/
  );

  // 5. poll + 去重 + watch
  const firstPoll = cli('poll').output;
  assert.equal(firstPoll.status, 'attention');
  assert.equal(firstPoll.needs_attention.length, 1);
  assert.equal(firstPoll.needs_attention[0].backend, 'core');
  assert.equal(firstPoll.needs_attention[0].tail, 'Core agent waiting for review.');
  const secondPoll = cli('poll').output;
  assert.equal(secondPoll.status, 'quiet');
  assert.equal(secondPoll.unchanged.length, 1);

  const watched = cli('watch', '--id', 'dd-901').output;
  assert.equal(watched.watching, true);
  assert.equal(watched.baseline, 'idle@1:1700000001000');

  // 6. 还没有任何 status 的终端以 pending 订阅，不把启动空窗当成永久失败
  terminals.get('t7').reported = false;
  terminals.get('t7').status = null;
  terminals.get('t7').status_ms = null;
  const pending = cli('watch', '--id', 'dd-901').output;
  assert.equal(pending.watching, true);
  assert.equal(pending.baseline, 'pending');

  // 恢复 idle 后收口 done：校验身份 → hc kill → hc rm
  terminals.get('t7').reported = true;
  terminals.get('t7').status = { state: 'idle' };
  terminals.get('t7').status_ms = 1700000002000;
  const done = cli('set-stage', '--id', 'dd-901', '--stage', 'done').output;
  assert.equal(done.status, 'done');
  assert.ok(done.closed_at);
  assert.equal(terminals.size, 0);
});

// hc ls 的 status 是字符串，turn 是序号，没有 status_ms。hc get 才带 {state} 和 status_ms。
// 只认 get 的形状时，ls 上的 done/idle 被收成 unknown，watch 拒绝，总控误报「未上报 state_change_seq」。
test('core ls status string subscribes and wakes, and a status-less terminal stays pending until ls reports one', () => {
  const ledger = makeTempLedger();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-core-ls-'));
  const realCwd = fs.realpathSync(workDir);
  const summary = {
    address: 't12',
    name: 'ux1-formal',
    state: 'live',
    cwd: realCwd,
    turn: 0,
  };
  const coreRunner = (args) => {
    const cmd = args[0];
    if (cmd === 'run') {
      summary.name = args[args.indexOf('--name') + 1];
      summary.cwd = args[args.indexOf('--cwd') + 1];
      return JSON.stringify({ address: 't12' });
    }
    if (cmd === 'ls') return JSON.stringify({ terminals: [summary] });
    if (cmd === 'get') return JSON.stringify(summary);
    if (cmd === 'read') return JSON.stringify({ text: 'R5 R6 R8 checked.' });
    throw new Error(`unexpected hc command: ${args.join(' ')}`);
  };
  const cli = (cmd, ...args) => runCli([cmd, '--ledger', ledger, ...args], undefined, {
    coreRunner,
    appRunner: () => null,
    planner: fakePlanner,
  });

  const placed = cli('place', '--backend', 'core', '--epic', 'DD-125', '--issue', 'DD-126', '--cwd', realCwd,
    '--workspace-label', '零摩擦', '--tab-prefix', '形式化', '--pane-label', '形式化').output;
  const launched = cli('launch', '--stage', 'spec', '--agent', 'ux1-formal', '--pane', placed.pane_id).output;
  assert.equal(launched.pane, 't12');
  cli('register', '--id', 'ux1-formal', '--issue', 'DD-126', '--epic', 'DD-125', '--repo', realCwd,
    '--stage', 'spec', '--agent', 'ux1-formal', '--pane', 't12', '--workspace', placed.workspace_id,
    '--label', '形式化', '--pane-only');

  const watched = cli('watch', '--id', 'ux1-formal').output;
  assert.equal(watched.watching, true);
  assert.equal(watched.baseline, 'pending');
  const starting = cli('poll', '--thread', 'thread-a').output;
  assert.equal(starting.status, 'quiet');
  const manual = cli('poll').output;
  assert.equal(manual.needs_attention.length, 0);

  summary.status = 'done';
  summary.turn = 1;
  const woke = cli('poll', '--thread', 'thread-a').output;
  assert.equal(woke.status, 'attention');
  assert.equal(woke.needs_attention.length, 1);
  assert.equal(woke.needs_attention[0].state, 'done');
  assert.match(woke.needs_attention[0].tail, /R5 R6 R8/);
  assert.equal(cli('poll', '--thread', 'thread-a').output.status, 'quiet');
});

test('mixed ledger polls both TUI and Core lanes cleanly without cross-talk', () => {
  const ledger = makeTempLedger();
  const tuiCalls = [];
  const coreCalls = [];
  const tuiRunner = (_s, args) => {
    tuiCalls.push(args);
    if (args[0] === 'agent' && args[1] === 'list') {
      return JSON.stringify({ result: { agents: [{ name: 'tui-a', pane_id: 'w1:p1', agent_status: 'working', state_change_seq: 1 }] } });
    }
    throw new Error(`unexpected tui call: ${args.join(' ')}`);
  };
  const coreRunner = (args) => {
    coreCalls.push(args);
    if (args[0] === 'ls') {
      return JSON.stringify({
        terminals: [{ address: 't9', name: 'core-b', state: 'live', reported: true, status: { state: 'blocked' }, status_ms: 1700000009000, turn: 2, cwd: '/tmp' }],
      });
    }
    if (args[0] === 'read') return JSON.stringify({ text: 'Need approval' });
    throw new Error(`unexpected core call: ${args.join(' ')}`);
  };

  runCli(['register', '--ledger', ledger, '--id', 'lane-tui', '--issue', 'DD-10', '--stage', 'spec', '--agent', 'tui-a', '--repo', '/tmp/a']);
  runCli(['register', '--ledger', ledger, '--id', 'lane-core', '--backend', 'core', '--issue', 'DD-11', '--stage', 'spec', '--agent', 'core-b', '--repo', '/tmp/b']);

  const polled = runCli(['poll', '--ledger', ledger], tuiRunner, { coreRunner, appRunner: () => null }).output;
  assert.equal(polled.status, 'attention');
  assert.equal(polled.working.length, 1);
  assert.equal(polled.working[0].backend, 'tui');
  assert.equal(polled.needs_attention.length, 1);
  assert.equal(polled.needs_attention[0].backend, 'core');
  assert.equal(polled.needs_attention[0].tail, 'Need approval');
  assert.ok(tuiCalls.some((c) => c[0] === 'agent' && c[1] === 'list'));
  assert.ok(coreCalls.some((c) => c[0] === 'ls'));
});

test('frontier reads a Wayfinder map: open unclaimed unblocked tickets dispatch, running lanes and blockers stay out', () => {
  const { readMapFrontier } = require('../scripts/issue-sync.js');
  const child = (id, statusType, extra = {}) => ({ id, url: `https://linear.app/x/issue/${id}`, title: id, statusType, labels: ['wayfinder:research'], ...extra });
  const children = [
    child('JB-2', 'backlog'),
    child('JB-3', 'backlog', { labels: ['wayfinder:grilling'] }),
    child('JB-4', 'unstarted'),
    child('JB-5', 'started', { assignee: 'Dimon' }),
    child('JB-6', 'completed'),
  ];
  const blockedBy = { 'JB-3': ['JB-2'], 'JB-4': ['JB-9'] };
  const callLinear = (tool, args) => {
    if (tool === 'list_issues') return { issues: children, hasNextPage: false };
    if (args.includeRelations) return { relations: { blockedBy: (blockedBy[args.id] || []).map((id) => ({ id })) } };
    if (args.id === 'JB-1') return { id: 'JB-1', url: 'https://linear.app/x/issue/JB-1', labels: ['wayfinder:map'] };
    if (args.id === 'JB-9') return { statusType: 'completed' };
    if (args.id === 'JB-7') return { id: 'JB-7', labels: ['scope:mmf'] };
    throw new Error(`unexpected ${tool} ${JSON.stringify(args)}`);
  };
  const mapFrontier = (map) => readMapFrontier(map, { callLinear });
  assert.throws(() => mapFrontier('JB-7'), /不是 Wayfinder 地图/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-frontier-'));
  const ledger = path.join(dir, 'default.json');
  fs.writeFileSync(ledger, JSON.stringify({ version: 1, session: 'default', lanes: {
    running: { id: 'running', issue: 'https://linear.app/x/issue/JB-4/slug', status: 'active' },
    old: { id: 'old', issue: 'JB-2', status: 'done' },
  } }));
  const { output } = runCli(['frontier', '--ledger', ledger, '--map', 'JB-1'], undefined, { mapFrontier });
  assert.deepEqual(output.frontier.map((t) => [t.issue, t.type]), [['JB-2', 'research']]);
  assert.deepEqual(output.dispatched.map((t) => [t.issue, t.lane_id]), [['JB-4', 'running']]);
  assert.deepEqual(output.blocked.map((t) => [t.issue, t.blocked_by]), [['JB-3', ['JB-2']]]);
  assert.deepEqual(output.claimed.map((t) => t.issue), ['JB-5']);
});

test('远端 PR 已合入而本地 main 落后时，inTarget 抓取上游后判定已合入', () => {
  const { inTarget } = require('../scripts/closeout.js');
  const { execFileSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'intarget-'));
  const run = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
  const origin = path.join(root, 'origin.git');
  const local = path.join(root, 'local');
  const other = path.join(root, 'other');
  run(root, 'init', '-q', '--bare', '-b', 'main', origin);
  run(root, 'clone', '-q', origin, local);
  for (const repo of [local]) {
    run(repo, 'config', 'user.email', 't@t'); run(repo, 'config', 'user.name', 't');
  }
  run(local, 'commit', '-q', '--allow-empty', '-m', 'base');
  run(local, 'push', '-q', 'origin', 'main');
  run(local, 'checkout', '-q', '-b', 'feat');
  run(local, 'commit', '-q', '--allow-empty', '-m', 'work');
  const tip = run(local, 'rev-parse', 'HEAD');
  run(local, 'push', '-q', 'origin', 'feat');
  // DD-974 回放：PR 在 GitHub 合入，本地 main 未快进。
  run(root, 'clone', '-q', origin, other);
  run(other, 'config', 'user.email', 't@t'); run(other, 'config', 'user.name', 't');
  run(other, 'merge', '-q', '--no-ff', '-m', 'Merge PR', 'origin/feat');
  run(other, 'push', '-q', 'origin', 'main');
  run(local, 'checkout', '-q', 'main');
  assert.notEqual(run(local, 'rev-parse', 'main'), run(other, 'rev-parse', 'main'));
  assert.equal(inTarget(local, tip, 'refs/heads/main'), true);
  run(local, 'checkout', '-q', 'feat');
  run(local, 'commit', '-q', '--allow-empty', '-m', 'unmerged');
  assert.equal(inTarget(local, run(local, 'rev-parse', 'HEAD'), 'refs/heads/main'), false);
});
