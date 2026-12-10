// ==========================================================================
// L3: 确认门复盘语料只读提取命令（spec-preview corpus <repo> <issue>）。
// L4: 只读扫描缓存目录的 v1..v<N> 双归档、.live-inbox/ 批注与 smyw-edit@1 编辑操作，
//     返回结构化 RetroCorpus JSON；外部文本统一标记 trust: "untrusted"。
// L5: 不创建、修改或删除缓存内任何文件；缺当前版本双归档报 MissingEvidence，JSON 损坏报 BLOCKED。
// L6: 核验缓存边界与当前版本双归档 → 收集各版本方案/Spec diff → 收集批注与编辑 → 判定 hasActionableFeedback。
// ==========================================================================
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEvidence, readVersion } from '../feedback.mjs';
import { assertPreviewTarget, previewDirectory } from '../preview-dir.mjs';
import { PreviewError } from '../preview-error.mjs';

const PLAN_ARCHIVE_RE = /^plan-v([1-9]\d*)\.json$/;
const SPEC_ARCHIVE_RE = /^spec-draft-v([1-9]\d*)\.md$/;
const VERSION_IN_NAME_RE = /-v([1-9]\d*)(?:[.-]|$)/;
const VERSION_IN_HEADER_RE = /\(v([1-9]\d*)\)/;
const ANNOTATION_ITEM_RE = /^\d+\.\s+\[/m;
const ANNOTATION_SECTION_RE = /^##\s+(?:界面元素|流程变化|后端与数据库)?批注/m;

function parseJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new PreviewError('BLOCKED', `无法解析 ${label}（${path}）：${error.message}`);
  }
}

function indexById(items) {
  const map = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (item && typeof item === 'object' && item.id) map.set(String(item.id), item);
  }
  return map;
}

function diffById(prevItems, nextItems) {
  const prev = indexById(prevItems);
  const next = indexById(nextItems);
  const changed = [];
  for (const id of new Set([...prev.keys(), ...next.keys()])) {
    if (JSON.stringify(prev.get(id)) !== JSON.stringify(next.get(id))) changed.push(id);
  }
  return changed.sort();
}

function collectPageChanges(plan) {
  const items = [];
  for (const page of Array.isArray(plan?.pages) ? plan.pages : []) {
    const pid = String(page?.id || '');
    for (const chg of Array.isArray(page?.changes) ? page.changes : []) {
      if (chg && typeof chg === 'object' && chg.id) {
        items.push({ ...chg, id: `${pid}:${chg.id}` });
      }
    }
  }
  return items;
}

function diffPlans(fromVersion, fromPlan, toVersion, toPlan) {
  const prevPages = indexById(fromPlan?.pages);
  const nextPages = indexById(toPlan?.pages);
  const addedPages = [...nextPages.keys()].filter(id => !prevPages.has(id)).sort();
  const removedPages = [...prevPages.keys()].filter(id => !nextPages.has(id)).sort();
  return {
    fromVersion,
    toVersion,
    addedPages,
    removedPages,
    modifiedChanges: diffById(collectPageChanges(fromPlan), collectPageChanges(toPlan)),
    flowChanges: diffById(fromPlan?.flows, toPlan?.flows),
    backendChanges: diffById(fromPlan?.backend, toPlan?.backend),
  };
}

function diffLines(fromText, toText) {
  const prevLines = String(fromText).split(/\r?\n/);
  const nextLines = String(toText).split(/\r?\n/);
  const prevCounts = new Map();
  for (const line of prevLines) prevCounts.set(line, (prevCounts.get(line) || 0) + 1);
  const nextCounts = new Map();
  for (const line of nextLines) nextCounts.set(line, (nextCounts.get(line) || 0) + 1);

  const removedLines = [];
  for (const line of prevLines) {
    const remaining = nextCounts.get(line) || 0;
    if (remaining > 0) nextCounts.set(line, remaining - 1);
    else if (line.trim()) removedLines.push(line);
  }

  const addedLines = [];
  for (const line of nextLines) {
    const remaining = prevCounts.get(line) || 0;
    if (remaining > 0) prevCounts.set(line, remaining - 1);
    else if (line.trim()) addedLines.push(line);
  }
  return { addedLines, removedLines };
}

function detectVersion(name, content) {
  const fromName = VERSION_IN_NAME_RE.exec(name)?.[1];
  if (fromName) return Number(fromName);
  const fromHeader = VERSION_IN_HEADER_RE.exec(content)?.[1];
  return fromHeader ? Number(fromHeader) : null;
}

function classifyAnnotationKind(name) {
  if (/^approved-v[1-9]\d*\.md$/.test(name)) return 'approved';
  if (/feedback/i.test(name)) return 'feedback';
  return 'inbox';
}

function hasAnnotationBody(kind, content) {
  if (ANNOTATION_ITEM_RE.test(content) || ANNOTATION_SECTION_RE.test(content)) return true;
  if (kind !== 'approved') return content.trim().length > 0;
  return false;
}

