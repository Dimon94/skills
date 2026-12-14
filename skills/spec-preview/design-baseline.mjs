// ==========================================================================
// L3: As-Built UI Baseline（DESIGN.md）初始化、合入后刷新与零悬空引用校验唯一 owner。
// L4: resolveDesignFiles 定位仓根 DESIGN.md 或 AGENTS.md「设计基线：」指针；
//     checkDesignBaseline 全文校验 repo:// 与本地链接，并仅在 3 个 As-Built 托管节校验反引号路径；
//     initDesign 在缺失时生成零悬空模板；
//     refreshDesign 仅刷新现状坐标区块并逐字节保留非托管节（含 Design Intent 与「视觉与交互约束」），先检后写。
// L5: 任一越界或不存在的路径抛出 PreviewError('DesignBaselineError', detail)，不破坏原文件。
// L6: 解析指针 → 扫描真实仓内坐标 → 合并保留约束节 → 写前零悬空校验 → 落盘并复检。
// ==========================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PreviewError } from './preview-error.mjs';

const INDEX_LINE = /^设计基线\s*[:：]\s*(.+)$/m;
const REPO_REF = /repo:\/\/([^\s`'"<>),，、;；。）」】]+)/g;
const BACKTICK_PATH = /`((?:[\w.-]+\/)+[\w.-]+(?:\/|(?:\.[a-zA-Z0-9]+))?)`/g;
const MD_LINK = /\[[^\]]+\]\(([^)#\s]+)(?:#[^)]*)?\)/g;
const MANAGED_HEADINGS = new Set(['UI 技术栈与源码坐标', 'Design Tokens', '页面与路由清单']);

function assertInsideRepo(repoRoot, target, rawRef, designFile) {
  const root = resolve(repoRoot);
  const full = resolve(target);
  const offset = relative(root, full);
  if (offset === '..' || offset.startsWith(`..${sep}`) || isAbsolute(offset)) {
    throw new PreviewError('DesignBaselineError', `${designFile} 引用越界路径：${rawRef}`);
  }
  if (!existsSync(full)) {
    throw new PreviewError('DesignBaselineError', `${designFile} 存在悬空引用：${rawRef}`);
  }
  return full;
}

export function resolveDesignFiles(repoRoot) {
  const root = resolve(repoRoot);
  const agentsPath = join(root, 'AGENTS.md');
  if (existsSync(agentsPath)) {
    const match = INDEX_LINE.exec(readFileSync(agentsPath, 'utf8'));
    if (match) {
      const entries = match[1].split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
      const files = [];
      for (const entry of entries) {
        const rel = entry.startsWith('repo://') ? entry.slice('repo://'.length) : entry;
        files.push(assertInsideRepo(root, join(root, rel), entry, 'AGENTS.md'));
      }
      return files;
    }
  }
  const rootDesign = join(root, 'DESIGN.md');
  return existsSync(rootDesign) ? [rootDesign] : [];
}

function extractManagedBody(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const kept = [];
  let inManaged = false;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      inManaged = MANAGED_HEADINGS.has(line.slice(3).trim());
      continue;
    }
    if (inManaged) kept.push(line);
  }
  return kept.join('\n');
}

function extractDeclaredPaths(markdown) {
  const refs = new Set();
  const stripped = String(markdown || '').replace(/```[\s\S]*?```/g, '');
  for (const [, p] of stripped.matchAll(REPO_REF)) refs.add({ raw: `repo://${p}`, rel: p, fromRoot: true });
  const managedBody = extractManagedBody(stripped);
  for (const [, p] of managedBody.matchAll(BACKTICK_PATH)) {
    if (/^https?:\/\//i.test(p) || p.startsWith('repo://')) continue;
    refs.add({ raw: p, rel: p, fromRoot: false });
  }
  for (const [, p] of stripped.matchAll(MD_LINK)) {
    if (/^(?:https?:|mailto:|tel:|#)/i.test(p)) continue;
    const isRepo = p.startsWith('repo://');
    refs.add({ raw: p, rel: isRepo ? p.slice('repo://'.length) : p, fromRoot: isRepo });
  }
  return [...refs];
}

function validateDesignMarkdown(repoRoot, file, text) {
  const root = resolve(repoRoot);
  const baseDir = dirname(file);
  const label = relative(root, file) || 'DESIGN.md';
  for (const ref of extractDeclaredPaths(text)) {
    const candidate = ref.fromRoot
      ? join(root, ref.rel)
      : (existsSync(join(baseDir, ref.rel)) ? join(baseDir, ref.rel) : join(root, ref.rel));
    assertInsideRepo(root, candidate, ref.raw, label);
  }
}

export function checkDesignBaseline(repoRoot) {
  const root = resolve(repoRoot);
  const designFiles = resolveDesignFiles(root);
  for (const file of designFiles) {
    validateDesignMarkdown(root, file, readFileSync(file, 'utf8'));
  }
  return { repoRoot: root, designFiles };
}

function scanExistingCandidates(dir, root) {
  const found = [];
  if (!existsSync(dir)) return found;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') continue;
    const full = join(dir, ent.name);
    const rel = relative(root, full).replace(/\\/g, '/');
    if (ent.isDirectory() && ['src', 'app', 'pages', 'components', 'styles', 'assets', 'skills'].includes(ent.name)) {
      found.push(`repo://${rel}`);
    } else if (ent.isFile() && /\.(css|scss|less|tokens\.json)$/i.test(ent.name)) {
      found.push(`repo://${rel}`);
    }
    if (found.length >= 6) break;
  }
  return found;
}

export function initDesign(repoRoot, appDir = '') {
  const root = resolve(repoRoot);
  const sub = String(appDir || '').trim();
  const targetDir = sub ? resolve(root, sub) : root;
  const offset = relative(root, targetDir);
  if (offset === '..' || offset.startsWith(`..${sep}`) || isAbsolute(offset)) {
    throw new PreviewError('DesignBaselineError', `应用目录越出目标仓库边界：${sub}`);
  }
  mkdirSync(targetDir, { recursive: true });
  const targetFile = join(targetDir, 'DESIGN.md');
  if (!existsSync(targetFile)) {
    const candidates = scanExistingCandidates(targetDir, root);
    const coordLines = candidates.length
      ? candidates.map((p) => `- ${p}`).join('\n')
      : '- 暂未检测到前端源码目录（非 Web 项目可沿用独立 HTML 预览，新增真实组件后补录坐标）';
    const content = [
      '# As-Built UI Baseline（DESIGN.md）',
      '',
      '> 本文件只记录仓库内真实存在的 UI 源码坐标、Design Tokens 与页面路由；所有路径必须可在仓库内解析（零悬空引用）。',
      '',
      '## UI 技术栈与源码坐标',
      '',
      coordLines,
      '',
      '## Design Tokens',
      '',
      '- 待补充真实 Token 源文件坐标（如 CSS 变量表或主题配置文件）',
      '',
      '## 页面与路由清单',
      '',
      '- 待补充真实页面入口坐标与路由映射',
      '',
      '## 视觉与交互约束',
      '',
      '- 改版预览优先复用现有源码 DOM 结构与 CSS 类名，不凭空重画设计系统。',
      '',
    ].join('\n');
    writeFileSync(targetFile, content, 'utf8');
  }
  if (sub) {
    const relDesign = `repo://${relative(root, targetFile).replace(/\\/g, '/')}`;
    const agentsPath = join(root, 'AGENTS.md');
    if (existsSync(agentsPath)) {
      const current = readFileSync(agentsPath, 'utf8');
      if (!current.includes(relDesign)) {
        const updated = INDEX_LINE.test(current)
          ? current.replace(INDEX_LINE, (line) => `${line}、${relDesign}`)
          : `${current.trimEnd()}\n\n设计基线：${relDesign}\n`;
        writeFileSync(agentsPath, updated, 'utf8');
      }
    }
  }
  // 生成后立即自检零悬空引用
  checkDesignBaseline(root);
  return targetFile;
}

const SOURCE_DIR_NAMES = new Set(['src', 'app', 'pages', 'components', 'styles', 'assets', 'skills', 'views', 'layouts']);
const TOKEN_FILE_RE = /(?:tokens?\.(?:json|ts|js|css|scss)|theme\.(?:json|ts|js|css|scss)|tailwind\.config\.(?:js|cjs|mjs|ts)|\.(?:css|scss|less))$/i;
const ROUTE_FILE_RE = /(?:^|\/)(?:pages|routes|app)\/[^/]+\.(?:tsx?|jsx?|vue|svelte|html)$|^index\.html$/i;

function scanBaselineBuckets(dir, root) {
  const sources = [];
  const tokens = [];
  const routes = [];
  function walk(current, depth) {
    if (!existsSync(current) || depth > 2) return;
    for (const ent of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'build') continue;
      const full = join(current, ent.name);
      const rel = relative(root, full).replace(/\\/g, '/');
      const localRel = relative(dir, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        if (depth === 0 && SOURCE_DIR_NAMES.has(ent.name) && sources.length < 12) sources.push(`repo://${rel}`);
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        if (TOKEN_FILE_RE.test(ent.name) && tokens.length < 12) tokens.push(`repo://${rel}`);
        if (ROUTE_FILE_RE.test(localRel) && routes.length < 12) routes.push(`repo://${rel}`);
      }
    }
  }
  walk(dir, 0);
  return { sources, tokens, routes };
}

function splitDesignSections(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const preserved = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      const heading = line.slice(3).trim();
      current = { heading, lines: [line] };
      if (!MANAGED_HEADINGS.has(heading)) preserved.push(current);
    } else if (current && !MANAGED_HEADINGS.has(current.heading)) {
      current.lines.push(line);
    }
  }
  return preserved.map(sec => ({
    heading: sec.heading,
    block: sec.lines.join('\n').trimEnd(),
  }));
}

