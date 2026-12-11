#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: scripts/check-skills.js
//   INPUT: 仓库根目录（默认本脚本上一级）；skills/*/ 下的 .md；sync-upstream-skills 来源清单
//   OUTPUT: 每个问题一行 "<error|known>\t<文件>\t<说明>"；有 error 时退出 1
//   POS: L1 验证列“Skill 校验”的命令；只读，不改任何文件
//   TEST: node --test test/check-skills.test.js
// L5
//   PARAM: 链接 = 代码块外、非 URL、非锚点、含 . 或 / 的 ](目标)
//   FAIL: name 不等于目录名、缺 description、相对链接指向的文件不存在 → error
//   FAIL: 来源清单 knownBrokenLinks 里登记的链接已能解析 → error（登记过期）
//   FAIL: .md 里手写 `herdr agent start … --kind` → error（harness 与模型只由配置解析）
//   FAIL: 自有 Skill 目录存在第二份说明 README.md → error（唯一公开合同是 SKILL.md）
//   FAIL: 自有 Skill 引导写 ADR 但未引用 adr-gate.md 前置闸门 → error
//   FAIL: docs/adr/NNNN-*.md 缺合法 Status:（superseded 须指明取代编号）或 4 位编号重号 → error
//   FAIL: 非上游快照的 AGENTS.md 缺少内容为 `@AGENTS.md` 的同目录 CLAUDE.md → error
//   FAIL: 根 AGENTS.md 的 `repo://` 指针指向不存在路径 → error
// L6
//   CHAIN: 上游快照的正文由来源清单哈希锁定，本仓不改；它的断链登记在
//          该 Skill 条目的 knownBrokenLinks 里，只报告为 known，新断链照样失败
// ==========================================================================
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const skillsDir = path.join(root, "skills");
const manifest = path.join(skillsDir, "sync-upstream-skills/references/sources.json");

// 来源清单里的上游快照集合与已知断链：skill 名 → 链接集合
function manifestInfo() {
  if (!fs.existsSync(manifest)) return { snapshots: new Set(), known: new Map() };
  const { sources } = JSON.parse(fs.readFileSync(manifest, "utf8"));
  const skills = sources.flatMap((s) => s.skills);
  return {
    snapshots: new Set(skills.map((k) => k.name)),
    known: new Map(skills.map((k) => [k.name, new Set(k.knownBrokenLinks || [])])),
  };
}

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return {};
  return Object.fromEntries(m[1].split("\n").map((l) => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2].trim()]));
}

function mdFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => path.join(e.parentPath, e.name));
}

// 代码块外的相对链接目标，去掉锚点；不含 . 或 / 的目标（如 url）是模板占位符
function relativeLinks(text) {
  const prose = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  return [...prose.matchAll(/\]\(([^)\s]+)/g)].map((m) => m[1])
    .filter((t) => !/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(t) && /[./]/.test(t))
    .map((t) => t.split("#")[0]).filter(Boolean);
}

// lane 启动参数只由 model_config.py 生成；文档里照抄的启动命令会绕过模型配置
const HAND_START = /herdr agent start\b[^\n]*--kind/;
const ADR_WRITE_GUIDE = /(?:写或改|新建|创建|写入)\s*ADR|^\s*-\s*`docs\/adr\/`/m;
const ADR_STATUS_RE = /^Status:[ \t]*(?:proposed|accepted|rejected|superseded \(by ADR \d{4}\))[ \t]*$/;

