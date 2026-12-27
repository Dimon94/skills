import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import checks from '../../autopilot/scripts/required-checks.js'

test('Required Checks runs the bundled Oracle on committed content and replays a shrunk failure', t => {
  const repo = mkdtempSync(join(tmpdir(), 'oracle-acceptance-'))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim()
  const recordPath = 'skills/verify-oracle-autopilot-prefix/coverage.json'
  const record = JSON.parse(readFileSync(recordPath, 'utf8'))
  const [source] = record.covers
  const [, runner, dir] = record.run
  const code = readFileSync(source, 'utf8')
  const write = (path, text) => writeFileSync(join(repo, path), text)
  function snapshot() {
    git('add', 'skills')
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'fixture')
    return git('rev-parse', 'HEAD')
  }
  function verdict(base, head, expected) {
    const { checks: results } = checks.resolve(repo, base, head)
    assert.equal(results.length, 1)
    assert.equal(results[0].status, expected, JSON.stringify(results))
    return results[0]
  }
  git('init', '-q')
  cpSync(source, join(repo, source))
  const base = snapshot()
  for (const path of [dir, ...record.harness]) cpSync(path, join(repo, path), { recursive: true })
  mkdirSync(join(repo, '.tmp/oracle-tools'), { recursive: true })
  symlinkSync(resolve('.tmp/oracle-tools/node_modules'), join(repo, record.deps[0].slice(0, -1)), 'dir')
  const good = snapshot()
  verdict(base, good, 'pass')
  const broken = code.replace('if (!item.verified) {', 'if (false) {')
  assert.notEqual(code, broken, 'Update the negative control to bypass verification')
  write(source, broken)
  const changed = snapshot()
  verdict(good, changed, 'stale')
  record.fingerprint = checks.fingerprint(repo, changed, record.covers)
  write(recordPath, JSON.stringify(record))
  const bad = snapshot()
  const failure = verdict(good, bad, 'fail')
  assert.match(failure.tail, /unchecked/)
  const coords = failure.tail.match(/ORACLE_SEED=(\d+) ORACLE_PATH=([\d:]+) ORACLE_PROPERTY='verified-prefix'/)
  assert.ok(coords, failure.tail)
  const replay = () => spawnSync(process.execPath, [runner, dir, 'replay', 'verified-prefix', coords[1], coords[2]], {cwd:repo, encoding:'utf8'})
  const reproduced = replay()
  assert.equal(reproduced.status, 1)
  assert.match(reproduced.stdout + reproduced.stderr, /History: .*unchecked/)
  write(source, code)
  const fixed = replay()
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr)
  assert.doesNotMatch(fixed.stdout, /RESULT: PASS/)
})
