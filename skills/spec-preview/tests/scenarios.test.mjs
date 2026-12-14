import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSpec } from '../../to-spec/scripts/check-spec.js';
import { checkTickets } from '../../to-tickets/scripts/check-tickets.js';
import { startLiveServer } from '../../smyw/scripts/serve.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const cli = fileURLToPath(new URL('../spec-preview.mjs', import.meta.url));
const closeout = join(repo, 'skills/git-rebase-main/scripts/closeout-preview.mjs');
const fixture = readFileSync(new URL('fixtures/plan.json', import.meta.url));
const deltaFixture = readFileSync(new URL('fixtures/delta-items.json', import.meta.url), 'utf8');
const smywFixture = fileURLToPath(new URL('fixtures/smyw/', import.meta.url));
const ref = ['my-skills', 'DD-654'];
const feedback = name => fileURLToPath(new URL(`fixtures/feedback-${name}.md`, import.meta.url));

function previewSession(t, cwd = repo) {
  const home = mkdtempSync(join(tmpdir(), 'spec-preview-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const smywDir = realpathSync(process.env.SMYW_DIR || smywFixture);
  const { FORCE_COLOR, COLORTERM, ...testEnv } = process.env;
  const cache = join(home, 'cache');
  const env = { ...testEnv, HOME: home, XDG_CACHE_HOME: cache, SMYW_DIR: smywDir };
  const directory = join(cache, 'dverity', 'spec-preview', ...ref);
  const invoke = (args, overrides, input) => spawnSync(process.execPath, args, {
    cwd, env: { ...env, ...overrides }, input, encoding: 'utf8', timeout: 15_000,
  });
  const run = (command, overrides, ...args) => invoke([cli, command, ...ref, ...args], overrides);
  const archive = files => invoke([closeout, ...ref, JSON.stringify(files)]);
  const changes = (input, ...args) => invoke([cli, 'changes', ...ref, ...args], {}, input);
  return { env, home, directory, run, archive, changes };
}

function stdoutOf(result) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function rejectsWith(result, code) {
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.startsWith(`${code}\t`), result.stderr);
}

const specFixture = Buffer.from('## Business Flow\nT1\n## Dependencies\n- Blocked by: 无\n- Blocks: 无\n');

function buildV1({ directory, run }, draft = specFixture) {
  assert.equal(stdoutOf(run('init')), directory);
  writeFileSync(join(directory, 'plan.json'), fixture);
  writeFileSync(join(directory, 'spec-draft.md'), draft);
  assert.equal(stdoutOf(run('build')), join(directory, 'plan.json'));
}

function writeV2(directory, title = '保存任务备注') {
  const plan = JSON.parse(fixture);
  plan.version = 2;
  plan.pages[0].changes[0].title = title;
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
}

test('R7 公开 CLI 只列出声明的十一个命令', (t) => {
  const { run } = previewSession(t);
  for (const command of ['unknown', 'apply', 'archive']) {
    const result = run(command);
    rejectsWith(result, 'BLOCKED');
    assert.equal(result.stderr.trimEnd(),
      'BLOCKED\t可用命令：init、init-design、refresh-design、build、confirm、corpus、changes、compare、delta、rekey、restore');
  }
});

test('S1 缓存目录校验方案并拒绝仓库内目标', (t) => {
  const { home, directory, run } = previewSession(t);
  const gitStatus = () => execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' });
  const before = gitStatus();
  assert.equal(stdoutOf(run('init', { XDG_CACHE_HOME: '' })), join(home, '.cache', 'dverity', 'spec-preview', ...ref));
  assert.equal(stdoutOf(run('init')), directory);
  const source = join(directory, 'plan.json');
  writeFileSync(source, fixture);
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  assert.equal(stdoutOf(run('build')), source);
  assert.deepEqual(readFileSync(join(directory, 'plan-v1.json')), fixture);
  assert.deepEqual(readFileSync(join(directory, 'spec-draft-v1.md')), specFixture);

  const repoCache = join(repo, 'dd-656-test-cache');
  for (const command of ['init', 'build']) {
    const result = run(command, { XDG_CACHE_HOME: repoCache });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^InsideRepo\t/);
    assert.equal(result.stdout, '');
  }
  assert.equal(existsSync(repoCache), false);
  assert.equal(gitStatus(), before);
});

