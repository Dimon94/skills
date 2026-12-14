import { checkDesignBaseline } from '../design-baseline.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../spec-preview.mjs', import.meta.url));
const realSmyw = fileURLToPath(new URL('../../smyw', import.meta.url));
const smywServe = fileURLToPath(new URL('../../smyw/scripts/serve.mjs', import.meta.url));
const checkSpecCli = fileURLToPath(new URL('../../to-spec/scripts/check-spec.js', import.meta.url));
const planFixture = JSON.parse(readFileSync(new URL('fixtures/plan.json', import.meta.url), 'utf8'));
const confirmFeedback = fileURLToPath(new URL('fixtures/feedback-confirm.md', import.meta.url));

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function runCli(cwd, env, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', timeout: 15_000 });
}

test('S1 confirm 签发双锁后 corpus 只读提取 v1..v2 语料、批注与 smyw-edit@1 且不改归档字节', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s1-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  const dir = runCli(work, env, 'init', 'demo-app', 'DD-101').stdout.trim();
  const v1Plan = { ...planFixture, version: 1 };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(v1Plan, null, 2));
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n- R1：旧规则\n');
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-101').status, 0);

  // 写入 v1 批注与 smyw-edit@1 编辑记录
  mkdirSync(join(dir, '.live-inbox'), { recursive: true });
  writeFileSync(
    join(dir, '.live-inbox', 'feedback-v1.md'),
    '# 方案评审反馈：测试 (v1)\n\n## 界面元素批注（1 条）\n1. [必须改 · 交互] 按钮文案不明确\n',
  );
  writeFileSync(
    join(dir, '.live-inbox', 'edits-v1-abc123.json'),
    JSON.stringify({
      format: 'smyw-edit@1',
      base: { version: 1, rev: 1 },
      ops: [{ op: 'text', from: '提交', to: '确认提交' }],
      planEdits: null,
    }),
  );
  writeFileSync(
    join(dir, '.smyw-edits.json'),
    JSON.stringify({
      format: 'smyw-edit@1',
      ops: [{ op: 'style', target: '#btn', layout: 'row' }],
      planEdits: { flows: [] },
    }),
  );

  // 递增到 v2 并重构确认
  const v2Plan = {
    ...planFixture,
    version: 2,
    pages: planFixture.pages.map(p => ({
      ...p,
      changes: [...(p.changes || []), { id: 'chg-extra', type: 'added', title: '补充提示条' }],
    })),
  };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(v2Plan, null, 2));
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n- R1：修正后的规则\n- R2：新增规则\n');
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-101').status, 0);

  const lockRes = runCli(work, env, 'confirm', 'demo-app', 'DD-101', confirmFeedback);
  assert.equal(lockRes.status, 0, lockRes.stderr);
  assert.match(lockRes.stdout.trim(), /^Preview: v2 sha256:[a-f0-9]{64} spec-sha256:[a-f0-9]{64}$/);

  const beforePlanHash = sha256(readFileSync(join(dir, 'plan-v2.json')));
  const beforeSpecHash = sha256(readFileSync(join(dir, 'spec-draft-v2.md')));

  const corpusRes = runCli(work, env, 'corpus', 'demo-app', 'DD-101');
  assert.equal(corpusRes.status, 0, corpusRes.stderr);
  const body = JSON.parse(corpusRes.stdout);

  assert.deepEqual(body.versions, [1, 2]);
  assert.equal(body.latestVersion, 2);
  assert.equal(body.hasActionableFeedback, true);
  assert.equal(body.planDiffs.length, 1);
  assert.ok(body.planDiffs[0].modifiedChanges.some(id => id.endsWith(':chg-extra')));
  assert.equal(body.specDiffs.length, 1);
  assert.equal(body.specDiffs[0].trust, 'untrusted');
  assert.ok(body.specDiffs[0].addedLines.includes('- R2：新增规则'));
  assert.ok(body.annotations.some(a => a.kind === 'feedback' && a.hasAnnotations && a.trust === 'untrusted'));
  assert.equal(body.edits.length, 2);
  assert.ok(body.edits.every(e => e.trust === 'untrusted'));

  // 只读不变量：双归档字节前后零变动
  assert.equal(sha256(readFileSync(join(dir, 'plan-v2.json'))), beforePlanHash);
  assert.equal(sha256(readFileSync(join(dir, 'spec-draft-v2.md'))), beforeSpecHash);
});

