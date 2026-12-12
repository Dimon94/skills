import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { withProjectLock, writeJsonAtomic } from './project-files.mjs';

const loadedDrafts = new WeakMap();
export const META_CHANGE = '原地更新图谱标题/目标';

export const NODE_KINDS = ['ude', 'intermediate', 'core_problem', 'injection', 'desirable_effect', 'nbr'];
export const NODE_STATUSES = ['verified', 'assumption', 'refuted'];
export const CONSTRAINT_TYPES = ['policy', 'physical'];
export const EDGE_GATES = ['single', 'and'];
export const CLOUD_EDGES = ['B-D', "C-D'", "D-D'"];
export const ANNOTATION_KINDS = ['question', 'evidence', 'objection', 'suggestion'];
export const QUESTION_STATUSES = ['open', 'answered', 'closed'];

export const CONSTRAINT_TYPE_LABEL_ZH = {
  policy: '政策/规则卡点',
  physical: '资源/产能卡点'
};

export const KIND_LABEL_ZH = {
  ude: '表层痛点',
  intermediate: '中间因果',
  core_problem: '核心卡点',
  injection: '破局动作',
  desirable_effect: '目标结果',
  nbr: '潜在风险'
};

export const STATUS_LABEL_ZH = {
  verified: '已核实',
  assumption: '待验证假设',
  refuted: '已推翻'
};

export const CLR_PROMPTS = [
  '只有原因发生，就一定会导致结果吗？还缺什么前提？',
  '这个前提本身有真实证据吗，还是我们拍脑袋猜的？',
  '因果方向会不会反了（其实是结果导致了原因）？',
  '还有没有别的独立原因也能造成同样结果？'
];

export function createEmptyGraph({ id, title, goal }) {
  const now = new Date().toISOString();
  return {
    id: id || 'causal-graph',
    title,
    goal,
    version: 1,
    nodes: [],
    edges: [],
    groups: [],
    layout: {},
    cloud: null,
    annotations: [],
    questions: [],
    history: [{ version: 1, at: now, summary: '初始化因果图谱' }]
  };
}

// INVARIANT: 同一工作稿的所有入口共用实际项目目录、写锁和读入时的原件。TEST: S10。
export function draftProject(path) {
  if (!existsSync(path)) return null;
  const file = realpathSync.native(path);
  const dir = dirname(dirname(file));
  return file === join(dir, 'draft', 'graph.json') && existsSync(join(dir, 'epochs')) &&
    existsSync(join(dir, 'index.json')) ? dir : null;
}

export function loadGraph(filePath) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    throw new Error(`找不到图谱文件：${abs}。请先运行 init 创建。`);
  }
  const project = draftProject(abs);
  const raw = readFileSync(project ? join(project, 'draft', 'graph.json') : abs, 'utf8');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw new Error(`图谱文件格式无效：${abs} 缺少 nodes 或 edges 数组。`);
  }
  data.groups = Array.isArray(data.groups) ? data.groups : [];
  data.layout = data.layout && typeof data.layout === 'object' ? data.layout : {};
  data.annotations = Array.isArray(data.annotations) ? data.annotations : [];
  data.questions = Array.isArray(data.questions) ? data.questions : [];
  data.history = Array.isArray(data.history) ? data.history : [];
  if (project) loadedDrafts.set(data, { project, raw });
  return { abs, dir: dirname(abs), graph: data };
}

export function recordChange(graph, summary, at = new Date().toISOString()) {
  graph.version = (Number(graph.version) || 0) + 1;
  graph.history = Array.isArray(graph.history) ? graph.history : [];
  graph.history.push({ version: graph.version, at, summary });
}

// IN: 知识库编辑沿用 loadGraph 返回的对象。FAIL: 拒绝覆盖读入后已变更的工作稿。
export function saveGraph(filePath, graph, changeSummary, { resetLayout = false } = {}) {
  const abs = resolve(filePath);
  const dir = draftProject(abs);
  const target = dir ? join(dir, 'draft', 'graph.json') : abs;
  const loaded = loadedDrafts.get(graph);
  function save(replace) {
    if (dir && (loaded?.project !== dir || loaded.raw !== readFileSync(target, 'utf8'))) {
      throw new Error(`项目 ${basename(dir)} 草稿冲突，请重新读取 ${abs} 再编辑。`);
    }
    if (resetLayout) graph.layout = {};
    if (changeSummary) recordChange(graph, changeSummary);
    const saved = replace(target, graph);
    if (dir) loaded.raw = saved;
    return graph;
  }
  return dir ? withProjectLock(dir, save) : save(writeJsonAtomic);
}

