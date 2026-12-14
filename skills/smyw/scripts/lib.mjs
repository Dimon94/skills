// smyw plan validation, hashing, path resolution, CSS auditing and read-only Spec projection.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseChangeFields } from './plan-changes.cjs';
import { loadAdapterInput } from './adapters.mjs';

const STAGES = new Set(['prototype', 'implementing', 'done']);

const IGNORED_CLASS_RE = /^(smyw-|__smyw|js-|is-|has-)|^(open|active|selected|disabled|hidden|show|loading|focus|hover)$/;

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

export function findClosestClasses(cls, knownSet, maxCount = 2) {
  const lc = cls.toLowerCase();
  const scored = [];
  for (const k of knownSet) {
    const lk = k.toLowerCase();
    const dist = levenshtein(lc, lk);
    const maxLen = Math.max(lc.length, lk.length);
    const contains = lk.includes(lc) || lc.includes(lk);
    const maxDist = Math.max(2, Math.floor(maxLen * 0.42));
    if (dist <= maxDist || (contains && lc.length >= 4)) {
      const score = contains ? Math.min(dist, 1.5) : dist;
      scored.push({ name: k, score, dist });
    }
  }
  scored.sort((x, y) => (x.score - y.score) || (x.dist - y.dist) || (x.name.length - y.name.length));
  return scored.slice(0, maxCount).map((x) => x.name);
}

function unescapeCssClass(raw) {
  return raw.replace(/\\(.)/g, '$1');
}

export function extractCssDefinedClasses(cssText) {
  const out = new Set();
  // Strip comments and string literals so we only scan selectors
  const cleaned = String(cssText || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  // Strip declaration blocks `{ ... }` while preserving nested at-rule headers (@media, @supports, @layer)
  let buf = '';
  let depth = 0;
  const stack = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '{') {
      const tail = buf.slice(Math.max(0, buf.length - 80)).trim();
      const isAtContainer = /@(media|supports|layer|container|document|scope)\b/i.test(tail);
      stack.push(isAtContainer);
      if (isAtContainer) buf += ' ';
      else depth++;
    } else if (ch === '}') {
      const wasAt = stack.pop();
      if (!wasAt && depth > 0) depth--;
      buf += ' ';
    } else if (depth === 0) {
      buf += ch;
    }
  }
  const re = /\.((?:\\.|[A-Za-z0-9_-])+)/g;
  let m;
  while ((m = re.exec(buf))) {
    const name = unescapeCssClass(m[1]);
    if (name && !/^\d/.test(name)) out.add(name);
  }
  return out;
}

export function extractUsedClasses(sourceText) {
  const used = new Set();
  const text = String(sourceText || '');
  const pushList = (s) => {
    for (const tok of String(s || '').split(/\s+/)) {
      const c = tok.trim();
      if (!c || c.includes('$') || c.includes('{') || c.includes('}') || IGNORED_CLASS_RE.test(c)) continue;
      if (/^[A-Za-z_][A-Za-z0-9_:/\[\]\.-]*$/.test(c)) used.add(c);
    }
  };
  let m;
  const attrRe = /\bclass(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  while ((m = attrRe.exec(text))) pushList(m[1] ?? m[2]);
  const addRe = /\.classList\.(?:add|toggle)\(\s*([^)]+)\)/g;
  while ((m = addRe.exec(text))) {
    const strRe = /["']([^"']+)["']/g;
    let sm;
    while ((sm = strRe.exec(m[1]))) pushList(sm[1]);
  }
  return used;
}

function walkCssFiles(dir, out, depth = 0) {
  if (!dir || depth > 4 || !existsSync(dir)) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'dist') continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) walkCssFiles(full, out, depth + 1);
    else if (extname(ent.name).toLowerCase() === '.css') out.push(full);
  }
}

