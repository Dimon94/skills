'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Standards 免查须有 code-review 理由，Spec 一律不能免查', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  fs.writeFileSync(path.join(cwd, 'check.js'), 'console.log(JSON.stringify({scenario:"S1",cases:[{input:1,seen:1,ok:true}]}))');
  git('add', 'check.js');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', '冻结入口');
  const base = git('rev-parse', 'HEAD');
  const scenario = { id: 'S1', seam: 'CLI', then: '读到 1', covers: ['T1'] };
  const input = {
    mmf: 'one', base, dispatch: { mode: 'waived', decision: '整体验收' }, evidence: [],
    frozen: { at: base, sources: { 'check.js': git('rev-parse', 'HEAD:check.js') } },
    scenarios: [scenario], scenarioChecks: [{ ...scenario, expected: scenario.then, effect: 'local',
      check: ['node', 'check.js'], timeoutMs: 5000, sources: ['check.js'] }],
  };
  function exempt(axis, reason) {
    const gates = ['E2E', 'ablation', 'full', 'Standards', 'Spec'].map(name => ({
      name, base, status: name === axis ? 'n/a' : 'pass', detail: name === axis ? reason : '检查通过',
    }));
    const result = spawnSync(process.execPath, [require.resolve('../scripts/implement.js')], {
      cwd, input: JSON.stringify({ input, record: { gates } }), encoding: 'utf8',
    });
    return JSON.parse(result.stdout);
  }
  const noRisk = 'code-review: no-risk | check.js | 仅改测试输出，无适用风险';
  const covered = risk => `code-review: covered(${risk}) | check.js | 当前提交 S1 通过`;
  for (const [axis, detail] of [
    ['Standards', '  '],
    ['Standards', '本轮来不及审查'],
    ['Standards', 'code-review: no-risk | check.js | '],
    ['Standards', 'code-review: covered(permissions) | check.js | '],
    ['Standards', '涉及权限，且没有机械检查覆盖'],
    ['Standards', covered('ocr-native')],
    ['Standards', covered('permissions,permissions')],
    ['Spec', noRisk],
  ]) {
    const result = exempt(axis, detail);
    assert.equal(result.verdict, 'return', detail);
    assert.ok(result.gaps.some(g => g.kind === 'gate' && g.actual.includes(axis)));
  }
  for (const reason of [noRisk, ...['permissions', 'data-exposure', 'persistent-state', 'external-contract'].map(covered)]) {
    const result = exempt('Standards', reason);
    assert.equal(result.verdict, 'pass', reason);
    assert.deepEqual(result.checks.find(g => g.name === 'Standards'), { name: 'Standards', status: 'n/a', source: 'receipt' });
  }
});

test('单轴 Verifier 回执通过时不强制要求 Standards/Spec，非法或缺失 Verifier 仍阻断', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-verifier-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  fs.writeFileSync(path.join(cwd, 'check.js'), 'console.log(JSON.stringify({scenario:"S1",cases:[{input:1,seen:1,ok:true}]}))');
  git('add', 'check.js');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', '冻结入口');
  const base = git('rev-parse', 'HEAD');
  const scenario = { id: 'S1', seam: 'CLI', then: '读到 1', covers: ['T1'] };
  const input = {
    mmf: 'one', base, dispatch: { mode: 'waived', decision: '整体验收' }, evidence: [],
    frozen: { at: base, sources: { 'check.js': git('rev-parse', 'HEAD:check.js') } },
    scenarios: [scenario], scenarioChecks: [{ ...scenario, expected: scenario.then, effect: 'local',
      check: ['node', 'check.js'], timeoutMs: 5000, sources: ['check.js'] }],
  };
  const run = gates => JSON.parse(spawnSync(process.execPath, [require.resolve('../scripts/implement.js')], {
    cwd, input: JSON.stringify({ input, record: { gates } }), encoding: 'utf8',
  }).stdout);

  const baseGates = ['E2E', 'ablation', 'full'].map(name => ({ name, base, status: 'pass', detail: '检查通过' }));

  const passed = run([...baseGates, { name: 'Verifier', base, status: 'pass', detail: '独立验真通过，0 P0/P1' }]);
  assert.equal(passed.verdict, 'pass', JSON.stringify(passed));
  assert.deepEqual(passed.checks.find(g => g.name === 'Verifier'), { name: 'Verifier', status: 'pass', source: 'receipt' });

  const detOk = 'deterministic-only | node --test; ael check | 无未覆盖高风险面，未削弱测试断言';
  const detPrefixed = 'code-review: deterministic-only | npm test | 纯内部重构且全量测试通过';
  for (const detail of [detOk, detPrefixed]) {
    const detPassed = run([...baseGates, { name: 'Verifier', base, status: 'n/a', detail }]);
    assert.equal(detPassed.verdict, 'pass', `${detail}: ${JSON.stringify(detPassed)}`);
    assert.deepEqual(detPassed.checks.find(g => g.name === 'Verifier'), { name: 'Verifier', status: 'n/a', source: 'receipt' });
  }

  for (const [label, extra] of [
    ['Verifier 不可用旧 Standards 理由豁免', [{ name: 'Verifier', base, status: 'n/a', detail: 'code-review: no-risk | check.js | 跳过' }]],
    ['Verifier deterministic-only 缺字段', [{ name: 'Verifier', base, status: 'n/a', detail: 'deterministic-only | npm test | ' }]],
    ['Verifier 空 detail', [{ name: 'Verifier', base, status: 'pass', detail: '   ' }]],
    ['Verifier 重复回执', [
      { name: 'Verifier', base, status: 'pass', detail: '第一条' },
      { name: 'Verifier', base, status: 'pass', detail: '第二条' },
    ]],
  ]) {
    const failed = run([...baseGates, ...extra]);
    assert.equal(failed.verdict, 'return', label);
    assert.ok(failed.gaps.some(g => g.kind === 'gate' && g.actual.includes('Verifier')), label);
  }
});