function inactiveReason(node) {
  if (node.status === 'refuted') return 'refuted';
  if (node.archived) return 'archived';
}

export function activeNodes(graph) {
  return graph.nodes.filter((n) => !inactiveReason(n));
}

function detectCycleFromAdj(ids, adj) {
  const state = new Map();
  const stack = [];
  function dfs(u) {
    state.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) || []) {
      if (state.get(v) === 1) {
        const start = stack.indexOf(v);
        return [...stack.slice(start), v];
      }
      if (!state.get(v)) {
        const cyc = dfs(v);
        if (cyc) return cyc;
      }
    }
    stack.pop();
    state.set(u, 2);
    return null;
  }
  for (const id of ids) {
    if (!state.get(id)) {
      const cyc = dfs(id);
      if (cyc) return cyc;
    }
  }
  return null;
}

function detectCycle(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const adj = new Map([...ids].map((id) => [id, []]));
  for (const e of edges) {
    if (!ids.has(e.to)) continue;
    for (const f of e.from) {
      if (ids.has(f)) adj.get(f).push(e.to);
    }
  }
  return detectCycleFromAdj(ids, adj);
}

function detectQuotientCycle(nodes, edges, groups) {
  if (!groups || groups.length === 0) return null;
  const nodeToGroup = new Map();
  for (const g of groups) {
    for (const nid of g.nodeIds || []) nodeToGroup.set(nid, g.id);
  }
  const qIds = new Set();
  for (const n of nodes) qIds.add(nodeToGroup.get(n.id) || n.id);
  const adj = new Map([...qIds].map((id) => [id, new Set()]));
  for (const e of edges) {
    const toQ = nodeToGroup.get(e.to) || e.to;
    if (!adj.has(toQ)) continue;
    for (const f of e.from) {
      const fromQ = nodeToGroup.get(f) || f;
      if (fromQ !== toQ && adj.has(fromQ)) adj.get(fromQ).add(toQ);
    }
  }
  return detectCycleFromAdj(qIds, adj);
}

function validateEdges(edges, nodeMap) {
  const errors = [];
  const edgeIds = new Set();
  const connected = new Set();
  for (const e of edges) {
    if (!e.id || typeof e.id !== 'string') {
      errors.push('存在缺少有效 id 的连线。');
      continue;
    }
    if (edgeIds.has(e.id)) errors.push(`连线 ID 重复：${e.id}`);
    edgeIds.add(e.id);
    if (!EDGE_GATES.includes(e.gate)) {
      errors.push(`连线 ${e.id} 的 gate="${e.gate}" 非法，允许值：${EDGE_GATES.join(', ')}`);
    }
    if (!Array.isArray(e.from) || e.from.length === 0) {
      errors.push(`连线 ${e.id} 缺少 from 节点数组。`);
    } else {
      if (e.gate === 'and' && e.from.length < 2) {
        errors.push(`连线 ${e.id} 为 AND 门，但 from 仅有 ${e.from.length} 个原因（至少需要 2 个）。`);
      }
      if (e.gate === 'single' && e.from.length !== 1) {
        errors.push(`连线 ${e.id} 为 single 门，但 from 有 ${e.from.length} 个原因（必须为 1 个，多因请改用 --gate and）。`);
      }
      for (const fid of e.from) {
        if (!nodeMap.has(fid)) errors.push(`连线 ${e.id} 引用了不存在的源节点：${fid}`);
        if (fid === e.to) errors.push(`连线 ${e.id} 存在自环：${fid} -> ${e.to}`);
        connected.add(fid);
      }
    }
    if (!nodeMap.has(e.to)) {
      errors.push(`连线 ${e.id} 引用了不存在的目标节点：${e.to}`);
    } else {
      connected.add(e.to);
    }
  }

  return { errors, connected };
}

/**
 * @typedef {{id: string, from: string[], to: string, gate: 'and'|'single', note?: string}} Edge
 * @typedef {{edge: Edge, state: 'joint'|'single'} |
 *   {edge: Edge, state: 'review', inactive: Array<{id: string, reason: 'refuted'|'archived'}>}} Relation
 */

