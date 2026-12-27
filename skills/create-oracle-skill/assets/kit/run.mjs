import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { judgeGaps, judgeTests } from './judge.mjs'

const [skill, mode = 'check', ...args] = process.argv.slice(2)
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const kit = import.meta.dirname
const modules = resolve('.tmp/oracle-tools/node_modules')
const file = 'subject.oracle.test.mjs'
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ORACLE_')))
env.ORACLE_SEED = '2027'

function sourcePath(path) {
  assert.ok(/^[\w.-]+(?:\/[\w.-]+)*\.[cm]?[jt]s$/.test(path) &&
    !path.split('/').some(p => ['.', '..', 'node_modules'].includes(p)) &&
    realpathSync(path) === resolve(path), `Invalid source path: ${path}`)
  return path
}

function execute(cwd, bin, argv) {
  const r = spawnSync(process.execPath, [join(modules, bin), ...argv], {cwd, env, stdio: 'inherit'})
  if (r.error) throw r.error
  return r.status
}

async function verify(cwd) {
  assert.match(skill ?? '', /^(?:\.agents\/)?skills\/verify-oracle-[a-z0-9-]+$/)
  assert.ok(['check','gaps','replay'].includes(mode) && args.length === (mode === 'replay' ? 3 : 0), 'Expected check, gaps or replay <law> <seed> <path>')
  const {covers} = read(join(skill, 'coverage.json'))
  assert.ok(Array.isArray(covers) && covers.length, 'Expected covered source files')
  const laws = read(join(skill, 'laws.json'))
  assert.ok(Object.keys(laws).every(id => /^[a-z0-9-]+$/.test(id)), 'Invalid law ID')
  for (const [pkg, version] of Object.entries(read(join(kit, 'package.json')).devDependencies)) {
    assert.equal(read(join(modules, pkg, 'package.json')).version, version, `Reinstall ${pkg}`)
  }
  const { declarationsOf } = await import(pathToFileURL(join(modules, '@tanstack/oracles/oracle-gaps/declarations.mjs')))
  const oracle = join(skill, 'oracle.mjs')
  const declared = declarationsOf(file, readFileSync(oracle, 'utf8'))
  const owners = new Set(declared.entries)
  assert.ok(owners.size && declared.calls.length === Object.keys(laws).length && declared.calls.every(c => c.list === 'named'), 'Expected literal oracleProperty declarations')
  for (const owner of owners) {
    assert.match(owner, /^[^#]+#[\w$]+$/)
    assert.ok(covers.includes(owner.split('#')[0]), `Owner outside covers: ${owner}`)
  }
  for (const path of covers) {
    const dest = join(cwd, sourcePath(path))
    mkdirSync(dirname(dest), {recursive:true})
    copyFileSync(path, dest)
  }
  symlinkSync(realpathSync(modules), join(cwd, 'node_modules'), 'dir')
  for (const name of ['package.json','package-lock.json']) copyFileSync(join(kit,name),join(cwd,name))
  copyFileSync(oracle, join(cwd,file))
  if (mode === 'replay') {
    const [id, seed, path] = args
    assert.ok(Object.hasOwn(laws,id) && /^[a-z0-9-]+$/.test(id) && /^-?\d+$/.test(seed) && /^\d+(:\d+)*$/.test(path), 'Invalid replay coordinates')
    Object.assign(env, {ORACLE_PROPERTY:id, ORACLE_SEED:seed, ORACLE_PATH:path, ORACLE_UNIT:'random seed: generated'})
    assert.equal(execute(cwd,'@tanstack/oracles/oracle-replay/index.mjs',[file,'-t',`^${id}(?: | > )random seed: generated$`]),0,'Replay failed')
    return
  }
  const status = execute(cwd,'vitest/vitest.mjs',['run',file,'--reporter=json','--outputFile=tests.json'])
  const report = read(join(cwd,'tests.json'))
  if (status !== 0) {
    for (const test of report.testResults) {
      console.log(test.message, ...test.assertionResults.flatMap(t => t.failureMessages))
    }
    throw Error('Oracle failed')
  }
  judgeTests(report,laws)
  console.log(`${report.numPassedTests} passed: ${Object.keys(laws).join(', ')}`)
  if (mode === 'gaps') {
    const out = join(cwd,'report')
    assert.equal(execute(cwd,'@tanstack/oracles/oracle-gaps/index.mjs',['--package','.', '--seed',env.ORACLE_SEED,'--no-store','--out',out]),0,'Gap check failed')
    judgeGaps(read(join(out,'results.json')),owners,report.numPassedTests)
  }
  console.log('RESULT: PASS')
}

const cwd = mkdtempSync(join(tmpdir(),'verify-oracle-'))
try {
  await verify(cwd)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  rmSync(cwd,{recursive:true,force:true})
}