export function auditStaticClasses(plan, planDir) {
  const warnings = [];
  if (!planDir || !plan) return warnings;
  const targetDir = typeof plan.target === 'string' && !/^https?:\/\//i.test(plan.target)
    ? resolve(planDir, plan.target)
    : null;
  const configDirs = [targetDir, planDir, dirname(planDir)].filter(Boolean);
  if (configDirs.some((dir) => ['js', 'cjs', 'mjs', 'ts'].some((ext) => existsSync(join(dir, 'tailwind.config.' + ext))))) {
    return warnings;
  }
  const cssFiles = [];
  const hasLocalTarget = targetDir && existsSync(targetDir) && statSync(targetDir).isDirectory();
  if (hasLocalTarget) walkCssFiles(targetDir, cssFiles);
  walkCssFiles(planDir, cssFiles);
  if (!cssFiles.length) return warnings;

  const defined = new Set();
  for (const f of new Set(cssFiles)) {
    try {
      for (const c of extractCssDefinedClasses(readFileSync(f, 'utf8'))) defined.add(c);
    } catch {}
  }
  // Also include inline <style> blocks inside target HTML files if present
  if (hasLocalTarget) {
    for (const p of Array.isArray(plan.pages) ? plan.pages : []) {
      if (!p || !p.path) continue;
      const hp = join(targetDir, p.path.replace(/^\/+/, '') || 'index.html');
      if (existsSync(hp) && statSync(hp).isFile()) {
        const html = readFileSync(hp, 'utf8');
        const stRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
        let sm;
        while ((sm = stRe.exec(html))) {
          for (const c of extractCssDefinedClasses(sm[1])) defined.add(c);
        }
      }
    }
  }
  if (!defined.size) return warnings;

  for (const p of Array.isArray(plan.pages) ? plan.pages : []) {
    if (!p) continue;
    const filesToCheck = [];
    if (p.patch) filesToCheck.push({ rel: p.patch, full: resolve(planDir, p.patch) });
    if (p.html) filesToCheck.push({ rel: p.html, full: resolve(planDir, p.html) });
    for (const f of filesToCheck) {
      if (!existsSync(f.full)) continue;
      const src = readFileSync(f.full, 'utf8');
      const localDefined = new Set(defined);
      // Include any inline <style> classes defined inside the standalone HTML file itself
      const stRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
      let sm;
      while ((sm = stRe.exec(src))) {
        for (const c of extractCssDefinedClasses(sm[1])) localDefined.add(c);
      }
      const used = extractUsedClasses(src);
      for (const cls of used) {
        if (localDefined.has(cls)) continue;
        const hints = findClosestClasses(cls, localDefined, 2);
        const hintTxt = hints.length ? `（项目样式表中相近类名：${hints.map((x) => '.' + x).join('、')}）` : '（未在本地 CSS 样式表中找到定义）';
        warnings.push(`样式自检 [${f.rel}]：使用了未命中样式的类名 .${cls}${hintTxt}`);
      }
    }
  }
  return warnings;
}

export function stableKey(str) {
  return createHash('sha256').update(String(str || '')).digest('hex').slice(0, 12);
}

export function resolvePlanPath(input) {
  const p = resolve(input);
  if (existsSync(p) && statSync(p).isDirectory()) {
    const candidate = join(p, 'plan.json');
    if (existsSync(candidate)) return candidate;
  }
  return p;
}

function readPlanJson(path) {
  const raw = readFileSync(path, 'utf8');
  try {
    return { raw, plan: JSON.parse(raw) };
  } catch (e) {
    const m = /position (\d+)/.exec(e.message);
    let where = '';
    if (m) {
      const line = raw.slice(0, Number(m[1])).split('\n').length;
      where = `（第 ${line} 行附近）`;
    }
    const err = new Error(`${basename(path)} 不是合法 JSON${where}：${e.message}`);
    err.code = 'INVALID_JSON';
    throw err;
  }
}

function confirmedPlan(plan, planDir) {
  if (plan?.stage !== 'done' || !Number.isSafeInteger(plan.version) || plan.version < 2) return;
  if (plan.confirmedSpecMarkdown === undefined && existsSync(join(planDir, 'spec-draft.md'))) return;
  const path = join(planDir, `plan-v${plan.version - 1}.json`);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return;
  const { plan: locked } = readPlanJson(path);
  if (locked?.version !== plan.version - 1) throw new Error(`${path} 与实现版版本不匹配，请重新生成对比。`);
  return locked;
}

// L4: 草稿与历史方案各读同版正文。实现对比读取附件中的正文快照，确认版问题只供回看。
//     三适配器（prototype / statechart / audit）经 loadAdapterInput 零仪式投影，不要求 plan.json。
export function loadPlan(planFile, opts = {}) {
  const adapted = loadAdapterInput(planFile, {
    adapter: opts.adapter,
    projectMarkdown,
    emptySpec: projectMarkdown('')
  });
  if (adapted) return adapted;

  const planPath = resolvePlanPath(planFile);
  const { raw, plan } = readPlanJson(planPath);
  const planDir = dirname(planPath);
  const archive = /^plan-(v[1-9]\d*)\.json$/.exec(basename(planPath));
  const specFile = archive ? `spec-draft-${archive[1]}.md` : 'spec-draft.md';
  const locked = !archive && confirmedPlan(plan, planDir);
  const spec = locked
    ? projectMarkdown(plan.confirmedSpecMarkdown, plan?.specDisplay ?? locked?.specDisplay)
    : projectSpecDraft(planDir, specFile, plan);
  if ((opts.readLegacy || locked) && Array.isArray(plan?.questions)) plan.questions = plan.questions.map(readQuestion);
  const result = validatePlan(plan, planDir, { ...opts, specFile, hasSpec: spec.available });
  if (archive && archive[1] !== `v${plan?.version}`) result.errors.push('方案版本与归档文件名不一致，请核对同版归档。');
  if (!archive && plan?.confirmedSpecMarkdown !== undefined && (!locked || !spec.available)) {
    result.errors.push('实现版缺少配对的确认版方案或正文，请用两份原始附件恢复对比。');
  }
  if (locked?.questions !== undefined) {
    if (Array.isArray(locked.questions)) spec.confirmedQuestions = locked.questions.map(readQuestion);
    validateQuestions(spec.confirmedQuestions, result.errors, '确认版 questions');
  }
  return { adapter: 'plan', planPath, planDir, specFile, raw, spec, ...result };
}

