// DD-852 S12。逐步推进生产函数，只在实际文件操作之间切换工作树。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { fixture, cli, read } = require('./fixture.cjs');

function shared(t) {
  const f = fixture(t, ['K', 'L']);
  const cwd = f.worktree();
  f.run();
  const file = f.entries().find(name => JSON.parse(read(name)).key.scenario === 'K');
  const entry = JSON.parse(read(file));
  const reuse = reason => {
    const count = f.runs().length;
    const v = f.run('--reuse', 0, { cwd });
    assert.deepEqual(v.reuse.misses, reason ? [{ id: 'K', reason }] : []);
    assert.deepEqual(v.reuse.hits, reason ? ['L'] : ['K', 'L']);
    assert.equal(v.scenarios[1].observation.source, 'reused');
    assert.deepEqual(f.runs().slice(count), reason ? ['K'] : []);
  };
  return { ...f, cwd, file, entry, reuse };
}

function internal(t) {
  const f = shared(t);
  const { evidenceStore } = require('../scripts/evidence.cjs');
  const w1 = evidenceStore(path.join(f.repo, '.git'));
  const w2 = evidenceStore(path.join(f.repo, '.git'));
  const { key, observation, stdout } = f.entry;
  function disagree(token) {
    fs.writeFileSync(f.x, 'B');
    const fresh = f.run('', 1).scenarios[0].observation;
    fs.writeFileSync(f.x, 'A');
    return w1.compareSteps(key, token, fresh, JSON.stringify({ scenario: 'K', cases: fresh.cases }) + '\n');
  }
  function handoff(token) {
    const cold = disagree(token);
    assert.equal(cold.next().done, false);
    assert.equal(f.poison().length, 1);
    assert.equal(f.guards().length, 1);
    assert.deepEqual(cold.next(), { done: true, value: { agree: false, poison: 'written', guard: 'released' } });
    assert.deepEqual(f.guards(), []);
  }
  return { ...f, w1, w2, key, observation, stdout, disagree, handoff };
}

test('S12-1 读旧条目后建立隔离，查找未命中', t => {
  const f = internal(t);
  const lookup = f.w2.lookupSteps(f.key);
  assert.equal(lookup.next().done, false);
  f.w1.quarantine(f.key);
  assert.equal(lookup.next().value, 'quarantined');
  assert.equal(lookup.next().value, null);
  assert.deepEqual(lookup.next().value, { miss: 'quarantined' });
  f.reuse('quarantined');
});

for (const poison of [false, true]) {
  test(poison ? 'S12-8 复核后写成停用，晚改名不能复活' : 'S12-2 复核后才隔离，允许改名但不能命中', t => {
    const f = internal(t);
    const write = f.w2.storeSteps(f.key, f.observation, f.stdout);
    assert.equal(write.next().value, null);
    assert.equal(write.next().value, null);
    const { token } = f.w1.quarantine(f.key);
    if (poison) f.handoff(token);
    assert.deepEqual(write.next(), { done: true, value: 'stored' });
    assert.notEqual(JSON.parse(read(f.file)).at, f.entry.at);
    f.reuse(poison ? 'poisoned' : 'quarantined');
  });
}

test('S12-3 两次冷跑只撤自己的隔离，先完成者不入库', t => {
  const f = internal(t);
  const a = f.w1.quarantine(f.key), b = f.w2.quarantine(f.key);
  assert.equal(f.guards().length, 2);
  assert.notEqual(a.token, b.token);
  assert.deepEqual(f.w1.compare(f.key, a.token, f.observation, f.stdout),
    { agree: true, guard: 'released', stored: 'skipped' });
  assert.equal(f.guards().length, 1);
  assert.equal(JSON.parse(read(f.guards()[0])).token, b.token);
  assert.equal(JSON.parse(read(f.file)).at, f.entry.at);
  f.reuse('quarantined');
  assert.equal(f.w2.compare(f.key, b.token, f.observation, f.stdout).stored, 'stored');
  f.reuse();
});

