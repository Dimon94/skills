import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { activeNodes, computeUdeCoverage, createEmptyGraph, loadGraph, saveGraph, validateGraph } from './lib.mjs';
import { exportMarkdown } from './export-md.mjs';

export const CONFIG_FILE = join(homedir(), '.config', 'toc-causal', 'config.json');

function writeJsonAtomic(filePath, obj) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  renameSync(tmp, filePath);
}

export function readUserConfig() {
  if (!existsSync(CONFIG_FILE)) return {};
  try { return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

export function setKbRoot(kbRoot) {
  const abs = resolve(String(kbRoot).replace(/^~(?=\/|$)/, homedir()));
  const cfg = readUserConfig();
  cfg.kbRoot = abs;
  writeJsonAtomic(CONFIG_FILE, cfg);
  mkdirSync(join(abs, 'projects'), { recursive: true });
  return abs;
}

export function resolveKbRoot() {
  if (process.env.TOC_KB_ROOT && process.env.TOC_KB_ROOT.trim()) {
    return resolve(process.env.TOC_KB_ROOT.trim().replace(/^~(?=\/|$)/, homedir()));
  }
  const cfg = readUserConfig();
  if (cfg.kbRoot && String(cfg.kbRoot).trim()) {
    return resolve(String(cfg.kbRoot).trim().replace(/^~(?=\/|$)/, homedir()));
  }
  return null;
}

export function requireKbRoot() {
  const root = resolveKbRoot();
  if (!root) {
    throw new Error(
      'UNCONFIGURED: 尚未配置仓外知识库路径。请先询问用户的知识库目录，再运行 cli.mjs kb config --set <路径>'
    );
  }
  return root;
}

export function projectDir(project, kbRoot = requireKbRoot()) {
  const slug = String(project || '').trim();
  if (!slug || /[/\\]|\.\./.test(slug)) {
    throw new Error(`项目名非法：${project}（仅允许单层 slug，不可含路径分隔符）`);
  }
  return join(kbRoot, 'projects', slug);
}

export function draftGraphPath(project, kbRoot = requireKbRoot()) {
  return join(projectDir(project, kbRoot), 'draft', 'graph.json');
}

export function loadProjectIndex(project, kbRoot = requireKbRoot()) {
  const pDir = projectDir(project, kbRoot);
  const idxPath = join(pDir, 'index.json');
  if (!existsSync(idxPath)) {
    throw new Error(`知识库中尚无项目 "${project}"（${idxPath}）。请先运行 cli.mjs kb init ${project} --title ... --goal ...`);
  }
  return { pDir, idxPath, index: JSON.parse(readFileSync(idxPath, 'utf8')) };
}

export function kbInit({ project, title, goal, fromGraph }) {
  const kbRoot = requireKbRoot();
  const pDir = projectDir(project, kbRoot);
  const idxPath = join(pDir, 'index.json');
  const dPath = join(pDir, 'draft', 'graph.json');

  if (existsSync(idxPath)) {
    throw new Error(`项目 "${project}" 已存在：${pDir}。请直接运行 cli.mjs kb status ${project}`);
  }

  let graph;
  if (fromGraph) {
    graph = loadGraph(fromGraph).graph;
    if (title) graph.title = title;
    if (goal) graph.goal = goal;
  } else {
    graph = createEmptyGraph({ id: project, title, goal });
  }

  mkdirSync(join(pDir, 'epochs'), { recursive: true });
  saveGraph(dPath, graph);
  const index = {
    project,
    title: graph.title,
    goal: graph.goal,
    currentEpoch: null,
    draftParentEpoch: null,
    createdAt: new Date().toISOString(),
    epochs: []
  };
  writeJsonAtomic(idxPath, index);
  return { pDir, draftPath: dPath, index };
}

export function kbFreeze({ project, solution, criteria, forceReason = '' }) {
  const kbRoot = requireKbRoot();
  const { pDir, idxPath, index } = loadProjectIndex(project, kbRoot);
  const dPath = join(pDir, 'draft', 'graph.json');
  const { graph } = loadGraph(dPath);

  const errs = validateGraph(graph);
  const active = activeNodes(graph);
  const coreProblems = active.filter((n) => n.kind === 'core_problem');
  const injections = active.filter((n) => n.kind === 'injection');
  const cov = computeUdeCoverage(graph);

  if (coreProblems.length === 0) errs.push('冻结门禁失败：至少需要 1 个活跃的核心卡点（core_problem）。');
  if (injections.length === 0) errs.push('冻结门禁失败：至少需要 1 个活跃的破局动作（injection）。');
  if (!solution || !String(solution).trim()) errs.push('冻结门禁失败：缺少必填 --solution（锁定的解决方案）。');
  if (!criteria || !String(criteria).trim()) errs.push('冻结门禁失败：缺少必填 --criteria（事后判定约束是否解除的验收标准）。');
  if (cov.totalUdes > 0 && cov.coreCount > 0 && cov.ratio < 0.7 && !String(forceReason || '').trim()) {
    const pct = Math.round(cov.ratio * 100);
    errs.push(
      `冻结门禁失败：核心卡点仅覆盖 ${cov.coveredUdes}/${cov.totalUdes}（${pct}%）项表层痛点（要求 ≥70%，未覆盖：${cov.uncoveredIds.join(', ')}）；请继续深挖共同根因，或传 --force-reason 留痕例外。`
    );
  }
  if (errs.length) {
    throw new Error(`无法冻结现状基线：\n${errs.map((e) => '  - ' + e).join('\n')}`);
  }

  const nextNum = index.epochs.length + 1;
  const epochId = `epoch-${String(nextNum).padStart(3, '0')}`;
  const epochDir = join(pDir, 'epochs', epochId);
  if (existsSync(epochDir)) {
    throw new Error(`不可变保护：纪元目录已存在且禁止覆写：${epochDir}`);
  }

  const now = new Date().toISOString();
  const supersedes = index.currentEpoch || null;
  const record = {
    id: epochId,
    project,
    status: 'locked',
    frozenAt: now,
    supersedes,
    graphVersion: graph.version,
    udeCoverage: cov,
    forceReason: String(forceReason || '').trim() || null,
    constraints: coreProblems.map((n) => ({
      id: n.id,
      label: n.label,
      status: n.status,
      constraintType: n.constraintType || null
    })),
    injections: injections.map((n) => ({
      id: n.id,
      label: n.label,
      status: n.status,
      subordinate: n.subordinate || ''
    })),
    solution: String(solution).trim(),
    criteria: String(criteria).trim(),
    verification: null
  };

  mkdirSync(epochDir, { recursive: true });
  writeJsonAtomic(join(epochDir, 'graph.json'), graph);
  writeJsonAtomic(join(epochDir, 'record.json'), record);

  const header = [
    `> **纪元基线**：\`${epochId}\`（${supersedes ? `取代 \`${supersedes}\`` : '首个基线'}）| 冻结于 ${now}`,
    `> **锁定方案**：${record.solution}`,
    `> **验收标准（PDCA）**：${record.criteria}`,
    ''
  ].join('\n');
  writeFileSync(join(epochDir, 'summary.md'), header + '\n' + exportMarkdown(graph), 'utf8');

  index.title = graph.title;
  index.goal = graph.goal;
  index.currentEpoch = epochId;
  index.draftParentEpoch = epochId;
  index.epochs.push({
    id: epochId,
    status: 'locked',
    frozenAt: now,
    supersedes,
    constraints: coreProblems.map((n) => `${n.id}:${n.label}`),
    solution: record.solution,
    criteria: record.criteria,
    verifiedAt: null,
    outcome: null
  });
  writeJsonAtomic(idxPath, index);
  return { epochId, epochDir, record, index };
}

export function kbVerify({ project, epochId, outcome, evidence, note = '' }) {
  if (!['resolved', 'unresolved'].includes(outcome)) {
    throw new Error(`--outcome 非法："${outcome}"，仅允许 resolved 或 unresolved。`);
  }
  if (!evidence || !String(evidence).trim()) {
    throw new Error('缺少必填 --evidence（执行后的真实效果证据）。');
  }

  const kbRoot = requireKbRoot();
  const { pDir, idxPath, index } = loadProjectIndex(project, kbRoot);
  const targetId = epochId || index.currentEpoch;
  if (!targetId) {
    throw new Error(`项目 "${project}" 尚无已冻结纪元，请先运行 kb freeze。`);
  }
  const epMeta = index.epochs.find((e) => e.id === targetId);
  if (!epMeta) throw new Error(`找不到纪元：${targetId}`);

  const epochDir = join(pDir, 'epochs', targetId);
  const recPath = join(epochDir, 'record.json');
  const record = JSON.parse(readFileSync(recPath, 'utf8'));
  const frozenGraph = JSON.parse(readFileSync(join(epochDir, 'graph.json'), 'utf8'));

  const now = new Date().toISOString();
  const verification = {
    verifiedAt: now,
    outcome,
    evidence: String(evidence).trim(),
    note: String(note || '').trim()
  };

  writeJsonAtomic(join(epochDir, 'verification.json'), verification);
  record.status = outcome;
  record.verification = verification;
  writeJsonAtomic(recPath, record);

  epMeta.status = outcome;
  epMeta.verifiedAt = now;
  epMeta.outcome = outcome;

  const dPath = join(pDir, 'draft', 'graph.json');
  const nextDraft = structuredClone(frozenGraph);
  nextDraft.parentEpoch = targetId;
  nextDraft.layout = {};

  if (outcome === 'resolved') {
    const resolvedIds = new Set(
      activeNodes(nextDraft).filter((n) => n.kind === 'core_problem').map((n) => n.id)
    );
    for (const n of nextDraft.nodes) {
      if (resolvedIds.has(n.id)) {
        n.archived = true;
        n.evidence = n.evidence || [];
        n.evidence.push({
          id: `ev-verify-${targetId}`,
          source: `${targetId} 验真(resolved)`,
          summary: verification.evidence,
          author: 'agent'
        });
      }
    }
    nextDraft.edges = nextDraft.edges
      .filter((e) => !resolvedIds.has(e.to))
      .map((e) => {
        const remaining = e.from.filter((f) => !resolvedIds.has(f));
        return { ...e, from: remaining, gate: remaining.length >= 2 ? 'and' : 'single' };
      })
      .filter((e) => e.from.length > 0);
    nextDraft.groups = (nextDraft.groups || [])
      .map((g) => ({ ...g, nodeIds: g.nodeIds.filter((id) => !resolvedIds.has(id)) }))
      .filter((g) => g.nodeIds.length >= 2);
    nextDraft.annotations = [];
    nextDraft.questions = [];
    saveGraph(dPath, nextDraft, `基于 ${targetId}（约束已解除）派生下一纪元草稿`, { resetLayout: true });
    index.draftParentEpoch = targetId;
  } else {
    nextDraft.annotations = nextDraft.annotations || [];
    nextDraft.annotations.push({
      id: `ann-verify-${targetId}`,
      targetType: 'node',
      targetId: record.constraints[0]?.id || '',
      targets: record.constraints.map((c) => ({ type: 'node', id: c.id })),
      kind: 'objection',
      clrPrompt: '方案执行后约束未解除，是否遗漏了并行约束或前置假设为假？',
      text: `[${targetId} 验真未解除] ${verification.evidence}${verification.note ? ' — ' + verification.note : ''}`,
      author: 'agent',
      version: nextDraft.version,
      status: 'open',
      createdAt: now
    });
    saveGraph(dPath, nextDraft, `${targetId} 验真未解除，拉回草稿复诊`, { resetLayout: true });
  }

  writeJsonAtomic(idxPath, index);
  return { epochId: targetId, outcome, verification, draftPath: dPath, index };
}

export function readProjectEpochs(graphPath) {
  const abs = resolve(graphPath);
  const parent = dirname(abs);
  if (!parent.endsWith('/draft') && !parent.endsWith('\\draft')) return null;
  const pDir = dirname(parent);
  const idxPath = join(pDir, 'index.json');
  if (!existsSync(idxPath)) return null;
  const index = JSON.parse(readFileSync(idxPath, 'utf8'));
  return { pDir, index };
}

export function loadEpochSnapshot(pDir, epochId) {
  const epDir = join(pDir, 'epochs', epochId);
  const gPath = join(epDir, 'graph.json');
  const rPath = join(epDir, 'record.json');
  if (!existsSync(gPath) || !existsSync(rPath)) return null;
  return {
    graph: JSON.parse(readFileSync(gPath, 'utf8')),
    record: JSON.parse(readFileSync(rPath, 'utf8'))
  };
}

export function formatKbStatus(project) {
  const kbRoot = requireKbRoot();
  const { pDir, index } = loadProjectIndex(project, kbRoot);
  const dPath = join(pDir, 'draft', 'graph.json');
  const draftLoaded = existsSync(dPath) ? loadGraph(dPath).graph : null;
  const cur = index.currentEpoch ? index.epochs.find((e) => e.id === index.currentEpoch) : null;
  const chain = index.epochs.length
    ? index.epochs.map((e) => `${e.id}[${e.status}]`).join(' -> ')
    : '尚无冻结纪元';
  const lines = [
    `[KB:${index.project}] ${index.title}`,
    `知识库目录：${pDir}`,
    `演进链：${chain}`,
    cur ? `当前基线：${cur.id} (${cur.status}) | 约束：${cur.constraints.join('；')}` : '当前基线：未冻结',
    cur ? `锁定方案：${cur.solution} | 验收标准：${cur.criteria}` : '锁定方案：待诊断收敛',
    draftLoaded ? `活跃草稿：v${draftLoaded.version}（活跃节点 ${activeNodes(draftLoaded).length}，路径 ${dPath}）` : '活跃草稿：无'
  ];
  return lines.join('\n');
}
