import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../spec-preview.mjs', import.meta.url));
const realSmyw = fileURLToPath(new URL('../../smyw', import.meta.url));
const planFixture = readFileSync(new URL('fixtures/plan.json', import.meta.url));
const confirmFeedback = fileURLToPath(new URL('fixtures/feedback-confirm.md', import.meta.url));

function runCli(cwd, env, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', timeout: 15_000 });
}

function runChanges(cwd, env, repo, issue, lock, input) {
  const [, version, planSha, specSha] = /^Preview: v(\d+) sha256:([a-f0-9]{64}) spec-sha256:([a-f0-9]{64})$/.exec(lock);
  return spawnSync(process.execPath, [cli, 'changes', repo, issue, version, planSha, specSha],
    { cwd, env, input, encoding: 'utf8', timeout: 15_000 });
}

test('DD-849 旧版问题只有字符串时 build 拒绝双归档，修正后才发布', t => {
  const root = mkdtempSync(join(tmpdir(), 'review-content-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, XDG_CACHE_HOME: root, SMYW_DIR: realSmyw };
  const run = cmd => runCli(root, env, cmd, 'my-skills', 'DD-849');
  const dir = run('init').stdout.trim();
  const draft = '## Problem Statement\n检查未运行。';
  writeFileSync(join(dir, 'spec-draft.md'), draft);
  const plan = { title: '独立验证', version: 1, pages: [], questions: ['继续吗？'] };
  const build = () => {
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
    return run('build');
  };
  const bad = build();
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /questions\[0\]/);
  assert.equal(existsSync(join(dir, 'plan-v1.json')), false);
  assert.equal(existsSync(join(dir, 'spec-draft-v1.md')), false);
  plan.questions = [{ id: 'q1', q: '继续吗？', options: ['继续', '暂停'] }];
  const ok = build();
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(readFileSync(join(dir, 'plan-v1.json'), 'utf8'), JSON.stringify(plan));
  assert.equal(readFileSync(join(dir, 'spec-draft-v1.md'), 'utf8'), draft);
});

test('S3 DESIGN.md 初始化零悬空引用，悬空引用报 DesignBaselineError 阻断归档（含 Monorepo 指针）', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'design-baseline-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const appRepo = join(work, 'repo');
  mkdirSync(join(appRepo, 'apps/web/src'), { recursive: true });
  writeFileSync(join(appRepo, 'AGENTS.md'), '# Repo\n');
  writeFileSync(join(appRepo, 'apps/web/src/tokens.css'), ':root {}\n');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };

  // 1. Monorepo init-design 创建 apps/web/DESIGN.md 并在 AGENTS.md 写入单行指针
  const initDesignRes = runCli(appRepo, env, 'init-design', 'apps/web');
  assert.equal(initDesignRes.status, 0, initDesignRes.stderr);
  assert.equal(initDesignRes.stdout.trim(), realpathSync(join(appRepo, 'apps/web/DESIGN.md')));
  assert.match(readFileSync(join(appRepo, 'AGENTS.md'), 'utf8'), /^设计基线：repo:\/\/apps\/web\/DESIGN\.md$/m);

  // 2. 合法 DESIGN.md 下 build 通过并写出双归档
  const initRes = runCli(appRepo, env, 'init', 'demo-app', 'DD-1');
  assert.equal(initRes.status, 0, initRes.stderr);
  const dir = initRes.stdout.trim();
  writeFileSync(join(dir, 'plan.json'), planFixture);
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n');
  const okBuild = runCli(appRepo, env, 'build', 'demo-app', 'DD-1');
  assert.equal(okBuild.status, 0, okBuild.stderr);
  assert.equal(existsSync(join(dir, 'plan-v1.json')), true);
  assert.equal(existsSync(join(dir, 'spec-draft-v1.md')), true);

  // 3. 写入悬空引用后，build 以 DesignBaselineError 失败且不写 v2 归档
  writeFileSync(join(appRepo, 'apps/web/DESIGN.md'), '# DESIGN\n- repo://apps/web/src/non-existent.tsx\n');
  const v2 = { ...JSON.parse(planFixture), version: 2 };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(v2));
  const badBuild = runCli(appRepo, env, 'build', 'demo-app', 'DD-1');
  assert.equal(badBuild.status, 1);
  assert.match(badBuild.stderr, /^DesignBaselineError\t/);
  assert.equal(existsSync(join(dir, 'plan-v2.json')), false);
  assert.equal(existsSync(join(dir, 'spec-draft-v2.md')), false);
});

