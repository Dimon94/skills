#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: skills/to-mmf/scripts/check-mmf.js
//   INPUT: 一份 MMF / Spec 草稿（Markdown 文件路径；缺省读 stdin）
//   OUTPUT: 每个问题一行 "error\t<规则>\t<说明>"，有问题退出 1；无问题打印 ok 退出 0
//   POS: to-mmf 第 6 步发布前的确定性核对；只读，不改文件、不访问 tracker
//   DEPS: 锁行识别与代码块边界归 spec-preview 的 inspectPreviewLock。
//   EXPORT: checkSpec、checkMmf、splitSections、ids、readScenarios、readPreviewLock、hasAelContract；to-tickets 复用解析函数读取同一份 MMF/Spec
//   INPUT: 新建 MMF 用 --require-scenarios（声明 AEL: 时允许省略散文版 Testing Decisions）；缺省仍可读历史正文
//   INPUT: 写入锁定行后的发布检查用 --require-preview
//   INPUT: 发布后读回用 --parent <读回的原生父项>，父项为空传 ''；缺省不查父项
//   TEST: node --test skills/to-mmf/tests/check-mmf.test.js
// L5
//   PARAM: 模式判定 = 含 "## Done Means" 且 Dependencies 含 AEL: 时按 AEL 薄 MMF 检查；仅含 "## Done Means" 按弹性 Spec 检查；否则按存量 9 节 Spec 检查
//   PARAM: 存量 9 节 = 模板的九个 "## " 标题，按模板顺序
//   PARAM: AEL 薄 MMF 必填节 = Problem Statement、Done Means、Dependencies（Testing Decisions / Business Flow 可省，交由 .ael/ + ael check 校验）
//   PARAM: 弹性 Spec 必填节 = Problem Statement、Done Means、Testing Decisions、Dependencies（按规范相对顺序；Solution、Business Flow、User Stories、Implementation Decisions、Out of Scope、Further Notes 按需挂载）
//   PARAM: Done Means = 至少一条非空可执行完成谓词（`done means ...` 或非空列表/验收项）
//   PARAM: 阻塞边 = Dependencies 节以 Blocked by / Blocks 加冒号开头的行，值可为“无”
//   PARAM: T/R 定义 = Business Flow 节出现的 T<n>/R<n>；该节写 N/A 或弹性模式下省略时可为空
//   PARAM: owner 行 = Implementation Decisions 里以 Owns/Owner/拥有 加冒号开头的行，
//          取冒号后到 Participants/参与 之前的 T/R 编号与状态 id；T1–T3 展开为区间
//   PARAM: 状态 id = Business Flow 里 `state "…" as <id>` 的 id 与 `a --> b` 两端，不含 [*]
//   FAIL: 缺章节或顺序错 → sections
//   FAIL: 弹性模式 Done Means 空白或无可执行完成谓词 → done-means
//   FAIL: Dependencies 节缺 Blocked by: 或 Blocks: 行 → dependencies
//   FAIL: 弹性模式 Dependencies 既无 UI: 声明也无合法 Preview: 双锁行；或声明 UI: none 但正文命中 UI 视图/界面信号；或声明含 UI 但缺双锁/确认哈希 → ui-gate
//   FAIL: 给了 --require-preview，Dependencies 缺合法的 Preview: v<N> sha256:<64 位小写十六进制> spec-sha256:<64 位小写十六进制> 行 → preview
//   FAIL: 存量模式 Business Flow 既无 T/R 也无 N/A → business-flow
//   FAIL: T/R 没有 owner 行或出现在多条 owner 行 → owner
//   FAIL: 状态 id 没有 owner 行或出现在多条 owner 行 → state
//   FAIL: T/R 未出现在 Testing Decisions → testing
//   FAIL: 其他节引用了 Business Flow 未定义的 T/R → undefined
//   FAIL: 场景表缺列、缺值、标识重复、covers 缺失或引用未定义 T/R → scenario
//   FAIL: 正文含仓库文件路径（src/… 或带源码扩展名的相对路径）→ path
//   PARAM: Epic 行 = Dependencies 节以 Epic 加冒号开头的行；父项与 Epic 都按 issue key（如 JB-512）比较，无 key 时比原值
//   FAIL: 给了 --parent，正文有 Epic 行，读回父项为空或不是该 Epic → parent（正文链接只生成 related，不是父子关系）
// ==========================================================================
const fs = require("node:fs");
const { inspectPreviewLock } = require("../../spec-preview/lib/confirmed-body.cjs");

