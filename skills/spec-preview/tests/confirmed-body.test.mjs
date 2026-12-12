import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../spec-preview.mjs', import.meta.url));
const require = createRequire(import.meta.url);
const samples = require('./fixtures/confirmed-bodies.json');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// 成对片段取自确认归档与 Linear GraphQL description。片段与测试方案按各自字节重新签摘要。
function preview(t, issue) {
  const cache = mkdtempSync(join(tmpdir(), 'confirmed-body-'));
  t.after(() => rmSync(cache, { recursive: true, force: true }));
  const dir = join(cache, 'dverity', 'spec-preview', 'my-skills', issue);
  mkdirSync(dir, { recursive: true });
  const sample = samples[issue];
  const confirmed = sample.confirmed.join('\n');
  const version = issue === 'DD-843' ? 2 : 1;
  const plan = JSON.stringify({ ...require('./fixtures/plan.json'), version });
  for (const suffix of ['', `-v${version}`]) {
    writeFileSync(join(dir, `plan${suffix}.json`), plan);
    writeFileSync(join(dir, `spec-draft${suffix}.md`), confirmed);
  }
  const lock = { version, sha256: sha(plan), specSha256: sha(confirmed) };
  const body = sample.published.join('\n').replace('{sha256}', lock.sha256).replace('{specSha256}', lock.specSha256);
  const args = [cli, 'changes', 'my-skills', issue, String(version), lock.sha256, lock.specSha256];
  const run = input => spawnSync(process.execPath, args, {
    encoding: 'utf8', input, env: { ...process.env, XDG_CACHE_HOME: cache }, timeout: 15_000,
  });
  return { run, body, confirmed, lock, dir };
}

function rejects(result, expected) {
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, expected);
}

function changeThen(body) {
  return body.replace(/^\| S1 \|.*$/m, row => {
    const cells = row.split('|');
    cells[5] = ' 详情清空 ';
    return cells.join('|');
  });
}

for (const [issue, line] of [['DD-839', 9], ['DD-842', 13], ['DD-843', 11]]) {
  test(`S1/S2/S5/S8 ${issue} 回读通过，改写 then 指向 S1，恢复后重新输出归档改动项`, t => {
    const { run, body } = preview(t, issue);
    rejects(run(changeThen(body)), new RegExp(`^SpecBodyDrift\\t.*第 ${line} 行.*Testing Decisions.*S1`));
    const restored = run(body);
    assert.equal(restored.status, 0, restored.stderr);
    assert.deepEqual(JSON.parse(restored.stdout), [
      { id: 'task-note', kind: 'page', change: 'added' },
      { id: 'submit-note', kind: 'step', change: 'added' },
      { id: 'persist-note', kind: 'backend', change: 'added' },
    ]);
  });
}

test('S3 正文双锁逐项比对，缺正文、缺摘要或重复锁不能输出改动项', t => {
  const { run, body, lock, dir } = preview(t, 'DD-843');
  rejects(run(''), /^BLOCKED\t.*标准输入/);
  rejects(run(body.replace(/Preview: .*/, '')), /^PreviewLockMismatch\t.*Preview/);
  rejects(run(body.replace(/ spec-sha256:.*/, '')), /^BLOCKED\t.*spec-sha256/);
  rejects(run(body.replace(/ sha256:[a-f0-9]+/, '')), /^BLOCKED\t.*sha256/);
  rejects(run(body.replace('Preview: v2', 'Preview: v1')), /^PreviewLockMismatch\t.*version/);
  rejects(run(body.replace('Preview: v2', 'Preview: v0')), /^PreviewLockMismatch\t.*version/);
  rejects(run(body.replace(lock.sha256, '0'.repeat(64))), /^PreviewLockMismatch\t.*sha256/);
  rejects(run(body.replace(lock.specSha256, '0'.repeat(64))), /^PreviewLockMismatch\t.*spec-sha256/);
  rejects(run(body.replace(lock.specSha256, lock.specSha256.slice(1))), /^PreviewLockMismatch\t.*spec-sha256/);
  rejects(run(body.replace(/Preview: .*/, '$&\n$&')), /^PreviewLockMismatch\t/);
  writeFileSync(join(dir, 'spec-draft-v2.md'), body);
  rejects(run(body), /^PreviewLockMismatch\t.*spec-sha256/);
});

