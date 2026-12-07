// Shared helpers for smyw: plan validation, hashing, path resolution, and generic CSS class auditing.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const STAGES = new Set(['prototype', 'implementing', 'done']);
const CHANGES = new Set(['added', 'modified', 'removed', 'unchanged']);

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

export function loadPlan(planFile, opts = {}) {
  const planPath = resolvePlanPath(planFile);
  const raw = readFileSync(planPath, 'utf8');
  let plan;
  try {
    plan = JSON.parse(raw);
  } catch (e) {
    const m = /position (\d+)/.exec(e.message);
    let where = '';
    if (m) {
      const line = raw.slice(0, Number(m[1])).split('\n').length;
      where = `（第 ${line} 行附近）`;
    }
    const err = new Error(`plan.json 不是合法 JSON${where}：${e.message}`);
    err.code = 'INVALID_JSON';
    throw err;
  }
  const { errors, warnings, summary } = validatePlan(plan, dirname(planPath), opts);
  return { planPath, planDir: dirname(planPath), raw, plan, errors, warnings, summary };
}

export function validatePlan(plan, planDir, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return { errors: ['plan 顶层必须是 JSON 对象'], warnings, summary: '' };
  }
  if (!plan.title) warnings.push('缺少 title（方案标题）');
  if (plan.stage && !STAGES.has(plan.stage)) {
    warnings.push(`stage 应为 prototype / implementing / done，收到 "${plan.stage}"`);
  }
  for (const k of ['pages', 'flows', 'backend', 'questions']) {
    if (plan[k] !== undefined && !Array.isArray(plan[k])) {
      errors.push(`${k} 必须是数组`);
    }
  }

  const pages = Array.isArray(plan.pages) ? plan.pages : [];
  if (!pages.length) errors.push('pages 不能为空，至少需要 1 个页面');

  const pageIds = new Set();
  const changeIds = new Set();
  let totalChanges = 0;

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
    if (p.changes !== undefined && !Array.isArray(p.changes)) {
      errors.push(`页面「${p.name || pid}」的 changes 必须是数组`);
    }
    for (const c of Array.isArray(p.changes) ? p.changes : []) {
      if (!c || typeof c !== 'object') continue;
      const cid = String(c.id || '').trim();
      if (!cid) { errors.push(`页面「${p.name || pid}」的 changes 里有条目缺少 id`); continue; }
      if (changeIds.has(cid)) warnings.push(`重复的改动 id "${cid}"`);
      changeIds.add(cid);
      totalChanges++;
      if (c.type && !CHANGES.has(c.type)) {
        errors.push(`改动 #${cid} 的 type 只能是 added / modified / removed / unchanged`);
      }
    }
  }

  const flows = Array.isArray(plan.flows) ? plan.flows : [];
  let totalSteps = 0;
  for (const f of flows) {
    if (!f || typeof f !== 'object') continue;
    if (!Array.isArray(f.steps)) { errors.push(`流程「${f.name || f.id || '?'}」缺少 steps 数组`); continue; }
    for (const s of f.steps) {
      totalSteps++;
      if (s && s.page && !pageIds.has(String(s.page))) {
        warnings.push(`流程步骤「${s.text || s.id}」引用的 page "${s.page}" 不存在`);
      }
    }
  }

  const backend = Array.isArray(plan.backend) ? plan.backend : [];
  let totalBeItems = 0;
  for (const b of backend) {
    if (b && Array.isArray(b.items)) totalBeItems += b.items.length;
  }

  if (opts.checkStyles) {
    warnings.push(...auditStaticClasses(plan, planDir));
  }

  const summary = `· 页面 ${pages.length} · 界面改动 ${totalChanges} 处 · 流程 ${flows.length}（${totalSteps} 步） · 后端与数据 ${backend.length} 模块（${totalBeItems} 项）`;
  return { errors, warnings, summary };
}
