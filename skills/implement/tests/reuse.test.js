const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, cli, read } = require('./fixture.cjs');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const observation = v => v.scenarios[0].observation;
function executed(v, reason, outcome = 'passed') {
  const o = observation(v);
  assert.equal(o.source, 'executed');
  assert.equal(o.outcome, outcome);
  assert.deepEqual(v.reuse.misses, [{ id: o.id, reason }]);
  assert.deepEqual(v.reuse.hits, []);
  return o;
}

test('S1 同提交二次核收回指原实跑，不再启动检查', t => {
  const f = fixture(t);
  const first = f.run();
  const original = executed(first, 'absent');
  assert.equal(first.verdict, 'pass');
  assert.equal(f.entries().length, 1);
  const bytes = read(f.entries()[0]);
  const entry = JSON.parse(bytes);
  assert.deepEqual(entry.observation, original);
  const v = f.run(), hit = observation(v);
  assert.equal(v.verdict, 'pass');
  assert.deepEqual(v.reuse.hits, ['S1']);
  assert.deepEqual(v.reuse.misses, []);
  assert.deepEqual(hit, { ...original, source: 'reused', durationMs: hit.durationMs, entry: sha(bytes), executedAt: entry.at });
  assert.equal(v.reuse.estimatedSavedMs, original.durationMs - hit.durationMs);
  assert.ok(hit.durationMs >= 0);
  f.record.observations = [{ ...original, source: 'reused', cases: [] }];
  assert.equal(f.run('--reuse', 1).gaps[0].kind, 'claim-mismatch');
  assert.deepEqual(f.runs(), ['S1']);
});

test('S2 提交、双锁、原场景、命令、判据、依赖、工具、PATH、核收器分别失效', t => {
  const f = fixture(t, ['dep']);
  const { input, record, git } = f;
  const [b] = input.scenarioChecks;
  b.reuse = { files: [f.dep], tools: ['git'] };
  const bin = path.join(f.root, 'bin');
  fs.mkdirSync(bin);
  const gitPath = path.join(bin, 'git');
  const realGit = process.env.PATH.split(path.delimiter).map(p => path.join(p, 'git')).find(p => fs.existsSync(p));
  fs.symlinkSync(realGit, gitPath);
  const PATH = bin + path.delimiter + process.env.PATH;
  const run = (code = 0, options = {}) => f.run('--reuse', code, { env: { ...process.env, PATH }, ...options });
  const original = run();
  executed(original, 'absent');
  const miss = (options, sameDigest = true) => {
    const v = run(0, options);
    executed(v, 'absent');
    assert.equal(v.planDigest === original.planDigest, sameDigest);
  };
  const lock = input.spec;
  input.spec = lock.replace('v7 ', 'v8 ');
  miss();
  input.spec = lock;
  input.scenarios[0].given += '！';
  miss();
  input.scenarios[0].given = input.scenarios[0].given.slice(0, -1);
  b.check.push('extra');
  miss({}, false);
  b.check.pop();
  fs.writeFileSync(f.dep, 'module.exports = 2');
  const changed = run(1);
  assert.equal(changed.planDigest, original.planDigest);
  executed(changed, 'absent', 'failed');
  fs.writeFileSync(f.dep, 'module.exports = 1');
  fs.unlinkSync(gitPath);
  const otherGit = '/usr/bin/git';
  if (fs.existsSync(otherGit) && sha(fs.readFileSync(otherGit)) !== sha(fs.readFileSync(realGit))) fs.symlinkSync(otherGit, gitPath);
  else fs.writeFileSync(gitPath, '#!/bin/sh\nexec "' + realGit + '" "$@"\n', { mode: 0o755 });
  miss();
  fs.unlinkSync(gitPath);
  fs.symlinkSync(realGit, gitPath);
  miss({ env: { ...process.env, PATH: PATH + path.delimiter + f.root } });
  const copy = path.join(f.root, 'implement', 'scripts');
  fs.cpSync(path.dirname(cli), copy, { recursive: true });
  for (const skill of ['delegate-ticket', 'spec-preview']) {
    fs.symlinkSync(path.resolve(__dirname, '../..', skill), path.join(f.root, skill), 'dir');
  }
  const script = path.join(copy, 'implement.js');
  fs.appendFileSync(script, '\n// 新版本\n');
  miss({ script });
  function sync() {
    input.base = git('rev-parse', 'HEAD');
    for (const g of record.gates) g.base = input.base;
  }
  git('commit', '-qm', 'head', '--allow-empty');
  const stale = run(1);
  assert.equal(stale.gaps[0].kind, 'stale');
  assert.deepEqual(stale.reuse.misses, []);
  sync();
  miss();
  fs.appendFileSync(path.join(f.repo, 'probe.cjs'), '\n');
  git('commit', '-qam', 'source');
  sync();
  const tampered = run(1);
  assert.equal(tampered.gaps[0].kind, 'tampered');
  assert.deepEqual(tampered.reuse.misses, []);
  input.frozen = { at: input.base, sources: { 'probe.cjs': git('rev-parse', 'HEAD:probe.cjs') } };
  miss({}, false);
  assert.equal(f.runs().length, 10);
});

