import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const previewGate = '../git-rebase-main/references/closeout.md#preview-gate';

test('R10 PR 在推送和合并前都必须走共享预览门', () => {
  const push = read('../../git-push-pr/SKILL.md');
  const merge = read('../../gh-merge-pr/SKILL.md');
  const gate = read('../references/closeout.md').split('## Preview Gate\n')[1].split('\n## 1.')[0];
  assert.match(gate, /has a `Preview:` lock line[\s\S]*?`compare [^\n]+/);
  assert.match(gate, /no `Preview:` lock line[\s\S]*?`delta [^\n]+[\s\S]*?explicit user confirmation of the current preview before merging or pushing/);
  assert.doesNotMatch(push, /If the linked Spec has a `Preview:` lock/i);
  const pushGate = push.indexOf(previewGate);
  const mergeGate = merge.indexOf(previewGate);
  assert.ok(pushGate > 0 && pushGate < push.indexOf('`git push -u'));
  assert.ok(mergeGate > merge.indexOf('## 5. Land the PR') && mergeGate < merge.indexOf('`gh pr merge <n>'));
});

test('MMF-2 合入收尾合同在关闭直接 Issue 前执行 refresh-design 并在 DesignBaselineError 时记 BLOCKED', () => {
  const closeout = read('../references/closeout.md');
  const gate = closeout.split('## Preview Gate\n')[1].split('\n## 1.')[0];
  assert.match(gate, /Post-merge As-Built UI Baseline refresh/);
  assert.match(gate, /refresh-design/);
  assert.match(gate, /DesignBaselineError.*BLOCKED/);
});

test('预览门禁止 autopilot 自动跳过人工确认，且同一已审 head 不重复确认', () => {
  const closeout = read('../references/closeout.md');
  const gate = closeout.split('## Preview Gate\n')[1].split('\n## 1.')[0];
  assert.doesNotMatch(gate, /auto-advance|Epic Final Review/i);
  assert.match(gate, /Single-layer confirmation without duplicates[\s\S]*?reuse that confirmation directly/);
});
