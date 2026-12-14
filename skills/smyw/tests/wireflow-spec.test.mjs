import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePlan, projectSpecDraft } from '../scripts/lib.mjs';
import { startLiveServer } from '../scripts/serve.mjs';

test('新稿的页面、节点、弹层、流程、步骤、模块和字段共用改动词表', () => {
  const errors = validatePlan({
    pages: [{ id: 'p', path: '/', change: 'add', changes: [{ id: 'n', type: 'new' }],
      panels: [{ id: 'dialog', from: 'n', change: 'other' }] }],
    flows: [{ id: 'F1', change: 'add', steps: [{ id: 's', page: 'p', change: 'add' }] }],
    backend: [{ id: 'B3', change: 'keep', items: [{ id: 'b', change: 'edit' }] }],
  }).errors;
  for (const field of ['pages[0].change', 'changes[0].type', 'panels[0].change', 'flows[0].change',
    'steps[0].change', 'backend[0].change', 'items[0].change']) {
    assert.ok(errors.some(error => error.includes(field)), field);
  }
});

test('DD-844、DD-849：新方案拒绝只有编号的题目、重复答案键和空选项，允许自填决定', () => {
  const check = questions => validatePlan({ pages: [], flows: [{ steps: [] }], questions }).errors;
  const q = { id: 'q1', q: '是否继续？' };
  assert.deepEqual(check([q, { id: 'q2', q: '怎么处理？', options: ['暂停', '继续'] }]), []);
  for (const invalid of ['是否继续？', null, { q: '无编号' }, { id: 'q2', q: '  ' }, q,
    { id: 'q2', q: '选一项', options: '继续' }, { id: 'q2', q: '选一项', options: [' ', 1] }]) {
    assert.match(check([q, invalid]).join('\n'), /questions\[1\]/);
  }
});

