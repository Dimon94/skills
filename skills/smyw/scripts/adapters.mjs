// ==========================================================================
// L3
//   COORD: skills/smyw/scripts/adapters.mjs
//   INPUT: 输入路径（plan.json / UI 原型 HTML 或目录 / /statechart .mmd 或目录 / decisions.tsv 或目录）与可选 --adapter
//   OUTPUT: detectAdapter、loadAdapterInput、extractHtmlMetaVersion、extractPrototypeVariants、extractPrototypeViews、detectCollapsedInteractiveUi、computePrototypeFingerprint、reconcilePrototypeVersion、freezeVisualBaseline、renderAuditHtml
//   POS: smyw 三适配器零仪式挂载层（ADR 0026）：将 UI 原型、/statechart、decisions.tsv 统一投影为审阅壳合同，
//        不改动旧 plan.json / spec-preview 兼容路径
//   TEST: node --test skills/smyw/tests/adapters.test.mjs
// L4
//   IN: inputPath 必须存在；adapter 若显式指定须属于 plan | prototype | statechart | audit
//   OUT: 返回与 loadPlan 同形的 { adapter, planPath, planDir, specFile, raw, plan, spec, audit?, baselineInputs?, errors, warnings, summary }
//   FAIL: 未知适配器、路径不存在、无法识别输入形态或 TSV/状态图为空时 fail-close 返回明确错误
// ==========================================================================
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';

export const ADAPTERS = new Set(['plan', 'prototype', 'statechart', 'audit']);

const ATTENTION_STATUS_RE = /\b(attention|warn|warning|block|blocked|fail|failed|error|escalate|escalated|unknown|needs_attention|p0|p1)\b/i;
const EVIDENCE_COL_RE = /^(evidence|evidences|artifact|artifacts|pointer|pointers|proof|证据|证据指针)$/i;
const STATUS_COL_RE = /^(status|level|severity|verdict|result|attention|状态|级别)$/i;

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function listFiles(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((ent) => ent.isFile() && !ent.name.startsWith('.'))
      .map((ent) => ent.name)
      .sort();
  } catch {
    return [];
  }
}

export function detectAdapter(inputPath, explicitAdapter) {
  if (explicitAdapter) {
    if (!ADAPTERS.has(explicitAdapter)) {
      const err = new Error(`不支持的 --adapter「${explicitAdapter}」；仅支持 plan、prototype、statechart、audit`);
      err.code = 'INVALID_ADAPTER';
      throw err;
    }
    return explicitAdapter;
  }
  const abs = resolve(inputPath);
  if (!existsSync(abs)) return 'plan';
  const st = statSync(abs);
  if (st.isFile()) {
    const name = basename(abs).toLowerCase();
    const ext = extname(abs).toLowerCase();
    if (name === 'plan.json' || /^plan-v\d+\.json$/.test(name) || ext === '.json') return 'plan';
    if (ext === '.tsv' || name === 'decisions.tsv') return 'audit';
    if (ext === '.mmd') return 'statechart';
    if (ext === '.html' || ext === '.htm') return 'prototype';
    return 'plan';
  }
  if (st.isDirectory()) {
    const files = listFiles(abs);
    if (files.includes('plan.json')) return 'plan';
    if (files.includes('decisions.tsv')) return 'audit';
    const hasMmd = files.some((f) => f.toLowerCase().endsWith('.mmd'));
    const hasHtml = files.some((f) => /\.html?$/i.test(f));
    if (hasMmd && !hasHtml) return 'statechart';
    if (hasHtml) return 'prototype';
    if (files.includes('report.md')) return 'statechart';
  }
  return 'plan';
}

function extractHtmlTitle(html, fallback) {
  const m = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  return m ? m[1].trim() : fallback;
}