function readQuestion(q) {
  return typeof q === 'string' ? { id: 'legacy-' + stableKey(q), q } : q;
}

function validateQuestions(questions, errors, label = 'questions') {
  if (!Array.isArray(questions)) {
    errors.push(`${label} 必须是数组`);
    return;
  }
  const nonempty = value => typeof value === 'string' && value.trim() !== '';
  const ids = new Set();
  for (const [i, question] of questions.entries()) {
    const { id, q, options } = question ?? {};
    const path = `${label}[${i}]`;
    if (!nonempty(id) || !nonempty(q)) {
      errors.push(`${path} 需要问题对象，请填写非空字符串 id 和题干 q。`);
      continue;
    }
    if (ids.has(id) || Object.hasOwn(Object.prototype, id)) {
      errors.push(`${path}.id 重复或已被占用，请给每道题分配独立的 id。`);
    }
    ids.add(id);
    if (options !== undefined && (!Array.isArray(options) || !options.every(nonempty))) {
      errors.push(`${path}.options 必须是非空字符串组成的数组。自填题可省略 options。`);
    }
  }
}

export function validatePlan(input, planDir, opts = {}) {
  const warnings = [];
  const { plan, errors } = parseChangeFields(input, opts);
  if (!plan) return { errors, warnings, summary: '' };
  if (!plan.title) warnings.push('缺少 title（方案标题）');
  if (plan.stage && !STAGES.has(plan.stage)) {
    warnings.push(`stage 应为 prototype / implementing / done，收到 "${plan.stage}"`);
  }
  if (plan.questions !== undefined) validateQuestions(plan.questions, errors);
  const pages = Array.isArray(plan.pages) ? plan.pages : [];

  const pageIds = new Set();
  const pageChangeIds = new Map();
  const pagePanelIds = new Map();
  const changeIds = new Set();
  let totalChanges = 0;
  let totalPanels = 0;

  for (const p of pages) {
    if (!p || typeof p !== 'object') { errors.push('pages 里有非对象元素'); continue; }
    const pid = String(p.id || '').trim();
    if (!pid) { errors.push('pages 中存在缺少 id 的页面'); continue; }
    if (pageIds.has(pid)) errors.push(`重复的页面 id "${pid}"`);
    pageIds.add(pid);

    if (!p.path && !p.html) {
      errors.push(`页面「${p.name || pid}」必须提供 path（目标项目路由）或 html（独立新页路径）`);
    }
    if (p.patch && planDir && !existsSync(resolve(planDir, p.patch))) {
      errors.push(`页面「${p.name || pid}」的 patch 文件不存在：${p.patch}`);
    }
    if (p.css && planDir && !existsSync(resolve(planDir, p.css))) {
      errors.push(`页面「${p.name || pid}」的 css 文件不存在：${p.css}`);
    }
    if (p.html && planDir && !existsSync(resolve(planDir, p.html))) {
      errors.push(`页面「${p.name || pid}」的 html 文件不存在：${p.html}`);
    }
    const localChangeIds = new Set();
    for (const c of Array.isArray(p.changes) ? p.changes : []) {
      if (!c || typeof c !== 'object') continue;
      const cid = String(c.id || '').trim();
      if (!cid) { errors.push(`页面「${p.name || pid}」的 changes 里有条目缺少 id`); continue; }
      if (changeIds.has(cid)) warnings.push(`重复的改动 id "${cid}"`);
      changeIds.add(cid);
      localChangeIds.add(cid);
      totalChanges++;
    }
    pageChangeIds.set(pid, localChangeIds);

    const localPanels = Array.isArray(p.panels) ? p.panels : [];
    const localPanelIds = new Set();
    const panelParents = new Map();
    for (const pn of localPanels) {
      if (!pn || typeof pn !== 'object') { errors.push(`页面「${p.name || pid}」的 panels 里有非对象元素`); continue; }
      const pnId = String(pn.id || '').trim();
      if (!pnId) { errors.push(`页面「${p.name || pid}」的 panels 里有条目缺少 id`); continue; }
      if (localPanelIds.has(pnId)) errors.push(`页面「${p.name || pid}」存在重复的 panel id "${pnId}"`);
      localPanelIds.add(pnId);
      totalPanels++;
      const hasFrom = typeof pn.from === 'string' && pn.from.trim().length > 0;
      const hasSelector = typeof pn.fromSelector === 'string' && pn.fromSelector.trim().length > 0;
      const hasParent = typeof pn.parent === 'string' && pn.parent.trim().length > 0;
      if (!hasFrom && !hasSelector && !hasParent) {
        errors.push(`Wireflow 校验失败：弹层 #${pnId} 必须提供 from、fromSelector 或 parent 触发引用`);
      }
      if (hasFrom && !localChangeIds.has(pn.from.trim())) {
        errors.push(`Wireflow 校验失败：弹层 #${pnId} 的 from "${pn.from}" 未在页面「${pid}」的 changes 中定义`);
      }
      if (hasParent) panelParents.set(pnId, pn.parent.trim());
    }
    for (const [pnId, parentId] of panelParents) {
      if (!localPanelIds.has(parentId)) {
        errors.push(`Wireflow 校验失败：弹层 #${pnId} 的 parent "${parentId}" 未在页面「${pid}」的 panels 中定义`);
        continue;
      }
      const seen = new Set([pnId]);
      let cur = parentId;
      while (cur && panelParents.has(cur)) {
        if (seen.has(cur)) {
          errors.push(`Wireflow 校验失败：页面「${pid}」的弹层 parent 链存在循环（涉及 #${pnId}）`);
          break;
        }
        seen.add(cur);
        cur = panelParents.get(cur);
      }
      if (cur && seen.has(cur)) {
        errors.push(`Wireflow 校验失败：页面「${pid}」的弹层 parent 链存在循环（涉及 #${pnId}）`);
      }
    }
    pagePanelIds.set(pid, localPanelIds);
  }

  const flows = Array.isArray(plan.flows) ? plan.flows : [];
  let totalSteps = 0;
  let linkedFlowSteps = 0;
  for (const f of flows) {
    if (!f || typeof f !== 'object') continue;
    if (!Array.isArray(f.steps)) { errors.push(`流程「${f.name || f.id || '?'}」缺少 steps 数组`); continue; }
    for (const s of f.steps) {
      if (!s || typeof s !== 'object') continue;
      totalSteps++;
      if (s.page) {
        const refPage = String(s.page);
        if (!pageIds.has(refPage)) {
          errors.push(`Wireflow 校验失败：流程步骤「${s.text || s.id}」引用的 page "${refPage}" 不存在`);
        } else {
          linkedFlowSteps++;
          if (s.target) {
            const refTarget = String(s.target);
            const okTarget = pageChangeIds.get(refPage)?.has(refTarget) || pagePanelIds.get(refPage)?.has(refTarget);
            if (!okTarget) {
              errors.push(`Wireflow 校验失败：流程步骤「${s.text || s.id}」引用的 target "${refTarget}" 未在页面 "${refPage}" 定义`);
            }
          }
        }
      }
    }
  }

  if ((pages.length > 1 || totalPanels > 0) && linkedFlowSteps === 0) {
    errors.push('Wireflow 缺失：多页面或含弹层联动方案必须提供至少一条指向已定义 page 的 flows[] 连线步骤');
  }

  const backend = Array.isArray(plan.backend) ? plan.backend : [];
  let totalBeItems = 0;
  for (const b of backend) {
    if (b && Array.isArray(b.items)) totalBeItems += b.items.length;
  }

  const specFile = opts.specFile || 'spec-draft.md';
  const hasSpecDraft = opts.hasSpec ?? (planDir && existsSync(join(planDir, specFile)));
  if (!pages.length && !flows.length && !backend.length && !hasSpecDraft) {
    errors.push(`方案不能为空：至少需要提供 pages、flows、backend 或同目录 ${specFile} 之一`);
  }

  if (opts.checkStyles) {
    warnings.push(...auditStaticClasses(plan, planDir));
  }

  const pageSummary = pages.length ? `页面 ${pages.length} · 界面改动 ${totalChanges} 处` : '无界面改动';
  const summary = `· ${pageSummary} · 流程 ${flows.length}（${totalSteps} 步） · 后端与数据 ${backend.length} 模块（${totalBeItems} 项）`;
  return { plan, errors, warnings, summary };
}

