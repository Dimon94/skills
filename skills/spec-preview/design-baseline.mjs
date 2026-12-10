// ==========================================================================
// L3: As-Built UI Baseline（DESIGN.md）初始化与零悬空引用校验唯一 owner。
// L4: resolveDesignFiles 定位仓根 DESIGN.md 或 AGENTS.md「设计基线：」指针；
//     checkDesignBaseline 逐条核验引用的组件、Token 与路由路径在仓库内存在；
//     initDesign 在缺失时生成零悬空模板。
// L5: 任一越界或不存在的路径抛出 PreviewError('DesignBaselineError', detail)。
// L6: 解析指针 → 扫描本地引用路径 → 核验仓内边界与存在性。
// ==========================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PreviewError } from './preview-error.mjs';

const INDEX_LINE = /^设计基线\s*[:：]\s*(.+)$/m;
const REPO_REF = /repo:\/\/([^\s`'"<>),，、;；]+)/g;
const BACKTICK_PATH = /`((?:[\w.-]+\/)+[\w.-]+(?:\/|(?:\.[a-zA-Z0-9]+))?)`/g;
const MD_LINK = /\[[^\]]+\]\(([^)#\s]+)(?:#[^)]*)?\)/g;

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

function extractDeclaredPaths(markdown) {
  const refs = new Set();
  // 跳过围栏代码块中的示例，避免误判非路径代码片段
  const stripped = String(markdown || '').replace(/```[\s\S]*?```/g, '');
  for (const [, p] of stripped.matchAll(REPO_REF)) refs.add({ raw: `repo://${p}`, rel: p, fromRoot: true });
  for (const [, p] of stripped.matchAll(BACKTICK_PATH)) {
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

export function checkDesignBaseline(repoRoot) {
  const root = resolve(repoRoot);
  const designFiles = resolveDesignFiles(root);
  for (const file of designFiles) {
    const text = readFileSync(file, 'utf8');
    const baseDir = dirname(file);
    const label = relative(root, file) || 'DESIGN.md';
    for (const ref of extractDeclaredPaths(text)) {
      const candidate = ref.fromRoot
        ? join(root, ref.rel)
        : (existsSync(join(baseDir, ref.rel)) ? join(baseDir, ref.rel) : join(root, ref.rel));
      assertInsideRepo(root, candidate, ref.raw, label);
    }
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