function checkSkill(name, isSnapshot, known, report) {
  const dir = path.join(skillsDir, name);
  const skillText = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
  const fm = frontmatter(skillText);
  const rel = `skills/${name}/SKILL.md`;
  if (fm.name !== name) report("error", rel, `name 是 ${fm.name || "空"}，应等于目录名 ${name}`);
  if (!fm.description) report("error", rel, "缺 description");
  if (!isSnapshot && fs.existsSync(path.join(dir, "README.md"))) {
    report("error", `skills/${name}/README.md`, "自有 Skill 不建第二份说明 README.md；运行时行为归 SKILL.md");
  }
  if (!isSnapshot && ADR_WRITE_GUIDE.test(skillText) && !skillText.includes("adr-gate.md")) {
    report("error", rel, "引导写入 docs/adr/ 但缺少 adr-gate.md 前置闸门引用");
  }
  const seen = new Set();
  for (const file of mdFiles(dir)) {
    const text = fs.readFileSync(file, "utf8");
    if (HAND_START.test(text)) {
      report("error", path.relative(root, file), "手写 herdr agent start --kind；改用 herdr-autopilot 的 launch 或 delivery-pipeline-herdr 的 dispatch");
    }
    for (const link of relativeLinks(text)) {
      if (fs.existsSync(path.resolve(path.dirname(file), link))) continue;
      seen.add(link);
      report(known.has(link) ? "known" : "error", path.relative(root, file), `断链 ${link}`);
    }
  }
  for (const link of known) if (!seen.has(link)) report("error", rel, `knownBrokenLinks 已过期：${link}`);
}

function checkRepoGuards(snapshots, report) {
  const rootAgents = path.join(root, "AGENTS.md");
  if (!fs.existsSync(rootAgents)) return;
  const text = fs.readFileSync(rootAgents, "utf8");
  for (const [, target] of text.matchAll(/repo:\/\/([A-Za-z0-9._/-]+)/g)) {
    if (!fs.existsSync(path.join(root, target))) report("error", "AGENTS.md", `悬空指针 repo://${target}`);
  }
  const skip = new Set([".git", "node_modules", ".tmp"]);
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        const rel = path.relative(skillsDir, full);
        if (!rel.startsWith("..") && snapshots.has(rel.split(path.sep)[0])) continue;
        walk(full);
      } else if (e.name === "AGENTS.md") {
        const sibling = path.join(dir, "CLAUDE.md");
        const content = fs.existsSync(sibling) ? fs.readFileSync(sibling, "utf8").trim() : "";
        if (content !== "@AGENTS.md") report("error", path.relative(root, full), "同目录缺少内容为 @AGENTS.md 的 CLAUDE.md");
      }
    }
  };
  walk(root);
}

function checkAdrFiles(report) {
  const adrDir = path.join(root, "docs/adr");
  if (!fs.existsSync(adrDir)) return;
  const seen = new Map();
  const files = fs.readdirSync(adrDir).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
  for (const file of files) {
    const num = file.slice(0, 4);
    const rel = `docs/adr/${file}`;
    if (seen.has(num)) report("error", rel, `ADR 编号重号 ${num}：与 ${seen.get(num)} 冲突`);
    else seen.set(num, file);
    const text = fs.readFileSync(path.join(adrDir, file), "utf8");
    const statuses = text.split(/\r?\n/).filter((line) => line.startsWith("Status:"));
    if (statuses.length !== 1 || !ADR_STATUS_RE.test(statuses[0])) {
      report("error", rel, "缺少合法 Status: 行（须为 proposed | accepted | superseded (by ADR NNNN) | rejected）");
    }
  }
}

function main() {
  const { snapshots, known } = manifestInfo();
  let errors = 0;
  const report = (level, file, msg) => {
    if (level === "error") errors++;
    console.log(`${level}\t${file}\t${msg}`);
  };
  const names = fs.readdirSync(skillsDir).filter((n) => fs.existsSync(path.join(skillsDir, n, "SKILL.md")));
  for (const name of names) checkSkill(name, snapshots.has(name), known.get(name) || new Set(), report);
  checkRepoGuards(snapshots, report);
  checkAdrFiles(report);
  console.log(`checked ${names.length} skills, ${errors} errors`);
  process.exit(errors ? 1 : 0);
}

main();
