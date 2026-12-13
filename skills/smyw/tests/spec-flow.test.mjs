import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectSpecDraft } from '../scripts/lib.mjs';
import { coverageOf, layoutVerticalFlow, renderVerticalFlow, resolveTarget } from '../assets/spec-flow.mjs';

class FakeNode {
  constructor(tag, text) {
    this.tag = tag;
    this.text = text;
    this.attrs = new Map();
    this.children = [];
    this.listeners = {};
  }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  appendChild(node) { this.children.push(node); return node; }
  append(...nodes) { for (const node of nodes.flat()) this.appendChild(node); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  click() { this.listeners.click?.({ stopPropagation() {} }); }
  get textContent() { return this.text ?? this.children.map((child) => child.textContent).join(''); }
  all(pred) { return [...(pred(this) ? [this] : []), ...this.children.flatMap((child) => child.all(pred))]; }
  q(sel) {
    const [, attr, value] = /^\[([\w-]+)(?:=(.*))?\]$/.exec(sel) || [];
    return this.all((node) => node.attrs?.has(attr) && (value === undefined || node.attrs.get(attr) === value));
  }
  cls(name) { return this.all((node) => (node.attrs?.get('class') || '').split(' ').includes(name)); }
}
const doc = { createElement: (tag) => new FakeNode(tag), createTextNode: (text) => new FakeNode('#text', text) };

const m5 = readFileSync(new URL('fixtures/dd-841-m5-v2/spec-draft.md', import.meta.url), 'utf8');
const { specDisplay: prototypeDisplay } = JSON.parse(readFileSync(new URL('fixtures/dd-841-m5-v2/prototype-display.json', import.meta.url), 'utf8'));

function project(t, draft, plan) {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-spec-flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'spec-draft.md'), draft);
  if (plan) writeFileSync(join(dir, 'plan.json'), JSON.stringify({ id: 'p', version: 2, pages: [], ...plan }));
  return projectSpecDraft(dir);
}

function draw(flow, options = {}) {
  const picks = [];
  const rejects = [];
  const view = renderVerticalFlow(flow, { doc, onSelect: (p) => picks.push(p), onReject: (p) => rejects.push(p), ...options });
  const targets = (kind) => view.q(`[data-spec-target=${kind}]`);
  const one = (kind, key) => targets(kind).filter((n) => n.getAttribute('data-spec-key') === key);
  return { view, picks, rejects, targets, one, keys: (kind) => targets(kind).map((n) => n.getAttribute('data-spec-key')) };
}

const withFlow = (body) => m5.replace(/```mermaid[\s\S]*?```/, '```mermaid\nstateDiagram-v2\n' + body + '\n```');