function splitMarkdownSections(markdown) {
  const out = new Map();
  let current = null;
  for (const [index, line] of markdown.split(/\r?\n/).entries()) {
    if (line.startsWith('## ')) {
      current = { firstLine: index + 2, lines: [] };
      out.set(line.slice(3).trim(), current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return out;
}

function parseScenarioTable(testingText) {
  const rows = [];
  const tableMatch = /^(?:[ \t]*\|[^\n]*(?:\n|$))+/gm;
  for (const [block] of String(testingText || '').matchAll(tableMatch)) {
    const lines = block.trim().split(/\r?\n/).map((line) =>
      line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
    );
    if (lines.length < 3) continue;
    const [header, , ...data] = lines;
    if (!header.includes('id') || !header.includes('covers')) continue;
    const idx = Object.fromEntries(header.map((h, i) => [h, i]));
    for (const r of data) {
      if (!r[idx.id]) continue;
      rows.push({
        id: r[idx.id] || '',
        covers: r[idx.covers] || '',
        given: r[idx.given] || '',
        when: r[idx.when] || '',
        then: r[idx.then] || '',
        source: r[idx.source] || '',
        seam: r[idx.seam] || '',
      });
    }
  }
  return rows;
}

const splitTableCells = (line) =>
  line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

const isSeparatorRow = (cells) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));

function parseDecisionTables(section) {
  if (!section?.lines?.length) return [];
  const tables = [];
  const lines = section.lines;
  let i = 0;
  let lastHeading = '';
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed.startsWith('|')) {
      if (trimmed) lastHeading = trimmed.replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      i += 1;
      continue;
    }
    const start = i;
    const block = [];
    while (i < lines.length && lines[i].trim().startsWith('|')) {
      block.push({ line: section.firstLine + i, raw: lines[i].trim(), cells: splitTableCells(lines[i]) });
      i += 1;
    }
    if (block.length < 3 || !isSeparatorRow(block[1].cells)) continue;
    const headers = block[0].cells;
    if (headers.includes('id') && headers.includes('covers')) continue;
    const outputCol = headers.findIndex((h) => /预期输出|输出|结果|expected|output|outcome/i.test(h));
    const severityCol = headers.findIndex((h) => /违反级别|级别|严重度|severity|level|priority/i.test(h));
    const tableId = `DT${tables.length + 1}`;
    const title = lastHeading || `判定表 ${tables.length + 1}`;
    const titleRules = [...new Set([...title.matchAll(/\bR\d+\b/g)].map((m) => m[0]))];
    const rows = [];
    for (let r = 2; r < block.length; r += 1) {
      const { line, raw, cells } = block[r];
      if (!cells.some(Boolean)) continue;
      const key = `${tableId}-R${rows.length + 1}`;
      const isUnknown = cells.some((c) => /\bunknown\b/i.test(c));
      const sevText = severityCol >= 0 ? (cells[severityCol] || '') : cells.join(' ');
      const sevMatch = /\b(P[0-3])\b/i.exec(sevText);
      const severity = sevMatch ? sevMatch[1].toUpperCase() : null;
      const inputCells = cells.filter((_, idx) => idx !== outputCol && idx !== severityCol);
      const isFallback = inputCells.some((c) => /兜底|其余|其他|默认|default|else|fallback/i.test(c))
        || (inputCells.length > 0 && inputCells.every((c) => /^(\*|-|—|任意|any)$/i.test(c)));
      const rowRules = [...new Set([...cells.join(' ').matchAll(/\bR\d+\b/g)].map((m) => m[0]))];
      rows.push({
        key,
        line,
        raw,
        cells,
        isUnknown,
        severity,
        isFallback,
        rules: rowRules.length ? rowRules : titleRules,
      });
    }
    if (!rows.length) continue;
    tables.push({
      id: tableId,
      title,
      rule: titleRules[0] || null,
      rules: titleRules,
      line: section.firstLine + start,
      headers,
      outputCol,
      severityCol,
      hasFallback: rows.some((r) => r.isFallback),
      unknownCount: rows.filter((r) => r.isUnknown).length,
      p1Count: rows.filter((r) => r.severity === 'P0' || r.severity === 'P1').length,
      rows,
    });
  }
  return tables;
}