test('S4 排版白名单外的改写逐项拒绝，报出正文行号和章节', t => {
  const a = preview(t, 'DD-839');
  const b = preview(t, 'DD-842');
  const c = preview(t, 'DD-843');
  const bold = '**选定形状：加深** `implement`**，取证与判定同在一个 Module。**';
  for (const [{ run, body }, before, after, line, section] of [
    [a, '* R1', '+ R1', 3, 'Business Flow'],
    [a, '/issue/DD-823/', '/issue/DD-824/', 9, 'Testing Decisions'],
    [b, bold, bold.replaceAll('**', ''), 3, 'Implementation Decisions'],
    [b, bold, bold.replace('加深**', '**').replace('**，', '**加深，'), 3, 'Implementation Decisions'],
    [b, 'Ensures:\n\n', 'Ensures:\n\n\n', 7, 'Implementation Decisions'],
    [b, 'DD-841>)', 'DD-842>)', 17, 'Dependencies'],
    [c, '| -- |', '| - |', 10, 'Testing Decisions'],
    [c, '(text) {}', '(text)  {}', 4, 'Implementation Decisions'],
    [c, '本 MMF', '本\\_ MMF', 13, 'Testing Decisions'],
    [c, 'verify-\\*', 'verify', 13, 'Testing Decisions'],
  ]) {
    rejects(run(body.replace(before, after)), new RegExp(`^SpecBodyDrift\\t.*第 ${line} 行.*${section}`));
  }
});

test('S9 Linear MCP 渲染出的引用标签拒绝为 WrongChannel', t => {
  const { run, body } = preview(t, 'DD-839');
  rejects(run(body.replace(/\[DD-823\]\([^)]+\)/, samples['DD-839'].rendered)), /^WrongChannel\t/);
});

for (const [kind, source, changed] of [
  ['围栏代码', '```\n* x\n```', '```\n- x\n```'],
  ['缩进代码', '    rm a\\*b', '    rm a*b'],
  ['缩进代码续行', '    echo x\n    rm a\\*b', '    echo x\n    rm a*b'],
]) {
  test(`R2 ${kind}中的排版改写仍是 SpecBodyDrift`, () => {
    const { verifyConfirmedBody } = require('../lib/confirmed-body.cjs');
    const confirmed = `text\n\n${source}\n`;
    const lock = { version: 1, sha256: 'a'.repeat(64), specSha256: sha(confirmed) };
    const published = confirmed + `Preview: v1 sha256:${lock.sha256} spec-sha256:${lock.specSha256}`;
    assert.equal(verifyConfirmedBody(published, confirmed, lock), undefined);
    assert.throws(() => verifyConfirmedBody(published.replace(source, changed), confirmed, lock), { code: 'SpecBodyDrift' });
  });
}

test('R2 列表续行仍按正文核对，缩进示例不能充当锁行', () => {
  const { canonicalSpecBody } = require('../lib/confirmed-body.cjs');
  const list = '- 条目\n\n    verify-* journey\n';
  assert.equal(canonicalSpecBody(list.replace('*', '\\*')), list);
  const code = `text\n\n    Preview: v1 sha256:${'a'.repeat(64)} spec-sha256:${'b'.repeat(64)}\n`;
  assert.equal(canonicalSpecBody(code), code);
});

test('R2 插入列表形式的锁行不能把原有缩进代码变成列表续行', () => {
  const { verifyConfirmedBody } = require('../lib/confirmed-body.cjs');
  const confirmed = 'text\n\n    rm a*b\n';
  const lock = { version: 1, sha256: 'a'.repeat(64), specSha256: sha(confirmed) };
  const body = confirmed.replace('text', `text\n* Preview: v1 sha256:${lock.sha256} spec-sha256:${lock.specSha256}`);
  assert.equal(verifyConfirmedBody(body, confirmed, lock), undefined);
  assert.throws(() => verifyConfirmedBody(body.replace('a*b', 'a\\*b'), confirmed, lock), { code: 'SpecBodyDrift' });
});

test('R2 行内代码里的星号、粗体示例与正文里的其他转义原样保留', () => {
  const { canonicalSpecBody } = require('../lib/confirmed-body.cjs');
  const example = '``' + samples['DD-842'].published[2] + '``';
  for (const literal of [example, '``verify-\\*``', '`verify-\\*`', 'verify-\\* 和 verify-\\*', '\\_ 和 \\[']) {
    assert.equal(canonicalSpecBody(literal + '\n'), literal + '\n');
  }
});

test('CommonJS 调用方获得同一判定和首处 BodyDrift，先核锁，再核原文字节', t => {
  const { canonicalSpecBody, verifyConfirmedBody } = require('../lib/confirmed-body.cjs');
  const { body, confirmed, lock } = preview(t, 'DD-843');
  assert.equal(canonicalSpecBody(body), canonicalSpecBody(confirmed));
  assert.equal(verifyConfirmedBody(body, confirmed, lock), undefined);
  const changed = changeThen(body).replace('verify-', 'xxx-');
  assert.throws(() => verifyConfirmedBody(changed, confirmed.trimEnd(), { ...lock, version: 1 }),
    { code: 'PreviewLockMismatch', message: /version/ });
  assert.throws(() => verifyConfirmedBody(changed, confirmed.trimEnd(), lock),
    { code: 'PreviewLockMismatch', message: /spec-sha256/ });
  assert.throws(() => verifyConfirmedBody(changed, confirmed, lock), {
    code: 'SpecBodyDrift',
    drift: { line: 11, section: 'Testing Decisions', scenario: 'S1',
      expected: confirmed.split('\n')[10], actual: changed.split('\n')[10] },
  });
});
