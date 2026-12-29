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
//   FAIL: name 不等于目录名、缺 description、frontmatter YAML 语法非法（如未加引号标量含 `: ` 或 ` #`）、相对链接指向的文件不存在 → error
//   FAIL: 来源清单 knownBrokenLinks 里登记的链接已能解析 → error（登记过期）
//   FAIL: .md 里手写 `herdr agent start … --kind` → error（harness 与模型只由配置解析）
//   FAIL: 自有 Skill 目录存在第二份说明 README.md → error（唯一公开合同是 SKILL.md）
//   FAIL: 自有 Skill 引导写 ADR 或写入 docs/research/ → error（独立 ADR 与仓内静态调研已弃用）
//   FAIL: 仓库存在已弃用的 docs/adr/ 目录 → error
//   FAIL: 编排 Skill/脚本残留旧双轴 `--axis <standards|spec>`（缺 `verifier`）、无条件 `经 smyw 打开 Spec 预览`、旧 `spec_signoff`/`spec-align` 或退役的 `spec-preview` 双锁流程 → error
//   FAIL: 非上游快照的 AGENTS.md 缺少内容为 `@AGENTS.md` 的同目录 CLAUDE.md → error
//   FAIL: 根 AGENTS.md 的 `repo://` 指针指向不存在路径 → error
//   FAIL: 非快照、非豁免 Skill 正文含中文叙述（frontmatter / 代码块 / inline code 外）或命中 termbase.json 无歧义 avoid 词 → error
//   FAIL: 非快照 Skill 的站内/跨文件 `#anchor` 指向不存在标题 → error
//   FAIL: 全仓验证记录缺失、无效、指纹过期或覆盖与支撑路径存在未提交改动 → error
// L6
//   CHAIN: 上游快照的正文由来源清单哈希锁定，本仓不改；它的断链登记在
//          该 Skill 条目的 knownBrokenLinks 里，只报告为 known，新断链照样失败
// ==========================================================================
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const skillsDir = path.join(root, "skills");
const manifest = path.join(skillsDir, "sync-upstream-skills/references/sources.json");
const termbaseFile = path.join(root, "docs/terminology/termbase.json");

function loadTermbase() {
  if (!fs.existsSync(termbaseFile)) return { exempt: new Set(), rules: [] };
  const tb = JSON.parse(fs.readFileSync(termbaseFile, "utf8"));
  const exempt = new Set((tb.policy && tb.policy.exemptSkills) || []);
  const rules = [];
  for (const e of tb.entries || []) {
    if (e.disambiguate) continue;
    for (const av of e.avoid || []) rules.push({ avoid: av, canonical: e.canonical });
  }
  rules.sort((a, b) => b.avoid.length - a.avoid.length);
  return { exempt, rules };
}

function githubSlug(headingText) {
  return headingText
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

const headingSlugCache = new Map();
function headingSlugsFor(filePath) {
  if (headingSlugCache.has(filePath)) return headingSlugCache.get(filePath);
  const slugs = new Set();
  const counts = new Map();
  const text = fs.readFileSync(filePath, "utf8");
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = /^#{1,6}\s+(.+)$/.exec(line);
    if (!m) continue;
    const base = githubSlug(m[1]);
    if (!base) continue;
    const n = counts.get(base) || 0;
    slugs.add(n === 0 ? base : `${base}-${n}`);
    counts.set(base, n + 1);
  }
  headingSlugCache.set(filePath, slugs);
  return slugs;
}