const stateHeader = /^\s*stateDiagram(?:-v2)?\s*$/m;
const arrow = /^([^\s:]+)(?:::([A-Za-z0-9_-]+))?\s*-->\s*([^\s:]+)(?:::([A-Za-z0-9_-]+))?(?:\s*:\s*(.+))?$/;
const VIOLATION_MARKS = new Set(['breaks', 'mayBreak', 'repeats']);

function extractRulesFromLegend(label) {
  const m = /^(?:Breaks\s+(.+?)(?:\s+in some cases)?|Repeats forever,\s*so\s+(.+?)\s+breaks)$/i.exec(label.trim());
  if (!m) return [];
  return (m[1] || m[2]).split(/\s+or\s+|,\s*/i).map((s) => s.trim()).filter(Boolean);
}

function readStateDiagram(body, firstLine) {
  const states = new Map();
  const transitions = [];
  const issues = [];
  const legendEntries = new Map();
  const stateMarks = new Map();
  const stack = [];
  let seenHeader = false;
  let inFrontmatter = false;
  let title = null;
  let dialect = 'authored';

  for (const [offset, source] of body.split('\n').entries()) {
    const line = firstLine + offset;
    const raw = source.trimStart();
    if (!raw || raw.startsWith('%%')) continue;
    if (!seenHeader && raw.trim() === '---') {
      inFrontmatter = !inFrontmatter;
      dialect = 'statechart';
      continue;
    }
    if (inFrontmatter) {
      const tm = /^title\s*:\s*(.+)$/.exec(raw.trim());
      if (tm) {
        try { title = JSON.parse(tm[1]); } catch { title = tm[1].replace(/^["']|["']$/g, ''); }
      }
      continue;
    }
    if (stateHeader.test(raw)) {
      seenHeader = true;
      continue;
    }
    if (/^direction\s+(TB|BT|LR|RL|TD)\s*$/.test(raw)) continue;
    if (/^classDef\s+/.test(raw)) {
      dialect = 'statechart';
      continue;
    }
    const clsMatch = /^class\s+([^\s]+(?:\s*,\s*[^\s]+)*)\s+([A-Za-z0-9_-]+)\s*;?$/.exec(raw.trim());
    if (clsMatch) {
      dialect = 'statechart';
      const cls = clsMatch[2];
      for (const id of clsMatch[1].split(/\s*,\s*/)) {
        if (legendEntries.has(id)) {
          legendEntries.get(id).mark = cls;
        } else {
          if (!stateMarks.has(id)) stateMarks.set(id, []);
          stateMarks.get(id).push({ cls, line });
        }
      }
      continue;
    }
    if (raw.trim() === '}') {
      if (stack.length) stack.pop();
      else issues.push({ kind: 'unparsed', line, raw });
      continue;
    }
    if (raw.trim() === '--' && stack.length) {
      stack[stack.length - 1].region += 1;
      dialect = 'statechart';
      continue;
    }
    const blockOpen = /^state\s+(?:"([^"]+)"\s+as\s+)?([^\s{]+)\s*\{$/.exec(raw.trim());
    if (blockOpen) {
      dialect = 'statechart';
      const label = blockOpen[1] || blockOpen[2];
      const id = blockOpen[2];
      const isLegend = id === 'legend' || label === 'Legend';
      if (!isLegend && !states.has(id)) {
        const top = stack[stack.length - 1];
        const st = { id, label, line, raw, composite: true };
        if (top && !top.isLegend) st.parent = top.id;
        if (top && top.region > 0) st.region = top.region;
        states.set(id, st);
      }
      stack.push({ id, isLegend, region: 0 });
      continue;
    }
    const state = /^state\s+"([^"]+)"\s+as\s+([^\s{]+)\s*$/.exec(raw);
    if (state) {
      const top = stack[stack.length - 1];
      if (top?.isLegend) {
        legendEntries.set(state[2], { id: state[2], label: state[1], mark: null, rules: extractRulesFromLegend(state[1]), line });
      } else {
        const st = { id: state[2], label: state[1], line, raw };
        if (top) st.parent = top.id;
        if (top && top.region > 0) st.region = top.region;
        states.set(state[2], st);
      }
      continue;
    }
    const match = arrow.exec(raw.trimEnd());
    if (!match) {
      issues.push({ kind: 'unparsed', line, raw });
      continue;
    }
    const top = stack[stack.length - 1];
    if (top?.isLegend) continue;
    const from = match[1] === '[*]' ? null : match[1];
    const to = match[3] === '[*]' ? null : match[3];
    if (match[2] && from) {
      dialect = 'statechart';
      if (!stateMarks.has(from)) stateMarks.set(from, []);
      stateMarks.get(from).push({ cls: match[2], line });
    }
    if (match[4] && to) {
      dialect = 'statechart';
      if (!stateMarks.has(to)) stateMarks.set(to, []);
      stateMarks.get(to).push({ cls: match[4], line });
    }
    for (const id of [from, to]) {
      if (id && !states.has(id)) {
        const st = { id, label: id, line, raw };
        if (top) st.parent = top.id;
        if (top && top.region > 0) st.region = top.region;
        states.set(id, st);
      }
    }
    const label = match[5]?.trim() ?? '';
    const [, id = null, event, condition = null] = /^(?:(T\d+)\b\s*)?(.*?)(?:\s*\[(.*)\])?$/.exec(label);
    const edge = { id, from, to, event, condition, label, line, raw };
    if (top) edge.parent = top.id;
    transitions.push(edge);
  }

  const legend = [...legendEntries.values()];
  const markRules = new Map();
  for (const item of legend) {
    if (!item.mark) continue;
    const set = markRules.get(item.mark) || new Set();
    for (const r of item.rules) set.add(r);
    markRules.set(item.mark, set);
  }
  for (const st of states.values()) {
    const marks = stateMarks.get(st.id) || [];
    const viol = marks.find((m) => VIOLATION_MARKS.has(m.cls));
    if (viol) {
      st.violation = { kind: viol.cls, rules: [...(markRules.get(viol.cls) || [])], line: viol.line };
    }
    const group = marks.find((m) => !VIOLATION_MARKS.has(m.cls));
    if (group) st.group = group.cls;
  }
  const leafStates = [...states.values()].filter((s) => !s.composite);
  const out = { states: leafStates, transitions, issues };
  if (dialect === 'statechart') {
    out.dialect = dialect;
    if (title) out.title = title;
    if (legend.length) out.legend = legend;
  }
  return out;
}