test('R1 build 在调用 smyw 校验前拒绝无效版本', (t) => {
  const { directory, home, run } = previewSession(t);
  stdoutOf(run('init'));
  const smyw = join(home, 'smyw');
  mkdirSync(join(smyw, 'scripts'), { recursive: true });
  const called = join(home, 'checker-called');
  writeFileSync(join(smyw, 'scripts', 'serve.mjs'), [
    "import { writeFileSync } from 'node:fs';",
    "writeFileSync(process.env.CHECK_PROBE, 'called');",
  ].join('\n'));
  const plan = JSON.parse(fixture);
  for (const version of ['/../escaped-outside', '1', 0, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    writeFileSync(join(directory, 'plan.json'), JSON.stringify({ ...plan, version }));
    const result = run('build', { SMYW_DIR: smyw, CHECK_PROBE: called });
    rejectsWith(result, 'BLOCKED');
    assert.match(result.stderr, /正整数版本/);
    assert.equal(existsSync(called), false);
    assert.equal(existsSync(join(directory, `plan-v${version}.json`)), false);
  }
});

test('R1 build 拒绝读取缓存目录外的 plan.json', (t) => {
  const { directory, home, run } = previewSession(t);
  stdoutOf(run('init'));
  const plan = join(home, 'external.json');
  writeFileSync(plan, fixture);
  symlinkSync(plan, join(directory, 'plan.json'));
  const result = run('build');
  rejectsWith(result, 'BLOCKED');
  assert.match(result.stderr, /指向缓存目录之外/);
  assert.equal(existsSync(join(directory, 'plan-v1.json')), false);
});

test('S2 修改与确认后返回新版本和锁，兼容实时与导出两种确认文件', (t) => {
  const session = previewSession(t);
  const { directory, run } = session;
  buildV1(session);
  writeV2(directory);
  rejectsWith(run('confirm', {}, feedback('confirm')), 'MissingEvidence');
  stdoutOf(run('build'));
  const frozen = readFileSync(join(directory, 'plan-v2.json'));
  const frozenSpec = readFileSync(join(directory, 'spec-draft-v2.md'));
  assert.equal(JSON.parse(frozen).pages[0].changes[0].title, '保存任务备注');
  const lock = `Preview: v2 sha256:${createHash('sha256').update(frozen).digest('hex')} spec-sha256:${createHash('sha256').update(frozenSpec).digest('hex')}`;
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(JSON.parse(frozen)));
  const files = readdirSync(directory).sort();
  assert.equal(stdoutOf(run('confirm', {}, feedback('confirm'))), lock);
  assert.equal(stdoutOf(run('confirm', {}, feedback('confirm-live'))), lock);
  assert.deepEqual(readdirSync(directory).sort(), files);

  const published = join(directory, '..', 'DD-655');
  mkdirSync(published);
  rejectsWith(run('rekey', {}, 'my-skills', 'DD-655'), 'BLOCKED');
  assert.deepEqual(readdirSync(published), []);
  assert.deepEqual(readdirSync(directory).sort(), files);
  rmSync(published, { recursive: true });
  assert.equal(stdoutOf(run('rekey', {}, 'my-skills', 'DD-655')), '');
  assert.equal(existsSync(directory), false);
  assert.deepEqual(readdirSync(published).sort(), files);
  assert.deepEqual(readFileSync(join(published, 'plan-v2.json')), frozen);
  rejectsWith(run('rekey', {}, 'my-skills', 'DD-655'), 'MissingEvidence');
});

test('S3 拒绝未处理的必须改与未绑定当前版本的确认', (t) => {
  const session = previewSession(t);
  const { directory, home, run } = session;
  buildV1(session);
  const files = readdirSync(directory).sort();
  rejectsWith(run('confirm', {}, feedback('must-fix')), 'NotConfirmed');
  assert.deepEqual(readdirSync(directory).sort(), files);
  assert.deepEqual(readFileSync(join(directory, 'plan.json')), fixture);

  writeV2(directory);
  stdoutOf(run('build'));
  rejectsWith(run('confirm', {}, feedback('must-fix')), 'NotConfirmed');
  const confirmation = readFileSync(feedback('confirm'), 'utf8');
  const mustFix = readFileSync(feedback('must-fix'), 'utf8');
  for (const content of [
    confirmation.replace(/^> 用户已确认方案.*\n/m, ''),
    confirmation.replace('(v2)', '(v1)'),
    mustFix.replace('(v1)', '(v2)'),
  ]) {
    const path = join(home, 'feedback.md');
    writeFileSync(path, content);
    rejectsWith(run('confirm', {}, path), 'NotConfirmed');
  }
});