function formatBucket(items, fallback) {
  return items.length ? items.map(item => `- ${item}`).join('\n') : `- ${fallback}`;
}

function renderRefreshedDesign(buckets, preservedSections) {
  const hasConstraintSection = preservedSections.some(s => s.heading === '视觉与交互约束');
  const tailBlocks = preservedSections.map(s => s.block);
  if (!hasConstraintSection) {
    tailBlocks.push([
      '## 视觉与交互约束',
      '',
      '- 改版预览优先复用现有源码 DOM 结构与 CSS 类名，不凭空重画设计系统。',
    ].join('\n'));
  }
  return [
    '# As-Built UI Baseline（DESIGN.md）',
    '',
    '> 本文件只记录仓库内真实存在的 UI 源码坐标、Design Tokens 与页面路由；所有路径必须可在仓库内解析（零悬空引用）。',
    '',
    '## UI 技术栈与源码坐标',
    '',
    formatBucket(buckets.sources, '暂未检测到前端源码目录（非 Web 项目可沿用独立 HTML 预览，新增真实组件后补录坐标）'),
    '',
    '## Design Tokens',
    '',
    formatBucket(buckets.tokens, '待补充真实 Token 源文件坐标（如 CSS 变量表或主题配置文件）'),
    '',
    '## 页面与路由清单',
    '',
    formatBucket(buckets.routes, '待补充真实页面入口坐标与路由映射'),
    '',
    ...tailBlocks.flatMap(block => [block, '']),
  ].join('\n');
}