function readEditFile(fullPath, relativeName, baseDir) {
  assertPreviewTarget(fullPath, baseDir);
  const data = parseJson(fullPath, relativeName);
  const ops = Array.isArray(data?.ops) ? data.ops : [];
  const hasPlanEdits = Boolean(data?.planEdits && typeof data.planEdits === 'object' && Object.keys(data.planEdits).length > 0);
  const version = Number.isSafeInteger(data?.base?.version)
    ? data.base.version
    : (VERSION_IN_NAME_RE.exec(relativeName)?.[1] ? Number(VERSION_IN_NAME_RE.exec(relativeName)[1]) : null);
  return {
    file: relativeName,
    version,
    opCount: ops.length,
    ops,
    hasPlanEdits,
    trust: 'untrusted',
  };
}

function collectInboxAndEdits(directory) {
  const annotations = [];
  const edits = [];
  const rootEdits = join(directory, '.smyw-edits.json');
  if (existsSync(rootEdits)) {
    edits.push(readEditFile(rootEdits, '.smyw-edits.json', directory));
  }
  const inboxDir = join(directory, '.live-inbox');
  if (!existsSync(inboxDir)) return { annotations, edits };
  assertPreviewTarget(inboxDir, directory);
  for (const name of readdirSync(inboxDir).sort()) {
    const full = join(inboxDir, name);
    assertPreviewTarget(full, inboxDir);
    if (name.endsWith('.md')) {
      const content = readFileSync(full, 'utf8');
      const kind = classifyAnnotationKind(name);
      annotations.push({
        file: `.live-inbox/${name}`,
        version: detectVersion(name, content),
        kind,
        hasAnnotations: hasAnnotationBody(kind, content),
        content,
        trust: 'untrusted',
      });
    } else if (/^edits-.*\.json$/.test(name)) {
      edits.push(readEditFile(full, `.live-inbox/${name}`, inboxDir));
    }
  }
  return { annotations, edits };
}

function hasPlanDiffChange(diff) {
  return diff.addedPages.length > 0 || diff.removedPages.length > 0 ||
    diff.modifiedChanges.length > 0 || diff.flowChanges.length > 0 || diff.backendChanges.length > 0;
}

export function corpus(ref) {
  const directory = previewDirectory(ref);
  const source = join(directory, 'plan.json');
  assertPreviewTarget(source, directory);
  const latestVersion = readVersion(source);

  const latestPlanArchive = join(directory, `plan-v${latestVersion}.json`);
  const latestSpecArchive = join(directory, `spec-draft-v${latestVersion}.md`);
  assertPreviewTarget(latestPlanArchive, directory);
  assertPreviewTarget(latestSpecArchive, directory);
  readEvidence(latestPlanArchive, '请先构建当前版本的 Spec 预览。');
  readEvidence(latestSpecArchive, '请先构建当前版本的 Spec 预览以归档 spec-draft.md。');

  const entries = readdirSync(directory);
  const planMap = new Map();
  const specMap = new Map();
  for (const name of entries) {
    const planMatch = PLAN_ARCHIVE_RE.exec(name);
    if (planMatch) {
      const v = Number(planMatch[1]);
      const full = join(directory, name);
      assertPreviewTarget(full, directory);
      planMap.set(v, parseJson(full, name));
      continue;
    }
    const specMatch = SPEC_ARCHIVE_RE.exec(name);
    if (specMatch) {
      const v = Number(specMatch[1]);
      const full = join(directory, name);
      assertPreviewTarget(full, directory);
      specMap.set(v, readFileSync(full, 'utf8'));
    }
  }

  const versions = [...planMap.keys()].sort((a, b) => a - b);
  const planDiffs = [];
  const specDiffs = [];
  for (let i = 1; i < versions.length; i++) {
    const fromV = versions[i - 1];
    const toV = versions[i];
    planDiffs.push(diffPlans(fromV, planMap.get(fromV), toV, planMap.get(toV)));
    if (specMap.has(fromV) && specMap.has(toV)) {
      const { addedLines, removedLines } = diffLines(specMap.get(fromV), specMap.get(toV));
      specDiffs.push({ fromVersion: fromV, toVersion: toV, addedLines, removedLines, trust: 'untrusted' });
    }
  }

  const { annotations, edits } = collectInboxAndEdits(directory);
  const hasActionableFeedback =
    planDiffs.some(hasPlanDiffChange) ||
    specDiffs.some(d => d.addedLines.length > 0 || d.removedLines.length > 0) ||
    annotations.some(a => a.hasAnnotations) ||
    edits.some(e => e.opCount > 0 || e.hasPlanEdits);

  return {
    ref,
    versions,
    latestVersion,
    planDiffs,
    specDiffs,
    annotations,
    edits,
    hasActionableFeedback,
  };
}