function checkPreviewTickets({ home, env }, source, lock, claims, confirmed = specFixture) {
  const specPath = join(home, 'spec.md');
  const confirmedPath = join(home, 'confirmed.md');
  const ticketsPath = join(home, 'tickets.md');
  writeFileSync(confirmedPath, confirmed);
  writeFileSync(specPath, `${confirmed}- ${lock}\n`);
  writeFileSync(ticketsPath, claims.map((claim, index) =>
    `## DD-${index + 1}: 草稿\n- Owns: T${index + 1}\n- Blocked by: None\n- Preview: ${claim}\n`).join('\n'));
  const checker = join(repo, 'skills/to-tickets/scripts/check-tickets.js');
  return spawnSync(process.execPath, [checker, '--preview', source, '--confirmed', confirmedPath, specPath, ticketsPath], {
    cwd: repo, env, encoding: 'utf8', timeout: 15_000,
  });
}

function ticketErrors(result, status) {
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout.split('\n').filter(line => line.startsWith('error\t'));
}

test('R1 发布、changes 和拆票接受相同的加粗、缩进及列表锁行，忽略代码中的示例', t => {
  const session = previewSession(t);
  const sample = name => readFileSync(join(repo, 'skills/to-tickets/references/stop-turn', name), 'utf8');
  const ticket = sample('ticket.md');
  const claims = ticket.replace('### What to build', '- Preview: task-note submit-note persist-note\n\n### What to build');
  const example = `Preview: v1 sha256:${'a'.repeat(64)} spec-sha256:${'b'.repeat(64)}`;
  const confirmedText = sample('spec.md').replace('Repo: stop-turn-example',
    `Repo: stop-turn-example\n\n~~~\n${example}\n~~~\n\n    ${example}`);
  buildV1(session, confirmedText);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const hashes = [hash(fixture), hash(confirmedText)];
  const lock = `Preview: v1 sha256:${hashes[0]} spec-sha256:${hashes[1]}`;
  const confirmed = { planBytes: fixture, confirmedText };
  const errors = lines => lines.filter(([level]) => level === 'error');
  assert.deepEqual(checkSpec(confirmedText, true, undefined, true).map(([rule]) => rule), ['preview']);
  assert.deepEqual(errors(checkTickets(confirmedText, ticket, true)), []);
  for (const line of [lock.replace('Preview:', '* **Preview:**'), `  ${lock}`, `    ${lock}`, `* ${lock}`, '- `' + lock + '`']) {
    const body = confirmedText.replace('## Dependencies\n', `## Dependencies\n${line}\n`);
    assert.deepEqual(checkSpec(body, true, undefined, true), []);
    assert.equal(JSON.parse(stdoutOf(session.changes(body, '1', ...hashes))).length, 3);
    assert.deepEqual(errors(checkTickets(body, claims, true, confirmed)), []);
    assert.deepEqual(checkTickets(body, ticket, true).map(([, rule]) => rule), ['preview-required']);
  }
});

test('S4 拆票拒绝漏认领、重复认领与未知改动项', (t) => {
  const session = previewSession(t);
  const source = join(session.home, 'plan-v1.json');
  writeFileSync(source, fixture);
  const sha256 = createHash('sha256').update(fixture).digest('hex');
  const check = claims => {
    const transitions = claims.map((_, index) => `T${index + 1}`);
    const confirmed = `## Business Flow\n${transitions.join('\n')}\n## Dependencies\n`;
    const specSha256 = createHash('sha256').update(confirmed).digest('hex');
    return checkPreviewTickets(session, source, `Preview: v1 sha256:${sha256} spec-sha256:${specSha256}`, claims, confirmed);
  };
  assert.deepEqual(ticketErrors(check(['task-note', 'submit-note', 'persist-note']), 0), []);

  const cases = [
    [['task-note', 'submit-note', ''], /^error\tpreview-uncovered\t.*persist-note/],
    [['task-note', 'submit-note, task-note', 'persist-note'], /^error\tpreview-duplicate\t.*task-note.*DD-1.*DD-2/],
    [['task-note', 'submit-note', 'persist-note', 'extra-note'], /^error\tpreview-unknown\t.*extra-note.*DD-4/],
  ];
  for (const [claims, expected] of cases) {
    const errors = ticketErrors(check(claims), 1);
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], expected);
  }
});

const runnableChanges = /\bnode\s[^\n`]*\bchanges\b[^\n`]*/g;
const changesSection = guide => /^## changes\n[\s\S]*?(?=^## |(?![\s\S]))/m.exec(guide)?.[0] ?? '';

test('S7 指南只在 spec-preview 的 changes 小节保留可运行的 changes 命令', () => {
  const read = file => readFileSync(join(repo, 'skills', file), 'utf8');
  for (const file of ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'code-review/SKILL.md', 'code-review/references/preview-verdicts.md']) {
    assert.doesNotMatch(read(file), runnableChanges, file);
  }
  for (const file of ['to-spec/SKILL.md', 'to-tickets/SKILL.md', 'code-review/references/preview-verdicts.md']) {
    assert.match(read(file), /\]\((?:\.\.\/)+spec-preview\/SKILL\.md#changes\)/, file);
  }
  const guide = read('spec-preview/SKILL.md');
  const section = changesSection(guide);
  assert.deepEqual(guide.match(runnableChanges), section.match(runnableChanges));
  assert.equal(section.match(runnableChanges)?.length, 1);
});