test('S2 Wireflow 校验：多页或弹层缺 flows[]、悬空引用或 parent 成环均报错', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-wf-'));
  try {
    writeFileSync(join(dir, 'a.html'), '<div>a</div>');
    writeFileSync(join(dir, 'b.html'), '<div>b</div>');

    // 1. 多页缺 flows[]
    const multiMissing = validatePlan({
      version: 1,
      pages: [
        { id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }] },
        { id: 'p2', name: 'P2', html: 'b.html', changes: [{ id: 'c2', type: 'added', title: 't' }] },
      ],
      flows: [],
    }, dir);
    assert.ok(multiMissing.errors.some((e) => e.includes('Wireflow 缺失')), multiMissing.errors.join('\n'));

    // 2. 弹层 from 悬空 + parent 悬空 + parent 成环
    const badPanels = validatePlan({
      version: 1,
      pages: [{
        id: 'p1',
        name: 'P1',
        html: 'a.html',
        changes: [{ id: 'c1', type: 'added', title: 't' }],
        panels: [
          { id: 'pn1', from: 'missing-chg' },
          { id: 'pn2', parent: 'pn3' },
          { id: 'pn3', parent: 'pn2' },
          { id: 'pn4', parent: 'missing-pn' },
        ],
      }],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'x', page: 'p1', target: 'c1' }] }],
    }, dir);
    assert.ok(badPanels.errors.some((e) => e.includes('missing-chg')));
    assert.ok(badPanels.errors.some((e) => e.includes('循环')));
    assert.ok(badPanels.errors.some((e) => e.includes('missing-pn')));

    // 3. flows[].steps[] 的 page 或 target 悬空
    const badFlow = validatePlan({
      version: 1,
      pages: [{ id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }] }],
      flows: [{
        id: 'f1',
        name: 'F1',
        steps: [
          { id: 's1', text: 'bad page', page: 'no-page' },
          { id: 's2', text: 'bad target', page: 'p1', target: 'no-target' },
        ],
      }],
    }, dir);
    assert.ok(badFlow.errors.some((e) => e.includes('no-page')));
    assert.ok(badFlow.errors.some((e) => e.includes('no-target')));

    // 4. 合法多页 Wireflow 通过
    const ok = validatePlan({
      version: 1,
      pages: [
        { id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }], panels: [{ id: 'pn1', from: 'c1' }] },
        { id: 'p2', name: 'P2', html: 'b.html', changes: [{ id: 'c2', type: 'added', title: 't' }] },
      ],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'go', page: 'p1', target: 'pn1' }] }],
    }, dir);
    assert.deepEqual(ok.errors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('S1 只读 Spec 合同投影：经 /__smyw/api/state 返回投影且不改写 spec-draft.md（DD-855 S9）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-spec-'));
  let live;
  try {
    writeFileSync(join(dir, 'page.html'), '<div>ok</div>');
    const specText = [
      '## Problem Statement',
      '问题',
      '## Solution',
      '方案',
      '## Business Flow',
      '```mermaid',
      'stateDiagram-v2',
      '  draft --> locked: T1 锁定',
      '```',
      '- R1：只读投影不改写原稿',
      '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| S1 | T1, R1 | 草稿就绪 | 启动服务 | 返回只读投影 | DD-789 | /__smyw/api/state |',
      '## Dependencies',
      '- Epic: DD-789',
      '- Blocked by: 无',
      '- Blocks: 无',
    ].join('\n');
    const specPath = join(dir, 'spec-draft.md');
    writeFileSync(specPath, specText);
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify({
      id: 'spec-proj',
      title: '投影测试',
      version: 1,
      pages: [{ id: 'p1', name: 'P1', html: 'page.html', changes: [{ id: 'c1', type: 'added', title: 't' }] }],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'x', page: 'p1', target: 'c1' }] }],
    }));

    const proj = projectSpecDraft(dir);
    const { businessFlow, ...legacy } = proj;
    assert.deepEqual(legacy, {
      available: true, rawMarkdown: specText, problem: '问题', solution: '方案',
      businessFlowMermaid: 'stateDiagram-v2\n  draft --> locked: T1 锁定',
      transitions: ['T1 锁定'], rules: ['R1：只读投影不改写原稿'],
      scenarios: [{
        id: 'S1', covers: 'T1, R1', given: '草稿就绪', when: '启动服务',
        then: '返回只读投影', source: 'DD-789', seam: '/__smyw/api/state',
      }],
      dependencies: ['Epic: DD-789', 'Blocked by: 无', 'Blocks: 无'],
    });
    assert.equal(businessFlow.transitions[0].line, 8);

    live = await startLiveServer({ planPath, target: dir, port: 0, host: '127.0.0.1' });
    const res = await fetch(`${live.baseUrl}/__smyw/api/state?token=${live.token}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.deepEqual(data.spec, proj);
    assert.equal(readFileSync(specPath, 'utf8'), specText);
  } finally {
    if (live) await live.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('打开历史 plan-v1 只展示同版 Spec，不能混入工作草稿', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-archive-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const planPath = join(dir, 'plan-v1.json');
  writeFileSync(planPath, JSON.stringify({ title: '历史版本', version: 1, pages: [] }));
  writeFileSync(join(dir, 'spec-draft-v1.md'), '## Solution\n首版');
  writeFileSync(join(dir, 'spec-draft.md'), '## Solution\n未确认草稿');
  const live = await startLiveServer({ planPath });
  try {
    const response = await fetch(`${live.baseUrl}/__smyw/api/state?token=${live.token}`);
    assert.equal((await response.json()).spec.solution, '首版');
  } finally {
    await live.close();
  }
});

test('S3 无 UI 方案（pages: []）：校验放行非空 flows/backend，拒绝全空方案，且服务正常返回无页审阅壳', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-noui-'));
  let live;
  try {
    // 1. 纯 CLI / 后端方案（pages: [] + flows/backend 非空）通过校验，且摘要标明无界面改动
    const cliPlan = {
      id: 'cli-only',
      title: '纯 CLI 与协议改造',
      version: 1,
      pages: [],
      flows: [{ id: 'f1', name: '确认门链路', steps: [{ id: 's1', actor: 'system', text: '提取只读语料', change: 'added' }] }],
      backend: [{ id: 'be1', name: 'spec-preview', kind: 'service', change: 'modified', items: [{ id: 'b1', kind: 'function', name: 'corpus(ref)', change: 'added' }] }],
    };
    const ok = validatePlan(cliPlan, dir);
    assert.deepEqual(ok.errors, []);
    assert.match(ok.summary, /无界面改动/);

    // 2. 全空方案（无 pages、flows、backend 且无 spec-draft.md）仍被拒绝
    const empty = validatePlan({ id: 'empty', title: '空方案', version: 1, pages: [], flows: [], backend: [] }, dir);
    assert.ok(empty.errors.some((e) => e.includes('方案不能为空')), empty.errors.join('\n'));

    // 3. 启动实时审阅服务：pages: [] 可正常响应 /__smyw/ 与 /__smyw/api/state，无需伪造页面
    writeFileSync(join(dir, 'spec-draft.md'), '## Problem Statement\n无 UI 改动\n## Solution\n纯 CLI\n## Business Flow\nN/A\n');
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify(cliPlan));
    live = await startLiveServer({ planPath, port: 0, host: '127.0.0.1' });

    const htmlRes = await fetch(`${live.baseUrl}/__smyw/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    const bootMatch = /<script id="smyw-boot" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
    assert.ok(bootMatch, '应内联 smyw-boot JSON');
    const boot = JSON.parse(bootMatch[1]);
    assert.deepEqual(boot.plan.pages, []);
    assert.equal(boot.spec.available, true);

    const stateRes = await fetch(`${live.baseUrl}/__smyw/api/state?token=${live.token}`);
    assert.equal(stateRes.status, 200);
    const stateData = await stateRes.json();
    assert.equal(stateData.spec.available, true);
  } finally {
    if (live) await live.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const m5 = readFileSync(new URL('fixtures/dd-841-m5-v2/spec-draft.md', import.meta.url), 'utf8');
const m5Plan = { id: 'DD-841-M5', version: 2, pages: [] };

function project(t, draft, plan) {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-business-flow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'spec-draft.md'), draft);
  if (plan) writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  return projectSpecDraft(dir);
}