function stripProtectedForLint(text) {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const out = [];
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    out.push(line.replace(/`[^`\n]*`|\]\([^)\n]*\)|https?:\/\/[^\s)<>]+|repo:\/\/[A-Za-z0-9._/-]+/g, " "));
  }
  return out.join("\n");
}

function anchorLinks(text) {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const links = [];
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const clean = line.replace(/`[^`\n]*`/g, "");
    for (const m of clean.matchAll(/\]\(([^)\s#]*)#([^)\s]+)\)/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(m[1])) continue;
      links.push({ target: m[1], anchor: m[2] });
    }
  }
  return links;
}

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

function isQuotedYamlScalar(val) {
  if (val.length < 2) return false;
  if (val.startsWith("\"") && val.endsWith("\"")) return !val.slice(0, -1).endsWith("\\");
  if (val.startsWith("'") && val.endsWith("'")) return true;
  return false;
}

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return { fields: {}, errors: [] };
  const fields = {};
  const errors = [];
  let inBlockScalarIndent = -1;
  for (const [idx, line] of m[1].split(/\r?\n/).entries()) {
    const lineNo = idx + 2;
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^\t/.test(line)) {
      errors.push(`frontmatter 第 ${lineNo} 行含 Tab 缩进，YAML 禁止 Tab 缩进`);
      continue;
    }
    const indent = line.match(/^ */)[0].length;
    if (inBlockScalarIndent >= 0) {
      if (indent > inBlockScalarIndent) continue;
      inBlockScalarIndent = -1;
    }
    const km = /^([a-zA-Z0-9_-]+):(.*)$/.exec(line.slice(indent));
    if (!km) continue;
    const key = km[1];
    const val = km[2].trim();
    if (indent === 0) {
      fields[key] = isQuotedYamlScalar(val) ? val.slice(1, -1) : val;
    }
    if (!val) continue;
    if (/^[|>][+-]?$/.test(val)) {
      inBlockScalarIndent = indent;
      continue;
    }
    if (isQuotedYamlScalar(val)) continue;
    if (val.startsWith("\"") || val.startsWith("'")) {
      errors.push(`frontmatter 第 ${lineNo} 行字段 ${key} 引号未闭合`);
      continue;
    }
    if (/:\s|:$/.test(val)) {
      errors.push(`frontmatter 第 ${lineNo} 行字段 ${key} 未加引号却含 ': ' 或末尾 ':'（YAML 视为嵌套映射导致解析失败），请用双引号包裹`);
    }
    if (/\s#/.test(val)) {
      errors.push(`frontmatter 第 ${lineNo} 行字段 ${key} 未加引号却含 ' #'（YAML 会按注释截断），请用双引号包裹`);
    }
  }
  return { fields, errors };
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

const HAND_START = /herdr agent start\b[^\n]*--kind/;
const NEGATION_RE = /\b(?:never|do not|don't|forbid|forbids|prohibit|prohibits|skip|skipping|deprecated|zero|no)\b|禁止|不得|不要|不再|弃用/i;
const ADR_WRITE_GUIDE = /(?:写或改|新建|创建|写入)\s*ADR|\b(?:write|create|save|add|record)\b[^\n]{0,40}(?:`?docs\/adr\/`?|\bADRs?\b)|^\s*-\s*`docs\/adr\/`/i;
const RESEARCH_WRITE_GUIDE = /(?:写入|保存|新建|创建|落盘)[^\n]{0,20}`?docs\/research\/`?|\b(?:write|create|save|store|put)\b[^\n]{0,40}`?docs\/research\/`?|^\s*-\s*`docs\/research\/`/i;

function hasForbiddenWriteGuide(text, pattern) {
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence || NEGATION_RE.test(line)) continue;
    if (pattern.test(line)) return true;
  }
  return false;
}