/**
 * 每次读图先检查原始连线，再按边号解释当前关系。历史边只留在原图。
 * 同次读取的投影、导出和路径计算共用此结果，不写回图谱。
 * @returns {ReadonlyMap<string, Relation>}
 * @throws {Error} 连线结构或引用无效，须先修复原图。
 * @see repo://skills/toc-causal/tests/relations.test.mjs
 */
export function analyzeRelations(graph) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const { errors } = validateEdges(graph.edges, nodes);
  if (errors.length) throw new Error(errors.join('\n'));

  const relations = new Map();
  for (const edge of graph.edges) {
    if (inactiveReason(nodes.get(edge.to))) continue;
    const inactive = [];
    for (const id of edge.from) {
      const reason = inactiveReason(nodes.get(id));
      if (reason) inactive.push({ id, reason });
    }
    if (!inactive.length) {
      relations.set(edge.id, { edge, state: edge.gate === 'and' ? 'joint' : 'single' });
    } else if (edge.gate === 'and') {
      relations.set(edge.id, { edge, state: 'review', inactive });
    }
  }
  return relations;
}

function reviewReasons(relation) {
  return relation.inactive.map(({ id, reason }) => `${id} ${reason === 'refuted' ? '已推翻' : '已归档'}`).join('、');
}

export function formatRelation(graph, edge, relations) {
  const relation = relations.get(edge.id);
  const sources = edge.from.join(' 且 ');
  const original = `原条件 ${sources}，目标 ${edge.to}`;
  if (!relation) return `仅保留历史。${original}`;
  const assumptions = graph.nodes.filter((n) => n.status === 'assumption' && !n.archived && edge.from.includes(n.id));
  const pending = assumptions.length ? `（${assumptions.map((n) => n.id).join('、')} 待验证假设）` : '';
  if (relation.state === 'review') {
    return `待复核，暂停采用。${original}${pending}。${reviewReasons(relation)}`;
  }
  return `${sources}${pending} → ${edge.to}`;
}