const m5Rows = [
  [24, 'T1', null, 'planned', 'start', '冻结作业清单', '非空且名称唯一',
    '[*] --> planned: T1 冻结作业清单 [非空且名称唯一]'],
  [25, 'T2', null, 'invalid', 'start', '清单非法或环境不足', '为空、重名、未知作业，或作业声明的环境缺失而未验',
    '[*] --> invalid: T2 清单非法或环境不足 [为空、重名、未知作业，或作业声明的环境缺失而未验]'],
  [26, 'T3', 'planned', 'running', 'forward', '开始执行', '执行位 ≥ 1',
    'planned --> running: T3 开始执行 [执行位 ≥ 1]'],
  [27, 'T4', 'running', 'passed', 'forward', '全部作业有效通过', '每项恰好一次、断言数 > 0、工作树未变',
    'running --> passed: T4 全部作业有效通过 [每项恰好一次、断言数 > 0、工作树未变]'],
  [28, 'T5', 'running', 'failed', 'forward', '至少一项检查断言失败', '其余作业跑完、无无效项',
    'running --> failed: T5 至少一项检查断言失败 [其余作业跑完、无无效项]'],
  [29, 'T6', 'running', 'invalid', 'forward', '出现无效作业', '漏项、重复、零执行、跳过、待办、超时、启动失败或计数行缺失',
    'running --> invalid: T6 出现无效作业 [漏项、重复、零执行、跳过、待办、超时、启动失败或计数行缺失]'],
  [30, 'T7', 'running', 'invalid', 'forward', '开发者取消本批', null,
    'running --> invalid: T7 开发者取消本批'],
  [31, 'T8', 'running', 'invalid', 'forward', '检出共享资源污染', '仓库工作树批前后不同',
    'running --> invalid: T8 检出共享资源污染 [仓库工作树批前后不同]'],
].map(([line, id, from, to, kind, event, condition, raw]) => ({
  line, id, key: id, from, to, kind, event, condition, raw, label: raw.split(': ')[1],
  display: { title: event, note: condition, source: 'raw' },
}));