test('S5 已确认预览变更后旧锁失效', (t) => {
  const session = previewSession(t);
  const { directory, run } = session;
  buildV1(session);
  writeV2(directory);
  stdoutOf(run('build'));
  const lock = stdoutOf(run('confirm', {}, feedback('confirm')));
  assert.match(lock, /^Preview: v2 sha256:[a-f0-9]{64} spec-sha256:[a-f0-9]{64}$/);
  const [, sha256, specSha256] = /sha256:([a-f0-9]{64}) spec-sha256:([a-f0-9]{64})/.exec(lock);
  const frozen = join(directory, 'plan-v2.json');
  const frozenBytes = readFileSync(frozen);
  const published = specFixture + lock;
  const publishedBody = join(session.home, 'published.md');
  writeFileSync(publishedBody, published);
  const [example] = changesSection(readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8')).match(runnableChanges);
  const documented = spawnSync('sh', ['-eu', '-c', example], {
    cwd: repo, encoding: 'utf8', timeout: 15_000,
    env: {
      PATH: process.env.PATH, HOME: session.home, XDG_CACHE_HOME: session.env.XDG_CACHE_HOME,
      preview: cli, repo: ref[0], issue: ref[1], version: '2', sha256, specSha256, published_body: publishedBody,
    },
  });
  assert.deepEqual(JSON.parse(stdoutOf(documented)), [
    { id: 'task-note', kind: 'page', change: 'added' },
    { id: 'submit-note', kind: 'step', change: 'added' },
    { id: 'persist-note', kind: 'backend', change: 'added' },
  ]);
  rejectsWith(session.changes(published, '2', sha256), 'BLOCKED');
  rejectsWith(session.changes('', '2', sha256, specSha256), 'BLOCKED');
  const wrongSha = (sha256[0] === '0' ? '1' : '0') + sha256.slice(1);
  rejectsWith(session.changes(published, '2', wrongSha, specSha256), 'PreviewLockMismatch');
  const wrongSpecSha = (specSha256[0] === '0' ? '1' : '0') + specSha256.slice(1);
  rejectsWith(session.changes(published, '2', sha256, wrongSpecSha), 'PreviewLockMismatch');

  const v3 = { ...JSON.parse(frozenBytes), version: 3 };
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(v3, null, 2) + '\n');
  assert.deepEqual(readFileSync(frozen), frozenBytes);
  rejectsWith(session.changes(published, '2', sha256, specSha256), 'PreviewLockMismatch');
  const check = checkPreviewTickets(session, join(directory, 'plan.json'), lock, ['extra-note']);
  const errors = ticketErrors(check, 1);
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /^error\tpreview-lock\t/);
});

