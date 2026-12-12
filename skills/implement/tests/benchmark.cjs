// DD-852 S11。单独运行 node skills/implement/tests/benchmark.cjs，不设耗时阈值。
const assert = require('node:assert/strict');
const { fixture } = require('./fixture.cjs');
const local = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
const all = [...local, 'external'];
let clean;
const f = fixture({ after: fn => { clean = fn; } }, all);

function timed(mode, expectedRuns) {
  const before = f.runs().length;
  const start = performance.now();
  const v = f.run(mode);
  const ms = Math.round(performance.now() - start);
  assert.equal(v.verdict, 'pass');
  assert.deepEqual(f.runs().slice(before), expectedRuns);
  assert.equal(v.scenarios.at(-1).observation.source, 'readback');
  assert.equal(v.reuse.misses.at(-1).reason, 'external');
  return { ms, ...v.reuse };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median: sorted[2], min: sorted[0], max: sorted.at(-1) };
}

try {
  timed('--reuse', all);
  const rounds = [];
  for (let i = 0; i < 5; i++) {
    const cold = timed('--cold', all);
    assert.deepEqual(cold.cold.map(c => c.id), local);
    assert.ok(cold.cold.every(c => c.agree === true && c.guard === 'released' && c.stored === 'stored'));
    const reuse = timed('--reuse', ['external']);
    assert.deepEqual(reuse.hits, local);
    rounds.push({ coldMs: cold.ms, reuseMs: reuse.ms, deltaMs: cold.ms - reuse.ms, estimatedSavedMs: reuse.estimatedSavedMs });
  }
  const summary = Object.fromEntries(Object.keys(rounds[0]).map(k => [k, stats(rounds.map(r => r[k]))]));
  console.log(JSON.stringify({ rounds, summary, runsIncludingWarmup: f.runs().length }, null, 2));
} finally {
  clean();
}