test('DD-855 S1 M5 v2 五个状态与八条转移逐行保真', (t) => {
  const { businessFlow: flow, transitions } = project(t, m5, m5Plan);
  assert.equal(flow.status, 'projected');
  assert.deepEqual(flow.issues, []);
  assert.deepEqual(flow.states, [
    { id: 'planned', label: '清单已冻结', line: 19, raw: 'state "清单已冻结" as planned' },
    { id: 'running', label: '运行中', line: 20, raw: 'state "运行中" as running' },
    { id: 'passed', label: '本批通过', line: 21, raw: 'state "本批通过" as passed' },
    { id: 'failed', label: '本批失败', line: 22, raw: 'state "本批失败" as failed' },
    { id: 'invalid', label: '本批无效', line: 23, raw: 'state "本批无效" as invalid' },
  ]);
  assert.deepEqual(flow.transitions, m5Rows);
  assert.deepEqual(transitions, m5Rows.map((row) => row.label));
});

test('DD-855 S4 按入口顺序区分自环、祖先回边、并行转移和结束', (t) => {
  const { businessFlow: flow } = project(t, [
    '## Business Flow', '```mermaid', 'stateDiagram-v2', '  direction TB', '  %% 两个入口', '',
    '[*] --> queue: T1 排队', '[*] --> run: T2 直接运行', 'queue --> queue: T3 等待',
    'run --> queue: T4 重试', 'queue --> run: T5 开始', 'run --> done: T6 完成 [成功]',
    'run --> done: T7 完成 [失败]', 'done --> [*]: T8 结束', '```',
  ].join('\r\n'));
  assert.deepEqual(flow.issues, []);
  assert.deepEqual(flow.transitions.map((edge) => edge.kind),
    ['start', 'start', 'self', 'back', 'forward', 'forward', 'forward', 'end']);
  assert.deepEqual(flow.transitions.slice(5).map(({ line, from, to, condition }) => [line, from, to, condition]),
    [[12, 'run', 'done', '成功'], [13, 'run', 'done', '失败'], [14, 'done', null, null]]);
});