test('S2 语料提取缺失归档报 MissingEvidence 且不阻断已签发双锁的 Spec 发布校验', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s2-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  const dir = runCli(work, env, 'init', 'demo-app', 'DD-102').stdout.trim();
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ ...planFixture, version: 2 }));
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n');
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-102').status, 0);
  const lockLine = runCli(work, env, 'confirm', 'demo-app', 'DD-102', confirmFeedback).stdout.trim();

  // 人为删除 spec-draft-v2.md 模拟语料提取失败
  rmSync(join(dir, 'spec-draft-v2.md'));
  const corpusRes = runCli(work, env, 'corpus', 'demo-app', 'DD-102');
  assert.equal(corpusRes.status, 1);
  assert.match(corpusRes.stderr, /^MissingEvidence\t/);

  // 已签发双锁仍通过 check-spec --require-preview，不阻断 Spec 发布
  const minimalSpec = [
    '## Problem Statement\nP',
    '## Solution\nS',
    '## Business Flow\nN/A 无状态',
    '## User Stories\n1. As a user, I want X, so that Y',
    '## Implementation Decisions\nD',
    '## Testing Decisions\n| id | covers | given | when | then | source | seam |\n| --- | --- | --- | --- | --- | --- | --- |\n| S1 | N/A | g | w | t | s | seam |',
    `## Dependencies\n- ${lockLine}\n- Blocked by: 无\n- Blocks: 无`,
    '## Out of Scope\n无',
    '## Further Notes\n无',
  ].join('\n\n');
  const checkRes = spawnSync(process.execPath, [checkSpecCli, '--require-scenarios', '--require-preview'], {
    input: minimalSpec, encoding: 'utf8',
  });
  assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
  assert.equal(checkRes.stdout.trim(), 'ok');
});

test('S3 单版无批注与编辑时 hasActionableFeedback 为 false（T5 跳过沉淀）', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s3-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  const dir = runCli(work, env, 'init', 'demo-app', 'DD-103').stdout.trim();
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ ...planFixture, version: 1 }));
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nN/A\n');
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-103').status, 0);
  mkdirSync(join(dir, '.live-inbox'), { recursive: true });
  writeFileSync(join(dir, '.live-inbox', 'approved-v1.md'), '# 方案已确认 (v1)\n\n> 用户已确认方案。\n');

  const corpusRes = runCli(work, env, 'corpus', 'demo-app', 'DD-103');
  assert.equal(corpusRes.status, 0, corpusRes.stderr);
  const body = JSON.parse(corpusRes.stdout);
  assert.deepEqual(body.versions, [1]);
  assert.equal(body.hasActionableFeedback, false);
});

test('S4 retro 与 to-spec 合同明示唯一真相源白名单、禁止平行文档与确认门不覆写现状基线', () => {
  const retroSkill = readFileSync(new URL('../../retro/SKILL.md', import.meta.url), 'utf8');
  const toSpecSkill = readFileSync(new URL('../../to-spec/SKILL.md', import.meta.url), 'utf8');
  const correctSkill = readFileSync(new URL('../../correct/SKILL.md', import.meta.url), 'utf8');

  assert.match(retroSkill, /Single-source-of-truth routing allowlist/);
  assert.match(retroSkill, /BACKEND\.md.*DB\.md.*PRODUCT\.md/);
  assert.match(retroSkill, /Never write silently to disk/);
  assert.match(retroSkill, /never overwrite As-Built UI Baseline sections/);
  assert.match(toSpecSkill, /trigger `corpus` non-blockingly for retrospective learning/);
  assert.match(toSpecSkill, /never call `refresh-design`/);
  assert.match(correctSkill, /Replay Proof on Prior Previews/);
});