test('S6 Spec 轴逐项判定并阻塞未接受的偏差', async (t) => {
  const { changeItems } = await import('../lib/change-items.cjs');
  const script = fileURLToPath(new URL('../../code-review/scripts/item-verdicts.js', import.meta.url));
  const planPath = fileURLToPath(new URL('fixtures/plan.json', import.meta.url));
  const directory = mkdtempSync(join(tmpdir(), 'item-verdicts-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const verdictsPath = join(directory, 'verdicts.json');
  const run = (verdicts, status) => {
    writeFileSync(verdictsPath, JSON.stringify(verdicts));
    const result = spawnSync(process.execPath, [script, planPath, verdictsPath], { encoding: 'utf8', timeout: 15_000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    return result;
  };
  const page = { id: 'task-note', verdict: 'match', evidence: { screenshot: '任务备注.png' } };
  const step = { id: 'submit-note', verdict: 'match', evidence: { code: ['src/note.mjs:42'] } };
  const backend = { id: 'persist-note', verdict: 'missing' };
  const extra = { id: 'extra:按钮', verdict: 'extra' };
  const pending = [page, step, backend, extra];
  assert.deepEqual(new Set(changeItems(JSON.parse(fixture)).map(({ id }) => id)),
    new Set(pending.filter(({ verdict }) => verdict !== 'extra').map(({ id }) => id)));

  const missing = { id: 'persist-note', severity: 'P1', verdict: 'missing', rule: 'unaccepted' };
  const added = { id: 'extra:按钮', severity: 'P1', verdict: 'extra', rule: 'unaccepted' };
  assert.deepEqual(JSON.parse(run(pending, 1).stdout), {
    verdict: 'BLOCK', findings: [missing, added], verdicts: pending,
  });

  const acceptedExtra = { ...extra, accepted: '保留新按钮。' };
  const partial = [page, step, backend, acceptedExtra];
  assert.deepEqual(JSON.parse(run(partial, 1).stdout), {
    verdict: 'BLOCK', findings: [missing], verdicts: partial,
  });

  const accepted = [
    { ...page, verdict: 'deviation', accepted: '接受页面偏差。' },
    step,
    { ...backend, accepted: '本次可以不持久化。' },
    acceptedExtra,
  ];
  assert.deepEqual(JSON.parse(run(accepted, 0).stdout), { verdict: 'PASS', findings: [], verdicts: accepted });

  const incomplete = run([page, backend, extra], 2);
  assert.match(incomplete.stderr, /^verdict-missing\t.*submit-note/);
  assert.equal(incomplete.stdout, '');
  const unknown = run([...pending, { id: 'unknown-note', verdict: 'match' }], 2);
  assert.match(unknown.stderr, /^verdict-unknown\t.*unknown-note/);
  assert.equal(unknown.stdout, '');
});

test('S7 对比页使用锁定版并要求逐项证据', (t) => {
  const { directory, run } = previewSession(t);
  stdoutOf(run('init'));
  const locked = join(directory, 'plan-v2.json');
  const frozen = JSON.stringify({ ...JSON.parse(fixture), version: 2, summary: '确认版' });
  const sha256 = createHash('sha256').update(frozen).digest('hex');
  writeFileSync(locked, frozen);
  const draft = JSON.stringify({ ...JSON.parse(fixture), version: 3, title: '未确认草稿' });
  for (const file of ['plan-v3.json', 'plan.json']) writeFileSync(join(directory, file), draft);
  const originals = readdirSync(directory).sort();
  const asBuilt = fileURLToPath(new URL('fixtures/compare-as-built.json', import.meta.url));
  const verdicts = JSON.parse(readFileSync(new URL('fixtures/compare-verdicts.json', import.meta.url)));
  const compare = (items = verdicts, overrides = {}, hash = sha256) =>
    run('compare', overrides, '2', hash, asBuilt, JSON.stringify(items));
  const output = join(directory, 'compare');
  const comparePlan = join(output, 'plan.json');

  assert.equal(stdoutOf(compare()), comparePlan);
  const text = readFileSync(comparePlan, 'utf8');
  for (const evidence of [
    '保存备注的真实交付', '对比结论', 'task-note', '偏差', '截图/保存并关闭.png', '已接受',
    '可以在保存后关闭弹层。', 'submit-note', '一致', 'src/note.mjs:42', 'src/note.test.mjs:26',
    'persist-note', '缺失', 'src/notes-api.mjs:12', 'extra:close-note', '计划外', 'src/note.mjs:48',
  ]) assert.ok(text.includes(evidence), `对比方案缺少 ${evidence}`);
  assert.doesNotMatch(text, /未确认草稿/);
  const built = JSON.parse(text);
  assert.equal(built.stage, 'done');
  assert.equal(built.version, 3);
  assert.equal(readFileSync(join(output, 'plan-v2.json'), 'utf8'), frozen);
  assert.equal(createHash('sha256').update(readFileSync(locked)).digest('hex'), sha256);
  assert.equal(readFileSync(join(directory, 'plan-v3.json'), 'utf8'), draft);
  assert.equal(readFileSync(join(directory, 'plan.json'), 'utf8'), draft);
  assert.deepEqual(readdirSync(directory).sort(), ['compare', ...originals]);
  assert.equal(stdoutOf(compare()), comparePlan);

  rmSync(output, { recursive: true });
  delete verdicts[0].evidence.screenshot;
  const missing = compare();
  rejectsWith(missing, 'MissingEvidence');
  assert.match(missing.stderr, /^task-note\.screenshot$/m);
  rejectsWith(compare(verdicts, {}, '0'.repeat(64)), 'PreviewLockMismatch');
  assert.deepEqual(readdirSync(directory).sort(), originals);

  const status = () => execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' });
  const before = status();
  const repoCache = join(repo, 'dd-661-test-cache');
  rejectsWith(compare(verdicts, { XDG_CACHE_HOME: repoCache }), 'InsideRepo');
  assert.equal(existsSync(repoCache), false);
  assert.equal(status(), before);
});

function compareAttachments(t, previousCompare = false) {
  const { directory, home, run, archive } = previewSession(t);
  assert.equal(stdoutOf(run('init')), directory);
  const asBuilt = fileURLToPath(new URL('fixtures/compare-as-built.json', import.meta.url));
  const verdicts = readFileSync(new URL('fixtures/compare-verdicts.json', import.meta.url), 'utf8');
  if (previousCompare) {
    writeFileSync(join(directory, 'plan-v1.json'), fixture);
    const hash = createHash('sha256').update(fixture).digest('hex');
    stdoutOf(run('compare', {}, '1', hash, asBuilt, verdicts));
  }
  const frozen = JSON.stringify({ ...JSON.parse(fixture), version: 2, summary: '确认版',
    questions: [{ id: 'q1', q: '是否保存？', options: ['保存', '取消'] }] });
  writeFileSync(join(directory, 'plan-v2.json'), frozen);
  writeFileSync(join(directory, 'plan.json'), frozen);
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  writeFileSync(join(directory, 'spec-draft-v2.md'), specFixture);
  const lock = stdoutOf(run('confirm', {}, feedback('confirm')));
  const sha256 = createHash('sha256').update(frozen).digest('hex');
  const specSha256 = createHash('sha256').update(specFixture).digest('hex');
  assert.equal(lock, `Preview: v2 sha256:${sha256} spec-sha256:${specSha256}`);
  const planPath = stdoutOf(run('compare', {}, '2', sha256, asBuilt, verdicts));
  const files = ['下载的实现版.json', '下载的确认版.json'].map(name => join(home, name));
  writeFileSync(files[0], readFileSync(join(directory, 'compare', 'plan.json')));
  writeFileSync(files[1], readFileSync(join(directory, 'compare', 'plan-v2.json')));
  return { directory, run, planPath, files, archive };
}

test('S8 附件读回后才删除本地预览', (t) => {
  const { directory, files, archive } = compareAttachments(t, true);
  const gitStatus = () => execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' });
  const before = gitStatus();
  const entries = () => readdirSync(directory, { recursive: true }).sort();
  const originals = entries();
  const built = readFileSync(files[0]);
  writeFileSync(files[0], Buffer.concat([built, Buffer.from('\n')]));
  for (const attachments of [files, files.slice(0, 1), [...files, files[0]]]) {
    rejectsWith(archive(attachments), 'BLOCKED');
    assert.deepEqual(entries(), originals);
  }
  writeFileSync(files[0], built);
  assert.equal(stdoutOf(archive(files)), directory);
  assert.equal(existsSync(directory), false);
  assert.equal(gitStatus(), before);
});

test('实现对比及附件恢复都展示确认版 Spec，当前草稿不能替换它', async t => {
  const { directory, run, planPath, files, archive } = compareAttachments(t);
  writeFileSync(join(directory, 'spec-draft.md'), '## Solution\n未确认草稿');
  const check = async path => {
    const live = await startLiveServer({ planPath: path });
    try {
      const res = await fetch(live.url);
      const boot = JSON.parse(/id="smyw-boot" type="application\/json">([\s\S]*?)<\/script>/.exec(await res.text())[1]);
      assert.equal(boot.spec.rawMarkdown, specFixture.toString());
      assert.deepEqual(boot.spec.confirmedQuestions, [{ id: 'q1', q: '是否保存？', options: ['保存', '取消'] }]);
      assert.equal(boot.plan.questions, undefined);
    } finally {
      await live.close();
    }
  };
  await check(planPath);
  writeFileSync(join(directory, 'compare', 'spec-draft.md'), '## Solution\n错放在对比目录的草稿');
  await check(planPath);
  stdoutOf(archive(files));
  await check(stdoutOf(run('restore', {}, JSON.stringify(files))));
});

test('S9 归档附件重建相同的对比方案', (t) => {
  const { directory, run, planPath, files, archive } = compareAttachments(t);
  const original = readFileSync(planPath);
  assert.equal(stdoutOf(archive(files)), directory);
  assert.equal(existsSync(directory), false);

  const built = readFileSync(files[0]);
  writeFileSync(files[0], JSON.stringify({ ...JSON.parse(built), version: 4 }));
  rejectsWith(run('restore', {}, JSON.stringify(files)), 'BLOCKED');
  assert.equal(existsSync(directory), false);
  writeFileSync(files[0], built);
  const restored = stdoutOf(run('restore', {}, JSON.stringify(files)));
  assert.equal(restored, join(directory, 'compare', 'plan.json'));
  assert.deepEqual(readFileSync(restored), original);
});

test('S10 真实 smyw v0.3.0 校验通过并保留各版本归档', (t) => {
  const realSmyw = join(homedir(), '.agents/skills/smyw');
  if (!existsSync(join(realSmyw, 'scripts/serve.mjs'))) {
    t.skip('本地未安装 smyw v0.3.0');
    return;
  }
  const session = previewSession(t);
  const { directory, run } = session;
  const overrides = { SMYW_DIR: realSmyw };
  assert.equal(stdoutOf(run('init', overrides)), directory);
  writeFileSync(join(directory, 'plan.json'), fixture);
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  assert.equal(stdoutOf(run('build', overrides)), join(directory, 'plan.json'));
  writeV2(directory, '保存任务备注');
  assert.equal(stdoutOf(run('build', overrides)), join(directory, 'plan.json'));
  const v3 = JSON.parse(readFileSync(join(directory, 'plan-v2.json'), 'utf8'));
  v3.version = 3;
  v3.pages[0].changes[0].title = '保存并返回';
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(v3, null, 2) + '\n');
  assert.equal(stdoutOf(run('build', overrides)), join(directory, 'plan.json'));

  const titles = ['保存备注', '保存任务备注', '保存并返回'];
  for (const [index, title] of titles.entries()) {
    const archived = JSON.parse(readFileSync(join(directory, `plan-v${index + 1}.json`), 'utf8'));
    assert.equal(archived.pages[0].changes[0].title, title);
  }
});

test('S11 预览文案不合规时报告位置', (t) => {
  const { directory, run } = previewSession(t);
  assert.equal(stdoutOf(run('init')), directory);
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  const source = join(directory, 'plan.json');
  const plan = JSON.parse(fixture);
  plan.pages[0].changes[0].title = '确认Spec 预览';
  plan.flows[0].steps[0].text = '打开 QuuxTerm 预览';
  plan.backend[0].items[0].name = '读取Spec';
  writeFileSync(source, JSON.stringify(plan));

  const result = run('build');
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  const stderr = result.stderr.trimEnd().split('\n');
  assert.match(stderr[0], /^CopyLint\t/);
  assert.match(stderr[1], /pages\[0\]\.changes\[0\]\.title.*中英文之间缺空格/);
  assert.match(stderr[2], /flows\[0\]\.steps\[0\]\.text.*QuuxTerm/);
  assert.match(stderr[3], /backend\[0\]\.items\[0\]\.name.*中英文之间缺空格/);
  assert.equal(existsSync(join(directory, 'plan-v1.json')), false);

  plan.pages[0].changes[0].title = '确认 Spec 预览';
  plan.flows[0].steps[0].text = '通过 to-spec 打开 Linear Issue，按 R11 校验 plan 预览';
  plan.backend[0].items[0].name = '构建失败时报告 MissingEvidence，成功时读取 previewDirectory 路径';
  writeFileSync(source, JSON.stringify(plan));
  assert.equal(stdoutOf(run('build')), source);
  assert.ok(readFileSync(join(directory, 'plan-v1.json'), 'utf8').includes('确认 Spec 预览'));
});

test('R9 在所有可见文案检查术语，允许词汇表正文使用过的多义词', (t) => {
  const { directory, run } = previewSession(t);
  stdoutOf(run('init'));
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  const source = join(directory, 'plan.json');
  const plan = JSON.parse(fixture);
  Object.assign(plan, {
    title: '确认Spec 预览',
    summary: '核对史诗',
    questions: [{ q: '史诗是什么？' }],
  });
  plan.pages[0].changes[0].note = '补充史诗';
  plan.flows[0].name = '新增 plugin 与 MVP';
  plan.flows[0].steps[0].text = '由 Coordinator 用预登记核对 Increment';
  writeFileSync(source, JSON.stringify(plan));
  const result = run('build');
  rejectsWith(result, 'CopyLint');
  assert.match(result.stderr, /^title .*缺空格/m);
  for (const path of ['summary', 'questions[0].q', 'pages[0].changes[0].note']) {
    assert.match(result.stderr.split('\n').find(line => line.startsWith(path + ' ')) ?? '', /史诗.*Epic/);
  }
  assert.match(result.stderr, /^flows\[0\]\.name .*plugin.*Skill/m);
  assert.match(result.stderr, /^flows\[0\]\.name .*MVP.*MMF/m);
  assert.match(result.stderr, /^flows\[0\]\.steps\[0\]\.text .*预登记.*Independent Oracle/m);
  assert.match(result.stderr, /^flows\[0\]\.steps\[0\]\.text .*Increment.*MMF/m);
  assert.doesNotMatch(result.stderr, /禁用术语 Coordinator/);
  assert.equal(existsSync(join(directory, 'plan-v1.json')), false);

  const valid = JSON.parse(fixture);
  valid.summary = '确认当前阶段';
  valid.questions = [{ id: 'q1', q: '是否确认 v6？' }];
  writeFileSync(source, JSON.stringify(valid));
  assert.equal(stdoutOf(run('build')), source);
});

test('R9 词汇只取目标项目，不读取 Skill 仓的被跟踪文本', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'copy-target-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', target]);
  const { directory, run } = previewSession(t, target);
  stdoutOf(run('init'));
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  const plan = JSON.parse(fixture);
  plan.flows[0].name = '打开 blast-radius 预览';
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(plan));
  const result = run('build');
  rejectsWith(result, 'CopyLint');
  assert.match(result.stderr, /^flows\[0\]\.name .*未识别术语 blast-radius/m);
});