export function validateGraph(graph, { allowIsolated = false } = {}) {
  const errors = [];
  if (!graph.title || !String(graph.title).trim()) errors.push('图谱缺少 title。');
  if (!graph.goal || !String(graph.goal).trim()) errors.push('图谱缺少 goal。');

  const nodeMap = new Map();
  for (const n of graph.nodes) {
    if (!n.id || typeof n.id !== 'string') {
      errors.push('存在缺少有效 id 的节点。');
      continue;
    }
    if (nodeMap.has(n.id)) errors.push(`节点 ID 重复：${n.id}`);
    nodeMap.set(n.id, n);
    if (!NODE_KINDS.includes(n.kind)) {
      errors.push(`节点 ${n.id} 的 kind="${n.kind}" 非法，允许值：${NODE_KINDS.join(', ')}`);
    }
    if (!NODE_STATUSES.includes(n.status)) {
      errors.push(`节点 ${n.id} 的 status="${n.status}" 非法，允许值：${NODE_STATUSES.join(', ')}`);
    }
    if (!n.label || !String(n.label).trim()) {
      errors.push(`节点 ${n.id} 缺少 label。`);
    }
    if (n.status === 'verified' && (!Array.isArray(n.evidence) || n.evidence.length === 0)) {
      errors.push(`节点 ${n.id} 标记为 verified 但缺少 evidence；请用 evidence add 补充证据或改回 assumption。`);
    }
    if (n.constraintType && !CONSTRAINT_TYPES.includes(n.constraintType)) {
      errors.push(`节点 ${n.id} 的 constraintType="${n.constraintType}" 非法，允许值：${CONSTRAINT_TYPES.join(', ')}`);
    }
  }

  const active = activeNodes(graph);
  const { errors: edgeErrors, connected } = validateEdges(graph.edges, nodeMap);
  errors.push(...edgeErrors);

  const cycle = detectCycle(graph.nodes, graph.edges);
  if (cycle) {
    errors.push(`图谱存在因果环路：${cycle.join(' -> ')}；请检查因果倒置或拆解环路。`);
  }

  if (!allowIsolated && active.length > 1) {
    const isolated = active.filter((n) => !connected.has(n.id)).map((n) => n.id);
    if (isolated.length > 0) {
      errors.push(`存在孤立活跃节点：${isolated.join(', ')}；请用 edge add 接入因果链或归档。`);
    }
    const activeIds = new Set(active.map((n) => n.id));
    const undirected = new Map([...activeIds].map((id) => [id, new Set()]));
    for (const e of graph.edges) {
      if (!activeIds.has(e.to)) continue;
      for (const f of e.from) {
        if (!activeIds.has(f)) continue;
        undirected.get(f).add(e.to);
        undirected.get(e.to).add(f);
      }
    }
    const seen = new Set();
    const components = [];
    for (const id of activeIds) {
      if (seen.has(id)) continue;
      const comp = [];
      const queue = [id];
      seen.add(id);
      while (queue.length) {
        const cur = queue.shift();
        comp.push(cur);
        for (const nxt of undirected.get(cur) || []) {
          if (!seen.has(nxt)) {
            seen.add(nxt);
            queue.push(nxt);
          }
        }
      }
      components.push(comp);
    }
    if (components.length > 1) {
      const hasCore = active.some((n) => n.kind === 'core_problem');
      const frtKinds = new Set(['injection', 'desirable_effect', 'nbr']);
      for (const comp of components) {
        if (comp.length < 2) continue;
        const compHasCore = comp.some((id) => nodeMap.get(id)?.kind === 'core_problem');
        const compHasFrt = comp.some((id) => frtKinds.has(nodeMap.get(id)?.kind));
        if (hasCore && compHasFrt && !compHasCore) {
          errors.push(
            `破局/结果分支 [${comp.join(', ')}] 与核心卡点互不连通，形成孤岛子图；请用 edge add 补齐因果桥接边（如 core_problem -> injection）将全图串通。`
          );
        }
      }
    }
  }

  const groups = Array.isArray(graph.groups) ? graph.groups : [];
  const groupIds = new Set();
  const nodeOwner = new Map();
  for (const g of groups) {
    if (!g.id || typeof g.id !== 'string') {
      errors.push('存在缺少有效 id 的逻辑块（group）。');
      continue;
    }
    if (groupIds.has(g.id)) errors.push(`逻辑块 ID 重复：${g.id}`);
    if (nodeMap.has(g.id)) errors.push(`逻辑块 ID 与节点 ID 冲突：${g.id}`);
    groupIds.add(g.id);
    if (!g.label || !String(g.label).trim()) errors.push(`逻辑块 ${g.id} 缺少 label。`);
    if (!Array.isArray(g.nodeIds) || g.nodeIds.length < 2) {
      errors.push(`逻辑块 ${g.id} 至少需要包含 2 个节点。`);
      continue;
    }
    const seenInGroup = new Set();
    for (const nid of g.nodeIds) {
      if (!nodeMap.has(nid)) {
        errors.push(`逻辑块 ${g.id} 引用了不存在的节点：${nid}`);
      } else if (seenInGroup.has(nid)) {
        errors.push(`逻辑块 ${g.id} 重复包含节点：${nid}`);
      } else if (nodeOwner.has(nid)) {
        errors.push(`节点 ${nid} 同时归属于逻辑块 ${nodeOwner.get(nid)} 与 ${g.id}；首期仅支持单层互斥分组。`);
      } else {
        seenInGroup.add(nid);
        nodeOwner.set(nid, g.id);
      }
    }
  }
  if (!cycle && groups.length > 0) {
    const qCycle = detectQuotientCycle(graph.nodes, graph.edges, groups);
    if (qCycle) {
      errors.push(`逻辑块分组导致收缩后的因果图成环：${qCycle.join(' -> ')}；请把夹在中间的节点一并纳入分组或拆开分组。`);
    }
  }

  if (graph.cloud !== null && graph.cloud !== undefined) {
    const c = graph.cloud;
    const req = ['goal', 'needB', 'needC', 'actionD', 'actionDPrime'];
    const missing = req.filter((k) => !c[k] || !String(c[k]).trim());
    if (missing.length > 0) {
      errors.push(`冲突云缺少必填格：${missing.join(', ')}。`);
    }
    if (!allowIsolated && (!Array.isArray(c.assumptions) || c.assumptions.length === 0)) {
      errors.push('冲突云缺少隐含假设（assumptions）；请用 cloud add-assumption 至少登记 1 条待攻破假设。');
    }
    if (Array.isArray(c.assumptions)) {
      for (const a of c.assumptions) {
        if (!CLOUD_EDGES.includes(a.edge)) {
          errors.push(`冲突云假设 ${a.id || '?'} 的 edge="${a.edge}" 非法，允许值：${CLOUD_EDGES.join(', ')}`);
        }
      }
    }
  }

  const questions = Array.isArray(graph.questions) ? graph.questions : [];
  const qIds = new Set();
  for (const q of questions) {
    if (!q.id || typeof q.id !== 'string') {
      errors.push('存在缺少有效 id 的顾问追问（question）。');
      continue;
    }
    if (qIds.has(q.id)) errors.push(`顾问追问 ID 重复：${q.id}`);
    qIds.add(q.id);
    if (!q.prompt || !String(q.prompt).trim()) errors.push(`顾问追问 ${q.id} 缺少 prompt。`);
    if (!Array.isArray(q.options) || q.options.length < 2) {
      errors.push(`顾问追问 ${q.id} 至少需要 2 个可选项（options）。`);
    }
    if (!QUESTION_STATUSES.includes(q.status)) {
      errors.push(`顾问追问 ${q.id} 的 status="${q.status}" 非法，允许值：${QUESTION_STATUSES.join(', ')}`);
    }
  }

  return errors;
}