function checkSkill(name, isSnapshot, known, termbase, report) {
  const dir = path.join(skillsDir, name);
  const skillText = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
  const { fields: fm, errors: fmErrors } = parseFrontmatter(skillText);
  const rel = `skills/${name}/SKILL.md`;
  for (const err of fmErrors) report("error", rel, err);
  if (fm.name !== name) report("error", rel, `name 是 ${fm.name || "空"}，应等于目录名 ${name}`);
  if (!fm.description) report("error", rel, "缺 description");
  if (!isSnapshot && fs.existsSync(path.join(dir, "README.md"))) {
    report("error", `skills/${name}/README.md`, "自有 Skill 不建第二份说明 README.md；运行时行为归 SKILL.md");
  }
  if (!isSnapshot && hasForbiddenWriteGuide(skillText, ADR_WRITE_GUIDE)) {
    report("error", rel, "禁止引导写入独立 ADR / docs/adr/；Design Rationale 归 Commit-Level Rationale，规则下沉为 Architectural Fitness Function");
  }
  if (!isSnapshot && hasForbiddenWriteGuide(skillText, RESEARCH_WRITE_GUIDE)) {
    report("error", rel, "禁止引导写入仓内 docs/research/；原始调研仅留会话，永久原子笔记路由至统一 Obsidian 知识库");
  }
  const seen = new Set();
  const lintTerms = !isSnapshot && !termbase.exempt.has(name) && termbase.rules.length > 0;
  for (const file of mdFiles(dir)) {
    const text = fs.readFileSync(file, "utf8");
    const relFile = path.relative(root, file);
    const subRel = path.relative(dir, file).split(path.sep).join("/");
    if (HAND_START.test(text)) {
      report("error", relFile, "手写 herdr agent start --kind；改用 herdr-autopilot 的 launch 或 delivery-pipeline-herdr 的 dispatch");
    }
    for (const link of relativeLinks(text)) {
      if (fs.existsSync(path.resolve(path.dirname(file), link))) continue;
      seen.add(link);
      report(known.has(link) ? "known" : "error", relFile, `断链 ${link}`);
    }
    if (!isSnapshot && !subRel.startsWith("tests/fixtures/") && !subRel.startsWith("examples/") && !subRel.startsWith("references/stop-turn/")) {
      for (const { target, anchor } of anchorLinks(text)) {
        const resolved = target ? path.resolve(path.dirname(file), target) : file;
        if (!fs.existsSync(resolved) || !resolved.endsWith(".md")) continue;
        let decoded = anchor;
        try { decoded = decodeURIComponent(anchor); } catch {}
        const slugs = headingSlugsFor(resolved);
        if (!slugs.has(decoded) && !slugs.has(anchor)) {
          report("error", relFile, `断锚点 ${target}#${anchor}`);
        }
      }
      if (lintTerms) {
        const prose = stripProtectedForLint(text);
        const reported = new Set();
        for (const { avoid, canonical } of termbase.rules) {
          if (!reported.has(avoid) && prose.includes(avoid)) {
            reported.add(avoid);
            report("error", relFile, `禁用中译词「${avoid}」→ 改用 ${canonical}`);
          }
        }
        const cjkMatch = /[\u4e00-\u9fff]+/.exec(prose);
        if (cjkMatch && !reported.has(cjkMatch[0])) {
          report("error", relFile, `正文含中文「${cjkMatch[0]}」→ 非豁免 Skill 正文须为纯英文`);
        }
      }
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

function checkDeprecatedAdrDir(report) {
  const adrDir = path.join(root, "docs/adr");
  if (fs.existsSync(adrDir)) {
    report("error", "docs/adr", "已弃用独立 docs/adr/ 目录；Design Rationale 归 Commit-Level Rationale，架构约束归 Architectural Fitness Function");
  }
}

function checkAutopilotContractAlignment(report) {
  const autopilotSkill = path.join(skillsDir, "autopilot/SKILL.md");
  if (fs.existsSync(autopilotSkill)) {
    const text = fs.readFileSync(autopilotSkill, "utf8");
    if (/--axis <standards\|spec>/.test(text)) {
      report("error", "skills/autopilot/SKILL.md", "残留旧双轴 `--axis <standards|spec>`（缺 `verifier`）；改用 `--axis <verifier|standards|spec>`");
    }
  }
  const codeReviewSkill = path.join(skillsDir, "code-review/SKILL.md");
  if (fs.existsSync(codeReviewSkill)) {
    const text = fs.readFileSync(codeReviewSkill, "utf8");
    if (/Only an explicit\s+`?verifierExemption`?\s+with\s+`?kind:\s*"docs-only"`?/i.test(text)) {
      report("error", "skills/code-review/SKILL.md", "残留仅允许 docs-only 跳过 Differential Verification 的旧约束；须与 §1.6 deterministic-only 风险门控一致");
    }
  }
  const lanesScript = path.join(skillsDir, "autopilot/scripts/lanes.js");
  if (fs.existsSync(lanesScript)) {
    const text = fs.readFileSync(lanesScript, "utf8");
    if (/经 smyw 打开 Spec 预览/.test(text)) {
      report("error", "skills/autopilot/scripts/lanes.js", "topCallbackPrompt 残留无条件 `经 smyw 打开 Spec 预览`；须区分 AEL/UI: none 与含 UI 变更路径");
    }
  }
  const canonicalMmfTargets = [
    "autopilot/SKILL.md",
    "autopilot/scripts/lanes.js",
    "autopilot/scripts/dev-dispatch.js",
    "autopilot/scripts/autopilot.js",
    "to-mmf/SKILL.md",
  ];
  for (const rel of canonicalMmfTargets) {
    const full = path.join(skillsDir, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, "utf8");
    const hit = /\b(?:spec_signoff|spec_align|spec-align)\b/.exec(text);
    if (hit) {
      report("error", `skills/${rel}`, `残留已退役旧词 \`${hit[0]}\`；统一改用 mmf_signoff / mmf_align / mmf-align（历史账本映射仅限 legacy-ledger-acl.js）`);
    }
  }
  const retiredDualLockPattern = /(?:compatibility\s+dual-lock|spec-preview\s+(?:confirm|changes|compare|corpus|delta|rekey)|spec-preview\/(?:SKILL\.md#changes|spec-preview\.mjs))/i;
  const walkSkillMarkdown = (dir, relBase = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (rel === "spec-preview" || entry.name === "tests" || entry.name === "test" || entry.name === "node_modules") continue;
        walkSkillMarkdown(path.join(dir, entry.name), rel);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        const text = fs.readFileSync(path.join(dir, entry.name), "utf8");
        const hit = retiredDualLockPattern.exec(text);
        if (hit) {
          report("error", `skills/${rel}`, `残留已退役的 spec-preview 双锁引导「${hit[0]}」；交付链路统一走 AEL/Elastic MMF + smyw 零仪式人审`);
        }
      }
    }
  };
  walkSkillMarkdown(skillsDir);
}

function main() {
  const { snapshots, known } = manifestInfo();
  const termbase = loadTermbase();
  let errors = 0;
  const report = (level, file, msg) => {
    if (level === "error") errors++;
    console.log(`${level}\t${file}\t${msg}`);
  };
  const names = fs.readdirSync(skillsDir).filter((n) => fs.existsSync(path.join(skillsDir, n, "SKILL.md")));
  for (const name of names) checkSkill(name, snapshots.has(name), known.get(name) || new Set(), termbase, report);
  try {
    const { auditCoverage } = require("../skills/autopilot/scripts/required-checks.js");
    for (const { file, reason } of auditCoverage(root)) report("error", file, reason);
  } catch (error) {
    report("error", "coverage.json", error.message);
  }
  checkRepoGuards(snapshots, report);
  checkDeprecatedAdrDir(report);
  checkAutopilotContractAlignment(report);
  console.log(`checked ${names.length} skills, ${errors} errors`);
  process.exit(errors ? 1 : 0);
}

main();