test('S5 机械门禁重放证明：旧版 v1 归档在 --check 下变红，确认版 v2 变绿', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s5-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  writeFileSync(join(work, 'page.html'), '<!doctype html><html><body><button id="open">Open</button></body></html>');

  // 旧版 v1：含弹层但缺失 Wireflow 触发器与 flows[]
  const v1 = {
    id: 'replay-demo',
    title: '重放验证',
    version: 1,
    pages: [{
      id: 'main',
      name: '主页面',
      html: 'page.html',
      changes: [{ id: 'chg-1', type: 'added', title: '入口按钮' }],
      panels: [{ id: 'pn-1', name: '确认弹窗', kind: 'modal', change: 'added' }],
    }],
  };
  const v1Path = join(work, 'plan-v1.json');
  writeFileSync(v1Path, JSON.stringify(v1));

  // 确认版 v2：补齐 fromSelector 与 flows[]
  const v2 = {
    ...v1,
    version: 2,
    pages: [{
      ...v1.pages[0],
      panels: [{ id: 'pn-1', name: '确认弹窗', kind: 'modal', change: 'added', from: 'chg-1', fromSelector: '#open' }],
    }],
    flows: [{
      id: 'f1',
      name: '打开弹窗流程',
      change: 'added',
      steps: [{ id: 's1', actor: 'user', text: '点击入口按钮', page: 'main', target: 'chg-1', change: 'added' }],
    }],
  };
  const v2Path = join(work, 'plan-v2.json');
  writeFileSync(v2Path, JSON.stringify(v2));

  const badRun = spawnSync(process.execPath, [smywServe, v1Path, '--check'], { encoding: 'utf8' });
  assert.notEqual(badRun.status, 0, '旧版 v1 重放必须变红');
  assert.match(badRun.stdout + badRun.stderr, /Wireflow/);

  const goodRun = spawnSync(process.execPath, [smywServe, v2Path, '--check'], { encoding: 'utf8' });
  assert.equal(goodRun.status, 0, goodRun.stdout + goodRun.stderr);
});

test('S6 合入后 refresh-design 刷新现状坐标（单应用与 Monorepo）并逐字节保留「视觉与交互约束」节', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s6-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const appRepo = join(work, 'repo');
  mkdirSync(join(appRepo, 'apps/web/src'), { recursive: true });
  writeFileSync(join(appRepo, 'AGENTS.md'), '# Repo\n');
  writeFileSync(join(appRepo, 'apps/web/src/tokens.css'), ':root {}\n');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  assert.equal(runCli(appRepo, env, 'init-design', 'apps/web').status, 0);
  const designPath = join(appRepo, 'apps/web/DESIGN.md');
  const customConstraint = '## 视觉与交互约束\n\n- 弹层确认按钮统一左取消、右主操作。\n- 禁止手写脱离 Token 的十六进制色值。';
  writeFileSync(
    designPath,
    readFileSync(designPath, 'utf8').replace(/## 视觉与交互约束[\s\S]*$/, `${customConstraint}\n`),
  );

  // 合入新增 UI 目录、Token 与页面路由
  mkdirSync(join(appRepo, 'apps/web/components'), { recursive: true });
  mkdirSync(join(appRepo, 'apps/web/pages'), { recursive: true });
  writeFileSync(join(appRepo, 'apps/web/theme.tokens.json'), '{}\n');
  writeFileSync(join(appRepo, 'apps/web/pages/home.tsx'), 'export default function Home() {}\n');

  const refreshRes = runCli(appRepo, env, 'refresh-design');
  assert.equal(refreshRes.status, 0, refreshRes.stderr);
  const parsed = JSON.parse(refreshRes.stdout);
  assert.equal(parsed.preservedConstraintSections, 1);

  const refreshed = readFileSync(designPath, 'utf8');
  assert.match(refreshed, /repo:\/\/apps\/web\/components/);
  assert.match(refreshed, /repo:\/\/apps\/web\/theme\.tokens\.json/);
  assert.match(refreshed, /repo:\/\/apps\/web\/pages\/home\.tsx/);
  assert.ok(refreshed.includes(customConstraint), '必须逐字节保留「视觉与交互约束」节');
});

