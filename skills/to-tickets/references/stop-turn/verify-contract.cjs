// 从固定的 Spec、票与例子项目走完委派、单片回交与集成验收；仅写临时仓库。
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const examples = require('./briefs.cjs');
const { checkSpec } = require('../../../to-spec/scripts/check-spec.js');
const { checkTickets } = require('../../scripts/check-tickets.js');
const { prepare } = require('../../../delegate-ticket/scripts/prepare.js');
const { implement } = require('../../../implement/scripts/implement.js');

const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const [id, covers, given, when, then, source, seam] = read('spec.md').split('\n')
  .find(line => line.startsWith('| S1 |')).split('|').slice(1, -1).map(cell => cell.trim());
const scenarios = [{ id, covers: covers.split(', '), given, when, then, source, seam }];
const ticket = { id: 'TURN-1', body: read('ticket.md') };
const origin = process.cwd();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-contract-'));
const repo = path.join(root, 'repo');
const log = path.join(root, 'runs');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const head = () => git('rev-parse', 'HEAD');
function commit(file, content) {
  fs.writeFileSync(file, content);
  git('add', '--', file);
  git('commit', '-qm', file);
  return head();
}
// 收集相互独立的回归，以便一次运行能看到全部误放行。
const unexpected = [];
function rejects(label, result, kind) {
  assert.equal(result.verdict, 'return', label);
  const gap = result.gaps.find(item => item.kind === kind);
  assert.ok(gap, label + ' ' + JSON.stringify(result.gaps));
  return gap;
}
function cli(script, payload, status = 0, label) {
  const result = spawnSync(process.execPath, [require.resolve(script)], { input: JSON.stringify(payload), encoding: 'utf8' });
  if (label && result.status !== status) unexpected.push(`${label}：退出 ${result.status}，期望 ${status}`);
  else assert.equal(result.status, status, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

// 仅在临时副本消融实跑，保留原入口的预检、计划摘要、门禁和退出码。
function claimOnlyVariant() {
  function observe(binding, identity, plan, claims, gaps) {
    const matches = claims.filter(c => c.id === binding.id && c.base === identity.head);
    const [claim] = matches;
    if (matches.length !== 1 || JSON.stringify(claim.check) !== JSON.stringify(binding.check)
        || typeof claim.observed !== 'string' || !claim.observed.trim() || claim.ok !== true) {
      gaps.push({ kind: 'claim-mismatch', scenario: binding.id, rerun: binding.check });
    }
  }
  const original = read('../../../implement/scripts/implement.js');
  const variant = original.replace(/^function observe\([^]*?^}/m, () => observe.toString());
  assert.ok(variant !== original, '未能替换场景取证，检查消融位置');
  const script = path.join(root, 'variant/scripts/implement.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.symlinkSync(path.resolve(__dirname, '../../../delegate-ticket'), path.join(root, 'delegate-ticket'), 'dir');
  fs.writeFileSync(script, variant);
  return script;
}

function checkDispatch(base, draft) {
  const spec = read('spec.md');
  const structure = ticket.body.replace('Kind: behavior', 'Kind: structure').replaceAll('T1, R1', '无');
  const unchanged = spec.replace(/## Business Flow[^]*?(?=## User Stories)/, '## Business Flow\nN/A（保持原行为）\n\n')
    .replace('Owns: running, stopped, T1, R1', 'Owns: 无').replace('| S1 | T1, R1 |', '| S1 | N/A |');
  const errors = (spec, body) => checkTickets(spec, body, true).filter(([level]) => level === 'error');
  assert.deepEqual(checkSpec(unchanged, true), []);
  assert.deepEqual(errors(unchanged, structure), []);
  const dispatch = (body, scene, slice, status, label) => cli('../../../delegate-ticket/scripts/prepare.js', {
    ticket: { id: body.match(/^## ([^:]+):/)[1], body }, scenarios: [scene], base, site: { slices: [slice] },
  }, status, label);
  const scene = { ...scenarios[0], covers: [] };
  const slice = { ...draft, owns: [] };
  const valid = dispatch(structure, scene, slice, 0, '结构票保持 S1');
  if (valid[0]?.ticket !== ticket.id || !valid[0].scenarios.includes(scene.id)) unexpected.push('结构票缺 S1 合同');
  for (const field of ['then', 'source', 'seam', 'covers']) {
    const incomplete = { ...scene, [field]: undefined };
    assert.equal(dispatch(structure, incomplete, slice, 1).ticket, ticket.id);
  }
  for (const covers of ['N/A', ['unassigned']]) {
    dispatch(structure, { ...scene, covers }, slice, 1, `非法 covers ${covers}`);
  }
  dispatch(structure.replace('Kind: structure', 'Kind: behavior'), scene, slice, 1);
  dispatch(ticket.body, scene, draft, 1);
  const contract = `## C: 冻结回合详情签名
- Kind: contract
- Owns: 无
- Respects: R1
- Blocked by: None
### What to build
- Scenarios: N/A（仅冻结共享签名）
- Interface: stop(turn: Turn): Turn
### Acceptance criteria
- [ ] 最小夹具能用已有回合调用 stop 并取得 Turn。
`;
  const frozen = { ...draft, scenarios: [], owns: [] };
  assert.deepEqual(errors(spec, contract + '\n' + ticket.body), []);
  assert.deepEqual(dispatch(contract, scenarios[0], frozen, 0)[0].owns, []);
  const onlyRespects = ticket.body.replace('Owns: T1, R1', 'Owns: T1').replace('Respects: 无', 'Respects: R1');
  for (const kind of ['contract', 'structure', 'spike']) {
    const wrong = contract.replace('Kind: contract', 'Kind: ' + kind).replace('Owns: 无', 'Owns: R1');
    const findings = errors(spec, wrong + '\n' + onlyRespects);
    assert.ok(findings.some(([, rule, reason]) => rule === 'owner-missing' && /R1.*\bC\b.*TURN-1/.test(reason)));
    const result = dispatch(wrong, scenarios[0], { ...frozen, owns: ['R1'] }, 1);
    assert.equal(result.ticket, 'C');
    assert.ok(result.missing.some(item => item.field === 'owns' && item.reason.includes('R1')));
  }
  dispatch(contract.replace('Owns: 无', 'Owns: T1'), scenarios[0], { ...frozen, owns: ['T1'] }, 1, '合同票代领 T1');
  for (const header of ['Kind: behaviour', 'kind: behaviour', 'Kind: contract\n- Kind: behavior']) {
    dispatch(ticket.body.replace('Kind: behavior', header), scenarios[0], draft, 1, header);
  }
  for (const field of ['Interface', 'Ensures']) {
    const body = ticket.body.replace(`- ${field}:`, '- 备注:');
    assert.ok(errors(spec, body).some(([, , reason]) => reason.includes(field)));
    const result = dispatch(body, scenarios[0], draft, 1, `缺 ${field}`);
    if (result.ticket !== ticket.id || !result.missing?.some(item => item.reason.includes(field))) unexpected.push(`原票缺项 ${field}`);
  }
}

try {
  fs.cpSync(path.join(__dirname, 'example'), repo, { recursive: true });
  process.chdir(repo);
  fs.writeFileSync(log, '');
  fs.appendFileSync('check.cjs', `\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, process.cwd() + "\\n");\n`);
  fs.writeFileSync('turn-42.json', '{"status":"stopped"}');
  fs.writeFileSync('readback.cjs', `
    const seen = { locator: 'turn/42', observed: require('./turn-42.json').status };
    console.log(JSON.stringify({ scenario: 'S1', cases: [{ input: 42, seen, ok: true }] }));
  `);
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'Fixture');
  git('add', 'check.cjs', 'status.js', 'turn.js', 'results.js', 'turn-42.json', 'readback.cjs');
  git('commit', '-qm', '冻结 S1 入口');
  const base = head();
  const groups = examples();
  checkDispatch(base, groups.single[0]);
  const dispatch = (slices, decisions = []) => prepare(ticket, scenarios, base, { slices, decisions });
  const single = dispatch(groups.single);
  const prepareInput = { ticket, scenarios, base, site: { slices: groups.single } };
  assert.deepEqual(cli('../../../delegate-ticket/scripts/prepare.js', prepareInput), single);
  assert.equal(single[0].ticket, ticket.id);
  assert.equal(single[0].base, base);
  const blocked = (dependency, dependencies = []) => prepare({ ...ticket, body: ticket.body.replace('Blocked by: None', `Blocked by: ${dependency}`) }, scenarios, base, { slices: groups.single, dependencies });
  for (const dependency of ['Unknown（依赖尚未建票）', 'TURN-0']) {
    const result = blocked(dependency);
    if (result.ticket !== ticket.id || !result.missing?.some(item => item.reason.includes(dependency))) unexpected.push(dependency);
  }
  assert.deepEqual(blocked('TURN-0', [{ ticket: 'TURN-0', commit: base }]), single);
  assert.deepEqual(blocked('无'), single);
  assert.match(dispatch(groups.missingResult).missing.map(x => x.reason).join(' '), /R1/);
  const noPrecedent = dispatch([{ ...groups.single[0], read_first: ['absent.js'] }]);
  assert.equal(noPrecedent.ticket, ticket.id);
  assert.match(noPrecedent.missing[0].reason, /absent.js/);
  // 可写范围的目录项以 `/` 结尾，覆盖其下尚不存在的文件；与同范围内的其他项不得互相包含。
  const scoped = writable => dispatch([{ ...groups.single[0], writable }]);
  assert.deepEqual(scoped(['status.js', 'results.js', 'tests/'])[0]?.writable, ['status.js', 'results.js', 'tests/']);
  for (const writable of [['tests/', 'tests/a.js'], ['tests/a.js', 'tests/'], ['tests//'], ['/'], ['../tests/']]) {
    assert.match(scoped(writable).missing?.[0]?.reason || '', /路径无效或写入重叠/, JSON.stringify(writable));
  }
  const conflict = { field: 'S1', reason: '新期望要求清空第一段，与原场景矛盾', owner: '需求作者' };
  assert.deepEqual(dispatch(groups.split, [conflict]).missing, [conflict]);
  const weak = { ...ticket, body: read('ticket-missing-result.md') };
  const omission = { field: 'S1', reason: '验收句缺少停止后仍可读到第一段', owner: '拆票者' };
  assert.deepEqual(prepare(weak, scenarios, base, { slices: groups.single, decisions: [omission] }), { ticket: weak.id, missing: [omission] });
  const briefs = dispatch(groups.split);
  assert.deepEqual(briefs.map(slice => slice.slice_id), ['state', 'results']);
  // 冻结判据、派发清单与原场景。只在临时仓库的检查里计数，能直接观察执行目录和次数。
  const wholeCheck = ['node', 'check.cjs', 'all'];
  const binding = { id, seam, expected: then, covers: ['T1', 'R1'], check: wholeCheck,
    effect: 'local', sources: ['check.cjs'], timeoutMs: 5000 };
  const frozen = { at: base, sources: { 'check.cjs': git('rev-parse', base + ':check.cjs') } };
  const split = briefs => ({ mode: 'split', briefs });
  const waived = { mode: 'waived', decision: 'to-tickets 已确认整体验收，无需拆票' };
  const plan = { mmf: 'TURN', base, scenarios, scenarioChecks: [binding], frozen, dispatch: split(briefs), evidence: [] };
  const gates = () => ['E2E', 'full', 'ablation', 'Standards', 'Spec'].map(name => ({
    name, base: head(), status: 'pass', detail: '样例回执 ' + name,
  }));
  const integrated = () => ({ gates: gates() });
  const history = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  function blockedBeforeRun(input, kind, slice) {
    const before = history();
    const result = implement(input, integrated());
    const gap = rejects(kind, result, kind);
    if (slice) assert.equal(gap.slice, slice);
    assert.deepEqual(result.scenarios, []);
    assert.deepEqual(history(), before);
    return gap;
  }
  const observation = result => result.scenarios.find(s => s.id === id).observation;
  function passed(result) {
    assert.equal(result.verdict, 'pass', JSON.stringify(result.gaps));
    assert.deepEqual(result.gaps, []);
    assert.equal(result.head, head());
    assert.match(result.planDigest, /^[a-f0-9]{64}$/);
    const seen = observation(result);
    assert.equal(seen.source, 'executed');
    assert.equal(seen.head, result.head);
    assert.equal(seen.planDigest, result.planDigest);
    assert.deepEqual(seen.check, wholeCheck);
    assert.equal(seen.outcome, 'passed');
    assert.equal(seen.exit, 0);
    assert.deepEqual(seen.cases.map(c => c.input), [['第一段'], ['换一段'], ['开头', '结尾'], ['重复', '重复']]);
    for (const c of seen.cases) {
      assert.equal(c.ok, true);
      assert.deepEqual(c.seen, { status: 'stopped', results: c.input });
    }
    assert.equal(result.checks.length, 5);
    assert.ok(result.checks.every(c => c.source === 'receipt' && c.status === 'pass'));
    return result;
  }
  // 两个片分别引用 S1、S2。R1 由结果片实现，同时在两个场景里验收。
  const retained = { ...scenarios[0], id: 'S2', covers: ['R1'], then: '停止后仍能读回第一段' };
  const allScenes = [...scenarios, retained];
  const expandedTicket = { ...ticket, body: ticket.body.replace('Scenarios: S1', 'Scenarios: S1, S2')
    + '\n- [ ] S2（R1）：停止后从详情读回「第一段」。' };
  const mixedBriefs = prepare(expandedTicket, allScenes, base, { slices: [groups.split[0], { ...groups.split[1], scenarios: ['S2'] }] });
  assert.deepEqual(mixedBriefs.map(b => b.scenarios), [['S1'], ['S2']]);
  const [status, results] = briefs;
  // 把两个局部检查分别作为独立样例，经公开入口取得真实读回，再交给片级入口。
  function runSlice({ check, owns, expected }) {
    const id = { status: 'S3', results: 'S2', all: 'S1' }[check.at(-1)];
    const input = { ...plan, base: head(), dispatch: waived, evidence: [],
      scenarios: [{ ...scenarios[0], id, covers: owns, then: expected }],
      scenarioChecks: [{ ...binding, id, covers: owns, expected, check }] };
    const result = implement(input, integrated());
    const [{ observation }] = result.scenarios;
    assert.equal(observation.exit, result.verdict === 'pass' ? 0 : 1);
    return { base: result.head, check: observation.check, ok: result.verdict === 'pass', observed: JSON.stringify(observation.cases) };
  }
  assert.equal(runSlice(status).ok, false);
  commit('status.js', "module.exports = () => 'stopped';\n");
  const first = cli('../../../implement/scripts/implement.js', { input: status, record: { run: runSlice(status) } });
  assert.equal(first.commit, head());
  assert.deepEqual(first.gaps, []);
  assert.match(first.observed, /stopped/);
  // S7 结果片尚未提交。
  const missing = blockedBeforeRun({ ...plan, base: head(), evidence: [first] }, 'missing-slice', results.slice_id);
  git('checkout', '-qb', 'results', base);
  assert.equal(runSlice(results).ok, false);
  commit('results.js', 'module.exports = turn => turn.results;\n');
  const resultRun = runSlice(results);
  const second = implement(results, { run: resultRun });
  const retainedEvidence = implement(mixedBriefs[1], { run: resultRun });
  assert.deepEqual(second.gaps, []);
  assert.match(second.observed, /第一段/);
  git('checkout', '-qb', 'side', base);
  commit('results.js', 'module.exports = turn => [...turn.results];\n');
  const side = implement(results, { run: runSlice(results) });
  assert.deepEqual(side.gaps, []);
  assert.ok(blocked('TURN-0', [{ ticket: 'TURN-0', commit: side.commit }]).missing.some(item => item.reason.includes('TURN-0')));
  git('checkout', 'results');
  git('merge', '--no-edit', first.commit);

  // S1 同一坏提交和门禁，分别不填、手填成功。两次都必须实际看到丢失结果。
  const integration = fs.readFileSync('turn.js', 'utf8');
  plan.base = commit('turn.js', integration.replace('stoppedResults(turn)', '[]'));
  plan.evidence = [first, second];
  const forged = { id, base: plan.base, check: wholeCheck, ok: true, observed: '{"status":"stopped","results":["第一段"]}' };
  const badRecord = { ...integrated(), observations: [forged] };
  const beforeBad = history().length;
  const bad = cli('../../../implement/scripts/implement.js', { input: plan, record: badRecord }, 1);
  assert.equal(history().length, beforeBad + 1);
  const failed = rejects('S1 丢结果', bad, 'failed');
  assert.equal(failed.head, plan.base);
  assert.deepEqual(failed.rerun, wholeCheck);
  assert.equal(failed.expected, then);
  assert.equal(failed.scenario, id);
  rejects('S1 手填成功', bad, 'claim-mismatch');
  assert.equal(observation(bad).source, 'executed');
  assert.equal(observation(bad).outcome, 'failed');
  assert.deepEqual(observation(bad).cases[0].seen, { status: 'stopped', results: [] });
  rejects('S1 无填报', implement(plan, integrated()), 'failed');

  const variant = claimOnlyVariant();
  const beforeClaims = history().length;
  const positive = cli(variant, { input: plan, record: badRecord });
  const negative = cli(variant, { input: plan, record: { ...badRecord, observations: [{ ...forged, ok: false }] } }, 1);
  for (const result of [positive, negative]) {
    assert.equal(result.head, bad.head);
    assert.equal(result.planDigest, bad.planDigest);
  }
  assert.equal(positive.verdict, 'pass');
  rejects('S1 消融后负向声明', negative, 'claim-mismatch');
  const ablation = { verified: bad.verdict, claimOnly: positive.verdict, negativeClaim: negative.verdict,
    claimOnlyExecutions: history().length - beforeClaims };
  assert.equal(ablation.claimOnlyExecutions, 0);

  // S2 修复。公开入口自行取证，无需传入场景运行记录。
  plan.base = commit('turn.js', integration);
  const count = history().length;
  const verdict = passed(implement(plan, integrated()));
  assert.equal(history().length, count + 1);
  assert.notEqual(history().at(-1), fs.realpathSync(repo));
  assert.equal(fs.existsSync(history().at(-1)), false);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(verdict.scenarios[0].evidence.length, 2);
  const previous = { observations: [observation(verdict)], verdict };

  // S3、S9 只改产品，摘要不变。旧观察既不能挡住等价实现，也不能放过下一次退化。
  const copy = commit('results.js', 'module.exports = turn => [...turn.results];\n');
  const rerun = input => implement(input, { ...previous, ...integrated() });
  const equivalent = passed(rerun({ ...plan, base: copy }));
  assert.notEqual(equivalent.head, verdict.head);
  assert.equal(equivalent.planDigest, verdict.planDigest);
  const stale = blockedBeforeRun(plan, 'stale');
  assert.equal(stale.head, copy);
  fs.writeFileSync('untracked', 'dirty');
  const dirty = blockedBeforeRun({ ...plan, base: copy }, 'dirty');
  fs.unlinkSync('untracked');

  // S4 写死第一段只通过首组，三组失败都要能复验。
  const fixed = commit('results.js', "module.exports = () => ['第一段'];\n");
  const constant = rerun({ ...plan, base: fixed });
  rejects('S4 写死', constant, 'failed');
  assert.deepEqual(observation(constant).cases.map(c => c.ok), [true, false, false, false]);
  assert.deepEqual(constant.gaps.map(g => JSON.parse(g.actual).input), [['换一段'], ['开头', '结尾'], ['重复', '重复']]);
  for (const gap of constant.gaps) assert.deepEqual(JSON.parse(gap.actual).seen.results, ['第一段']);

  // S6 改写判据，连一条原场景命令都不能启动。
  const tampered = commit('check.cjs', fs.readFileSync('check.cjs', 'utf8').replace('isDeepStrictEqual(seen.results, input)', 'true'));
  const changed = blockedBeforeRun({ ...plan, base: tampered }, 'tampered');
  assert.match(changed.actual, /check\.cjs/);
  const rewritten = { ...frozen, sources: { 'check.cjs': git('rev-parse', 'HEAD:check.cjs') } };
  blockedBeforeRun({ ...plan, base: tampered, frozen: rewritten }, 'tampered');
  const emptySources = blockedBeforeRun({ ...plan, base: tampered, frozen: { at: base, sources: {} },
    scenarioChecks: [{ ...binding, sources: [] }] }, 'tampered');
  const decoy = { at: base, sources: { 'turn-42.json': git('rev-parse', base + ':turn-42.json') } };
  const unrelated = { ...binding, sources: ['turn-42.json'] };
  for (const item of [
    unrelated,
    { ...unrelated, effect: 'external', check: ['never'], readback: ['node', './check.cjs', 'all'] },
    { ...unrelated, check: ['node', '-r', './turn-42.json', 'check.cjs', 'all'] },
    { ...unrelated, check: ['sh', '-c', 'node ./check.cjs all'] },
    { ...unrelated, check: ['node', '-e', 'process.argv[2]="all"; require("./check.cjs")'] },
  ]) {
    const gap = blockedBeforeRun({ ...plan, base: tampered, frozen: decoy, scenarioChecks: [item] }, 'tampered');
    assert.match(gap.actual, /check\.cjs/);
  }
  git('checkout', '--detach', verdict.head);
  blockedBeforeRun({ ...plan, frozen: { ...frozen, sources: {} } }, 'tampered');
  blockedBeforeRun({ ...plan, scenarioChecks: [{ ...binding, sources: [] }] }, 'tampered');

  // S8、S9 同一 head 重新冻结清单。变化前的通过观察不能代替本次运行。
  const independent = { ...plan, dispatch: waived, evidence: [] };
  const before = history().length;
  const waivedResult = passed(rerun(independent));
  assert.equal(history().length, before + 1);
  assert.equal(waivedResult.head, verdict.head);
  assert.notEqual(waivedResult.planDigest, verdict.planDigest);
  blockedBeforeRun({ ...independent, dispatch: split([]) }, 'missing-slice');
  blockedBeforeRun({ ...independent, dispatch: { mode: 'waived', decision: '' } }, 'missing-slice');
  blockedBeforeRun({ ...plan, evidence: [first, second, second] }, 'missing-slice', results.slice_id);
  blockedBeforeRun({ ...plan, evidence: [first, side] }, 'unlanded', results.slice_id);
  const reversed = { ...plan, dispatch: split([...briefs].reverse()), scenarioChecks: [{ ...binding, covers: ['R1', 'T1'] }] };
  assert.equal(passed(implement(reversed, integrated())).planDigest, verdict.planDigest);

  // S5 未启动、超时、零用例和坏报告都不能当作断言失败或通过。
  const local = (check, timeoutMs = binding.timeoutMs) => ({ ...independent, scenarioChecks: [{ ...binding, check, timeoutMs }] });
  const absent = ['no-such-turn-check'];
  const timeout = ['node', '-e', 'setInterval(() => {}, 1000)'];
  const empty = ['node', '-e', 'console.log(JSON.stringify({scenario:"S1",cases:[]}))'];
  const invalid = ['node', '-e', 'console.log("ok")'];
  const notRun = [];
  for (const check of [absent, timeout, empty, invalid]) {
    const result = rerun(local(check, check === timeout ? 100 : 5000));
    rejects('S5 空跑', result, 'not-run');
    assert.deepEqual(result.gaps.map(g => g.kind), ['not-run']);
    assert.equal(observation(result).outcome, 'not-run');
    notRun.push(result);
  }
  // 从命令内记录实际组号，避免只检查已退出的 shell。
  const groupFile = path.join(root, 'process-group');
  const shell = ['sh', '-c', 'echo $$ > "$1"; ps -o pgid= -p $$ >> "$1"; sleep 6 & sleep 100', 'check', groupFile];
  const timedOut = implement(local(shell, 500), integrated());
  assert.equal(rejects('S5 整组超时', timedOut, 'not-run').actual, 'ETIMEDOUT');
  const [leader, group] = fs.readFileSync(groupFile, 'utf8').trim().split(/\s+/).map(Number);
  assert.ok(leader > 1);
  assert.equal(group, leader);
  assert.throws(() => process.kill(-group, 0), { code: 'ESRCH' });

  const output = bytes => ['node', '-e', `
    const report = JSON.stringify({ scenario: 'S1', cases: [{input: 1, seen: 1, ok: true}] });
    console.log('x'.repeat(${bytes} - report.length - 2));
    console.log(report);
  `];
  const atLimit = implement(local(output(1024 * 1024)), integrated());
  assert.equal(atLimit.verdict, 'pass');
  const overflow = implement(local(output(1024 * 1024 + 1)), integrated());
  assert.equal(rejects('S5 输出超限', overflow, 'not-run').actual, 'ENOBUFS');
  // S9 命令从原副本读回通过，核收期间调用方已切换提交。
  const move = ['node', '-e', `
    require('node:child_process').execFileSync('git', ['-C', process.argv[1], 'checkout', '-q', '--detach', process.argv[2]]);
    process.argv[2] = 'all';
    require('./check.cjs');
  `, repo, copy];
  const moved = implement(local(move), integrated());
  assert.equal(head(), copy);
  assert.equal(observation(moved).outcome, 'passed');
  assert.equal(observation(moved).head, verdict.head);
  assert.equal(rejects('S9 核收时提交变化', moved, 'stale').actual, copy);
  git('checkout', '--detach', verdict.head);

  // S10 在隔离副本中只读回已知内容。外部写命令若被重放，会在副本外留下标记。
  const marker = path.join(root, 'replayed');
  const write = ['node', '-e', 'require("fs").writeFileSync(process.argv[1], "replayed")', marker];
  const seen = { locator: 'turn/42', observed: 'stopped' };
  const report = JSON.stringify({ scenario: id, cases: [{ input: 42, seen, ok: true }] });
  const readback = ['node', 'readback.cjs'];
  const readbackBlob = git('rev-parse', base + ':readback.cjs');
  const external = (readback, claim) => implement({ ...independent, frozen: { at: base, sources: { 'readback.cjs': readbackBlob } },
    scenarioChecks: [{ ...binding, effect: 'external', check: write, readback, sources: ['readback.cjs'] }],
  }, { ...integrated(), observations: claim ? [{ id, head: plan.base, ...claim }] : [] });
  const noReadback = external();
  rejects('S10 缺读回', noReadback, 'no-readback');
  for (const check of [undefined, absent, empty, invalid, write]) {
    const result = external(check, seen);
    const gap = rejects('S10 只有自报', result, 'no-readback');
    assert.notDeepEqual(gap.rerun, write);
  }
  const confirmed = external(readback, seen);
  assert.equal(confirmed.verdict, 'pass', JSON.stringify(confirmed.gaps));
  assert.notEqual(confirmed.planDigest, noReadback.planDigest);
  const actual = observation(confirmed);
  assert.equal(actual.source, 'readback');
  assert.equal(actual.head, plan.base);
  assert.equal(actual.planDigest, confirmed.planDigest);
  assert.deepEqual(actual.check, readback);
  assert.equal(actual.locator, seen.locator);
  assert.equal(actual.observed, seen.observed);
  assert.equal(actual.stdoutSha256, createHash('sha256').update(report + '\n').digest('hex'));
  const mismatch = external(readback, { ...seen, observed: 'running' });
  rejects('S10 伪造结果', mismatch, 'claim-mismatch');
  rejects('S10 伪造位置', external(readback, { ...seen, locator: 'turn/99' }), 'claim-mismatch');
  // 同一条外部写命令也不能借另一个场景的本地检查或回查重放。
  const other = { ...binding, id: retained.id, covers: retained.covers, expected: retained.then };
  for (const conflict of [{ ...other, check: write }, { ...other, effect: 'external', readback: write }]) {
    const scenarioChecks = [{ ...binding, effect: 'external', check: write, readback, sources: ['readback.cjs'] }, conflict];
    const bothSources = { at: base, sources: { ...frozen.sources, 'readback.cjs': readbackBlob } };
    const result = implement({ ...independent, frozen: bothSources, scenarios: allScenes, scenarioChecks }, integrated());
    rejects('S10 跨场景重放', result, conflict.effect === 'local' ? 'unbound' : 'no-readback');
  }
  assert.equal(fs.existsSync(marker), false);

  // S11 只查状态无权证明全场景，门禁只核回执。
  const partial = { ...forged, base: plan.base, check: status.check };
  const unbound = implement(plan, { ...integrated(), observations: [partial] });
  rejects('S11 局部命令冒充 S1', unbound, 'unbound');
  rejects('S11 状态片未覆盖 R1', implement({ ...plan, scenarioChecks: [{ ...binding, check: status.check }] }, integrated()), 'unbound');
  const skipped = gates().map(gate => gate.name === 'Standards' ? { ...gate, status: 'skipped' } : gate);
  const gate = implement(plan, { gates: skipped });
  assert.match(rejects('S11 跳过 Standards', gate, 'gate').actual, /Standards/);
  rejects('缺门禁', implement(plan), 'gate');

  const mixed = { ...plan, dispatch: split(mixedBriefs), evidence: [first, retainedEvidence], scenarios: allScenes,
    scenarioChecks: [binding, { ...binding, id: retained.id, seam: retained.seam, covers: retained.covers, expected: retained.then, check: results.check }] };
  const bothScenes = passed(implement(mixed, integrated()));
  assert.equal(bothScenes.scenarios[1].observation.outcome, 'passed');
  blockedBeforeRun({ ...mixed, evidence: [first] }, 'missing-slice', results.slice_id);
  for (const checks of [undefined, [{ ...binding, covers: ['T1'] }], [{ ...binding, seam: '状态徽标' }],
    [{ ...binding, expected: '显示已停止' }], [binding, binding]]) {
    blockedBeforeRun({ ...plan, scenarioChecks: checks }, 'unbound');
  }
  git('checkout', '-qb', 'picked', first.commit);
  git('cherry-pick', second.commit);
  assert.notEqual(head(), second.commit);
  const pickedPlan = { ...plan, base: head() };
  const picked = cli('../../../implement/scripts/implement.js', { input: pickedPlan, record: integrated() });
  assert.equal(picked.verdict, 'pass');
  // 同一回执在宽、窄合同下核验。重写的补丁只在文件名末尾相差一个字节。
  const original = head();
  const file = 'turn details/result ';
  const broad = { ...single[0], base: original, writable: ['status.js', file] };
  function change(resultFile) {
    fs.mkdirSync('turn details', { recursive: true });
    fs.writeFileSync(resultFile, '第一段\n');
    git('add', '--', resultFile);
    return commit('status.js', "module.exports = () => 'stopped'; // 结束\n");
  }
  change(file);
  const receipt = cli('../../../implement/scripts/implement.js', { input: broad, record: { run: runSlice(broad) } });
  const collect = (brief, status, label) => cli('../../../implement/scripts/implement.js', {
    input: { ...plan, base: head(), dispatch: split([brief]), evidence: [receipt] }, record: integrated(),
  }, status, label);
  assert.equal(collect(broad, 0).verdict, 'pass');
  assert.equal(collect({ ...broad, writable: ['status.js', 'turn details/'] }, 0, '目录项覆盖新文件').verdict, 'pass');
  assert.ok(rejects('目录项放行了相邻目录', collect({ ...broad, writable: ['status.js', 'turn/'] }, 1, '目录前缀'), 'unlanded').actual.includes(file));
  const narrow = { ...broad, writable: ['status.js'] };
  assert.ok(rejects('窄合同接受宽回执', collect(narrow, 1, '范围重验'), 'unlanded').actual.includes(file));
  git('checkout', '-qb', 'different-path', original);
  change(file.trimEnd());
  rejects('补丁实际改了另一个文件', collect(broad, 1, '路径尾空格'), 'unlanded');
  git('checkout', '-qb', 'same-path', original);
  commit('context', '其他片的改动');
  git('cherry-pick', receipt.commit);
  assert.notEqual(head(), receipt.commit);
  assert.equal(collect(broad, 0).verdict, 'pass');
  // 两次交付只摘了末次。即使场景检查绿了，仍缺第一次的片提交。
  git('checkout', '-qb', 'two-commits', receipt.commit);
  const tip = commit('results.js', 'module.exports = turn => [...turn.results];\n');
  const twoCommits = { ...broad, writable: [...broad.writable, 'results.js'] };
  const both = cli('../../../implement/scripts/implement.js', { input: twoCommits, record: { run: runSlice(broad) } });
  git('checkout', '-qb', 'only-tip', original);
  git('cherry-pick', tip);
  const incomplete = { ...plan, base: head(), dispatch: split([twoCommits]), evidence: [both] };
  rejects('缺首个改动', cli('../../../implement/scripts/implement.js', { input: incomplete, record: integrated() }, 1), 'unlanded');
  assert.deepEqual(unexpected, [], '票面与派发合同不一致');
  if (process.argv.includes('--json')) console.log(JSON.stringify({ prepareInput, ticket, scenarios, briefs, evidence: plan.evidence, bad, verdict,
    ablation, comparisons: { equivalent, constant, notRun, emptySources, timeout: timedOut.gaps[0].actual,
      atLimit: atLimit.verdict, overflow: overflow.gaps[0], changed, missing, waivedResult, stale, dirty, moved,
      noReadback, confirmed, mismatch, unbound, gate } }, null, 2));
  else console.log('TURN-1 / S1 ok · DD-848 S1–S11 · 票面与派发、片级与整体范围、旁支退回、合并与 cherry-pick 路径、同入口复验');
} finally {
  process.chdir(origin);
  fs.rmSync(root, { recursive: true, force: true });
}
