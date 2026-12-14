#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: scripts/normalize-terminology.js
//   INPUT: docs/terminology/termbase.json；skills/*/ 下的 .md；sync-upstream-skills 来源清单
//   OUTPUT: 幂等替换目标 Skill 正文中的禁用中译词并同步受影响的 #heading-anchor 链接
//   POS: 术语归一化 codemod（--check 只读预览；默认原地写入）
// L5
//   FAIL: termbase.json 缺失或非法 → 退出 1；--check 发现未归一化文件 → 退出 1
//   INV: 跳过 sources.json 锁定快照、policy.exemptSkills、YAML frontmatter、代码块、inline code 与 URL
// ==========================================================================
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const rootArg = args.find((a) => !a.startsWith("-"));
const root = path.resolve(rootArg || path.join(__dirname, ".."));

const skillsDir = path.join(root, "skills");
const manifestPath = path.join(skillsDir, "sync-upstream-skills/references/sources.json");
const termbasePath = path.join(root, "docs/terminology/termbase.json");

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function loadSnapshots() {
  if (!fs.existsSync(manifestPath)) return new Set();
  const { sources } = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  return new Set(sources.flatMap((s) => s.skills.map((k) => k.name)));
}

function mdFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => {
      if (!e.isFile() || !e.name.endsWith(".md")) return false;
      const rel = path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/");
      return !rel.startsWith("tests/fixtures/") && !rel.startsWith("examples/");
    })
    .map((e) => path.join(e.parentPath, e.name));
}

function buildRules(entries) {
  const rules = [];
  for (const e of entries) {
    if (e.disambiguate) continue;
    for (const av of e.avoid) rules.push({ avoid: av, canonical: e.canonical });
  }
  rules.sort((a, b) => b.avoid.length - a.avoid.length);
  return rules;
}

const CJK_CHAR = /[\u4e00-\u9fff]/;

function replaceWithSpacing(text, re, canonical) {
  return text.replace(re, (match, offset, full) => {
    const prev = offset > 0 ? full[offset - 1] : "";
    const next = offset + match.length < full.length ? full[offset + match.length] : "";
    const lead = CJK_CHAR.test(prev) ? " " : "";
    const trail = CJK_CHAR.test(next) ? " " : "";
    return `${lead}${canonical}${trail}`;
  });
}

function replaceProse(seg, rules) {
  let out = seg;
  for (const { avoid, canonical } of rules) {
    const escA = escapeRe(avoid);
    const escC = escapeRe(canonical);
    out = replaceWithSpacing(out, new RegExp(`${escA}\\s*[（(]\\s*${escC}\\s*[）)]`, "g"), canonical);
    out = replaceWithSpacing(out, new RegExp(`${escC}\\s*[（(]\\s*${escA}\\s*[）)]`, "g"), canonical);
    out = replaceWithSpacing(out, new RegExp(escA, "g"), canonical);
    out = out.replace(new RegExp(`${escC}\\s*[（(]\\s*${escC}\\s*[）)]`, "g"), canonical);
  }
  return out;
}

const PROTECTED_RE = /(`[^`\n]*`|\]\([^)\n]*\)|https?:\/\/[^\s)<>]+|repo:\/\/[A-Za-z0-9._/-]+)/g;

function transformLine(line, rules) {
  let out = "";
  let last = 0;
  for (const m of line.matchAll(PROTECTED_RE)) {
    const idx = m.index;
    if (idx > last) out += replaceProse(line.slice(last, idx), rules);
    out += m[0];
    last = idx + m[0].length;
  }
  if (last < line.length) out += replaceProse(line.slice(last), rules);
  return out;
}

function transformMarkdown(text, rules) {
  const fmMatch = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  const fm = fmMatch ? fmMatch[0] : "";
  const body = fmMatch ? text.slice(fm.length) : text;
  const lines = body.split("\n");
  let inFence = false;
  const slugChanges = new Map();

  const outLines = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    const next = transformLine(line, rules);
    const hOld = /^(#{1,6})\s+(.+)$/.exec(line);
    const hNew = /^(#{1,6})\s+(.+)$/.exec(next);
    if (hOld && hNew && hOld[2] !== hNew[2]) {
      const oldSlug = githubSlug(hOld[2]);
      const newSlug = githubSlug(hNew[2]);
      if (oldSlug && newSlug && oldSlug !== newSlug) slugChanges.set(oldSlug, newSlug);
    }
    return next;
  });

  return { text: fm + outLines.join("\n"), slugChanges };
}

function rewriteAnchors(filePath, text, fileSlugMap) {
  const lines = text.split("\n");
  let inFence = false;
  return lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    return line.replace(/\]\(([^)\s#]*)#([^)\s]+)\)/g, (full, targetPath, anchor) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(targetPath)) return full;
      const resolved = targetPath ? path.resolve(path.dirname(filePath), targetPath) : filePath;
      const changes = fileSlugMap.get(resolved);
      if (!changes) return full;
      let decoded = anchor;
      try { decoded = decodeURIComponent(anchor); } catch {}
      const updated = changes.get(decoded) || changes.get(anchor);
      return updated ? `](${targetPath}#${updated})` : full;
    });
  }).join("\n");
}

function main() {
  if (!fs.existsSync(termbasePath)) {
    console.error(`Missing termbase: ${termbasePath}`);
    process.exit(1);
  }
  const tb = JSON.parse(fs.readFileSync(termbasePath, "utf8"));
  const rules = buildRules(tb.entries);
  const snapshots = loadSnapshots();
  const exempt = new Set((tb.policy && tb.policy.exemptSkills) || []);

  const skillNames = fs.readdirSync(skillsDir).filter((n) => fs.existsSync(path.join(skillsDir, n, "SKILL.md")));
  const targetFiles = [];
  for (const name of skillNames) {
    if (snapshots.has(name) || exempt.has(name)) continue;
    targetFiles.push(...mdFiles(path.join(skillsDir, name)));
  }

  const nextContents = new Map();
  const fileSlugMap = new Map();

  for (const file of targetFiles) {
    const orig = fs.readFileSync(file, "utf8");
    const { text, slugChanges } = transformMarkdown(orig, rules);
    nextContents.set(file, { orig, text });
    if (slugChanges.size > 0) fileSlugMap.set(file, slugChanges);
  }

  let changedFiles = 0;
  let updatedAnchors = 0;
  for (const [file, state] of nextContents) {
    const finalText = fileSlugMap.size > 0 ? rewriteAnchors(file, state.text, fileSlugMap) : state.text;
    if (finalText !== state.text) updatedAnchors++;
    if (finalText !== state.orig) {
      changedFiles++;
      if (!checkOnly) fs.writeFileSync(file, finalText);
      else console.log(`would-change\t${path.relative(root, file)}`);
    }
  }

  const totalSlugRenames = [...fileSlugMap.values()].reduce((acc, m) => acc + m.size, 0);
  console.log(`${checkOnly ? "checked" : "normalized"} ${targetFiles.length} files: changed=${changedFiles}, renamedHeadings=${totalSlugRenames}, anchorFilesUpdated=${updatedAnchors}`);
  if (checkOnly && changedFiles > 0) process.exit(1);
}

main();