test('DD-855 S5 第七条坏箭头保留行号与原文，其余七条可读', (t) => {
  const { businessFlow: flow } = project(t, m5.replace('--> invalid: T7', '-> invalid: T7'));
  assert.equal(flow.status, 'projected');
  assert.deepEqual(flow.transitions.map((edge) => edge.id), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T8']);
  assert.deepEqual(flow.issues, [{ kind: 'unparsed', line: 30, raw: 'running -> invalid: T7 开发者取消本批' }]);
});

test('DD-855 S7 重号和缺号按行定位，列出不可达状态', (t) => {
  const { businessFlow: flow, transitions } = project(t, [
    '## Business Flow', '```mermaid', 'stateDiagram', 'state "孤立" as alone',
    '[*] --> open: T1 打开', 'open --> done: T1 完成', 'done --> open: 重开', 'done --> [*]', '```',
  ].join('\n'));
  assert.deepEqual(transitions, ['T1 打开', 'T1 完成', '重开']);
  assert.deepEqual(flow.transitions.map(({ id, key }) => [id, key]),
    [['T1', 'L5'], ['T1', 'L6'], [null, 'L7'], [null, 'L8']]);
  assert.deepEqual(flow.issues.toSorted((a, b) => a.line - b.line), [
    { kind: 'unreachable', line: 4, raw: 'state "孤立" as alone' },
    { kind: 'duplicate-id', line: 5, raw: '[*] --> open: T1 打开' },
    { kind: 'duplicate-id', line: 6, raw: 'open --> done: T1 完成' },
    { kind: 'missing-id', line: 7, raw: 'done --> open: 重开' },
    { kind: 'missing-id', line: 8, raw: 'done --> [*]' },
  ]);
});

test('DD-855 S8 无状态图或全坏时只读原文，正常原稿不受影响', (t) => {
  const empty = (source) => ({ status: 'raw-only', states: [], transitions: [], outcomes: [], issues: [], sectionLine: 1, source });
  assert.deepEqual(project(t, '## Business Flow\n只有说明').businessFlow, empty('只有说明'));
  const other = project(t, '## Business Flow\n```mermaid\nflowchart TB\na --> b: 说明\n```');
  assert.deepEqual(other.businessFlow, empty('```mermaid\nflowchart TB\na --> b: 说明\n```'));
  assert.deepEqual(other.transitions, ['说明']);
  const broken = project(t, m5.replaceAll('-->', '->')).businessFlow;
  assert.equal(broken.status, 'raw-only');
  assert.deepEqual(broken.transitions, []);
  assert.deepEqual(broken.issues.filter((issue) => issue.kind === 'unparsed'),
    m5Rows.map(({ line, raw }) => ({ kind: 'unparsed', line, raw: raw.replace('-->', '->') })));
  assert.equal(project(t, m5).businessFlow.status, 'projected');
});

test('DD-855 S9 自环与联合审阅草稿只新增 businessFlow', (t) => {
  const loops = 'stateDiagram-v2\n  active --> active: T1 用户切换设置并完成保存\n  active --> active: T2 上游更新后自动同步所有设置 [更新成功]';
  for (const [rawMarkdown, problem, businessFlowMermaid, transitions, rules] of [
    ['## Business Flow\n```mermaid\n' + loops + '\n```', '', loops, ['T1 用户切换设置并完成保存', 'T2 上游更新后自动同步所有设置 [更新成功]'], []],
    ['## Business Flow\n```mermaid\u00a0\n\nstateDiagram\na-->b: T1 事件: 说明\n```', '', 'stateDiagram\na-->b: T1 事件: 说明', ['T1 事件: 说明'], []],
    ['## Business Flow\nT1\n', '', null, [], []],
    ['## Business Flow\nT1\n- R1：新增规则\n', '', null, [], ['R1：新增规则']],
    ['## Problem Statement\n无 UI\n## Business Flow\nN/A\n', '无 UI', null, [], []],
    ['## Problem Statement\n必须人工确认\n## Business Flow\nN/A\n', '必须人工确认', null, [], []],
  ]) {
    const { businessFlow, ...legacy } = project(t, rawMarkdown);
    assert.deepEqual(legacy, {
      available: true, rawMarkdown, problem, solution: '', businessFlowMermaid, transitions, rules,
      scenarios: [], dependencies: [],
    });
    assert.deepEqual(businessFlow.transitions.map((edge) => edge.label), transitions);
  }
});

test('DD-855 S11 退出码只取同句规则中明确对应的状态', (t) => {
  const raw = '只有「本批通过」让入口以 0 退出；「本批失败」以 1 退出，「本批无效」以 2 退出。';
  const outcomes = (draft) => project(t, draft).businessFlow.outcomes;
  assert.deepEqual(outcomes(m5), [
    { state: 'passed', exitCode: 0, rule: 'R2', raw },
    { state: 'failed', exitCode: 1, rule: 'R2', raw },
    { state: 'invalid', exitCode: 2, rule: 'R2', raw },
  ]);
  assert.deepEqual(outcomes(m5.replace(/^- R2：.*$/m, '')), []);
  const renamed = raw.replace('本批失败', '未知状态');
  assert.deepEqual(outcomes(m5.replace(raw, renamed)), [
    { state: 'passed', exitCode: 0, rule: 'R2', raw: renamed },
    { state: 'invalid', exitCode: 2, rule: 'R2', raw: renamed },
  ]);
  assert.deepEqual(outcomes(m5.replace(raw, '「本批通过」不代表结束。入口以 9 退出。')), []);
  const direct = '本批无效以 17 退出。';
  assert.deepEqual(outcomes(m5.replace(raw, direct)), [{ state: 'invalid', exitCode: 17, rule: 'R2', raw: direct }]);
  const sameSentence = '进入「本批通过」时，入口以 0 退出。';
  assert.deepEqual(outcomes(m5.replace(raw, sameSentence)), [{ state: 'passed', exitCode: 0, rule: 'R2', raw: sameSentence }]);
  const insideDiagram = m5.replace(/^- R2：.*$/m, '').replace('stateDiagram-v2', 'stateDiagram-v2\n- R9：「本批失败」以 3 退出。');
  assert.deepEqual(outcomes(insideDiagram), []);
});

test('DD-855 S12 plan 仅改展示文字，孤儿编号告警', (t) => {
  const original = project(t, m5, m5Plan).businessFlow.transitions[4];
  assert.deepEqual(original.display, { title: '至少一项检查断言失败', note: '其余作业跑完、无无效项', source: 'raw' });
  const specDisplay = {
    T3: { title: '执行' },
    T5: { title: '有断言失败，作业均有效', note: '等其余作业跑完' },
    T99: { title: '不应生效' },
  };
  const flow = project(t, m5, { ...m5Plan, specDisplay }).businessFlow;
  assert.deepEqual(flow.transitions[2].display, { title: '执行', note: '执行位 ≥ 1', source: 'plan' });
  assert.deepEqual(flow.transitions[4], { ...original, display: { ...specDisplay.T5, source: 'plan' } });
  assert.deepEqual(flow.issues.map((issue) => issue.kind), ['display-orphan']);
  assert.match(flow.issues[0].raw, /T99/);
});

test('DD-853 退出码只绑紧邻分句里的状态，否定句不绑定', (t) => {
  const raw = '只有「本批通过」让入口以 0 退出；「本批失败」以 1 退出，「本批无效」以 2 退出。';
  const outcomes = (text) => project(t, m5.replace(raw, text)).businessFlow.outcomes.map(({ state, exitCode }) => [state, exitCode]);
  assert.deepEqual(outcomes('与「本批通过」不同，本批失败以 1 退出。'), [['failed', 1]]);
  assert.deepEqual(outcomes('只有本批通过让入口以 0 退出'), [['passed', 0]]);
  assert.deepEqual(outcomes('「本批通过」禁止以 1 退出。'), []);
});

test('DD-853 退出码证据精确匹配：否定、跨分号、未知状态名与「非」都不绑定', (t) => {
  const raw = '只有「本批通过」让入口以 0 退出；「本批失败」以 1 退出，「本批无效」以 2 退出。';
  const outcomes = (text) => project(t, m5.replace(raw, text)).businessFlow.outcomes.map(({ state, exitCode }) => state + '=' + exitCode);
  assert.deepEqual(outcomes(raw), ['passed=0', 'failed=1', 'invalid=2']);
  assert.deepEqual(outcomes('进入「本批通过」时，入口以 0 退出。'), ['passed=0']);
  for (const word of ['不允许', '禁止', '不得', '不能', '不可', '不以', '不应', '无需']) {
    assert.deepEqual(outcomes(`「本批通过」${word}以 1 退出。`), [], word);
  }
  assert.deepEqual(outcomes('「本批通过」记录日志；其他状态以 1 退出。'), []);
  assert.deepEqual(outcomes('「本批通过」记录日志;其他状态以 1 退出。'), []);
  assert.deepEqual(outcomes('「本批失败待复核」以 1 退出。'), []);
  assert.deepEqual(outcomes('“本批失败待复核”以 1 退出。'), []);
  assert.deepEqual(outcomes('非本批失败以 1 退出。'), []);
});

test('DD-853 显式声明的同名状态也能绑定退出码', (t) => {
  const draft = ['## Business Flow', '```mermaid', 'stateDiagram-v2', 'state "done" as done', '[*] --> done: T1 完成', '```', '- R1：「done」以 0 退出。'].join('\n');
  assert.deepEqual(project(t, draft).businessFlow.outcomes.map(({ state, exitCode }) => [state, exitCode]), [['done', 0]]);
  const implicit = draft.replace('state "done" as done\n', '');
  assert.deepEqual(project(t, implicit).businessFlow.outcomes, []);
});

test('DD-853 独立读取历史草稿只用同版 plan，不碰当前 plan.json', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-archive-draft-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'spec-draft-v1.md'), m5);
  writeFileSync(join(dir, 'plan.json'), '{');
  const plain = projectSpecDraft(dir, 'spec-draft-v1.md').businessFlow.transitions.find(({ key }) => key === 'T1');
  assert.equal(plain.display.source, 'raw');
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ ...m5Plan, specDisplay: { T1: { title: '当前版标题' } } }));
  assert.equal(projectSpecDraft(dir, 'spec-draft-v1.md').businessFlow.transitions.find(({ key }) => key === 'T1').display.source, 'raw');
  writeFileSync(join(dir, 'plan-v1.json'), JSON.stringify({ ...m5Plan, version: 1, specDisplay: { T1: { title: '首版标题' } } }));
  assert.equal(projectSpecDraft(dir, 'spec-draft-v1.md').businessFlow.transitions.find(({ key }) => key === 'T1').display.title, '首版标题');
  writeFileSync(join(dir, 'spec-draft.md'), m5);
  assert.equal(projectSpecDraft(dir).businessFlow.transitions.find(({ key }) => key === 'T1').display.title, '当前版标题');
});

