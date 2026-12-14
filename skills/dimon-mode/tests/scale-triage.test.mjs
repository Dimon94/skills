import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

function read(path) {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

function section(markdown, heading) {
  const lines = markdown.split('\n');
  const start = lines.indexOf(heading);
  return start < 0 ? '' : lines.slice(start + 1).join('\n').split(/^#{1,3} /m)[0];
}

const dimon = read('../SKILL.md');
const triage = section(dimon, '### Scope Triage');
const ruleLine = /^- ([①②③]) (.+?)\. Apply `(scope:[\w-]+)` and follow \[[^\]]+\]\(([^)]+)\)\./gm;
const conditions = [
  [/^Existing behavior deviates from a promised expectation \([^)]+\) and reproduction steps can be written$/, task => task.regression && task.reproducible],
  [/^New requirement has a single checkable outcome \(who · entrypoint · action · observable result\), adds no cross-module interface or shared state, and needs no business decision$/,
    task => task.newRequest && task.results === 1 && !task.crossModule && !task.sharedState && !task.businessDecision],
  [/^Everything else$/, () => true],
];

function classify(markdown, task) {
  for (const [, hit, condition, scope, route] of markdown.matchAll(ruleLine)) {
    const [, matches] = conditions.find(([pattern]) => pattern.test(condition)) ?? [];
    assert.ok(matches, `无法识别 ${hit} 的判定条件 ${condition}`);
    if (matches(task)) return { hit, scope, route };
  }
}

const scenarios = [
  ['S14-A 提交后列表不刷新，Spec 写了应刷新',
    { regression: true, reproducible: true },
    { hit: '①', scope: 'scope:bug', route: 'playbooks/bug-fix.md' }],
  ['S14-B 把按钮文案改成保存',
    { newRequest: true, results: 1 },
    { hit: '②', scope: 'scope:small', route: 'playbooks/small-change.md' }],
  ['S14-C 新增导出功能，含新接口和权限',
    { newRequest: true, results: 1, crossModule: true, businessDecision: true },
    { hit: '③', scope: 'scope:mmf', route: '../to-spec/SKILL.md' }],
];

for (const [name, task, expected] of scenarios) {
  test(name, () => assert.deepEqual(classify(triage, task), expected));
}

test('S14 判定顺序、标签读回和改线', () => {
  assert.deepEqual([...triage.matchAll(ruleLine)].map(([, hit]) => hit), ['①', '②', '③']);
  assert.match(dimon, /Triage incoming task scope[^\n]+\]\(#scope-triage\)/);
  assert.match(triage, /stop at the first match/);
  assert.match(triage, /Write the scope label to the Issue and Read-Back[^\n]+State the matched item/);
  assert.match(triage, /If uncertain[^\n]+recommendation[^\n]+ask the user/);
  assert.match(triage, /changes the label[^\n]+switch routes/);
  assert.match(triage, /multiple independently shippable parts[^\n]+to-epic/);
});

test('S15 实现越界时停止并升级到 MMF', () => {
  const upgrade = triage.split('\n').find(line => line.startsWith('During implementation,')) ?? '';
  assert.match(upgrade, /`scope:small` or `scope:bug`/);
  assert.match(upgrade, /second checkable outcome, a new cross-module interface, or a business decision/);
  assert.match(upgrade, /changing a promised expectation[^\n]+stop immediately[^\n]+`scope:mmf` and Read-Back/);
  assert.match(upgrade, /`\/to-spec <Issue>`[^\n]+skip the change preview on this branch/);
});

test('小需求剧本按 Issue 从实现走到合入前预览', () => {
  const playbook = '../playbooks/small-change.md';
  assert.ok(existsSync(new URL(playbook, import.meta.url)), '缺少 small-change 剧本');
  const markdown = read(playbook);
  assert.match(markdown, /The Issue is the ticket[^\n]+no Spec, no upfront preview/);
  assert.match(markdown, /^1\. .*bdd.*red-then-green at the public entrypoint/m);
  assert.match(markdown, /^2\. .*Self-check item by item.*#scope-triage/m);
  assert.match(markdown, /^3\. Before integrating.*spec-preview.*`delta`.*closeout\.md#preview-gate/m);
});

test('Herdr 的 small 入队复用 bugfix 并引用 dimon-mode', () => {
  const autopilot = read('../../herdr-autopilot/SKILL.md');
  const enqueue = section(autopilot, '### 2. Enqueue New Work or Bugs (only when the user provides a new task)');
  assert.match(enqueue, /^\| `small` \| `bugfix` \| .*\/dimon-mode .*scope:small.*playbooks\/small-change\.md/m);
  assert.match(enqueue, /\.\.\/dimon-mode\/SKILL\.md#scope-triage/);
  assert.doesNotMatch(autopilot, /[①②③]|scope:bug/);
});

test('登记规模分流的三个 Issue 标签', () => {
  const labels = section(read('../../../docs/agents/triage-labels.md'), '## 规模分流');
  assert.deepEqual([...labels.matchAll(/^\| `([^`]+)` \|/gm)].map(([, label]) => label),
    ['scope:bug', 'scope:small', 'scope:mmf']);
});