function parseCounterexamples(section) {
  if (!section?.lines?.length) return [];
  const traces = [];
  let inCode = false;
  let current = null;
  for (const [offset, source] of section.lines.entries()) {
    const line = section.firstLine + offset;
    const raw = source.trim();
    if (raw.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const inline = /^[-*]\s*(?:反例|违规路径|Counterexample)\s+([A-Za-z0-9_-]+)(?:\s*[（(]([^）)]+)[）)])?\s*[:：]\s*(.+)$/.exec(raw);
    if (inline) {
      current = null;
      traces.push({
        rule: inline[1],
        state: inline[2]?.trim() || null,
        steps: inline[3].split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean),
        line,
        raw,
      });
      continue;
    }
    const heading = /^###\s+([A-Za-z0-9_-]+)\s+breaks\b(.*)$/i.exec(raw);
    if (heading) {
      current = { rule: heading[1], state: null, steps: [], line, raw };
      traces.push(current);
      continue;
    }
    if (current) {
      const step = /^\d+\.\s+(.+)$/.exec(raw);
      if (step) {
        current.steps.push(step[1].trim());
      } else if (raw && !raw.startsWith('>')) {
        current = null;
      }
    }
  }
  return traces.filter((t) => t.steps.length > 0);
}

function classifyTransitions(transitions) {
  const outgoing = new Map();
  for (const edge of transitions) {
    if (edge.from === null) edge.kind = 'start';
    else if (edge.to === null) edge.kind = 'end';
    else if (edge.from === edge.to) edge.kind = 'self';
    else edge.kind = 'forward';
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    outgoing.get(edge.from).push(edge);
  }
  const reached = new Set();
  const path = new Set();
  function visit(id) {
    if (reached.has(id)) return;
    reached.add(id);
    path.add(id);
    for (const edge of outgoing.get(id) || []) {
      if (edge.to === null || edge.kind === 'self') continue;
      if (path.has(edge.to)) edge.kind = 'back';
      else visit(edge.to);
    }
    path.delete(id);
  }
  visit(null);
  return reached;
}