const LEGACY_SECTIONS = [
  "Problem Statement",
  "Solution",
  "Business Flow",
  "User Stories",
  "Implementation Decisions",
  "Testing Decisions",
  "Dependencies",
  "Out of Scope",
  "Further Notes",
];
const ELASTIC_ORDER = [
  "Problem Statement",
  "Solution",
  "Done Means",
  "Business Flow",
  "User Stories",
  "Implementation Decisions",
  "Testing Decisions",
  "Dependencies",
  "Out of Scope",
  "Further Notes",
];
const ELASTIC_REQUIRED = [
  "Problem Statement",
  "Done Means",
  "Testing Decisions",
  "Dependencies",
];
const AEL_THIN_REQUIRED = [
  "Problem Statement",
  "Done Means",
  "Dependencies",
];
const AEL_RAW_LINE = /^[\s>*-]*`?\**AEL\**`?\s*[:：]\**\s*(.+?)\s*$/i;
const AEL_PATH_TOKEN = /^`?(\.ael(?:\/[^\s`（）()—–]*)?)`?(?:$|[\s（(—–])/i;
const EDGE_LINE = /^[\s>*-]*`?\**(Blocked by|Blocks)\**`?\s*[:：]/;
const UI_LINE = /^[\s>*-]*`?\**UI\**`?\s*[:：]\**\s*`?(.+?)`?\s*$/i;
const UI_NONE = /^none(?:\b|[\s（(—–-]|$)/i;
const UI_CONFIRMED = /\bconfirmed\b.*sha256:[0-9a-f]{64}\b/i;
const UI_NEGATION = /(?:不改|不修改|不涉及|无\s*UI|跳过.*UI|不含.*(?:UI|界面|视图)|omit|no\s+ui\b)/i;
const UI_SIGNAL = /(?:控制台[^\n]{0,16}视图|新增[^\n]{0,16}(?:只读)?[^\n]{0,8}视图|主槽位[^\n]{0,16}(?:视图|导航)|(?:前端|界面|页面)[^\n]{0,12}(?:视图|组件|布局|交互|改动)|UI\s*(?:视图|页面|改动|原型|组件))/i;
const ID = /\b([TR])(\d+)\b/g;
const RANGE = /\b([TR])(\d+)\s*[–-]\s*\1?(\d+)\b/g;
const OWNER_LINE = /^[\s>*-]*\**(Owns|Owner|拥有)\**\s*[:：]\**(.*)$/;
const STATE_ALIAS = /^\s*state\s+"[^"]*"\s+as\s+([^\s{]+)/;
const ARROW = /^\s*([^\s:]+)\s*-->\s*([^\s:]+)/;
const TOKEN = /[\s,，、;；:：。`*]+/;
const PATH = /(?:^|[\s(`'"])((?:src|app|lib|scripts|packages|apps)\/[\w./-]+|(?:[\w.-]+\/)+[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|sql|swift|kt|vue|css))\b/gm;

// ---- 切分 ---------------------------------------------------------------
function splitSections(text, headingPrefix = '## ') {
  const out = new Map();
  let current = null;
  for (const line of text.split("\n")) {
    if (line.startsWith(headingPrefix)) out.set((current = line.slice(headingPrefix.length).trimEnd()), []);
    else if (current) out.get(current).push(line);
  }
  return new Map([...out].map(([name, lines]) => [name, lines.join("\n")]));
}

function ids(text) {
  const found = new Set();
  for (const [, kind, from, to] of text.matchAll(RANGE))
    for (let n = Number(from); n <= Number(to); n++) found.add(kind + n);
  for (const [, kind, n] of text.matchAll(ID)) found.add(kind + Number(n));
  return found;
}


// ---- Testing Decisions 场景表 -------------------------------------------
const COLUMNS = ['id', 'covers', 'given', 'when', 'then', 'source', 'seam'];

function cells(line) {
  return line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
}

function readRow(row, flow, scenarios, covered) {
  const [id, covers] = row;
  const missing = COLUMNS.filter((_, index) => !row[index]);
  if (row.length !== COLUMNS.length || missing.length) {
    return [['scenario', `场景 ${id || '（无 id）'} 行不完整：${missing.join(', ') || '列数不符'}`]];
  }
  const errors = [];
  if (scenarios.has(id)) errors.push(['scenario', `场景 ${id} 定义多次`]);
  const references = ids(covers);
  const remainder = covers.replace(RANGE, '').replace(ID, '').replace(/[,，、\s]/g, '');
  if ((!references.size || remainder) && !(covers === 'N/A' && flow.size === 0)) errors.push(['scenario', `${id} 的 covers 需要 T/R：${covers}`]);
  for (const ref of references) {
    if (!flow.has(ref)) errors.push(['scenario', `${id} 的 covers 引用未定义的 ${ref}`]);
    covered.add(ref);
  }
  scenarios.set(id, references);
  return errors;
}

// L4：从 Testing Decisions 读场景 id → covers，连同结构诊断交给两端检查器。
// 历史正文没有场景表时可读回；required 用于新草稿的发布前核对。
function readScenarios(sections, required = false) {
  const testing = sections.get('Testing Decisions') || '';
  const flow = ids(sections.get('Business Flow') || '');
  const scenarios = new Map();
  const covered = new Set();
  const errors = [];
  let present = false;
  for (const [table] of testing.matchAll(/^(?:[ \t]*\|[^\n]*(?:\n|$))+/gm)) {
    const [header, divider, ...rows] = table.trim().split('\n').map(cells);
    if (!header.includes('covers') && !['given', 'when', 'then'].every(name => header.includes(name))) continue;
    present = true;
    if (header.join() !== COLUMNS.join() || divider?.length !== COLUMNS.length || !divider.every(cell => /^:?-+:?$/.test(cell))) {
      errors.push(['scenario', `场景表需要 Markdown 表头 ${COLUMNS.join(', ')}`]);
      continue;
    }
    for (const row of rows) errors.push(...readRow(row, flow, scenarios, covered));
  }
  if (present || required) {
    if (!scenarios.size) errors.push(['scenario', 'Testing Decisions 缺少完整的场景行']);
    for (const ref of flow) if (!covered.has(ref)) errors.push(['scenario', `${ref} 没有场景覆盖`]);
  }
  return { present, scenarios, errors };
}

// ---- 规则 ---------------------------------------------------------------
const isElasticSpec = (sections) => sections.has("Done Means");
const readAelRaw = (sections) =>
  (sections.get("Dependencies") || "")
    .split("\n")
    .map((line) => AEL_RAW_LINE.exec(line)?.[1]?.trim())
    .find(Boolean) || null;
const readAelPath = (sections) => {
  const raw = readAelRaw(sections);
  return raw ? AEL_PATH_TOKEN.exec(raw)?.[1] || null : null;
};
const hasAelContract = (sections) => Boolean(readAelPath(sections));
function checkAelLine(sections) {
  if (!sections.has("Dependencies")) return [];
  const raw = readAelRaw(sections);
  if (!raw || AEL_PATH_TOKEN.test(raw)) return [];
  return [["ael", `Dependencies 的 AEL: 须指向 .ael/ 或 .ael/changes/<mmf>.k（可附括号说明），当前为：${raw}`]];
}
const readUiGate = (sections) => {
  const uiValue = (sections.get("Dependencies") || "")
    .split("\n")
    .map((line) => UI_LINE.exec(line)?.[1]?.trim())
    .find(Boolean);
  if (!uiValue) return null;
  if (UI_NONE.test(uiValue)) return { hasUi: false, uiBaselineSha: null, raw: uiValue };
  const sha = UI_CONFIRMED.test(uiValue) ? uiValue.match(/sha256:([0-9a-f]{64})\b/i)?.[1] || null : null;
  return { hasUi: true, uiBaselineSha: sha, raw: uiValue };
};

function checkSections(sections) {
  const elastic = isElasticSpec(sections);
  const order = elastic ? ELASTIC_ORDER : LEGACY_SECTIONS;
  const required = elastic ? (hasAelContract(sections) ? AEL_THIN_REQUIRED : ELASTIC_REQUIRED) : LEGACY_SECTIONS;
  const present = [...sections.keys()].filter((name) => order.includes(name));
  const missing = required.filter((name) => !sections.has(name));
  const ordered = present.join("|") === order.filter((n) => sections.has(n)).join("|");
  return [
    ...missing.map((name) => ["sections", `缺少章节 ## ${name}`]),
    ...(ordered ? [] : [["sections", `章节顺序应为：${order.join(" → ")}`]]),
  ];
}

function checkDoneMeans(sections) {
  if (!isElasticSpec(sections)) return [];
  const lines = (sections.get("Done Means") || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("<!--"));
  const hasPredicate = lines.some((line) => /\bdone\s+means\b/i.test(line));
  if (!lines.length || !hasPredicate) {
    return [["done-means", "Done Means 至少需要一条可执行完成谓词（包含 done means ...）"]];
  }
  return [];
}

function checkDependencies(sections) {
  if (!sections.has("Dependencies")) return [];
  const found = new Set(sections.get("Dependencies").split("\n").map((line) => EDGE_LINE.exec(line)?.[1]));
  return ["Blocked by", "Blocks"]
    .filter((label) => !found.has(label))
    .map((label) => ["dependencies", `Dependencies 缺少 ${label}: 行；没有边写“无”和依据`]);
}

function readPreviewLock(sections) {
  // 保留标题这行上下文，紧跟标题的缩进锁行和空行后的代码示例含义不同。
  return inspectPreviewLock(`## Dependencies\n${sections.get("Dependencies") || ""}`)?.lock;
}

function checkPreview(sections) {
  const lock = readPreviewLock(sections);
  return lock?.specSha256
    ? []
    : [["preview", "请在 Dependencies 节写入 confirm 输出的双锁行 Preview: v<N> sha256:<64 位小写十六进制> spec-sha256:<64 位小写十六进制>"]];
}

function detectUiSignal(sections) {
  const scope = ["Problem Statement", "Solution", "Done Means", "User Stories", "Implementation Decisions", "Testing Decisions"];
  for (const name of scope) {
    const body = sections.get(name);
    if (!body) continue;
    for (const line of body.split("\n")) {
      if (UI_NEGATION.test(line)) continue;
      const match = UI_SIGNAL.exec(line);
      if (match) return `${name} 命中「${match[0]}」`;
    }
  }
  return null;
}

function checkUiGate(sections) {
  if (!isElasticSpec(sections) || !sections.has("Dependencies")) return [];
  const lock = readPreviewLock(sections);
  if (lock?.specSha256) return [];
  const uiValue = (sections.get("Dependencies") || "")
    .split("\n")
    .map((line) => UI_LINE.exec(line)?.[1]?.trim())
    .find(Boolean);
  if (!uiValue) {
    return [["ui-gate", "弹性 Spec 须在 Dependencies 声明 UI: none（纯后端/CLI）或附已确认的 Preview: 双锁行 / UI: confirmed <ref> sha256:<64 位十六进制>"]];
  }
  if (UI_CONFIRMED.test(uiValue)) return [];
  if (UI_NONE.test(uiValue)) {
    const signal = detectUiSignal(sections);
    return signal
      ? [["ui-gate", `Dependencies 声明了 UI: none，但 ${signal}；含 UI 改动须经 prototype/UI.md + smyw 确认并附 Preview: 双锁行或 UI: confirmed <ref> sha256:<64 位十六进制>`]]
      : [];
  }
  return [["ui-gate", `Dependencies 声明了 UI: ${uiValue}，但缺少有效 Preview: 双锁行或 UI: confirmed <ref> sha256:<64 位十六进制>`]];
}

function states(flow) {
  const found = new Set();
  for (const line of flow.split("\n")) {
    const names = [STATE_ALIAS.exec(line)?.[1], ...(ARROW.exec(line)?.slice(1) || [])];
    for (const name of names) if (name && name !== "[*]") found.add(name);
  }
  return found;
}

// 每个 T/R 编号和每个状态 token（键加 state: 前缀）出现在几条 owner 行
function ownerCounts(decisions) {
  const counts = new Map();
  const bump = (key) => counts.set(key, (counts.get(key) || 0) + 1);
  for (const line of decisions.split("\n")) {
    const match = OWNER_LINE.exec(line);
    if (!match) continue;
    const owned = match[2].split(/Participants|参与/)[0];
    for (const id of ids(owned)) bump(id);
    for (const token of new Set(owned.split(TOKEN).filter(Boolean))) bump(`state:${token}`);
  }
  return counts;
}

function checkTraceability(sections) {
  if (isElasticSpec(sections) && !sections.has("Business Flow")) return [];
  const flow = sections.get("Business Flow") || "";
  const defined = ids(flow);
  if (defined.size === 0)
    return /N\/A/.test(flow) ? [] : [["business-flow", "Business Flow 既没有 T/R 编号，也没有写 N/A 和理由"]];
  const decisions = sections.get("Implementation Decisions") || "";
  const testing = ids(sections.get("Testing Decisions") || "");
  const owners = ownerCounts(decisions);
  const used = new Set([...ids(decisions), ...testing]);
  const errors = [];
  for (const id of defined) {
    const count = owners.get(id) || 0;
    if (count !== 1) errors.push(["owner", `${id} 应恰好出现在一条 Owns: 行，实际 ${count} 条`]);
    if (!testing.has(id)) errors.push(["testing", `${id} 未出现在 Testing Decisions`]);
  }
  for (const state of states(flow)) {
    const count = owners.get(`state:${state}`) || 0;
    if (count !== 1) errors.push(["state", `${state} 应恰好出现在一条 Owns: 行，实际 ${count} 条`]);
  }
  for (const id of used)
    if (!defined.has(id)) errors.push(["undefined", `${id} 未在 Business Flow 定义`]);
  return errors;
}

function checkPaths(text) {
  const prose = text.replace(/https?:\/\/\S+/g, "");
  return [...new Set([...prose.matchAll(PATH)].map((m) => m[1]))].map((p) => [
    "path",
    `Spec 不写文件路径：${p}`,
  ]);
}

// ---- 读回父项 -------------------------------------------------------------
// parent 为 undefined 表示草稿核对，不查；空串表示读回到的父项为空。
const EPIC_LINE = /^[\s>*-]*`?\**Epic\**`?\s*[:：]\s*(\S+)/;
const issueKey = (value) => /\b[A-Z][A-Z0-9]*-\d+\b/.exec(value)?.[0] || value.trim();

function checkParent(sections, parent) {
  if (parent === undefined) return [];
  const lines = (sections.get("Dependencies") || "").split("\n");
  const epic = lines.map((line) => EPIC_LINE.exec(line)?.[1]).find(Boolean);
  if (!epic || issueKey(parent) === issueKey(epic)) return [];
  return [["parent", `Epic 下的 Spec 必须以 Epic 为原生父项：正文 Epic: ${epic}，读回父项${parent ? ` ${parent}` : "为空"}`]];
}

function checkSpec(text, requireScenarios = false, parent, requirePreview = false) {
  const sections = splitSections(text);
  const needScenarioTable = requireScenarios && !(isElasticSpec(sections) && hasAelContract(sections));
  return [...checkSections(sections), ...checkDoneMeans(sections), ...checkDependencies(sections), ...checkAelLine(sections), ...checkUiGate(sections), ...checkTraceability(sections), ...readScenarios(sections, needScenarioTable).errors,
    ...checkPaths(text), ...checkParent(sections, parent), ...(requirePreview ? checkPreview(sections) : [])];
}

// ---- 入口 ---------------------------------------------------------------
if (require.main === module) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--parent');
  const parent = at < 0 ? undefined : args.splice(at, 2)[1] ?? '';
  const flags = ['--require-scenarios', '--require-preview'];
  const source = fs.readFileSync(args.find(arg => !flags.includes(arg)) || 0, 'utf8');
  const errors = checkSpec(source, args.includes('--require-scenarios'), parent, args.includes('--require-preview'));
  for (const [rule, message] of errors) console.log(`error\t${rule}\t${message}`);
  if (errors.length === 0) console.log("ok");
  process.exitCode = errors.length ? 1 : 0;
}

module.exports = { checkSpec, checkMmf: checkSpec, splitSections, ids, readScenarios, readPreviewLock, isElasticSpec, readAelPath, hasAelContract, readUiGate };