test('R9 词汇查找忽略外部 Git 环境并处理大于 1 MiB 的匹配', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'copy-target-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', target]);
  writeFileSync(join(target, 'terms.txt'), 'RepoLexeme\n'.repeat(110_000));
  execFileSync('git', ['-C', target, 'add', 'terms.txt']);
  const { directory, run } = previewSession(t, target);
  stdoutOf(run('init'));
  writeFileSync(join(directory, 'spec-draft.md'), specFixture);
  const plan = JSON.parse(fixture);
  plan.flows[0].name = '打开 RepoLexeme 预览';
  writeFileSync(join(directory, 'plan.json'), JSON.stringify(plan));
  for (const env of [{}, { GIT_DIR: join(target, 'missing-git-dir') }]) {
    assert.equal(stdoutOf(run('build', env)), join(directory, 'plan.json'));
  }
});

test('S12 小需求生成带双侧证据的变更预览', (t) => {
  const { directory, run } = previewSession(t);
  const gitStatus = () => execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' });
  const before = gitStatus();
  const source = join(directory, 'plan.json');
  const archive = join(directory, 'plan-v1.json');
  assert.equal(stdoutOf(run('delta', {}, deltaFixture)), source);
  assert.ok(existsSync(join(directory, 'delta.html')));
  const plan = JSON.parse(readFileSync(archive, 'utf8'));
  assert.equal(plan.stage, 'done');
  assert.equal(plan.version, 1);

  const page = plan.pages.find(p => p.id === 'save-button');
  assert.equal(page.change, 'modified');
  assert.equal(page.changes[0].note, '截图/提交.png');
  assert.equal(page.changes[0].title, '截图/保存.png');
  const field = plan.backend[0].items.find(item => item.id === 'note-field');
  assert.equal(field.change, 'added');
  assert.equal(field.before.note, 'src/task.mjs:12');
  assert.equal(field.note, 'src/task.mjs:18');
  assert.equal(stdoutOf(run('delta', {}, deltaFixture)), source);

  const repoCache = join(repo, 'dd-659-test-cache');
  const inside = run('delta', { XDG_CACHE_HOME: repoCache }, deltaFixture);
  assert.ifError(inside.error);
  assert.equal(inside.status, 1);
  assert.match(inside.stderr, /^InsideRepo\t/);
  assert.equal(existsSync(repoCache), false);
  assert.equal(gitStatus(), before);

  writeFileSync(join(directory, 'plan-v2.json'), JSON.stringify({ version: 2, stage: 'done' }));
  const locked = run('delta', {}, deltaFixture);
  assert.ifError(locked.error);
  assert.equal(locked.status, 1);
  assert.match(locked.stderr, /^BLOCKED\t.*对比页/);
  assert.deepEqual(JSON.parse(readFileSync(archive, 'utf8')), plan);
});