function indexTransitions({ dialect, transitions, issues }, specDisplay) {
  const counts = new Map();
  for (const { id } of transitions) if (id) counts.set(id, (counts.get(id) || 0) + 1);
  for (const edge of transitions) {
    const { id, event, condition, line, raw } = edge;
    const unique = id && counts.get(id) === 1;
    edge.key = unique ? id : 'L' + line;
    if (!unique && (id || dialect !== 'statechart')) issues.push({ kind: id ? 'duplicate-id' : 'missing-id', line, raw });
    const override = unique && specDisplay?.[id];
    const title = typeof override?.title === 'string' && override.title.trim();
    const note = typeof override?.note === 'string' && override.note.trim();
    edge.display = title || note
      ? { title: title || event, note: note || condition, source: 'plan' }
      : { title: event, note: condition, source: 'raw' };
  }
  for (const id of Object.keys(specDisplay ?? {})) {
    if (!counts.has(id)) issues.push({ kind: 'display-orphan', line: 0, raw: 'specDisplay.' + id });
  }
}

const NEGATION = /不允许|禁止|不得|不能|不可|不应|不会|不准|不要|不以|无需|无法|并非|勿/;
const QUOTED = /「([^」]*)」|“([^”]*)”|"([^"]*)"/g;

// 分句点名的状态：带引号时引号内全文必须精确等于某个已声明状态名，否则整句不绑定；
// 不带引号时按名字子串找，被更长的已声明名字覆盖的短名不算，出现「非<名字>」视同否定。
// 返回 undefined 表示本分句没点名，继续向前找；null 表示点了名但不能绑定。
function clauseState(clause, labels) {
  const quoted = [...clause.matchAll(QUOTED)].map((m) => m[1] ?? m[2] ?? m[3]);
  if (quoted.length) {
    const ids = new Set(quoted.flatMap((name) => [...(labels.get(name) ?? [undefined])]));
    return ids.size === 1 && !ids.has(undefined) ? [...ids][0] : null;
  }
  const spans = [];
  for (const [label, ids] of labels) {
    for (let at = clause.indexOf(label); at >= 0; at = clause.indexOf(label, at + 1)) spans.push({ at, end: at + label.length, label, ids });
  }
  const own = spans.filter((s) => !spans.some((o) => o !== s && o.label.length > s.label.length && o.at <= s.at && o.end >= s.end));
  if (!own.length) return undefined;
  if (own.some(({ at }) => clause[at - 1] === '非')) return null;
  const ids = new Set(own.flatMap(({ ids }) => [...ids]));
  return ids.size === 1 ? [...ids][0] : null;
}

// 退出码从「以 N 退出」向前逐个分句找第一个点名状态的分句，不越过分号；唯一已声明状态才绑定；
// 途经否定、点到未声明名字或多个状态时不绑定。
function ruleOutcomes(rule, text, labels) {
  const outcomes = [];
  for (const [raw] of text.matchAll(/[^。！？.!?]+[。！？.!?]?/g)) {
    let start = 0;
    for (const exit of raw.matchAll(/以\s*(\d+)\s*退出/g)) {
      const clauses = raw.slice(start, exit.index).split(/[；;]/).pop().split(/[，,]/).reverse();
      start = exit.index + exit[0].length;
      for (const clause of clauses) {
        if (NEGATION.test(clause)) break;
        const state = clauseState(clause, labels);
        if (state) outcomes.push({ state, exitCode: Number(exit[1]), rule, raw });
        if (state !== undefined) break;
      }
    }
  }
  return outcomes;
}

// 同一状态被规则给出不同退出码时视为冲突，一律不上色。
function agreedOutcomes(outcomes) {
  const codes = new Map();
  for (const { state, exitCode } of outcomes) codes.set(state, (codes.get(state) || new Set()).add(exitCode));
  return outcomes.filter(({ state }) => codes.get(state).size === 1);
}

