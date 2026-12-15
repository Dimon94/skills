/**
 * check-tickets 公开入口：给 Spec 与票草稿，断言报出的规则与图指标。
 * 期望值来源：to-tickets 的归属唯一、两类依赖边、合同先行与票面不写估算规则；
 * DD-455 回放的旧切法波次与关键路径取自 Linear 原生依赖关系（7 波：470→471→473→474→476→480→484）。
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { checkTickets } = require("../scripts/check-tickets.js");

const SPEC = `## Business Flow
- T1：下单
- T2：退款
- R1：只能退款一次
## User Stories
1. 买家看到退款状态
2. 客服发起退款
`;
const ticket = (id, fields) =>
  `## ${id}: 票 ${id}\n${Object.entries(fields).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n`;
const GOOD = {
  C: { Kind: "contract", Owns: "无", Stories: "", Modules: "RefundApi", "Blocked by": "None" },
  "01": { Owns: "T1", Stories: "1", Modules: "Order", "Blocked by": "C" },
  "02": { Owns: "T2, R1", Respects: "R1", Stories: "2", Modules: "Refund", "Blocked by": "C" },
};
const draft = (overrides = {}) =>
  Object.entries({ ...GOOD, ...overrides })
    .filter(([, f]) => f)
    .map(([id, f]) => ticket(id, f))
    .join("\n");
const rules = (text, spec = SPEC) =>
  [...new Set(checkTickets(spec, text).filter(([level]) => level !== "info").map(([, rule]) => rule))].sort();
const info = (text, rule, spec = SPEC) => checkTickets(spec, text).find(([l, r]) => l === "info" && r === rule)?.[2];

test("合格草稿：每条 T/R 恰有一个 owner，合同票单独成第 1 波，两张行为票并发", () => {
  assert.deepEqual(rules(draft()), []);
  assert.equal(info(draft(), "waves"), "1:C  2:01,02");
});

test("T2 重复认领时指出两张票，漏分时指出已核对的票", () => {
  const duplicate = draft({ "01": { ...GOOD["01"], Owns: "T1, T2" } });
  const missing = draft({ "02": { ...GOOD["02"], Owns: "R1" } });
  for (const [text, rule] of [[duplicate, "owner-duplicate"], [missing, "owner-missing"]]) {
    assert.deepEqual(rules(text), [rule]);
    assert.match(checkTickets(SPEC, text).find(([, r]) => r === rule)[2], /T2.*01.*02/);
  }
});

test("S6 R1 的唯一行为归属：只放行 01 或 02 单独认领，其他票可以遵守", () => {
  const missing = ["owner-missing", /R1.*01.*02/];
  const allocations = forbidden => [
    [[], [missing]],
    [["01"], []],
    [["02"], []],
    [["01", "02"], [["owner-duplicate", /R1.*01.*02/]]],
    [["C"], [missing, forbidden]],
    [["C", "01"], [["owner-duplicate", /R1.*C.*01/], forbidden]],
    [["C", "02"], [["owner-duplicate", /R1.*C.*02/], forbidden]],
    [["C", "01", "02"], [["owner-duplicate", /R1.*C.*01.*02/], forbidden]],
  ];
  const check = (kind, owners) => {
    const claim = (id, ...transitions) => owners.includes(id)
      ? { Owns: [...transitions, "R1"].join(", "), Respects: "无" }
      : { Owns: transitions.join(", ") || "无", Respects: "R1" };
    const text = draft({
      C: { ...GOOD.C, Kind: kind, ...claim("C") },
      "01": { ...GOOD["01"], ...claim("01", "T1") },
      "02": { ...GOOD["02"], ...claim("02", "T2") },
    });
    return checkTickets(SPEC, text).filter(([level]) => level === "error");
  };
  for (const [kind, violation] of [["contract", "contract"], ["structure", "owner"], ["spike", "owner"]]) {
    for (const [owners, expected] of allocations([violation, /C.*R1/])) {
      const errors = check(kind, owners);
      assert.deepEqual(errors.map(([, rule]) => rule), expected.map(([rule]) => rule), `${kind} / ${owners}`);
      expected.forEach(([, pattern], index) => assert.match(errors[index][2], pattern));
    }
  }
});

test("Respects 不算覆盖；引用未定义编号报 undefined", () => {
  assert.deepEqual(rules(draft({ "01": { ...GOOD["01"], Respects: "R9" } })), ["undefined"]);
});

test("User Story 没有票指向报 stories", () => {
  assert.deepEqual(rules(draft({ "02": { ...GOOD["02"], Stories: "" } })), ["stories"]);
});

test("行为票不负责任何 T/R 报 empty；structure 票可以为空", () => {
  const extra = { Owns: "", Stories: "1", Modules: "X", "Blocked by": "C" };
  assert.deepEqual(rules(draft({ "03": extra })), ["empty"]);
  assert.deepEqual(rules(draft({ "03": { ...extra, Kind: "structure" } })), []);
});

test("合同票负责 T、带阻塞边或多于一张，都报 contract", () => {
  assert.deepEqual(rules(draft({ C: { ...GOOD.C, Owns: "T1" }, "01": { ...GOOD["01"], Owns: "无" } })).includes("contract"), true);
  assert.deepEqual(rules(draft({ C: { ...GOOD.C, "Blocked by": "01" } })), ["contract", "edges"].sort());
  assert.deepEqual(rules(draft({ D: { ...GOOD.C } })), ["contract"]);
});

test("缺 Blocked by、引用不存在的票、依赖成环，都报 edges", () => {
  const { "Blocked by": _, ...noEdge } = GOOD["01"];
  assert.deepEqual(rules(draft({ "01": noEdge })), ["edges"]);
  assert.deepEqual(rules(draft({ "01": { ...GOOD["01"], "Blocked by": "99" } })), ["edges"]);
  const cyclic = draft({ "01": { ...GOOD["01"], "Blocked by": "02" }, "02": { ...GOOD["02"], "Blocked by": "01" } });
  assert.deepEqual(rules(cyclic), ["edges"]);
});

test("票面出现 token 估算数字报 token；普通数字不报", () => {
  assert.deepEqual(rules(draft({ "01": { ...GOOD["01"], Note: "约 95k" } })), ["token"]);
  assert.deepEqual(rules(draft({ "01": { ...GOOD["01"], Note: "超时 20 秒，最多 3 次" } })), []);
});

test("同一波两张行为票声明同一 Module 报 overlap 警告，不报错", () => {
  const text = draft({ "02": { ...GOOD["02"], Modules: "Order" } });
  const overlap = checkTickets(SPEC, text).filter(([, rule]) => rule === "overlap");
  assert.deepEqual(overlap.map(([level]) => level), ["warn"]);
});

// ---- 从同一份 Spec 读回已发布格式的票 -----------------------------------
const stopTurn = name => fs.readFileSync(path.join(__dirname, '../references/stop-turn', name), 'utf8');

test('停止回合票保留场景引用、验收入口和唯一归属；共同形状与结构可以没有行为场景', () => {
  const spec = stopTurn('spec.md');
  const complete = stopTurn('ticket.md');
  assert.deepEqual(rules(complete, spec), []);
  const cases = [
    [complete.replace('Scenarios: S1', 'Scenarios: S9'), /S9/],
    [complete.replace('Scenarios: S1', 'Scenarios: N/A（无场景）'), /Scenarios|场景/],
    [complete.replace('S1（T1, R1）', 'S1（T1）'), /R1/],
    [complete + '\n- [ ] S9（T1）：检查不存在的场景。', /S9/],
    [complete.replace('- Interface:', '- 备注:'), /Interface/],
    [complete.replace('- Ensures:', '- 备注:'), /Ensures/],
  ];
  for (const [draft, reason] of cases) {
    const lines = checkTickets(spec, draft);
    assert.ok(lines.some(([level, , message]) => level === 'error' && message.includes('TURN-1') && reason.test(message)), JSON.stringify(lines));
  }
  for (const kind of ['contract', 'structure']) {
    const extra = ticket('C', {Kind: kind, Owns: '无', 'Blocked by': 'None'}) + '### What to build\n- Scenarios: N/A（仅冻结回合签名）\n';
    assert.deepEqual(rules(complete + '\n' + extra, spec), []);
  }
  const legacy = complete.replace('- Scenarios: S1\n', '');
  assert.deepEqual(rules(legacy, spec), []);
  assert.equal(info(legacy, 'waves', spec), '1:TURN-1');
  assert.ok(checkTickets(spec, legacy, true).some(([level, , detail]) => level === 'error' && detail.includes('Scenarios')));
  const duplicate = complete.replace('TURN-1:', 'TURN-2:');
  assert.ok(rules(complete + '\n' + duplicate, spec).includes('owner-duplicate'));
});

// ---- DD-455 回放：旧切法 vs 合同先行 --------------------------------------
const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

test("DD-455 旧切法：7 波，R 贯穿多票导致 owner 不唯一，Story 无落点", () => {
  const spec = fixture("dd455-spec.md");
  const old = fixture("dd455-old.md");
  assert.equal(info(old, "critical-path", spec), "470 → 471 → 473 → 474 → 476 → 480 → 484（7 波）");
  assert.deepEqual(rules(old, spec), ["overlap", "owner-duplicate", "stories"]);
});

test("DD-455 合同先行：无 error，关键路径 6 波，同波 Module 重叠只剩 1 处", () => {
  const spec = fixture("dd455-spec.md");
  const lines = checkTickets(spec, fixture("dd455-new.md"));
  assert.deepEqual(lines.filter(([level]) => level === "error"), []);
  assert.equal(info(fixture("dd455-new.md"), "critical-path", spec), "C → 472 → 473 → 474 → 476 → 480（6 波）");
  assert.equal(lines.filter(([, rule]) => rule === "overlap").length, 1);
});

test("Kind 不在取值范围报 kind：集成票不能改名混过", () => {
  assert.deepEqual(rules(draft({ "09": { Kind: "integration", Owns: "无", Stories: "", "Blocked by": "01, 02" } })), ["kind"]);
});

test("同一字段写两行报 field：派发方读的 Blocked by 必须唯一", () => {
  const text = draft() + "- Blocked by: None\n";
  assert.deepEqual(rules(text), ["field"]);
});


test("DD-609 字段区：首个三级标题后的同名散文不改变票头字段", () => {
  const text = draft() + "### What to build\nOwns: 本票负责下单\nRespects: R9\n> Kind: 说明\n- Blocked by: 99\n";
  assert.deepEqual(rules(text), []);
  assert.equal(info(text, "waves"), "1:C  2:01,02");
  const { Respects: _, ...fields } = GOOD["02"];
  assert.deepEqual(rules(draft({ "02": fields }) + "### Acceptance criteria\nRespects: R9\n"), []);
});

test("DD-609 Unknown：未创建的阻塞票只警告，本票及下游不进入波次", () => {
  const text = draft({ "01": { ...GOOD["01"], "Blocked by": "Unknown（依赖票尚未创建）" },
    "02": { ...GOOD["02"], "Blocked by": "01" } });
  const lines = checkTickets(SPEC, text);
  assert.deepEqual(lines.filter(([level]) => level === "error"), []);
  assert.ok(lines.some(([level, , message]) => level === "warn" && /01.*不可派发/.test(message)));
  assert.equal(info(text, "waves"), "1:C");
  assert.equal(info(text, "critical-path"), "C（1 波）");
  const allBlocked = ticket("01", { Owns: "T1,T2,R1", Stories: "1,2", "Blocked by": "Unknown（等待建票）" });
  assert.equal(info(allBlocked, "waves"), "");
  assert.equal(info(allBlocked, "critical-path"), "（0 波）");
});

test("DD-609 加粗：字段名或字段名连冒号加粗都按普通字段解析", () => {
  for (const text of [draft().replace(/- (Kind|Owns|Respects|Stories|Modules|Blocked by):/g, "- **$1:**"),
    draft().replace(/- (Kind|Owns|Respects|Stories|Modules|Blocked by):/g, "- **$1**:")]) {
    assert.deepEqual(rules(text), []);
    assert.equal(info(text, "waves"), "1:C  2:01,02");
  }
});

// ---- 锁定预览 -----------------------------------------------------------
const preview = Buffer.from(JSON.stringify({
  version: 2,
  pages: [{ id: 'page', change: 'added' }],
  flows: [{ id: 'flow', steps: [{ id: 'step', change: 'modified' }] }],
  backend: [{ id: 'module', items: [{ id: 'field', change: 'added' }, { id: 'api', change: 'removed' }] }],
}));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const lockFor = text => `* Preview: v2 sha256:${hash(preview)} spec-sha256:${hash(text)}`;
const confirmed = { planBytes: preview, confirmedText: `${SPEC}\n## Dependencies\n` };
const lockedSpec = confirmed.confirmedText + lockFor(confirmed.confirmedText) + '\n';
const previewErrors = text => checkTickets(lockedSpec, text, false, confirmed).filter(([level]) => level === 'error');

test('S1/S2 DD-839 真实回读通过，只改 then 时仅报 spec-drift 并定位 S1', () => {
  const sample = require('../../spec-preview/tests/fixtures/confirmed-bodies.json')['DD-839'];
  // 片段只含 R1，在两侧的空行补齐 S1 引用的其余编号，保留回读行号。
  const body = lines => lines.join('\n').replace('## Business Flow\n\n', '## Business Flow\nT1 T3 R4 R5 R6\n');
  const confirmedText = body(sample.confirmed);
  const planBytes = fs.readFileSync(require.resolve('../../spec-preview/tests/fixtures/plan.json'));
  const published = body(sample.published).replace('{sha256}', hash(planBytes)).replace('{specSha256}', hash(confirmedText));
  const text = ticket('01', {
    Owns: 'T1 T3 R1 R4 R5 R6', Preview: 'task-note submit-note persist-note', 'Blocked by': 'None',
  });
  const check = (spec, tickets) => checkTickets(spec, tickets, false, { planBytes, confirmedText });
  const lines = check(published, text);
  assert.deepEqual(lines.filter(([level]) => level === 'error'), []);
  assert.ok(lines.some(([, rule, detail]) => rule === 'waves' && detail === '1:01'));

  const then = sample.published[8].split('|')[5];
  const rejected = check(published.replace(then, ' 详情清空 '), '');
  assert.deepEqual(rejected.map(([level, rule]) => [level, rule]), [['error', 'spec-drift']]);
  assert.match(rejected[0][2], /SpecBodyDrift.*第 9 行.*Testing Decisions.*S1/);
});

test('Preview 只在启用时读取票头。不同分隔符均可用，同一张票内重复 id 只算一票', () => {
  const full = draft({ '01': { ...GOOD['01'], '**Preview**': 'page, step、field api page' } });
  const text = `${full}### What to build\n- Preview: unrelated-prose\n`;
  assert.deepEqual(previewErrors(text), []);
  const repeated = `${draft()}- Preview: unknown-id\n- Preview: other-id\n`;
  assert.deepEqual(checkTickets(SPEC, repeated), checkTickets(SPEC, draft()));
});

test('Preview 定位漏认领、跨票重复和未知 id', () => {
  const text = draft({
    '01': { ...GOOD['01'], Preview: 'page, step' },
    '02': { ...GOOD['02'], Preview: 'page、api extra' },
  });
  const errors = previewErrors(text);
  const items = errors.map(([, rule, message]) => `${rule} ${message.split(' ')[0]}`).sort();
  assert.deepEqual(items, ['preview-duplicate page', 'preview-uncovered field', 'preview-unknown extra']);
  assert.match(errors.find(([, rule]) => rule === 'preview-duplicate')[2], /01.*02/);
  assert.match(errors.find(([, rule]) => rule === 'preview-unknown')[2], /02/);
});

test('锁缺失、放错章节、版本或双摘要不符时只报 preview-lock 并指出原因', () => {
  const cases = [
    [SPEC, confirmed, /Preview/],
    [confirmed.confirmedText.replace('## Dependencies', `${lockFor(confirmed.confirmedText)}\n## Dependencies`), confirmed, /Dependencies/],
    [lockedSpec.replace(/ sha256:\w+/, ''), confirmed, /BLOCKED.*缺少 sha256/],
    [lockedSpec.replace(/ spec-sha256:.*/, ''), confirmed, /BLOCKED.*spec-sha256/],
    [lockedSpec.replace('v2 sha256:', 'v1 sha256:'), confirmed, /version/],
    [lockedSpec, { ...confirmed, planBytes: Buffer.concat([preview, Buffer.from('\n')]) }, /sha256/],
    [lockedSpec, { ...confirmed, confirmedText: confirmed.confirmedText.trimEnd() }, /spec-sha256/],
    [lockedSpec.replace('下单', '<issue id="1" />'), confirmed, /WrongChannel.*GraphQL/],
  ];
  for (const [spec, input, reason] of cases) {
    const lines = checkTickets(spec, '', false, input);
    assert.deepEqual(lines.map(([level, rule]) => [level, rule]), [['error', 'preview-lock']]);
    assert.match(lines[0][2], reason);
  }
});