test('S3 未声明、缺文件或工具、缺锁或锁不合规都只实跑', t => {
  const f = fixture(t, ['clock']);
  const [b] = f.input.scenarioChecks;
  delete b.reuse;
  const first = executed(f.run(), 'undeclared');
  assert.notEqual(executed(f.run(), 'undeclared').cases[0].seen, first.cases[0].seen);
  for (const reuse of [{ files: [f.x + '.missing'], tools: [] }, { files: [], tools: ['missing-tool-852'] }]) {
    b.reuse = reuse;
    for (let i = 0; i < 2; i++) executed(f.run(), 'unknown-key');
  }
  b.reuse = { files: [], tools: [] };
  for (const spec of [undefined, f.input.spec + '\n', 'Preview: v1 sha256:abc']) {
    f.input.spec = spec;
    for (let i = 0; i < 2; i++) executed(f.run(), 'unknown-key');
  }
  assert.equal(f.runs().length, 12);
  assert.deepEqual(f.entries(), []);
});

test('S4 缺失或损坏的证据由本次实跑修复', t => {
  const f = fixture(t);
  f.run();
  const [file] = f.entries();
  const valid = JSON.parse(read(file));
  fs.rmSync(f.db, { recursive: true });
  executed(f.run(), 'absent');
  const mutations = [
    () => '{', e => { e.stdout += ' '; }, e => { e.key.spec += 'x'; },
    e => { e.observation.head = 'a'.repeat(40); }, e => { e.observation.outcome = 'failed'; },
    e => { e.observation.check = ['other']; }, e => { e.observation.source = 'reused'; },
    e => { e.observation.cases[0].input = []; }, e => { e.observation.exit = 1; },
    e => { e.observation.planDigest = '0'.repeat(64); }, e => { e.observation.id = 'other'; },
  ];
  for (const mutate of mutations) {
    const e = structuredClone(valid);
    fs.writeFileSync(file, mutate(e) ?? JSON.stringify(e));
    const v = f.run();
    assert.deepEqual(v.gaps, []);
    const real = executed(v, 'corrupt');
    const repaired = JSON.parse(read(file));
    assert.deepEqual(repaired.key, valid.key);
    assert.deepEqual(repaired.observation, real);
    assert.equal(sha(repaired.stdout), real.stdoutSha256);
  }
  assert.equal(f.runs().length, mutations.length + 2);
});

test('S5 外部只回查、失败不入库，冷跑无可比条目', t => {
  const f = fixture(t, ['external', 'fail']);
  for (const mode of ['--reuse', '--reuse', '--cold']) {
    const v = f.run(mode, 1);
    assert.equal(v.scenarios[0].observation.source, 'readback');
    assert.equal(v.scenarios[1].observation.outcome, 'failed');
    assert.deepEqual(v.reuse.misses[0], { id: 'external', reason: 'external' });
    if (mode === '--cold') {
      assert.deepEqual(v.reuse.cold, [{ id: 'fail', agree: null, entry: 'absent', guard: 'released' }]);
    }
  }
  assert.deepEqual(f.runs(), Array(3).fill(['external', 'fail']).flat());
  assert.deepEqual(f.entries(), []);
  assert.deepEqual(f.guards(), []);
});

