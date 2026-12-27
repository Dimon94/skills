import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeGaps, judgeTests } from '../assets/kit/judge.mjs'

test('green Vitest report must actually run every promised law and campaign', () => {
  const laws = { sum: ['random seed: generated', 'fixed seed 731: generated'], empty: 1 }
  const passing = (id, title) => ({ ancestorTitles: [id], title, status: 'passed' })
  const tests = [...laws.sum.map(title => passing('sum', title)), passing('empty', '[]'), passing('empty', 'determinism')]
  const judge = assertionResults => judgeTests({success: true, testResults: [{assertionResults}]}, laws)
  judge(tests)
  assert.throws(() => judge([]))
  assert.throws(() => judgeTests({success:true,testResults:[{assertionResults:tests}]},
    { ...laws, sum:['random seed: generated'] }))
  assert.throws(() => judgeTests({success:true,testResults:[{assertionResults:tests}]}, { ...laws, sum:2 }))
  assert.throws(() => judge(tests.slice(1)))
  assert.throws(() => judge(tests.slice(0, 2)))
  assert.throws(() => judge(tests.filter(t => t.title !== '[]')))
  assert.throws(() => judge([...tests, {...tests[0], status: 'pending'}]))
})

test('only complete stable evidence for each owned function certifies the mutation audit', () => {
  const owners = new Set(['src/a.ts#sum'])
  const row = {source:'src/a.ts', function:'sum', outcome:'killed'}
  const report = { provisional:false, nondeterministic:[], baseline:[{file:'subject.oracle.test.mjs',passed:1,failed:0,skipped:0}],
    results:[row, {...row, function:'elsewhere', outcome:'uncovered'}] }
  judgeGaps(report, owners, 1)
  assert.throws(() => judgeGaps(report, owners, 2))
  for (const outcome of ['survived','crashed','uncovered','timeout','indeterminate',undefined]) {
    assert.throws(() => judgeGaps({...report,results:[{...row,outcome}]}, owners, 1))
  }
  for (const change of [{provisional:true},{nondeterministic:['sum']},{baseline:[]},{results:[]},
    {results:[{...row,source:'src/b.ts'}]}]) {
    assert.throws(() => judgeGaps({...report,...change}, owners, 1))
  }
})