test('S5 双锁漂移检测：篡改 spec-draft.md 后旧锁立即报 PreviewLockMismatch，重构后恢复', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'dual-lock-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };
  const dir = runCli(work, env, 'init', 'demo-app', 'DD-2').stdout.trim();
  const v2 = { ...JSON.parse(planFixture), version: 2 };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(v2));
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n');
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-2').status, 0);

  const lock = runCli(work, env, 'confirm', 'demo-app', 'DD-2', confirmFeedback).stdout.trim();
  const published = readFileSync(join(dir, 'spec-draft-v2.md'), 'utf8') + lock;
  const changes = (key, body) => runChanges(work, env, 'demo-app', 'DD-2', key, body);
  assert.equal(changes(lock, published).status, 0);

  // 仅修改 spec-draft.md 原始字节 → 旧双锁立即失效
  writeFileSync(join(dir, 'spec-draft.md'), '## Business Flow\nT1\n- R1：新增规则\n');
  const drifted = changes(lock, published);
  assert.equal(drifted.status, 1);
  assert.match(drifted.stderr, /^PreviewLockMismatch\t/);

  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ ...v2, version: 3 }));
  const feedback = join(work, 'feedback-v3.md');
  writeFileSync(feedback, readFileSync(confirmFeedback, 'utf8').replace('(v2)', '(v3)'));
  assert.equal(runCli(work, env, 'build', 'demo-app', 'DD-2').status, 0);
  const newLock = runCli(work, env, 'confirm', 'demo-app', 'DD-2', feedback).stdout.trim();
  const republished = readFileSync(join(dir, 'spec-draft-v3.md'), 'utf8') + newLock;
  assert.equal(changes(newLock, republished).status, 0);
  const stale = changes(lock, republished);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /^PreviewLockMismatch\t.*version/);
});

test('S6 无 UI Spec（pages: []）端到端 build → confirm → changes，无需伪造占位页面', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'noui-spec-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };
  const dir = runCli(work, env, 'init', 'demo-cli', 'DD-3').stdout.trim();
  const plan = {
    id: 'demo-cli-dd3',
    title: '纯命令行与协议改造',
    summary: '无界面改动，仅变更命令行与后端契约。',
    stage: 'prototype',
    version: 2,
    pages: [],
    flows: [
      {
        id: 'flow-cli',
        name: '命令行契约链路',
        change: 'added',
        steps: [{ id: 's1', actor: 'system', text: '运行只读命令', change: 'added' }],
      },
    ],
    backend: [
      {
        id: 'mod-cli',
        name: '命令行契约脚本',
        kind: 'service',
        change: 'modified',
        items: [{ id: 'b1', kind: 'function', name: '提取语料', change: 'added' }],
      },
    ],
  };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  writeFileSync(join(dir, 'spec-draft.md'), '## Problem Statement\n无 UI\n## Business Flow\nN/A\n');

  const built = runCli(work, env, 'build', 'demo-cli', 'DD-3');
  assert.equal(built.status, 0, built.stderr);

  const lock = runCli(work, env, 'confirm', 'demo-cli', 'DD-3', confirmFeedback).stdout.trim();
  const published = readFileSync(join(dir, 'spec-draft-v2.md'), 'utf8') + lock;
  const chg = runChanges(work, env, 'demo-cli', 'DD-3', lock, published);
  assert.equal(chg.status, 0, chg.stderr);
  const items = JSON.parse(chg.stdout);
  assert.equal(items.some((item) => item.kind === 'page' || item.kind === 'node'), false);
  assert.deepEqual(items.map((item) => item.id), ['flow-cli', 'mod-cli']);
});

test('S7 confirm 拒绝 --auto 等绕过参数，必须提供真实人工确认文件才签发双锁', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'auto-confirm-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const cache = join(work, 'cache');
  const env = { ...process.env, HOME: work, XDG_CACHE_HOME: cache, SMYW_DIR: realSmyw };
  const dir = runCli(work, env, 'init', 'demo-auto', 'DD-4').stdout.trim();
  const plan = { ...JSON.parse(planFixture), version: 2 };
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  writeFileSync(join(dir, 'spec-draft.md'), '## Problem Statement\n必须人工确认\n## Business Flow\nN/A\n');

  assert.equal(runCli(work, env, 'build', 'demo-auto', 'DD-4').status, 0);

  // 旧错误重放：即使已 build 双归档，传入 --auto 也必须拒绝
  const bypassed = runCli(work, env, 'confirm', 'demo-auto', 'DD-4', '--auto');
  assert.equal(bypassed.status, 1);
  assert.match(bypassed.stderr, /^MissingEvidence\t/);

  // 真实人工确认文件才能签发双锁
  const lock = runCli(work, env, 'confirm', 'demo-auto', 'DD-4', confirmFeedback);
  assert.equal(lock.status, 0, lock.stderr);
  const published = readFileSync(join(dir, 'spec-draft-v2.md'), 'utf8') + lock.stdout;
  assert.equal(runChanges(work, env, 'demo-auto', 'DD-4', lock.stdout.trim(), published).status, 0);
});