test('S13 bug 变更预览要求改前和改后检查输出', (t) => {
  const { directory, run } = previewSession(t);
  const item = {
    id: 'refresh-list', kind: 'step', change: 'modified',
    before: { code: ['src/task.mjs:24'], check: 'FAIL: list is stale' },
    after: { code: ['src/task.mjs:27'] },
  };
  const missing = run('delta', {}, JSON.stringify([item]));
  assert.ifError(missing.error);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^MissingEvidence\t[^\n]*\nrefresh-list\.after\.check\s*$/);
  assert.equal(existsSync(directory), false);

  item.after.check = 'PASS: list refreshed';
  const planPath = stdoutOf(run('delta', {}, JSON.stringify([item])));
  const output = readFileSync(planPath, 'utf8');
  assert.match(output, /FAIL: list is stale/);
  assert.match(output, /PASS: list refreshed/);
});

function checkScaleTriage(id) {
  const { NODE_TEST_CONTEXT, FORCE_COLOR, COLORTERM, ...env } = process.env;
  const result = spawnSync(process.execPath, [
    '--test', '--test-reporter=tap', `--test-name-pattern=^${id}[ -]`,
    join(repo, 'skills/dimon-mode/tests/scale-triage.test.mjs'),
  ], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^# pass [1-9]\d*$/m, result.stdout);
}

test('S14 任务按固定顺序判定规模并读回标签', () => checkScaleTriage('S14'));
test('S15 小需求出现跨 Module 接口时停止并升级', () => checkScaleTriage('S15'));
