// DD-852 的独立预期来自发布版 v7。停止回合复用交接样例，只在临时仓库接上产品和计数器。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const cli = require.resolve('../scripts/implement.js');
const example = path.resolve(__dirname, '../../to-tickets/references/stop-turn');
const spec = 'Preview: v7 sha256:bd08cf74f7274f6d4c47c35663521444774e75bc3b536965c10240fec7ff347b spec-sha256:f875fed5cf421c85a6d29558fd107e68bfca58d0ce00638089b4a64c948b09e3';
const [, covers, given, when, then, source, seam] = fs.readFileSync(path.join(example, 'spec.md'), 'utf8')
  .split('\n').find(line => line.startsWith('| S1 |')).split('|').slice(1, -1).map(cell => cell.trim());
const read = file => fs.readFileSync(file, 'utf8');
const files = dir => fs.existsSync(dir) ? fs.readdirSync(dir).map(name => path.join(dir, name)) : [];

function fixture(t, ids = ['S1']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reuse-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const x = path.join(root, 'x'), log = path.join(root, 'runs'), dep = path.join(root, 'dep.cjs');
  fs.writeFileSync(x, 'A');
  fs.writeFileSync(log, '');
  fs.writeFileSync(dep, 'module.exports = 1');
  fs.cpSync(path.join(example, 'example'), repo, { recursive: true });
  fs.writeFileSync(path.join(repo, 'status.js'), "module.exports = () => 'stopped';\n");
  fs.writeFileSync(path.join(repo, 'results.js'), 'module.exports = turn => turn.results;\n');
  const check = path.join(repo, 'check.cjs');
  fs.writeFileSync(check, read(check).replace('const scenario = {', 'const scenario = process.argv[3] || {'));
  fs.appendFileSync(path.join(repo, 'turn.js'), `
    require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv[3] + '\\n');
    if (+process.argv[4]) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, +process.argv[4]);
  `);
  fs.copyFileSync(path.join(__dirname, 'probe.cjs'), path.join(repo, 'probe.cjs'));
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('add', '.');
  git('commit', '-qm', '冻结场景');
  const base = git('rev-parse', 'HEAD');
  const scenarios = ids.map(id => ({ id, covers: covers.split(', '), given, when, then, source, seam }));
  const scenarioChecks = scenarios.map(({ id, covers }, i) => {
    const local = id === 'S1' || id.startsWith('B');
    const check = local ? ['node', 'check.cjs', 'all', id] : ['node', 'probe.cjs', id, root];
    if (id.startsWith('B')) check.push(String(100 + 20 * i));
    const binding = { id, covers, seam, expected: then, effect: 'local', check, sources: [check[1]],
      timeoutMs: 5000, reuse: { files: [], tools: [] } };
    if (id === 'external') Object.assign(binding, { effect: 'external', readback: check, check: ['node', 'probe.cjs', 'write', root] });
    return binding;
  });
  const sources = Object.fromEntries(scenarioChecks.map(b => [b.sources[0], git('rev-parse', 'HEAD:' + b.sources[0])]));
  const input = { mmf: 'TURN', base, spec, scenarios, scenarioChecks, frozen: { at: base, sources },
    dispatch: { mode: 'waived', decision: '整体验收' }, evidence: [] };
  const gates = ['E2E', 'ablation', 'full', 'Standards', 'Spec'].map(name => ({ name, base, status: 'pass', detail: 'fixture' }));
  const record = { gates };
  function run(flag = '--reuse', code = 0, options = {}) {
    const { script = cli, ...extra } = options;
    const result = spawnSync(process.execPath, [script, ...flag ? [flag] : []],
      { cwd: repo, input: JSON.stringify({ input, record }), encoding: 'utf8', ...extra });
    assert.equal(result.status, code, result.stderr || result.signal || result.stdout);
    return JSON.parse(result.stdout);
  }
  const db = path.join(repo, '.git', 'implement-evidence');
  function worktree() {
    const cwd = path.join(root, 'other');
    git('worktree', 'add', '-qd', cwd, 'HEAD');
    return cwd;
  }
  return { root, repo, git, x, dep, input, record, run, worktree, db, runs: () => read(log).trim().split('\n').filter(Boolean),
    entries: () => files(path.join(db, 'entries')), guards: () => files(path.join(db, 'guards')),
    poison: () => files(path.join(db, 'poison')) };
}

module.exports = { fixture, read, cli };