export function refreshDesign(repoRoot, appDir = '') {
  const root = resolve(repoRoot);
  const sub = String(appDir || '').trim();
  let targets;
  if (sub) {
    const candidate = resolve(root, sub, 'DESIGN.md');
    targets = [assertInsideRepo(root, candidate, sub, 'refresh-design')];
  } else {
    targets = resolveDesignFiles(root);
    if (!targets.length) {
      throw new PreviewError('DesignBaselineError', '未找到目标仓库的 DESIGN.md（请先运行 init-design 初始化）。');
    }
  }

  // 先在内存中生成并校验所有目标文件，任一悬空或越界引用直接失败且不覆写原文件
  const staged = [];
  let preservedConstraintSections = 0;
  for (const file of targets) {
    const original = readFileSync(file, 'utf8');
    const preserved = splitDesignSections(original);
    if (preserved.some(s => s.heading === '视觉与交互约束')) preservedConstraintSections++;
    const buckets = scanBaselineBuckets(dirname(file), root);
    const nextContent = renderRefreshedDesign(buckets, preserved);
    validateDesignMarkdown(root, file, nextContent);
    staged.push({ file, nextContent });
  }

  for (const { file, nextContent } of staged) {
    writeFileSync(file, nextContent, 'utf8');
  }
  checkDesignBaseline(root);
  return {
    repoRoot: root,
    updatedFiles: staged.map(item => item.file),
    preservedConstraintSections,
  };
}