test('S7 refresh-design 遇到约束节悬空引用或越界指针报 DesignBaselineError 且不破坏原文件', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s7-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const appRepo = join(work, 'repo');
  mkdirSync(join(appRepo, 'src'), { recursive: true });
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  assert.equal(runCli(appRepo, env, 'init-design').status, 0);
  const designPath = join(appRepo, 'DESIGN.md');
  const brokenOriginal = [
    '# As-Built UI Baseline（DESIGN.md）',
    '',
    '## UI 技术栈与源码坐标',
    '',
    '- repo://src',
    '',
    '## 视觉与交互约束',
    '',
    '- 参考已删除组件 repo://src/deleted-component.tsx',
    '',
  ].join('\n');
  writeFileSync(designPath, brokenOriginal);

  const badRefresh = runCli(appRepo, env, 'refresh-design');
  assert.equal(badRefresh.status, 1);
  assert.match(badRefresh.stderr, /^DesignBaselineError\t/);
  assert.equal(readFileSync(designPath, 'utf8'), brokenOriginal, '失败时不得破坏原 DESIGN.md');
});

test('S8 Design Intent 非托管节反引号斜杠字面量不误报，托管节反引号悬空路径与全文 repo:// 悬空仍阻断', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'confirm-retro-s8-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const appRepo = join(work, 'repo');
  mkdirSync(join(appRepo, 'src'), { recursive: true });
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  assert.equal(runCli(appRepo, env, 'init-design').status, 0);
  const designPath = join(appRepo, 'DESIGN.md');
  const intentSection = [
    '## Design Intent',
    '',
    '- 描边色 `bg-black/10`、字阶行高 `16/24`、字体栈 `Inter/SF Pro`、透明度 `oklch(0 0 0 / 0.1)`。',
    '- 真实源码参考 repo://src。',
  ].join('\n');
  writeFileSync(
    designPath,
    `${readFileSync(designPath, 'utf8').trimEnd()}\n\n${intentSection}\n`,
  );

  const okRefresh = runCli(appRepo, env, 'refresh-design');
  assert.equal(okRefresh.status, 0, okRefresh.stderr);
  assert.ok(readFileSync(designPath, 'utf8').includes(intentSection));

  const danglingManaged = [
    '# As-Built UI Baseline（DESIGN.md）',
    '',
    '## UI 技术栈与源码坐标',
    '',
    '- `src/non-existent.tsx`',
    '',
    intentSection,
    '',
  ].join('\n');
  writeFileSync(designPath, danglingManaged);
  assert.throws(
    () => checkDesignBaseline(appRepo),
    (err) => err?.code === 'DesignBaselineError' && /src\/non-existent\.tsx/.test(err.message),
  );

  const danglingLink = [
    '# As-Built UI Baseline（DESIGN.md）',
    '',
    '## UI 技术栈与源码坐标',
    '',
    '- repo://src',
    '',
    '## Design Intent',
    '',
    '- 参见 [缺失规范](docs/missing.md)',
    '',
  ].join('\n');
  writeFileSync(designPath, danglingLink);
  const badLink = runCli(appRepo, env, 'refresh-design');
  assert.equal(badLink.status, 1);
  assert.match(badLink.stderr, /^DesignBaselineError\t/);
});