test('DD-853 旧 rules 保留含 U+2028 的规则原文', (t) => {
  const { rules } = project(t, '## Business Flow\n- R1：通过后 必须签字\n');
  assert.deepEqual(rules, ['R1：通过后 必须签字']);
});


test('statechart 黄金语料：扁平违约图、Legend、语义违约叠层与反例轨迹零误报', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-sc-'));
  try {
    writeFileSync(join(dir, 'spec-draft.md'), [
      '## Business Flow',
      '```mermaid',
      '---',
      'title: "Payment Retry"',
      '---',
      'stateDiagram-v2',
      '  state "Legend" as legend {',
      '    state "Breaks R1 or R2" as lg0',
      '    state "Breaks R3 in some cases" as lg1',
      '    state "Repeats forever, so R4 breaks" as lg2',
      '  }',
      '  class lg0 breaks',
      '  class lg1 mayBreak',
      '  class lg2 repeats',
      '  classDef breaks fill:#ffecee,stroke:#e72e3b',
      '  classDef mayBreak fill:#fff3e6,stroke:#e8730c',
      '  classDef repeats fill:#f3ecff,stroke:#7c3aed',
      '  state "Paying" as s0',
      '  state "Double Charged" as s1',
      '  state "Ambiguous" as s2',
      '  state "Spinning" as s3',
      '  [*] --> s0',
      '  s0 --> s1: retry after timeout',
      '  s0 --> s2: gateway partial response',
      '  s2 --> s3: poll loop',
      '  s3 --> s3: poll loop',
      '  class s1 breaks',
      '  class s2 mayBreak',
      '  class s3 repeats',
      '```',
      '- R1：同一订单不可重复扣款',
      '- 反例 R1（s1）：Paying -> retry after timeout -> Double Charged',
      '### R3 breaks',
      '1. Paying',
      '2. gateway partial response',
      '3. Ambiguous',
    ].join('\n'));
    const proj = projectSpecDraft(dir, 'spec-draft.md');
    const flow = proj.businessFlow;
    assert.equal(flow.dialect, 'statechart');
    assert.equal(flow.title, 'Payment Retry');
    assert.deepEqual(flow.issues, []);
    assert.equal(flow.states.some((s) => s.id === 'legend' || s.id.startsWith('lg')), false);
    const s1 = flow.states.find((s) => s.id === 's1');
    const s2 = flow.states.find((s) => s.id === 's2');
    const s3 = flow.states.find((s) => s.id === 's3');
    assert.deepEqual(s1.violation, { kind: 'breaks', rules: ['R1', 'R2'], line: 27 });
    assert.deepEqual(s2.violation, { kind: 'mayBreak', rules: ['R3'], line: 28 });
    assert.deepEqual(s3.violation, { kind: 'repeats', rules: ['R4'], line: 29 });
    assert.equal(flow.counterexamples.length, 2);
    assert.deepEqual(flow.counterexamples[0].steps, ['Paying', 'retry after timeout', 'Double Charged']);
    assert.equal(flow.counterexamples[0].state, 's1');
    assert.deepEqual(flow.counterexamples[1].steps, ['Paying', 'gateway partial response', 'Ambiguous']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('statechart 黄金语料：复合父状态、正交并发区域与普通分组零误报；坏语法仍 fail-close', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-sc-comp-'));
  try {
    writeFileSync(join(dir, 'spec-draft.md'), [
      '## Business Flow',
      '```mermaid',
      'stateDiagram-v2',
      '  classDef blue fill:#eef,stroke:#36c',
      '  state "Active" as active {',
      '    [*] --> playing',
      '    playing --> paused: press pause',
      '    --',
      '    [*] --> muted',
      '    muted --> loud: unmute',
      '  }',
      '  class playing blue',
      '```',
    ].join('\n'));
    const clean = projectSpecDraft(dir, 'spec-draft.md').businessFlow;
    assert.equal(clean.dialect, 'statechart');
    assert.deepEqual(clean.issues, []);
    const playing = clean.states.find((s) => s.id === 'playing');
    const muted = clean.states.find((s) => s.id === 'muted');
    assert.equal(playing.parent, 'active');
    assert.equal(playing.group, 'blue');
    assert.equal(playing.violation, undefined);
    assert.equal(muted.parent, 'active');
    assert.equal(muted.region, 1);

    writeFileSync(join(dir, 'broken.md'), [
      '## Business Flow',
      '```mermaid',
      'stateDiagram-v2',
      '  classDef breaks fill:#ffecee',
      '  [*] --> s0',
      '  s0 -> s1: bad arrow',
      '```',
    ].join('\n'));
    const broken = projectSpecDraft(dir, 'broken.md').businessFlow;
    assert.equal(broken.issues.length, 1);
    assert.equal(broken.issues[0].kind, 'unparsed');
    assert.equal(broken.issues[0].line, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('判定表独立解析与变异核验：与场景表分离、行号精确、缺兜底行与 Unknown 可检测', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-dt-'));
  try {
    const md = [
      '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| S1 | R1 | 空仓 | 运行 | 通过 | Spec | CLI |',
      '',
      '### R1 判定表',
      '| 路径类型 | 覆盖命中 | 预期输出 | 违反级别 |',
      '| --- | --- | --- | --- |',
      '| 规范路径 | 命中 | 触发检查 | P1 |',
      '| 软链 | 命中 | Unknown | P1 |',
      '| 其余 | 任意 | 保守阻塞（兜底） | P2 |',
    ].join('\n');
    writeFileSync(join(dir, 'spec-draft.md'), md);
    const proj = projectSpecDraft(dir, 'spec-draft.md');
    assert.equal(proj.scenarios.length, 1);
    assert.equal(proj.decisionTables.length, 1);
    const dt = proj.decisionTables[0];
    assert.equal(dt.rule, 'R1');
    assert.equal(dt.hasFallback, true);
    assert.equal(dt.unknownCount, 1);
    assert.equal(dt.p1Count, 2);
    assert.equal(dt.rows[0].line, 9);
    assert.equal(dt.rows[1].line, 10);
    assert.equal(dt.rows[1].isUnknown, true);
    assert.equal(dt.rows[2].isFallback, true);

    writeFileSync(join(dir, 'no-fallback.md'), md.split('\n').slice(0, -1).join('\n'));
    const mutated = projectSpecDraft(dir, 'no-fallback.md');
    assert.equal(mutated.decisionTables[0].hasFallback, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('弹性 Spec 省略 Business Flow 或写 N/A 标记为 omitted，坏图与非 N/A 说明保持 raw-only', (t) => {
  const elastic = [
    '## Problem Statement',
    '作者的技能可能只存在于本地文件夹。',
    '## Done Means',
    '- done means 无网络选择文件夹入库后可读。',
    '## Testing Decisions',
    '| id | covers | given | when | then | source | seam |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| S1 | N/A | 空库 | 选目录入库 | 原件在原位 | #86 | 主窗口 |',
    '## Dependencies',
    'Repo: reefward',
  ].join('\n');
  assert.equal(project(t, elastic).businessFlow.status, 'omitted');
  assert.equal(project(t, '## Problem Statement\n无状态\n## Business Flow\nN/A\n').businessFlow.status, 'omitted');
  assert.equal(project(t, '## Problem Statement\n无状态\n## Business Flow\nN/A — 无跨步状态流转\n').businessFlow.status, 'omitted');
  assert.equal(project(t, '## Business Flow\n只有说明\n').businessFlow.status, 'raw-only');
  assert.equal(project(t, '## Business Flow\nN/A\n```mermaid\nstateDiagram-v2\n  a -> b: T1 坏\n```\n').businessFlow.status, 'raw-only');
});