test('S12-4 实跑中 SIGKILL，重启和另一冷跑都不能清理遗留隔离', t => {
  const f = shared(t);
  fs.writeFileSync(f.x, 'kill');
  const child = spawnSync(process.execPath, [cli, '--cold'], { cwd: f.repo, env: { ...process.env, TMPDIR: f.root },
    input: JSON.stringify({ input: f.input, record: f.record }) });
  assert.equal(child.signal, 'SIGKILL');
  const [guard] = f.guards();
  const held = JSON.parse(read(guard));
  assert.equal(held.pid, child.pid);
  fs.writeFileSync(f.x, 'A');
  f.reuse('quarantined');
  f.reuse('quarantined');
  const cold = f.run('--cold', 0, { cwd: f.cwd });
  assert.deepEqual(cold.reuse.cold[0], { id: 'K', agree: true, guard: 'released', stored: 'skipped' });
  assert.equal(cold.reuse.cold[1].stored, 'stored');
  assert.deepEqual(f.guards(), [guard]);
  f.reuse('quarantined');
});

test('S12-5 停用压过另一工作树后写的通过条目', t => {
  const f = shared(t);
  const pending = f.file + '.pending';
  fs.writeFileSync(pending, JSON.stringify({ ...f.entry, at: new Date().toISOString() }));
  fs.writeFileSync(f.x, 'B');
  const cold = f.run('--cold', 1);
  assert.equal(cold.reuse.cold[0].poison, 'written');
  assert.equal(cold.reuse.cold[1].agree, true);
  fs.writeFileSync(f.x, 'A');
  const write = spawnSync(process.execPath, ['-e', 'require("node:fs").renameSync(...process.argv.slice(1))', pending, f.file], { cwd: f.cwd });
  assert.equal(write.status, 0);
  assert.notEqual(JSON.parse(read(f.file)).at, f.entry.at);
  f.reuse('poisoned');
});

test('S12-6 正常一致后另一工作树可复用', t => {
  const f = shared(t);
  const v = f.run('--cold');
  assert.equal(v.reuse.cold.length, 2);
  assert.ok(v.reuse.cold.every(c => c.agree && c.guard === 'released' && c.stored === 'stored'));
  assert.deepEqual(f.guards(), []);
  f.reuse();
});

for (const [label, split, first, second, reason] of [
  ['①', 1, 'quarantined', 'poisoned', 'poisoned'],
  ['②', 0, null, 'poisoned', 'poisoned'],
  ['对照', 2, 'quarantined', null, 'quarantined'],
]) {
  test('S12-7' + label + ' 隔离与停用交接 → ' + reason, t => {
    const f = internal(t);
    const { token } = f.w1.quarantine(f.key);
    const lookup = f.w2.lookupSteps(f.key);
    assert.equal(lookup.next().done, false);
    const reads = [];
    for (let i = 0; i <= 2; i++) {
      if (i === split) f.handoff(token);
      if (i < 2) reads.push(lookup.next().value);
    }
    assert.deepEqual(lookup.next(), { done: true, value: { miss: reason } });
    assert.deepEqual(reads, [first, second]);
    f.reuse('poisoned');
  });
}

for (const agree of [true, false]) {
  test('S12-9 撤隔离失败保留' + (agree ? '一致' : '分歧和停用'), t => {
    const f = internal(t);
    const { token } = f.w1.quarantine(f.key);
    const cold = agree ? f.w1.compareSteps(f.key, token, f.observation, f.stdout) : f.disagree(token);
    assert.equal(cold.next().done, false);
    const dir = path.dirname(f.guards()[0]);
    fs.chmodSync(dir, 0o555);
    try {
      assert.deepEqual(cold.next().value, agree ? { agree, guard: 'held' } : { agree, poison: 'written', guard: 'held' });
    } finally {
      fs.chmodSync(dir, 0o755);
    }
    assert.equal(f.guards().length, 1);
    assert.deepEqual(JSON.parse(read(f.file)), f.entry);
    f.reuse(agree ? 'quarantined' : 'poisoned');
  });
}

test('R5 状态不可读、条目损坏或缺失时仍按保护优先级拒绝', t => {
  const f = internal(t);
  const { token } = f.w1.quarantine(f.key);
  fs.writeFileSync(f.file, '{');
  f.reuse('quarantined');
  fs.unlinkSync(f.file);
  const dir = path.join(f.db, 'poison');
  fs.mkdirSync(dir, { recursive: true });
  fs.chmodSync(dir, 0);
  try {
    assert.deepEqual(f.w2.lookup(f.key, 'reuse'), { miss: 'guard-unknown' });
    assert.equal(f.w2.store(f.key, f.observation, f.stdout), 'skipped');
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  f.reuse('quarantined');
  assert.ok(!fs.existsSync(f.file));
  assert.equal(f.w1.compare(f.key, token, f.observation, f.stdout).stored, 'stored');
  f.handoff(f.w1.quarantine(f.key).token);
  fs.unlinkSync(f.file);
  f.reuse('poisoned');
});