export function extractHtmlMetaVersion(html) {
  const text = String(html || '');
  for (const m of text.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\bname\s*=\s*["']smyw-version["']/i.test(tag)) continue;
    const contentMatch = /\bcontent\s*=\s*["']\s*v?(\d+)\s*["']/i.exec(tag);
    if (!contentMatch) continue;
    const parsed = Number.parseInt(contentMatch[1], 10);
    if (Number.isSafeInteger(parsed) && parsed >= 1) return parsed;
  }
  return null;
}

export function computePrototypeFingerprint(baselineInputs) {
  if (!Array.isArray(baselineInputs) || !baselineInputs.length) return '';
  const canonical = [...baselineInputs]
    .sort((a, b) => String(a.file).localeCompare(String(b.file)))
    .map((item) => `${item.file}:${item.sha256}`)
    .join('\n');
  return createHash('sha256').update(canonical).digest('hex');
}

export function reconcilePrototypeVersion({ planDir, explicitVersion = null, fingerprint = '' }) {
  const stateFile = join(planDir, '.smyw-version.json');
  let saved = null;
  if (existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (Number.isSafeInteger(parsed?.version) && parsed.version >= 1 && typeof parsed?.fingerprint === 'string') {
        saved = { version: parsed.version, fingerprint: parsed.fingerprint };
      }
    } catch {
      saved = null;
    }
  }

  let version;
  if (Number.isSafeInteger(explicitVersion) && explicitVersion >= 1) {
    version = explicitVersion;
  } else if (!saved) {
    version = 1;
  } else if (fingerprint && saved.fingerprint && fingerprint !== saved.fingerprint) {
    version = saved.version + 1;
  } else {
    version = saved.version;
  }

  if (!saved || saved.version !== version || saved.fingerprint !== fingerprint) {
    const tmpFile = `${stateFile}.tmp.${process.pid}`;
    writeFileSync(tmpFile, JSON.stringify({ version, fingerprint, updatedAt: new Date().toISOString() }, null, 2) + '\n');
    renameSync(tmpFile, stateFile);
  }
  return version;
}

const VARIANT_KEY_RE = /^[A-Za-z0-9_-]{1,32}$/;

function addVariant(map, rawKey, rawLabel) {
  const key = String(rawKey || '').trim();
  if (!VARIANT_KEY_RE.test(key)) return;
  const label = String(rawLabel || '').trim();
  const prev = map.get(key);
  if (!prev) {
    map.set(key, { key, label });
  } else if (!prev.label && label) {
    prev.label = label;
  }
}

function extractObjectField(objText, fieldNames) {
  for (const name of fieldNames) {
    const re = new RegExp(`(?:^|[,{\\s])${name}\\s*:\\s*(['"\`])([^'"\`]+)\\1`);
    const m = re.exec(objText);
    if (m) return m[2].trim();
  }
  return '';
}

export function extractPrototypeVariants(html) {
  const map = new Map();
  const text = String(html || '');

  const arrayDeclRe = /(?:const|let|var)\s+[A-Za-z0-9_$]*variant[A-Za-z0-9_$]*\s*=\s*\[([\s\S]*?)\]/gi;
  for (const m of text.matchAll(arrayDeclRe)) {
    const body = m[1];
    const objMatches = [...body.matchAll(/\{([^{}]*)\}/g)];
    if (objMatches.length) {
      for (const om of objMatches) {
        const key = extractObjectField(om[1], ['key', 'id', 'value', 'variant']);
        const label = extractObjectField(om[1], ['name', 'label', 'title']);
        addVariant(map, key, label);
      }
    } else {
      for (const sm of body.matchAll(/(['"`])([A-Za-z0-9_-]{1,32})\1/g)) {
        addVariant(map, sm[2], '');
      }
    }
  }

  for (const m of text.matchAll(/<[^>]*\bdata-variant\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0];
    const labelMatch = /\bdata-(?:variant-label|label)\s*=\s*["']([^"']+)["']/i.exec(tag);
    addVariant(map, m[1], labelMatch ? labelMatch[1] : '');
  }

  for (const m of text.matchAll(/[?&]variant=([A-Za-z0-9_-]+(?:\|[A-Za-z0-9_-]+)*)/g)) {
    for (const part of m[1].split('|')) addVariant(map, part, '');
  }

  if (map.size < 2) {
    const includesRe = /\[([^\]]+)\]\.includes\([^)]*variant[^)]*\)/gi;
    for (const m of text.matchAll(includesRe)) {
      for (const sm of m[1].matchAll(/(['"`])([A-Za-z0-9_-]{1,32})\1/g)) {
        addVariant(map, sm[2], '');
      }
    }
  }

  if (map.size < 2) {
    const switchRe = /switch\s*\([^)]*variant[^)]*\)\s*\{([\s\S]*?)\}/gi;
    for (const m of text.matchAll(switchRe)) {
      for (const cm of m[1].matchAll(/\bcase\s+(['"`])([A-Za-z0-9_-]{1,32})\1\s*:/g)) {
        addVariant(map, cm[2], '');
      }
    }
  }

  return [...map.values()];
}

const VIEW_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STATE_SWITCH_ATTRS = ['preset', 'state', 'tab', 'view', 'mode', 'scene', 'filter'];

function validateViewPanels(panels, viewLabel, errors) {
  const validPanels = [];
  const byId = new Map();
  let usesQuery = false;

  for (let j = 0; j < panels.length; j++) {
    const pn = panels[j];
    if (!pn || typeof pn !== 'object' || Array.isArray(pn)) {
      errors.push(`${viewLabel}.panels[${j}] 必须是对象`);
      continue;
    }
    const pnId = String(pn.id || '').trim();
    const pnName = String(pn.name || '').trim();
    if (!VIEW_ID_RE.test(pnId)) {
      errors.push(`${viewLabel}.panels[${j}] 缺少合法 id`);
      continue;
    }
    if (byId.has(pnId)) {
      errors.push(`${viewLabel}.panels 中存在重复 id「${pnId}」`);
      continue;
    }
    if (!pnName) errors.push(`${viewLabel}.panels[${j}]（${pnId}）缺少 name`);

    const fromSelector = String(pn.fromSelector || '').trim();
    const triggerLabel = String(pn.triggerLabel || '').trim();
    const afterAction = String(pn.afterAction || '').trim();
    const query = typeof pn.query === 'string' ? pn.query.trim().replace(/^\?/, '') : '';
    if (!fromSelector) errors.push(`${viewLabel}.panels[${j}]（${pnId}）缺少 fromSelector，无法画出触发连线`);
    if (!triggerLabel) errors.push(`${viewLabel}.panels[${j}]（${pnId}）缺少 triggerLabel，连线缺少跳转标签`);
    if (!afterAction && !query) errors.push(`${viewLabel}.panels[${j}]（${pnId}）须声明 afterAction 或 query 以渲染目标状态`);
    if (query) usesQuery = true;

    const normalized = { ...pn, id: pnId, name: pnName, fromSelector, triggerLabel };
    if (query) normalized.query = query;
    byId.set(pnId, normalized);
    validPanels.push(normalized);
  }

  for (const pn of validPanels) {
    if (!pn.parent) continue;
    const parentId = String(pn.parent).trim();
    if (!byId.has(parentId)) {
      errors.push(`Wireflow 校验失败：${viewLabel} 面板 #${pn.id} 的 parent「${parentId}」未在同页 panels[] 中定义`);
      continue;
    }
    const visited = new Set([pn.id]);
    let cur = parentId;
    while (cur) {
      if (visited.has(cur)) {
        errors.push(`Wireflow 校验失败：${viewLabel} 面板 #${pn.id} 的 parent 链存在循环引用`);
        break;
      }
      visited.add(cur);
      const next = byId.get(cur);
      cur = next && next.parent ? String(next.parent).trim() : '';
    }
  }

  return { validPanels, usesQuery };
}

export function extractPrototypeViews(html) {
  const text = String(html || '');
  const match = /<script\b[^>]*\bid\s*=\s*["']smyw-views["'][^>]*>([\s\S]*?)<\/script>/i.exec(text);
  if (!match) return { found: false, views: [], errors: [] };

  let parsed;
  try {
    parsed = JSON.parse(match[1].trim());
  } catch (err) {
    return { found: true, views: [], errors: [`<script id="smyw-views"> JSON 解析失败：${err.message}`] };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { found: true, views: [], errors: ['<script id="smyw-views"> 必须是非空 JSON 数组'] };
  }

  const views = [];
  const errors = [];
  const seenIds = new Set();
  let usesQuery = false;
  let totalPanels = 0;
  let hasVariants = false;

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`smyw-views[${i}] 必须是对象`);
      continue;
    }
    const id = String(item.id || '').trim();
    const name = String(item.name || '').trim();
    const viewLabel = `smyw-views[${i}]（${id || '未命名'}）`;
    if (!VIEW_ID_RE.test(id)) errors.push(`smyw-views[${i}] 缺少合法 id（仅允许字母/数字/_/-）`);
    else if (seenIds.has(id)) errors.push(`smyw-views 中存在重复 id「${id}」`);
    else seenIds.add(id);

    if (!name) errors.push(`${viewLabel} 缺少 name`);

    const rawQuery = typeof item.query === 'string' ? item.query.trim().replace(/^\?/, '') : '';
    if (rawQuery) usesQuery = true;

    const view = { id, name, query: rawQuery };
    if (typeof item.variant === 'string' && item.variant.trim()) {
      view.variant = item.variant.trim();
      hasVariants = true;
    }
    if (Number.isFinite(item.viewport) && item.viewport > 0) view.viewport = Math.round(item.viewport);
    if (Array.isArray(item.changes) && item.changes.length > 0) {
      view.changes = item.changes.filter((c) => c && typeof c === 'object' && String(c.id || '').trim());
    }
    if (Array.isArray(item.panels) && item.panels.length > 0) {
      const res = validateViewPanels(item.panels, viewLabel, errors);
      if (res.usesQuery) usesQuery = true;
      if (res.validPanels.length) {
        view.panels = res.validPanels;
        totalPanels += res.validPanels.length;
      }
    }
    views.push(view);
  }

  if (views.length >= 4 && totalPanels === 0 && !hasVariants) {
    errors.push(
      `smyw-views 将 ${views.length} 个非变体视图全部平铺为顶层画板且未声明 panels[] Wireflow 跳转关系；请只保留主场景作为顶层视图，将触发弹层、抽屉、展开态与交互状态挂到对应主页面的 panels[]（含 fromSelector、triggerLabel、afterAction/query、可选 parent 与 extract）`
    );
  }

  if (usesQuery) {
    const htmlWithoutManifest = text.slice(0, match.index) + text.slice(match.index + match[0].length);
    if (!/\b(?:URLSearchParams|location\.search)\b/.test(htmlWithoutManifest)) {
      errors.push('smyw-views 声明了 query 参数，但 HTML 未读取 URLSearchParams / location.search，各画板会渲染为同一默认态');
    }
  }

  return { found: true, views, errors };
}

function hasSingleViewOptOut(html) {
  const text = String(html || '');
  for (const m of text.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\bname\s*=\s*["']smyw-single-view["']/i.test(tag)) continue;
    if (/\bcontent\s*=\s*["']\s*(?:true|1|yes)\s*["']/i.test(tag)) return true;
  }
  return false;
}

export function detectCollapsedInteractiveUi(html) {
  const text = String(html || '');
  const signals = [];

  if (/\brole\s*=\s*["'](?:alert)?dialog["']/i.test(text) || /\baria-modal\s*=\s*["']true["']/i.test(text) || /<dialog\b/i.test(text)) {
    signals.push('存在 dialog/modal 弹层');
  } else if (/\.(?:modal|drawer|popover|roster|sheet|dialog)\b[^{]*\{[^}]*\bdisplay\s*:\s*none\b/i.test(text)) {
    signals.push('存在默认隐藏的 modal/drawer/popover/roster 浮层');
  }

  for (const attr of STATE_SWITCH_ATTRS) {
    const values = new Set();
    const re = new RegExp(`\\bdata-${attr}\\s*=\\s*["']([^"']+)["']`, 'gi');
    for (const m of text.matchAll(re)) {
      const val = m[1].trim();
      if (val) values.add(val);
    }
    if (values.size >= 2) {
      signals.push(`data-${attr} (${[...values].slice(0, 5).join('/')})`);
    }
  }

  return signals;
}

function loadPrototypeAdapter(inputPath, emptySpec) {
  const abs = resolve(inputPath);
  const st = statSync(abs);
  const planDir = st.isDirectory() ? abs : dirname(abs);
  const htmlFiles = st.isDirectory()
    ? listFiles(abs).filter((f) => /\.html?$/i.test(f))
    : [basename(abs)];

  if (!htmlFiles.length) {
    return {
      adapter: 'prototype',
      planPath: abs,
      planDir,
      specFile: null,
      raw: '',
      plan: { id: 'prototype-empty', title: basename(planDir), version: 1, stage: 'prototype', adapter: 'prototype', pages: [] },
      spec: emptySpec,
      errors: [`UI 原型目录 ${abs} 中未找到 .html 文件`],
      warnings: [],
      summary: 'prototype 适配器：未找到 HTML 文件'
    };
  }

  // index.html 与 moodboard.html 排在最前
  htmlFiles.sort((a, b) => {
    const rank = (name) => name.toLowerCase() === 'index.html' ? 0 : name.toLowerCase() === 'moodboard.html' ? 1 : 2;
    return (rank(a) - rank(b)) || a.localeCompare(b);
  });

  const pages = [];
  const baselineInputs = [];
  const errors = [];
  let explicitVersion = null;
  for (const file of htmlFiles) {
    const full = join(planDir, file);
    const html = readFileSync(full, 'utf8');
    const title = extractHtmlTitle(html, file.replace(/\.html?$/i, ''));
    const metaVersion = extractHtmlMetaVersion(html);
    if (metaVersion !== null) {
      explicitVersion = explicitVersion === null ? metaVersion : Math.max(explicitVersion, metaVersion);
    }
    const baseId = file.replace(/\.html?$/i, '').replace(/[^A-Za-z0-9_-]+/g, '-').toLowerCase();
    const declared = extractPrototypeViews(html);
    baselineInputs.push({ id: baseId, file, sha256: sha256File(full) });

    if (declared.found) {
      for (const err of declared.errors) errors.push(`${file}: ${err}`);
      for (const v of declared.views) {
        const page = {
          id: `${baseId}-${v.id.toLowerCase()}`,
          name: v.name,
          path: v.query ? `/${file}?${v.query}` : `/${file}`,
          html: file,
          sourceFile: file
        };
        if (v.variant) {
          page.variant = v.variant;
          page.variantLabel = v.name;
        }
        if (v.viewport) page.viewport = v.viewport;
        if (v.changes) page.changes = v.changes;
        if (v.panels) page.panels = v.panels;
        pages.push(page);
      }
      continue;
    }

    const variants = extractPrototypeVariants(html);
    if (variants.length > 1) {
      for (const v of variants) {
        const displayName = v.label || `${title} · 方案 ${v.key}`;
        pages.push({
          id: `${baseId}-${v.key.toLowerCase()}`,
          name: displayName,
          path: `/${file}?variant=${encodeURIComponent(v.key)}`,
          html: file,
          sourceFile: file,
          variant: v.key,
          variantLabel: v.label || `方案 ${v.key}`
        });
      }
    } else {
      pages.push({ id: baseId, name: title, path: `/${file}`, html: file, sourceFile: file });
      if (!hasSingleViewOptOut(html)) {
        const signals = detectCollapsedInteractiveUi(html);
        if (signals.length > 0) {
          errors.push(
            `${file}: 检测到未展开的交互态/浮层（${signals.join('；')}），但仅生成 1 张画板；请在 HTML 内声明 <script type="application/json" id="smyw-views"> 并按 URLSearchParams(location.search) 渲染所有可达状态与浮层（或拆分为多 HTML / ?variant=）；若确认仅单态，请加 <meta name="smyw-single-view" content="true">`
          );
        }
      }
    }
  }

  const prototypeFingerprint = computePrototypeFingerprint(baselineInputs);
  const plan = {
    id: `prototype-${basename(planDir)}`,
    title: `${basename(planDir)} · UI 原型审阅`,
    summary: '零仪式挂载 UI 原型（支持多状态与变体并排、DOM 点选批注与确认后视觉基线冻结）',
    version: explicitVersion ?? 1,
    stage: 'prototype',
    adapter: 'prototype',
    target: '.',
    pages,
    flows: [],
    backend: []
  };

  return {
    adapter: 'prototype',
    planPath: st.isDirectory() ? join(planDir, htmlFiles[0]) : abs,
    planDir,
    specFile: null,
    raw: JSON.stringify(plan),
    plan,
    spec: emptySpec,
    baselineInputs,
    explicitVersion,
    prototypeFingerprint,
    errors,
    warnings: [],
    summary: errors.length
      ? `✖ prototype 适配器校验失败：${errors.length} 个错误（${pages.length} 个视图）`
      : `✔ prototype 适配器已挂载 ${pages.length} 个视图（${htmlFiles.length} 个 HTML 文件）`
  };
}

function loadStatechartAdapter(inputPath, projectMarkdown, emptySpec) {
  const abs = resolve(inputPath);
  const st = statSync(abs);
  const planDir = st.isDirectory() ? abs : dirname(abs);
  const files = st.isDirectory() ? listFiles(abs) : [basename(abs)];
  const mmdFiles = files.filter((f) => f.toLowerCase().endsWith('.mmd'));
  const reportFile = st.isDirectory() && files.includes('report.md') ? join(planDir, 'report.md') : null;
  const decisionTableFile = st.isDirectory() && files.includes('decision-table.md') ? join(planDir, 'decision-table.md') : null;

  if (!mmdFiles.length && !reportFile) {
    return {
      adapter: 'statechart',
      planPath: abs,
      planDir,
      specFile: null,
      raw: '',
      plan: { id: 'statechart-empty', title: basename(planDir), version: 1, stage: 'prototype', adapter: 'statechart', pages: [] },
      spec: emptySpec,
      errors: [`statechart 目录 ${abs} 中未找到 .mmd 或 report.md`],
      warnings: [],
      summary: 'statechart 适配器：缺少 .mmd 或 report.md'
    };
  }

  const flowParts = [];
  for (const mmd of mmdFiles) {
    const content = readFileSync(join(planDir, mmd), 'utf8').trim();
    if (content) flowParts.push('```mermaid\n' + content + '\n```');
  }
  const reportText = reportFile ? readFileSync(reportFile, 'utf8').trim() : '';
  if (reportText) flowParts.push(reportText);

  const testingParts = [];
  if (decisionTableFile) {
    const dt = readFileSync(decisionTableFile, 'utf8').trim();
    if (dt) testingParts.push(dt);
  } else if (reportText && /\|.+\|\s*\n\s*\|[\s:|-]+\|/.test(reportText)) {
    testingParts.push(reportText);
  }

  const virtualMarkdown = [
    '## Problem Statement',
    `直挂 /statechart 产物目录：${basename(planDir)}`,
    '## Business Flow',
    flowParts.join('\n\n') || 'N/A',
    '## Testing Decisions',
    testingParts.join('\n\n') || '（无独立判定表）',
    '## Dependencies',
    '- Blocked by: 无',
    '- Blocks: 无'
  ].join('\n\n');

  const spec = projectMarkdown(virtualMarkdown);
  const plan = {
    id: `statechart-${basename(planDir)}`,
    title: `${basename(planDir)} · 状态图与判定表审阅`,
    summary: '零仪式挂载 /statechart 产物（含语义违约叠层、反例轨迹与判定表行级批注）',
    version: 1,
    stage: 'prototype',
    adapter: 'statechart',
    pages: [],
    flows: [{ id: 'statechart-flow', name: '状态图与反例轨迹', steps: [] }],
    backend: []
  };

  return {
    adapter: 'statechart',
    planPath: st.isDirectory() ? join(planDir, mmdFiles[0] || 'report.md') : abs,
    planDir,
    specFile: null,
    raw: virtualMarkdown,
    plan,
    spec,
    errors: [],
    warnings: [],
    summary: `✔ statechart 适配器已挂载 ${mmdFiles.length} 份 .mmd${reportFile ? ' + report.md' : ''}${spec.decisionTables?.length ? ` + ${spec.decisionTables.length} 张判定表` : ''}`
  };
}

export function parseDecisionsTsv(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (!lines.length) return { columns: [], rows: [], errors: ['decisions.tsv 为空'] };
  const columns = lines[0].split('\t').map((c) => c.trim());
  if (columns.length < 2 || columns.some((c) => !c)) {
    return { columns: [], rows: [], errors: ['decisions.tsv 表头至少需要两列非空字段（Tab 分隔）'] };
  }
  const statusIdx = columns.findIndex((c) => STATUS_COL_RE.test(c));
  const evidenceIdx = columns.findIndex((c) => EVIDENCE_COL_RE.test(c));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split('\t').map((c) => c.trim());
    const record = {};
    columns.forEach((col, idx) => { record[col] = cells[idx] ?? ''; });
    const rawEvidence = evidenceIdx >= 0 ? (cells[evidenceIdx] ?? '') : '';
    const evidence = rawEvidence
      ? rawEvidence.split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const statusValue = statusIdx >= 0 ? (cells[statusIdx] ?? '') : '';
    const needsAttention = ATTENTION_STATUS_RE.test(statusValue) || ATTENTION_STATUS_RE.test(lines[i]);
    rows.push({ index: i, id: `row-${i}`, cells, record, status: statusValue, evidence, needsAttention });
  }
  return { columns, rows, errors: [] };
}

export function renderAuditHtml({ title, attentionMarkdown, columns, rows, attentionRows }) {
  const attentionItems = attentionMarkdown
    ? `<pre class="audit-attention-md">${escapeHtml(attentionMarkdown)}</pre>`
    : attentionRows.length
      ? `<ul class="audit-attention-list">${attentionRows.map((r) => `<li><a href="#${escapeHtml(r.id)}"><strong>${escapeHtml(r.id)}</strong></a> · ${escapeHtml(r.cells.slice(0, 4).join(' | '))}</li>`).join('')}</ul>`
      : '<p class="audit-ok">无异常 Attention 项，所有决策记录正常。</p>';

  const headerHtml = columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('');
  const bodyHtml = rows.map((row) => {
    const cls = row.needsAttention ? ' class="is-attention"' : '';
    const tds = columns.map((col, idx) => {
      const val = row.cells[idx] ?? '';
      if (EVIDENCE_COL_RE.test(col) && row.evidence.length) {
        const links = row.evidence.map((ptr) => {
          if (/^https?:\/\//i.test(ptr)) {
            return `<a href="${escapeHtml(ptr)}" target="_blank" rel="noreferrer">${escapeHtml(ptr)}</a>`;
          }
          return `<details class="evidence-box" data-evidence="${escapeHtml(ptr)}"><summary>${escapeHtml(ptr)}</summary><pre class="evidence-body">展开查看证据…</pre></details>`;
        }).join(' ');
        return `<td>${links}</td>`;
      }
      return `<td>${escapeHtml(val)}</td>`;
    }).join('');
    return `<tr id="${escapeHtml(row.id)}" data-smyw-id="${escapeHtml(row.id)}"${cls}><td>${row.index}</td>${tds}</tr>`;
  }).join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; margin: 24px; color: #1f2937; background: #fafafa; }
  h1 { font-size: 20px; margin: 0 0 12px; }
  .audit-attention { background: #fff7ed; border: 1px solid #fdba74; border-radius: 8px; padding: 12px 16px; margin-bottom: 18px; }
  .audit-attention h2 { font-size: 14px; margin: 0 0 8px; color: #9a3412; }
  .audit-attention-md { margin: 0; white-space: pre-wrap; font-size: 13px; }
  .audit-ok { margin: 0; color: #166534; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; background: #fff; font-size: 13px; }
  th, td { border: 1px solid #e5e7eb; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 600; }
  tr.is-attention { background: #fef2f2; }
  .evidence-box summary { cursor: pointer; color: #2563eb; }
  .evidence-body { margin: 6px 0 0; padding: 8px; background: #f9fafb; border-radius: 4px; max-height: 240px; overflow: auto; font-size: 12px; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <section class="audit-attention" data-smyw-id="attention-summary">
    <h2>Attention 异常提炼（${attentionRows.length} / ${rows.length}）</h2>
    ${attentionItems}
  </section>
  <table>
    <thead><tr><th>#</th>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
  <script>
    document.querySelectorAll('details.evidence-box').forEach((box) => {
      box.addEventListener('toggle', async () => {
        if (!box.open || box.dataset.loaded) return;
        box.dataset.loaded = '1';
        const pre = box.querySelector('.evidence-body');
        const ptr = box.dataset.evidence || '';
        try {
          const res = await fetch('/__smyw/evidence?path=' + encodeURIComponent(ptr));
          pre.textContent = res.ok ? await res.text() : ('无法读取证据：' + res.status);
        } catch (err) {
          pre.textContent = '读取失败：' + err.message;
        }
      });
    });
  </script>
</body>
</html>`;
}

function loadAuditAdapter(inputPath, emptySpec) {
  const abs = resolve(inputPath);
  const st = statSync(abs);
  const planDir = st.isDirectory() ? abs : dirname(abs);
  const tsvPath = st.isDirectory() ? join(abs, 'decisions.tsv') : abs;
  if (!existsSync(tsvPath)) {
    return {
      adapter: 'audit',
      planPath: tsvPath,
      planDir,
      specFile: null,
      raw: '',
      plan: { id: 'audit-empty', title: basename(planDir), version: 1, stage: 'prototype', adapter: 'audit', pages: [] },
      spec: emptySpec,
      errors: [`audit 目录 ${abs} 中未找到 decisions.tsv`],
      warnings: [],
      summary: 'audit 适配器：缺少 decisions.tsv'
    };
  }
  const raw = readFileSync(tsvPath, 'utf8');
  const parsed = parseDecisionsTsv(raw);
  if (parsed.errors.length) {
    return {
      adapter: 'audit',
      planPath: tsvPath,
      planDir,
      specFile: null,
      raw,
      plan: { id: 'audit-invalid', title: basename(planDir), version: 1, stage: 'prototype', adapter: 'audit', pages: [] },
      spec: emptySpec,
      errors: parsed.errors,
      warnings: [],
      summary: 'audit 适配器：decisions.tsv 校验失败'
    };
  }

  const attentionPath = ['Attention.md', 'attention.md']
    .map((f) => join(planDir, f))
    .find((f) => existsSync(f));
  const attentionMarkdown = attentionPath ? readFileSync(attentionPath, 'utf8').trim() : '';
  const attentionRows = parsed.rows.filter((r) => r.needsAttention);
  const title = `${basename(planDir)} · 晨间决策审计`;
  const inlineHtml = renderAuditHtml({
    title,
    attentionMarkdown,
    columns: parsed.columns,
    rows: parsed.rows,
    attentionRows
  });

  const plan = {
    id: `audit-${basename(planDir)}`,
    title,
    summary: `零仪式挂载 decisions.tsv（共 ${parsed.rows.length} 行，Attention ${attentionRows.length} 项；支持展开证据指针与行级批注回流）`,
    version: 1,
    stage: 'prototype',
    adapter: 'audit',
    pages: [{ id: 'morning-audit', name: '晨间决策审计', path: '/__smyw/local/morning-audit', inlineHtml }],
    flows: [],
    backend: []
  };

  return {
    adapter: 'audit',
    planPath: tsvPath,
    planDir,
    specFile: null,
    raw,
    plan,
    spec: emptySpec,
    audit: {
      sourceFile: relative(planDir, tsvPath) || basename(tsvPath),
      attentionFile: attentionPath ? relative(planDir, attentionPath) : null,
      attentionMarkdown,
      columns: parsed.columns,
      rows: parsed.rows,
      attentionCount: attentionRows.length
    },
    errors: [],
    warnings: [],
    summary: `✔ audit 适配器已挂载 ${parsed.rows.length} 条决策记录（Attention ${attentionRows.length} 项）`
  };
}

function normalizeSelectedPrototype(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const mode = raw.mode === 'hybrid' ? 'hybrid' : (raw.pageId || raw.variant ? 'single' : null);
  if (!mode) return null;
  return {
    mode,
    pageId: typeof raw.pageId === 'string' ? raw.pageId.trim() : '',
    variant: typeof raw.variant === 'string' ? raw.variant.trim() : '',
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    note: typeof raw.note === 'string' ? raw.note.trim() : ''
  };
}

export function freezeVisualBaseline({ inboxDir, version, baselineInputs = [], selectedPrototype = null }) {
  const file = join(inboxDir, `visual-baseline-v${version}.json`);
  const selected = normalizeSelectedPrototype(selectedPrototype);
  const payload = {
    format: 'smyw-visual-baseline@1',
    adapter: 'prototype',
    version,
    frozenAt: new Date().toISOString(),
    ...(selected ? { selectedPrototype: selected } : {}),
    pages: baselineInputs
  };
  writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
  return { file, payload };
}

export function loadAdapterInput(inputPath, { adapter, projectMarkdown, emptySpec }) {
  const resolved = detectAdapter(inputPath, adapter);
  if (resolved === 'plan') return null;
  const abs = resolve(inputPath);
  if (!existsSync(abs)) {
    return {
      adapter: resolved,
      planPath: abs,
      planDir: dirname(abs),
      specFile: null,
      raw: '',
      plan: { id: 'missing', title: basename(abs), version: 1, stage: 'prototype', adapter: resolved, pages: [] },
      spec: emptySpec,
      errors: [`输入路径不存在：${abs}`],
      warnings: [],
      summary: `${resolved} 适配器：路径不存在`
    };
  }
  if (resolved === 'prototype') return loadPrototypeAdapter(abs, emptySpec);
  if (resolved === 'statechart') return loadStatechartAdapter(abs, projectMarkdown, emptySpec);
  if (resolved === 'audit') return loadAuditAdapter(abs, emptySpec);
  return null;
}