test('S9 带锁 Spec 缺任一输入时拒绝，旧的单个 Buffer 也不能绕过', () => {
  for (const input of [undefined, preview, { planBytes: preview }, { confirmedText: confirmed.confirmedText }]) {
    const lines = checkTickets(lockedSpec, '', true, input);
    assert.deepEqual(lines.map(([level, rule]) => [level, rule]), [['error', 'preview-required']]);
  }
  const broken = lockedSpec.replace(/ sha256:\w+/, '');
  assert.deepEqual(checkTickets(broken, '').map(([, rule]) => rule), ['preview-required']);
});

test('CLI 两种选项顺序都执行场景与预览检查，S9 缺任一选项时只报 preview-required', (t) => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'check-tickets-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'plan-v2.json');
  const original = path.join(directory, 'spec-draft-v2.md');
  const specPath = path.join(directory, 'spec.md');
  const ticketsPath = path.join(directory, 'tickets.md');
  fs.writeFileSync(source, preview);
  const spec = stopTurn('spec.md');
  fs.writeFileSync(original, spec);
  fs.writeFileSync(specPath, spec.replace('## Dependencies\n', `## Dependencies\n${lockFor(spec)}\n`));
  fs.writeFileSync(ticketsPath, stopTurn('ticket.md').replace('### What to build', '- Preview: page step field api\n\n### What to build'));
  const cli = require.resolve('../scripts/check-tickets.js');
  const run = options => spawnSync(process.execPath, [cli, ...options, specPath, ticketsPath], { encoding: 'utf8' });
  for (const options of [[], ['--preview', source], ['--confirmed', original]]) {
    const result = run(options);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^error\tpreview-required\t[^\n]+\n$/);
  }
  const scopes = [
    ['--require-scenarios', '--preview', source, '--confirmed', original],
    ['--confirmed', original, '--preview', source, '--require-scenarios'],
  ];
  for (const options of scopes) {
    const result = run(options);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^info\twaves\t1:TURN-1$/m);
    assert.match(result.stdout, /^ok$/m);
  }
  fs.writeFileSync(ticketsPath, stopTurn('ticket.md').replace('- Scenarios: S1\n', ''));
  const result = run(scopes[1]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /^error\tscenario\t/m);
  assert.match(result.stdout, /^error\tpreview-uncovered\tpage /m);
  assert.doesNotMatch(result.stdout, /^ok$/m);
});

test('AEL 薄 MMF 允许无 Business Flow / Testing Decisions 拆票并通过 --require-scenarios', () => {
  const aelSpec = [
    '## Problem Statement',
    '提供 CLI 校验能力。',
    '',
    '## Done Means',
    '- `done means npm test 退出 0`',
    '',
    '## Dependencies',
    '- Repo: my-skills',
    '- AEL: .ael/changes/mmf-1.k',
    '- UI: none',
    '- Blocked by: None',
    '- Blocks: None',
  ].join('\n');
  const aelTickets = [
    '## DD-1: 实现校验入口',
    'Kind: behavior',
    'Modules: checker',
    'Blocked by: None',
    '### What to build',
    '按 .ael/ 边界实现 CLI 校验。',
    '### Acceptance criteria',
    '- [ ] npm test 退出 0',
  ].join('\n');
  const lines = checkTickets(aelSpec, aelTickets, true);
  assert.deepEqual(lines.filter(([level]) => level === 'error'), [], JSON.stringify(lines));
  assert.ok(lines.some(([level, rule, msg]) => level === 'info' && rule === 'waves' && msg === '1:DD-1'));
});
