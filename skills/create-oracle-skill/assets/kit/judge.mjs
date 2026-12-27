import assert from 'node:assert/strict'

export function judgeTests(report, laws) {
  assert.equal(report.success, true, 'Vitest failed')
  assert.equal(report.testResults.length, 1, 'Expected one Oracle file')
  const tests = report.testResults[0].assertionResults
  assert.ok(tests.length && tests.every(t => t.status === 'passed'), 'Missing, skipped or failed test')
  assert.deepEqual(new Set(tests.map(t => t.ancestorTitles[0])), new Set(Object.keys(laws)), 'Law inventory mismatch')
  for (const [id, expected] of Object.entries(laws)) {
    const passed = tests.filter(t => t.ancestorTitles[0] === id).map(t => t.title)
    const isFixed = title => /^fixed seed -?\d+: generated$/.test(title)
    const random = 'random seed: generated'
    if (Number.isSafeInteger(expected)) {
      assert.ok(!passed.includes(random) && !passed.some(isFixed), `Generated law ${id} needs campaign titles`)
      assert.ok(expected > 0 && passed.filter(title => title !== 'determinism').length === expected, `Wrong case count for ${id} ${JSON.stringify(passed)}`)
    } else {
      assert.ok(Array.isArray(expected) && expected.includes(random) && expected.some(isFixed) &&
        expected.every(title => passed.includes(title)), `Missing campaign for ${id}`)
    }
  }
}

export function judgeGaps(report, owners, expectedTests) {
  assert.equal(report.provisional, false, 'Provisional gap report')
  assert.equal(report.nondeterministic.length, 0, 'Unstable oracle')
  assert.ok(report.baseline.length === 1 && report.baseline.every(b =>
    b.file === 'subject.oracle.test.mjs' && b.passed > 0 && b.passed === expectedTests && b.failed === 0 && b.skipped === 0), 'Incomplete baseline')
  const failures = []
  for (const owner of owners) {
    const [source, name] = owner.split('#')
    const rows = report.results.filter(row => row.source === source && row.function === name)
    if (!rows.length) failures.push(`${owner}: no mutants`)
    for (const row of rows) {
      if (row.outcome !== 'killed') failures.push(`${owner}:${row.line} ${row.id} ${row.outcome}`)
    }
    console.log(`${owner}: ${rows.length} mutants`)
  }
  assert.ok(owners.size && !failures.length, failures.join('\n') || 'No owned functions')
}