test('S6 冷跑修复损坏，等量用例输入变化永久停用', t => {
  const f = fixture(t, ['different']);
  f.run();
  const [file] = f.entries();
  const e = JSON.parse(read(file));
  e.stdout += ' ';
  fs.writeFileSync(file, JSON.stringify(e));
  const v = f.run('--cold');
  assert.deepEqual(v.reuse.cold, [{ id: 'different', agree: null, entry: 'corrupt', guard: 'released', stored: 'stored' }]);
  assert.deepEqual(f.poison(), []);
  const before = read(file);
  assert.deepEqual(JSON.parse(before).observation, observation(v));
  fs.writeFileSync(f.x, 'B');
  const cold = f.run('--cold');
  assert.deepEqual(cold.reuse.cold, [{ id: 'different', agree: false, poison: 'written', guard: 'released' }]);
  const stop = JSON.parse(read(f.poison()[0]));
  assert.deepEqual(stop.entry, JSON.parse(before));
  assert.deepEqual(stop.fresh, observation(cold));
  assert.deepEqual(f.guards(), []);
  for (let i = 0; i < 2; i++) executed(f.run(), 'poisoned');
  assert.equal(read(file), before);
  assert.equal(f.runs().length, 5);
});

for (const [i, title] of ['停用和删除都失败', '删除后晚写回', '建隔离失败', '同键无报告'].entries()) {
  test('S7-' + (i + 1) + ' ' + title, t => {
    const f = fixture(t, ['K']);
    const cwd = f.worktree();
    const original = f.run();
    const [file] = f.entries();
    const bytes = read(file);
    const pending = file + '.pending';
    if (i === 1) fs.writeFileSync(pending, bytes);
    const denied = [['entries', 'poison'], ['poison'], ['guards'], []][i].map(name => path.join(f.db, name));
    for (const dir of denied) {
      fs.mkdirSync(dir, { recursive: true });
      fs.chmodSync(dir, 0o555);
    }
    fs.writeFileSync(f.x, i === 3 ? 'C' : 'B');
    let cold;
    try {
      cold = f.run('--cold', i === 3 ? 1 : 2);
    } finally {
      for (const dir of denied) fs.chmodSync(dir, 0o755);
    }
    assert.equal(original.planDigest, cold.planDigest);
    assert.equal(observation(cold).outcome, i === 3 ? 'not-run' : 'failed');
    const expected = i < 2 ? { agree: false, poison: 'failed', guard: 'held' }
      : i === 2 ? { agree: null, guard: 'failed' } : { agree: null, fresh: 'incomplete', guard: 'held' };
    assert.deepEqual(cold.reuse.cold, [{ id: 'K', ...expected }]);
    assert.deepEqual(f.poison(), []);
    if (i === 1) {
      assert.ok(!fs.existsSync(file));
      execFileSync(process.execPath, ['-e', 'require("node:fs").renameSync(...process.argv.slice(1))', pending, file], { cwd });
    }
    assert.equal(read(file), bytes);
    assert.equal(f.guards().length, i === 2 ? 0 : 1);
    fs.writeFileSync(f.x, 'A');
    for (const dir of [cwd, f.repo]) {
      const v = f.run('--reuse', 0, { cwd: dir });
      if (i === 2) assert.deepEqual(v.reuse.hits, ['K']);
      else executed(v, 'quarantined');
    }
    assert.equal(read(file), bytes);
    assert.equal(f.runs().length, i === 2 ? 2 : 4);
  });
}

test('S8 前置门禁、命中后的 Standards 回执、实跑后的 HEAD 复读', t => {
  const f = fixture(t);
  f.run();
  const dirty = path.join(f.repo, 'untracked');
  fs.writeFileSync(dirty, 'dirty');
  function blocked(kind) {
    const v = f.run('--reuse', 1);
    assert.equal(v.verdict, 'return');
    assert.equal(v.gaps[0].kind, kind);
    assert.deepEqual([v.scenarios, v.reuse.hits, v.reuse.misses], [[], [], []]);
  }
  blocked('dirty');
  fs.unlinkSync(dirty);
  const [b] = f.input.scenarioChecks;
  b.seam += '!';
  blocked('unbound');
  b.seam = f.input.scenarios[0].seam;
  f.input.evidence = [{}];
  blocked('missing-slice');
  f.input.evidence = [];
  f.record.gates = f.record.gates.filter(g => g.name !== 'Standards');
  const gate = f.run('--reuse', 1);
  assert.equal(gate.verdict, 'return');
  assert.deepEqual(gate.reuse.hits, ['S1']);
  assert.match(gate.gaps[0].actual, /Standards/);
  assert.deepEqual(f.runs(), ['S1']);
  const move = fixture(t, ['move']);
  const v = move.run('--reuse', 1);
  assert.equal(v.verdict, 'return');
  assert.equal(v.gaps[0].kind, 'stale');
  assert.notEqual(v.head, move.git('rev-parse', 'HEAD'));
});