const omittedBusinessFlow = /^N\/A(?:\b|[\s—–\-:：，,。(（]|$)/i;

function projectBusinessFlow(section, specDisplay) {
  const text = section?.lines.join('\n') ?? '';
  const blocks = [...text.matchAll(/```mermaid\s*?\n([\s\S]*?)```/g)];
  const businessFlowMermaid = blocks[0]?.[1].trim() ?? null;
  const transitions = [];
  for (const line of businessFlowMermaid?.split('\n') ?? []) {
    const label = arrow.exec(line.trimStart())?.[5];
    if (label !== undefined) transitions.push(label.trim());
  }

  const block = blocks.find(([, body]) => stateHeader.test(body));
  const firstLine = block ? section.firstLine + text.slice(0, block.index).split('\n').length : 0;
  const flow = readStateDiagram(block?.[1] ?? '', firstLine);
  const trimmed = text.trim();
  const omitted = !section || (!blocks.length && omittedBusinessFlow.test(trimmed));
  flow.status = flow.transitions.length ? 'projected' : omitted ? 'omitted' : 'raw-only';
  flow.sectionLine = section ? section.firstLine - 1 : 0;
  flow.source = trimmed;
  const counterexamples = parseCounterexamples(section);
  if (counterexamples.length) flow.counterexamples = counterexamples;
  indexTransitions(flow, specDisplay);
  const reached = classifyTransitions(flow.transitions);
  for (const { id, line, raw } of flow.states) {
    if (!reached.has(id)) flow.issues.push({ kind: 'unreachable', line, raw });
  }
  const labels = new Map();
  // 只有 state "名字" as id 显式声明过的状态名参与匹配（raw 是声明行），名字与 id 相同也算。
  for (const { id, label, raw } of flow.states) {
    if (/^state\s+"/.test(raw)) labels.set(label, (labels.get(label) ?? new Set()).add(id));
  }
  const rules = [];
  const outcomes = [];
  let inCode = false;
  for (const source of section?.lines ?? []) {
    const line = source.trim();
    if (line.startsWith('```')) inCode = !inCode;
    if (!/^[-*]\s*R\d+\b/.test(line)) continue;
    const raw = line.replace(/^[-*]\s*/, '');
    rules.push(raw);
    const [, id, body] = /^(R\d+)\b\s*[:：]?\s*([\s\S]*)$/.exec(raw);
    if (!inCode) outcomes.push(...ruleOutcomes(id, body, labels));
  }
  flow.outcomes = agreedOutcomes(outcomes);
  return { businessFlowMermaid, transitions, businessFlow: flow, rules };
}

// IN: 服务传当前已加载的 plan。独立调用时默认草稿读同目录 plan.json，归档草稿 spec-draft-vN.md
// 只读同版本 plan-vN.json（没有就不带 specDisplay），绝不读当前 plan.json。specDisplay 只覆盖展示文字。
// OUT: transitions 保留首个 Mermaid 块的标签。businessFlow 的行号从草稿第 1 行算，孤立的 plan 编号用 0；
// sectionLine 是 Business Flow 标题行，source 是本节原文，states[].raw 是状态首次出现的原文行。
// TEST: repo://skills/smyw/tests/wireflow-spec.test.mjs
export function projectSpecDraft(planDir, specFileOrPlan = 'spec-draft.md', plan = null) {
  const specFile = typeof specFileOrPlan === 'string' ? specFileOrPlan : 'spec-draft.md';
  let activePlan = typeof specFileOrPlan === 'object' ? specFileOrPlan : plan;
  const archived = /^spec-draft-(v[1-9]\d*)\.md$/.exec(specFile);
  const planFile = archived ? `plan-${archived[1]}.json` : specFile === 'spec-draft.md' ? 'plan.json' : null;
  if (!activePlan && planDir && planFile && existsSync(join(planDir, planFile))) {
    activePlan = readPlanJson(join(planDir, planFile)).plan;
  }
  const path = planDir && join(planDir, specFile);
  return projectMarkdown(path && existsSync(path) ? readFileSync(path, 'utf8') : '', activePlan?.specDisplay);
}

function projectMarkdown(rawMarkdown, specDisplay) {
  const empty = {
    available: false,
    rawMarkdown: '',
    problem: '',
    solution: '',
    businessFlowMermaid: null,
    transitions: [],
    businessFlow: { status: 'omitted', states: [], transitions: [], outcomes: [], issues: [], sectionLine: 0, source: '' },
    rules: [],
    scenarios: [],
    dependencies: [],
  };
  if (typeof rawMarkdown !== 'string' || !rawMarkdown.trim()) return empty;
  const sections = splitMarkdownSections(rawMarkdown);
  const sectionText = (name) => sections.get(name)?.lines.join('\n').trim() ?? '';
  const scenarios = parseScenarioTable(sectionText('Testing Decisions'));
  const decisionTables = parseDecisionTables(sections.get('Testing Decisions'));
  const dependencies = sectionText('Dependencies')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]?\s*(?:Epic|MMF|Repo|Preview|Blocked by|Blocks)\s*[:：]/.test(line))
    .map((line) => line.replace(/^[-*]\s*/, ''));
  return {
    available: true,
    rawMarkdown,
    problem: sectionText('Problem Statement'),
    solution: sectionText('Solution'),
    ...projectBusinessFlow(sections.get('Business Flow'), specDisplay),
    scenarios,
    ...(decisionTables.length ? { decisionTables } : {}),
    dependencies,
  };
}