test('S1 M5 v2 原稿画出八条转移目标、五个状态 ID，判完整', (t) => {
  const { businessFlow } = project(t, m5);
  const { view, keys, targets } = draw(businessFlow);
  assert.deepEqual(keys('transition').sort(), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']);
  assert.deepEqual([...new Set(keys('state'))].sort(), ['failed', 'invalid', 'passed', 'planned', 'running']);
  for (const node of targets('transition')) {
    const edge = businessFlow.transitions.find((e) => e.key === node.getAttribute('data-spec-key'));
    assert.equal(node.getAttribute('data-spec-line'), String(edge.line));
  }
  assert.equal(view.getAttribute('data-flow-status'), 'complete');
  assert.deepEqual(view.flowCoverage, { missing: [], issues: [] });
  assert.equal(view.cls('vf-alert').length, 0);
});

test('S2 入口两支：T2 就地到本批无效；运行中三出口按 R2 标 0/1/2；T6–T8 各自一行，T7 无条件，原文条件可见', (t) => {
  const { businessFlow } = project(t, m5);
  const layout = layoutVerticalFlow(businessFlow);
  const entry = layout.sections.find((s) => s.state === null);
  assert.deepEqual(entry.branches.map((b) => [b.to, b.mode]), [['planned', 'expand'], ['invalid', 'terminal']]);
  const running = layout.sections.find((s) => s.state === 'running');
  assert.deepEqual(running.branches.map((b) => [b.to, b.transitions.map((e) => e.key)]),
    [['passed', ['T4']], ['failed', ['T5']], ['invalid', ['T6', 'T7', 'T8']]]);
  assert.deepEqual(layout.unreachable, []);

  const { view, one } = draw(businessFlow);
  const codes = Object.fromEntries(['passed', 'failed', 'invalid'].map((id) => [id, one('state', id).map((n) => n.cls('vf-code')[0]?.textContent)]));
  assert.deepEqual(codes, { passed: ['退出 0'], failed: ['退出 1'], invalid: ['退出 2', '退出 2'] });
  assert.match(one('state', 'passed')[0].getAttribute('class'), /out-ok/);
  assert.match(one('state', 'failed')[0].getAttribute('class'), /out-bad/);
  assert.match(one('state', 'invalid')[0].getAttribute('class'), /out-warn/);
  assert.match(one('state', 'running')[0].getAttribute('class'), /hub/);
  assert.equal(one('transition', 'T7')[0].cls('vf-cond').length, 0);
  assert.equal(one('transition', 'T6')[0].cls('vf-cond')[0].textContent, '漏项、重复、零执行、跳过、待办、超时、启动失败或计数行缺失');
  assert.equal(view.cls('vf-fork').filter((f) => f.getAttribute('style') === '--n:3').length, 1);
});

test('S4 自环、回边、并行与结束各自独立可选', (t) => {
  const { businessFlow } = project(t, withFlow([
    '  [*] --> draft: T1 新建',
    '  draft --> draft: T2 保存草稿 [有改动]',
    '  draft --> review: T3 提交',
    '  review --> draft: T4 打回',
    '  review --> done: T5 通过',
    '  review --> done: T6 豁免 [管理员]',
    '  done --> [*]: T7 归档',
  ].join('\n')));
  const { view, one, picks, keys } = draw(businessFlow);
  assert.deepEqual(keys('transition').sort(), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']);
  assert.match(one('transition', 'T2')[0].textContent, /^↻T2/);
  assert.match(one('transition', 'T4')[0].textContent, /^↩T4回到 draft打回/);
  assert.equal(one('end', '[*]').length, 1);
  for (const node of [...one('transition', 'T5'), ...one('transition', 'T6'), ...one('end', '[*]')]) node.click();
  assert.deepEqual(picks.map((p) => [p.kind, p.key]), [['transition', 'T5'], ['transition', 'T6'], ['end', '[*]']]);
  assert.equal(one('end', '[*]')[0].getAttribute('aria-pressed'), 'true');
  assert.equal(one('transition', 'T5')[0].getAttribute('aria-pressed'), 'false');
  assert.equal(view.getAttribute('data-flow-status'), 'complete');
});

test('S5 T7 写成 -> 时显示未解析原文与行号，表头计数报缺', (t) => {
  const { businessFlow } = project(t, m5.replace('running --> invalid: T7', 'running -> invalid: T7'));
  const { view, keys } = draw(businessFlow);
  assert.equal(keys('transition').length, 7);
  assert.equal(view.getAttribute('data-flow-status'), 'incomplete');
  const alert = view.cls('vf-alert')[0].textContent;
  assert.match(alert, /投影不完整/);
  assert.match(alert, /无法解析 · 第 30 行running -> invalid: T7 开发者取消本批/);
  assert.equal(view.cls('vf-count')[0].textContent, '7/8 条转移已画出');
});

test('S6 注入的布局漏掉 T7 时，按实际画出的键报缺并给出原文', (t) => {
  const { businessFlow } = project(t, m5);
  const layout = layoutVerticalFlow(businessFlow);
  const running = layout.sections.find((s) => s.state === 'running');
  const invalid = running.branches.find((b) => b.to === 'invalid');
  invalid.transitions = invalid.transitions.filter((e) => e.key !== 'T7');
  const { view, keys } = draw(businessFlow, { layout });
  assert.equal(keys('transition').length, 7);
  assert.deepEqual(view.flowCoverage.missing.map((e) => e.key), ['T7']);
  assert.equal(view.getAttribute('data-flow-status'), 'incomplete');
  assert.match(view.cls('vf-alert')[0].textContent, /T7 未画出 · 第 30 行running --> invalid: T7 开发者取消本批/);
  assert.deepEqual(coverageOf(businessFlow, ['T1']).missing.length, 7);
});

test('S7 重复编号按行号定键，入口不可达状态单独列出', (t) => {
  const { businessFlow } = project(t, withFlow([
    '  [*] --> a: T1 开始',
    '  a --> b: T2 前进',
    '  a --> c: T2 另一支',
    '  x --> y: T3 孤岛',
  ].join('\n')));
  const { view, keys } = draw(businessFlow);
  const lines = businessFlow.transitions.filter((e) => e.id === 'T2').map((e) => 'L' + e.line);
  assert.deepEqual(keys('transition').sort(), ['T1', 'T3', ...lines].sort());
  assert.deepEqual(layoutVerticalFlow(businessFlow).unreachable, ['x', 'y']);
  assert.match(view.cls('vf-unreach')[0].textContent, /入口不可达的状态/);
  assert.equal(view.getAttribute('data-flow-status'), 'incomplete');
  assert.match(view.cls('vf-alert')[0].textContent, /编号重复/);
});

test('S8 缺图或全部无法解析时只给原文，不出转移目标，也不串到别的草稿', (t) => {
  const none = project(t, m5.replace(/## Business Flow[\s\S]*?(?=\n- R1)/, '## Business Flow\n\n暂无\n'));
  const broken = project(t, withFlow('  a -> b: T1 坏\n  b -> c: T2 也坏'));
  for (const [flow, lines] of [[none.businessFlow, []], [broken.businessFlow, ['第 19 行', '第 20 行']]]) {
    assert.equal(flow.status, 'raw-only');
    const { view, targets } = draw(flow, { source: 'SRC' });
    assert.equal(targets('transition').length, 0);
    assert.equal(targets('flow').length, 1);
    assert.equal(view.getAttribute('data-flow-status'), 'raw-only');
    const alert = view.cls('vf-alert')[0].textContent;
    assert.match(alert, /未能画出业务流程图/);
    for (const line of lines) assert.match(alert, new RegExp(line));
    assert.doesNotMatch(alert, /冻结作业清单/);
  }
});

test('S9 旧字段与接口保持：businessFlowMermaid、transitions 字符串和 rules 不变', (t) => {
  const spec = project(t, m5);
  assert.match(spec.businessFlowMermaid, /^stateDiagram-v2/);
  assert.equal(spec.transitions.length, 8);
  assert.ok(spec.transitions.every((s) => typeof s === 'string'));
  assert.equal(spec.rules.length, 6);
  const loop = project(t, withFlow('  active --> active: T1 保存\n  active --> active: T2 同步 [更新成功]'));
  const { keys, view } = draw(loop.businessFlow);
  assert.deepEqual(keys('transition'), ['T1', 'T2']);
  assert.deepEqual(view.cls('vf-mark').map((n) => n.textContent), ['↻', '↻']);
});

test('S11 删掉 R2 或改状态名后，结果框不再上色、不标退出码', (t) => {
  for (const draft of [m5.replace(/- R2：.*\n/, ''), m5.replace('state "本批通过" as passed', 'state "批次通过" as passed')]) {
    const { businessFlow } = project(t, draft);
    const { one } = draw(businessFlow);
    const box = one('state', 'passed')[0];
    assert.doesNotMatch(box.getAttribute('class'), /out-/);
    assert.equal(box.cls('vf-code').length, 0);
  }
});

test('S12 原始与 specDisplay 两份 plan：图上短句可换，原文事件与条件都保留', (t) => {
  const raw = project(t, m5).businessFlow;
  const shaped = project(t, m5, { specDisplay: prototypeDisplay }).businessFlow;
  const t5 = (flow) => flow.transitions.find((e) => e.key === 'T5');
  for (const flow of [raw, shaped]) {
    assert.equal(t5(flow).event, '至少一项检查断言失败');
    assert.equal(t5(flow).condition, '其余作业跑完、无无效项');
  }
  const label = (flow) => draw(flow).one('transition', 'T5')[0];
  assert.equal(label(raw).cls('vf-ev')[0].textContent, '至少一项检查断言失败');
  assert.equal(label(raw).cls('vf-cond')[0].textContent, '其余作业跑完、无无效项');
  assert.equal(label(shaped).cls('vf-ev')[0].textContent, '有断言失败，作业均有效');
  assert.equal(label(shaped).getAttribute('title'), 'running --> failed: T5 至少一项检查断言失败 [其余作业跑完、无无效项]');
  assert.equal(label(raw).getAttribute('title'), label(shaped).getAttribute('title'));
});

test('S13 T7 的键与行对上才放行；错挂到 T8 的行被拒绝', (t) => {
  const { businessFlow } = project(t, m5);
  assert.equal(resolveTarget(businessFlow, { kind: 'transition', key: 'T7', line: 30 }), true);
  assert.equal(resolveTarget(businessFlow, { kind: 'transition', key: 'T8', line: 30 }), false);
  assert.equal(resolveTarget(businessFlow, { kind: 'transition', key: 'T7', line: 31 }), false);
  const { one, picks, rejects } = draw(businessFlow);
  one('transition', 'T7')[0].click();
  const tampered = one('transition', 'T7')[0];
  tampered.setAttribute('data-spec-key', 'T8');
  tampered.click();
  assert.deepEqual(picks, [{ kind: 'transition', key: 'T7', line: 30 }]);
  assert.deepEqual(rejects, [{ kind: 'transition', key: 'T8', line: 30 }]);
});

test('S10 反例：八条都在的时间轴卡片版式被结构断言拒绝', (t) => {
  const { businessFlow } = project(t, m5);
  const timeline = { sections: [{ state: null, branches: businessFlow.transitions.map((e) => ({ to: e.to, mode: 'terminal', transitions: [e] })) }], unreachable: [] };
  const { view } = draw(businessFlow, { layout: timeline });
  assert.equal(view.flowCoverage.missing.length, 0);
  assert.notEqual(shapeOf(view), shapeOf(draw(businessFlow).view));
  assert.equal(shapeOf(draw(businessFlow).view), '2>hub>3');
});

function shapeOf(view) {
  const forks = view.cls('vf-fork').map((f) => Number(/--n:(\d+)/.exec(f.getAttribute('style'))[1]));
  const hubs = view.cls('vf-join').length;
  return forks.filter((n) => n > 1).join('>hub>') + (hubs === 1 ? '' : `#${hubs}`);
}

test('DD-853 只有自环的终态就地画出自环，不漏转移', (t) => {
  const { businessFlow } = project(t, withFlow('  [*] --> a: T1 开始\n  a --> a: T2 等待 [未就绪]'));
  const { view, keys } = draw(businessFlow);
  assert.deepEqual(keys('transition').sort(), ['T1', 'T2']);
  assert.equal(view.cls('vf-loops').length, 1);
  assert.equal(view.getAttribute('data-flow-status'), 'complete');
});

test('DD-853 不可达链只从根展开一次，转移不重复', (t) => {
  const { businessFlow } = project(t, withFlow('  [*] --> x: T1 入口\n  a --> b: T2 开始\n  b --> c: T3 结束'));
  assert.deepEqual(draw(businessFlow).keys('transition'), ['T1', 'T2', 'T3']);
  const ring = project(t, withFlow('  [*] --> x: T1 入口\n  a --> b: T2 去\n  b --> a: T3 回')).businessFlow;
  assert.deepEqual(draw(ring).keys('transition').sort(), ['T1', 'T2', 'T3']);
});

test('DD-853 入口与整图目标只认真实行号', (t) => {
  const { businessFlow } = project(t, m5);
  assert.equal(resolveTarget(businessFlow, { kind: 'entry', key: '[*]', line: 19 }), false);
  assert.equal(resolveTarget(businessFlow, { kind: 'entry', key: '[*]', line: 24 }), true);
  const text = project(t, m5.replace(/## Business Flow[\s\S]*?(?=\n- R1)/, '## Business Flow\n仅人工复核，不自动放行。\n')).businessFlow;
  assert.ok(text.sectionLine > 0);
  assert.match(text.source, /仅人工复核，不自动放行。/);
  assert.equal(resolveTarget(text, { kind: 'flow', key: 'flow', line: 0 }), false);
  assert.equal(resolveTarget(text, { kind: 'flow', key: 'flow', line: text.sectionLine }), true);
  const { picks, targets } = draw(text, { source: text.source });
  targets('flow')[0].click();
  assert.equal(picks[0].line, text.sectionLine);
});

test('DD-853 没有起始转移时入口不可选，也不错绑到首条转移行', () => {
  const flow = { status: 'projected', states: [{ id: 'a', label: 'a', line: 4 }], transitions: [{ from: 'a', to: 'a', key: 'T1', id: 'T1', event: '自检', line: 4, kind: 'self', raw: 'a --> a: T1 自检' }], outcomes: [], issues: [], sectionLine: 1 };
  assert.equal(resolveTarget(flow, { kind: 'entry', key: '[*]', line: 4 }), false);
  assert.equal(resolveTarget(flow, { kind: 'entry', key: '[*]', line: 1 }), false);
  const { view, targets } = draw(flow);
  assert.equal(targets('entry').length, 0);
  assert.equal(view.cls('vf-entry').length, 1);
  assert.deepEqual(targets('transition').map((n) => n.getAttribute('data-spec-key')), ['T1']);
});

test('DD-853 直接渲染 raw-only 投影也保留本节原文', (t) => {
  const text = project(t, m5.replace(/## Business Flow[\s\S]*?(?=\n- R1)/, '## Business Flow\n仅人工复核，不自动放行。\n')).businessFlow;
  const view = renderVerticalFlow(text, { doc });
  assert.equal(view.cls('vf-source')[0]?.textContent, text.source);
  assert.match(text.source, /仅人工复核，不自动放行。/);
});


test('statechart 违约叠层与反例轨迹渲染完整，判定表行号校验拒绝错位行', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-vf-sc-'));
  try {
    writeFileSync(join(dir, 'spec-draft.md'), [
      '## Business Flow',
      '```mermaid',
      'stateDiagram-v2',
      '  state "Legend" as legend {',
      '    state "Breaks R1" as lg0',
      '  }',
      '  class lg0 breaks',
      '  classDef breaks fill:#ffecee',
      '  state "Paying" as s0',
      '  state "Double Charged" as s1',
      '  [*] --> s0',
      '  s0 --> s1: retry',
      '  class s1 breaks',
      '```',
      '- 反例 R1（s1）：Paying -> retry -> Double Charged',
      '## Testing Decisions',
      '### R1 判定表',
      '| 输入 | 预期输出 | 违反级别 |',
      '| --- | --- | --- |',
      '| 重复提交 | 拒绝 | P1 |',
    ].join('\n'));
    const proj = projectSpecDraft(dir, 'spec-draft.md');
    const doc = { createElement: (tag) => new FakeNode(tag), createTextNode: (text) => new FakeNode('#text', text) };
    let picked = null;
    const root = renderVerticalFlow(proj.businessFlow, { doc, onSelect: (p) => { picked = p; } });
    assert.equal(root.getAttribute('data-flow-status'), 'complete');
    const violNodes = root.q('[data-spec-violation=breaks]');
    assert.equal(violNodes.length, 1);
    assert.match(violNodes[0].textContent, /必违约 R1/);
    violNodes[0].click();
    assert.deepEqual(picked, { kind: 'state', key: 's1', line: 10 });
    assert.equal(root.q('[data-spec-traces=1]').length, 1);
    const row = proj.decisionTables[0].rows[0];
    assert.equal(resolveTarget(proj.businessFlow, { kind: 'decision-row', key: row.key, line: row.line }, proj.decisionTables), true);
    assert.equal(resolveTarget(proj.businessFlow, { kind: 'decision-row', key: row.key, line: row.line + 1 }, proj.decisionTables), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