test('S9 导出副本无 .git，未报告与失败分别裁决且都不入库', t => {
  const f = fixture(t, ['P', 'Q']);
  for (const b of f.input.scenarioChecks) {
    b.reuse.tools = ['git'];
    execFileSync(b.check[0], b.check.slice(1), { cwd: f.repo });
  }
  for (let i = 0; i < 2; i++) {
    const v = f.run('--reuse', 1);
    assert.deepEqual(v.scenarios.map(s => s.observation.outcome), ['not-run', 'failed']);
    assert.equal(v.scenarios[1].observation.cases[0].seen, 128);
    assert.deepEqual(v.gaps.map(g => g.kind), ['not-run', 'failed']);
    assert.deepEqual(v.reuse.misses.map(m => m.reason), ['absent', 'absent']);
  }
  assert.deepEqual(f.entries(), []);
  assert.deepEqual(f.runs(), ['P', 'Q', 'P', 'Q', 'P', 'Q']);
});

test('S10 不带选项保持 M1 停止回合完整裁决，证据库不存在', t => {
  const f = fixture(t);
  const v = f.run('');
  const head = f.input.base;
  // 相同文件、参数与免拆决定在 M1 主干 CLI 上的摘要。
  const planDigest = '6ff9711a1326f70bd11c25a7d20957d7070c1c4fc327ec79e4d4e5d7f0ae4899';
  const cases = [['第一段'], ['换一段'], ['开头', '结尾'], ['重复', '重复']].map(input =>
    ({ input, seen: { status: 'stopped', results: input }, ok: true }));
  const stdoutSha256 = sha(JSON.stringify({ scenario: 'S1', cases }) + '\n');
  assert.deepEqual(v, {
    mmf: 'TURN', head, planDigest, verdict: 'pass', gaps: [],
    scenarios: [{ id: 'S1', expected: f.input.scenarios[0].then, evidence: [], observation: {
      id: 'S1', head, planDigest, check: ['node', 'check.cjs', 'all', 'S1'], stdoutSha256,
      source: 'executed', outcome: 'passed', cases, exit: 0, durationMs: observation(v).durationMs,
    } }],
    checks: f.record.gates.map(({ name }) => ({ name, status: 'pass', source: 'receipt' })),
  });
  assert.equal(fs.existsSync(f.db), false);
  f.run('--reuse');
  assert.equal(observation(f.run('')).source, 'executed');
  assert.deepEqual(f.runs(), ['S1', 'S1', 'S1']);
});

test('T6 停用目录被普通文件占用不能冒充同键已停用', t => {
  const f = fixture(t, ['K']);
  f.run();
  const file = path.join(f.db, 'poison');
  fs.writeFileSync(file, 'not a directory');
  fs.writeFileSync(f.x, 'B');
  const cold = f.run('--cold', 2);
  assert.deepEqual(cold.reuse.cold, [{ id: 'K', agree: false, poison: 'failed', guard: 'held' }]);
  fs.unlinkSync(file);
  fs.writeFileSync(f.x, 'A');
  executed(f.run(), 'quarantined');
});

test('T10 冷跑一致但条目目录只读，保留对照结论与原条目', t => {
  const f = fixture(t);
  f.run();
  const [file] = f.entries();
  const original = read(file);
  fs.chmodSync(path.dirname(file), 0o555);
  try {
    const v = f.run('--cold');
    assert.equal(v.verdict, 'pass');
    assert.deepEqual(v.reuse.cold, [{ id: 'S1', agree: true, guard: 'released', stored: 'failed' }]);
  } finally {
    fs.chmodSync(path.dirname(file), 0o755);
  }
  assert.equal(read(file), original);
  assert.deepEqual(f.guards(), []);
});