export function computeUdeCoverage(graph, relations = analyzeRelations(graph)) {
  const active = activeNodes(graph);
  const activeIds = new Set(active.map((n) => n.id));
  const udes = active.filter((n) => n.kind === 'ude');
  const cores = active.filter((n) => n.kind === 'core_problem');
  const adj = new Map([...activeIds].map((id) => [id, []]));
  for (const { edge, state } of relations.values()) {
    if (state === 'review') continue;
    for (const id of edge.from) adj.get(id).push(edge.to);
  }
  const visited = new Set(cores.map((n) => n.id));
  const queue = [...visited];
  while (queue.length) {
    const u = queue.shift();
    for (const v of adj.get(u) || []) {
      if (!visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }
  const coveredUdes = udes.filter((u) => visited.has(u.id)).length;
  const uncoveredIds = udes.filter((u) => !visited.has(u.id)).map((u) => u.id);
  return {
    totalUdes: udes.length,
    coveredUdes,
    uncoveredIds,
    ratio: udes.length === 0 ? null : coveredUdes / udes.length,
    coreCount: cores.length
  };
}

export function computeWarnings(graph, relations = analyzeRelations(graph), cov = computeUdeCoverage(graph, relations)) {
  const warnings = [];
  for (const relation of relations.values()) {
    if (relation.state === 'review') {
      warnings.push(`连线 ${relation.edge.id} 待复核，暂停采用。${reviewReasons(relation)}。`);
    }
  }
  if (cov.totalUdes > 0 && cov.coreCount > 0 && cov.ratio < 0.7) {
    const pct = Math.round(cov.ratio * 100);
    warnings.push(
      `核心卡点仅覆盖 ${cov.coveredUdes}/${cov.totalUdes}（${pct}%）项表层痛点（建议 ≥70%，未覆盖：${cov.uncoveredIds.join(', ')}）；可继续通过画布顾问追问深挖共同根因。`
    );
  }
  return warnings;
}

export function rollupGroupState(members) {
  const hasNbr = members.some((m) => m.kind === 'nbr');
  const hasCore = members.some((m) => m.kind === 'core_problem');
  const hasAssumption = members.some((m) => m.status === 'assumption');
  return {
    kind: hasNbr ? 'nbr' : (hasCore ? 'core_problem' : 'intermediate'),
    status: hasAssumption ? 'assumption' : 'verified'
  };
}

export function projectCollapsedGraph(graph, relations = analyzeRelations(graph)) {
  const active = activeNodes(graph);
  const activeMap = new Map(active.map((n) => [n.id, n]));
  const groups = Array.isArray(graph.groups) ? graph.groups : [];

  const openByTarget = new Map();
  for (const a of (graph.annotations || []).filter((x) => x.status === 'open')) {
    const list = Array.isArray(a.targets) && a.targets.length ? a.targets : [{ type: a.targetType, id: a.targetId }];
    for (const t of list) {
      const key = `${t.type}:${t.id}`;
      openByTarget.set(key, (openByTarget.get(key) || 0) + 1);
    }
  }

  const collapsedNodeToGroup = new Map();
  const visibleNodes = [];
  const expandedGroups = [];

  for (const g of groups) {
    const members = (g.nodeIds || []).map((id) => activeMap.get(id)).filter(Boolean);
    if (members.length === 0) continue;
    const rolled = rollupGroupState(members);
    const groupOpen = (openByTarget.get(`group:${g.id}`) || 0) +
      members.reduce((sum, m) => sum + (openByTarget.get(`node:${m.id}`) || 0), 0);

    if (g.collapsed) {
      for (const m of members) collapsedNodeToGroup.set(m.id, g.id);
      visibleNodes.push({
        id: g.id,
        isGroup: true,
        groupId: g.id,
        label: g.label,
        nodeIds: members.map((m) => m.id),
        memberCount: members.length,
        kind: rolled.kind,
        status: rolled.status,
        openAnnotations: groupOpen
      });
    } else {
      expandedGroups.push({
        id: g.id,
        label: g.label,
        nodeIds: members.map((m) => m.id),
        kind: rolled.kind,
        status: rolled.status,
        openAnnotations: groupOpen
      });
    }
  }

  for (const n of active) {
    if (!collapsedNodeToGroup.has(n.id)) {
      visibleNodes.push({
        ...n,
        isGroup: false,
        openAnnotations: openByTarget.get(`node:${n.id}`) || 0
      });
    }
  }

  const mapEndpoint = (id) => collapsedNodeToGroup.get(id) || id;
  const edges = [];
  const review = [];
  for (const relation of relations.values()) {
    if (relation.state === 'review') {
      review.push(relation);
      continue;
    }
    const { edge } = relation;
    const to = mapEndpoint(edge.to);
    // 分组只能合并画线端点，不能合并关系或改变原门。详情按原边号回查。
    const from = [...new Set(edge.from.map(mapEndpoint))].filter((id) => id !== to);
    if (from.length) edges.push({ ...edge, from, to, originalEdgeId: edge.id });
  }
  return { nodes: visibleNodes, edges, expandedGroups, review };
}

export function formatStatusSummary(graph) {
  const active = activeNodes(graph);
  const refuted = graph.nodes.filter((n) => n.status === 'refuted' || n.archived);
  const core = active.filter((n) => n.kind === 'core_problem');
  const injections = active.filter((n) => n.kind === 'injection');
  const openAssumptions = active.filter((n) => n.status === 'assumption');
  const openInbox = (graph.annotations || []).filter((a) => a.status === 'open');
  const openQuestions = (graph.questions || []).filter((q) => q.status === 'open');
  const answeredQuestions = (graph.questions || []).filter((q) => q.status === 'answered');
  const groups = graph.groups || [];
  const collapsedCount = groups.filter((g) => g.collapsed).length;
  const relations = analyzeRelations(graph);
  const reviewCount = [...relations.values()].filter((r) => r.state === 'review').length;
  const cov = computeUdeCoverage(graph, relations);
  const warnings = computeWarnings(graph, relations, cov);
  const errors = validateGraph(graph);
  const fmtCore = (n) => `${n.id}(${n.label}${n.constraintType ? ` · ${CONSTRAINT_TYPE_LABEL_ZH[n.constraintType]}` : ''})`;
  const fmtInj = (n) => `${n.id}(${n.label}${n.subordinate ? ` | 停做：${n.subordinate}` : ''})`;
  const covLine = cov.totalUdes > 0
    ? `${cov.coveredUdes}/${cov.totalUdes} (${Math.round(cov.ratio * 100)}%)${cov.ratio < 0.7 ? ' [低于70%建议继续深挖]' : ''}`
    : '暂无表层痛点(ude)';
  const lines = [
    `[${graph.id}] ${graph.title} (v${graph.version})`,
    `目标：${graph.goal}`,
    `节点：活跃 ${active.length} | 已推翻/归档 ${refuted.length} | 连线 ${graph.edges.length} | 待复核 ${reviewCount} | 逻辑块 ${groups.length}(收起 ${collapsedCount}) | 冲突云 ${graph.cloud ? '已建' : '未建'}`,
    `核心卡点：${core.length ? core.map(fmtCore).join('；') : '未标定'}`,
    `痛点覆盖率：${covLine}`,
    `破局动作：${injections.length ? injections.map(fmtInj).join('；') : '未标定'}`,
    `待证假设(${openAssumptions.length})：${openAssumptions.length ? openAssumptions.map((n) => n.id).join(', ') : '无'}`,
    `顾问追问：待答 ${openQuestions.length} | 已答待消费 ${answeredQuestions.length} | 未读批注 ${openInbox.length}${(openInbox.length + answeredQuestions.length) ? '（运行 inbox 查看）' : ''}`,
    `校验状态：${errors.length === 0 ? (warnings.length ? `PASS (${warnings.length} 项软提示)` : 'PASS') : `FAIL (${errors.length} 项，运行 check 查看)`}`
  ];
  return lines.join('\n');
}
