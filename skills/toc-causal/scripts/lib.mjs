import { isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { assertWritableOutput, withProjectLock, writeJsonAtomic } from './project-files.mjs';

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

// 画布给经营者看的叫法。CLI 与导出沿用上面的分析用语。
export const PLAIN_LABELS = {
  kind: { ude: '头疼的事', intermediate: '中间原因', core_problem: '最卡的一处', injection: '打算怎么改',
    desirable_effect: '想要的结果', nbr: '可能的副作用' },
  status: { verified: '已查实', assumption: '还在猜', refuted: '已推翻' },
  constraintType: { policy: '规矩卡住', physical: '人手或产能卡住' }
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
  assertWritableOutput(abs);
  assertDistinctPremises(graph);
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

const repeatedPremise = edge => Array.isArray(edge.from) && new Set(edge.from).size !== edge.from.length;
const repetition = edge => `连线 ${edge.id} 的前提重复`;

export function assertDistinctPremises(graph) {
  const edge = graph.edges.find(repeatedPremise);
  if (edge) throw new Error(`${repetition(edge)}，请在草稿副本中核对不同的前提后重试。`);
}

function validateEdges(edges, nodeMap, { allowRepeated = false } = {}) {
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
      if (!allowRepeated && repeatedPremise(e)) errors.push(`${repetition(e)}，请保留不同的节点。`);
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
 * @typedef {{edge: Edge, state: 'joint'|'single'|'unavailable'} |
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
  const { errors } = validateEdges(graph.edges, nodes, { allowRepeated: true });
  if (errors.length) throw new Error(errors.join('\n'));
  return classifyRelations(graph.edges, nodes);
}

function classifyRelations(edges, nodes) {
  const relations = new Map();
  for (const edge of edges) {
    if (repeatedPremise(edge)) {
      relations.set(edge.id, { edge, state: 'unavailable' });
      continue;
    }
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

function reviewReasons(relation, graph) {
  return relation.inactive.map(({ id, reason }) => {
    const label = graph.nodes.find(n => n.id === id).label;
    return `${id} ${reason === 'refuted' ? '已推翻' : '已归档'}「${label}」`;
  }).join('、');
}

export function formatRelation(graph, edge, relations) {
  const relation = relations.get(edge.id);
  const sources = edge.from.join(' 且 ');
  const original = `原条件 ${sources}，目标 ${edge.to}`;
  if (!relation) return `仅保留历史。${original}`;
  if (relation.state === 'unavailable') return `${repetition(edge)}，不能用于推导。${original}`;
  const assumptions = graph.nodes.filter((n) => n.status === 'assumption' && !n.archived && edge.from.includes(n.id));
  const pending = assumptions.length ? `（${assumptions.map((n) => n.id).join('、')} 待验证假设）` : '';
  if (relation.state === 'review') {
    return `待复核，暂停采用。${original}${pending}。${reviewReasons(relation, graph)}`;
  }
  return `${sources}${pending} → ${edge.to}`;
}

export function validateGraph(graph, { allowIsolated = false } = {}) {
  return inspectGraph(graph, { allowIsolated }).errors;
}

// 画布重启时仍要能检查未接完的草稿，并从旧项目切换到只读历史。
export function canvasErrors(graph) {
  const { nodes, errors } = inspectGraph(graph, { allowRepeated: true });
  return nodes ? [] : errors;
}

// 接线未完仍可读原边。只有整图合法时才能沿路径判断痛点和定稿。
function inspectGraph(graph, { allowIsolated = false, allowRepeated = false } = {}) {
  const errors = [];
  const incomplete = [];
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
  const { errors: edgeErrors, connected } = validateEdges(graph.edges, nodeMap, { allowRepeated });
  errors.push(...edgeErrors);

  const cycle = !edgeErrors.length && detectCycle(graph.nodes, graph.edges);
  if (cycle) {
    errors.push(`图谱存在因果环路：${cycle.join(' -> ')}；请检查因果倒置或拆解环路。`);
  }

  if (!edgeErrors.length && !allowIsolated && active.length > 1) {
    const isolated = active.filter((n) => !connected.has(n.id)).map((n) => n.id);
    if (isolated.length > 0) {
      incomplete.push(`存在孤立活跃节点：${isolated.join(', ')}；请用 edge add 接入因果链或归档。`);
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
          incomplete.push(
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
  if (!errors.length && groups.length > 0) {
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

  return { errors: [...errors, ...incomplete], nodes: errors.length ? null : nodeMap };
}

export function lockedNodes(graph) {
  const active = activeNodes(graph);
  return {
    constraints: active.filter(n => n.kind === 'core_problem').map(n => ({
      id: n.id, label: n.label, status: n.status, constraintType: n.constraintType || null
    })),
    injections: active.filter(n => n.kind === 'injection').map(n => ({
      id: n.id, label: n.label, status: n.status, subordinate: n.subordinate || ''
    }))
  };
}

const clean = value => typeof value === 'string' ? value.trim() : '';
const unique = values => [...new Set(values)];

// 状态与折叠会变化。证据只绑定原关系和原话，联合前提换序不改变命题。
function claim(edge, nodes) {
  const proposition = id => {
    const { label, detail = '' } = nodes.get(id);
    return { id, label, detail };
  };
  return { id: edge.id, gate: edge.gate, note: edge.note || '',
    from: [...edge.from].sort().map(proposition), to: proposition(edge.to) };
}

// 编号跨节点引用，归档后也不能复用。旧资料的重号保留在原节点，不能按编号猜来源。
function evidenceIndex(graph) {
  const index = new Map();
  for (const node of graph.nodes) {
    if (!Array.isArray(node.evidence)) continue;
    for (const ev of node.evidence) {
      if (clean(ev?.id)) index.set(ev.id, index.has(ev.id) ? null : ev);
    }
  }
  return index;
}

export function nextEvidenceId(graph, prefix, sequence = 0) {
  const index = evidenceIndex(graph);
  if (!sequence && !index.has(prefix)) return prefix;
  let n = sequence || 1;
  while (index.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** 只在目标节点追加证据。未指明关系的材料不承担因果支持。 */
export function addEvidence(graph, nodeId, { source, summary, author = 'agent', supportsEdge }) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const node = nodes.get(nodeId);
  if (!node) throw new Error(`找不到节点 ${nodeId}，请核对目标节点编号。`);
  if (!clean(source) || !clean(summary)) throw new Error(`节点 ${nodeId} 需要非空的 --source 来源和 --summary 事实摘要。`);
  const evidence = node.evidence ?? [];
  const id = nextEvidenceId(graph, `ev-${nodeId}`, evidence.length + 1);
  const item = { id, source: clean(source), summary: clean(summary), author };
  if (supportsEdge !== undefined) {
    const edge = graph.edges.find(e => e.id === clean(supportsEdge));
    if (!edge || edge.to !== nodeId) throw new Error(`请把 --supports-edge ${supportsEdge} 改为指向 ${nodeId} 的现有连线编号。`);
    const { errors } = validateEdges(graph.edges, nodes);
    if (errors.length) throw new Error(errors.join('\n'));
    item.supportsEdge = claim(edge, nodes);
  }
  node.evidence = [...evidence, item];
  return item;
}

export function describeEvidence(graph, ev) {
  const text = `[${ev.id}] ${ev.source}：${ev.summary}`;
  const scope = ev.supportsEdge;
  if (!scope) return text + '（节点材料）';
  const edge = graph.edges.find(e => e.id === scope.id);
  const matches = edge && isDeepStrictEqual(scope, claim(edge, new Map(graph.nodes.map(n => [n.id, n]))));
  const quote = n => `${n.id}「${n.label}」${n.detail || ''}`;
  return `${text}（${matches ? '对应' : '原命题已变或连线已移除'} ${scope.id}：${scope.from.map(quote).join(' 且 ')} → ${quote(scope.to)}${scope.note ? '，' + scope.note : ''}）`;
}

/** @typedef {{id:string, label:string, kind:'supported'|'pending'|'unexplained', reasons:string[], evidenceIds:string[]}} Pain */

// 原图已通过环路和引用校验。每个节点只保留一条最强解释，旁支只须核实事实，
// 核心路径上的中间推导必须连同上游缺口一起传递。暂停的边不进入候选路径。
function explainPains(graph, nodes, relations) {
  const incoming = new Map();
  for (const { edge, state } of relations.values()) {
    if (state !== 'single' && state !== 'joint') continue;
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    incoming.get(edge.to).push(edge);
  }
  const memo = new Map();
  const material = n => (n.evidence || []).filter(e => clean(e.id) && clean(e.source) && clean(e.summary));
  function fact(n) {
    const evidenceIds = material(n).filter(e => !e.supportsEdge).map(e => e.id);
    const gaps = [];
    if (n.status !== 'verified') gaps.push(`请核实「${n.label}」`);
    if (!evidenceIds.length) gaps.push(`请为 ${n.id}「${n.label}」补充事实来源`);
    return { gaps, reasons: [], evidenceIds };
  }
  function infer(edge, target) {
    const parents = edge.from.map(explain);
    if (!parents.some(Boolean)) return null;
    const premises = parents.map((path, i) => path || fact(nodes.get(edge.from[i])));
    const scope = claim(edge, nodes);
    const support = material(target).filter(e => isDeepStrictEqual(e.supportsEdge, scope));
    const gaps = premises.flatMap(p => p.gaps);
    if (target.status !== 'verified') gaps.push(`请核实 ${target.id}「${target.label}」`);
    if (!support.length) gaps.push(`${edge.id} 缺少对应的因果证据，请核对同批记录或对照`);
    const why = edge.from.map(id => nodes.get(id).label).join(' 且 ') + ' → ' + target.label;
    return {
      gaps: unique(gaps),
      reasons: unique([...premises.flatMap(p => p.reasons), `${edge.id}（${why}）`]),
      evidenceIds: unique([...premises.flatMap(p => p.evidenceIds), ...support.map(e => e.id)])
    };
  }
  function explain(id) {
    if (memo.has(id)) return memo.get(id);
    const n = nodes.get(id);
    let best = n.kind === 'core_problem' ? fact(n) : null;
    for (const edge of incoming.get(id) || []) {
      if (best?.gaps.length === 0) break;
      const path = infer(edge, n);
      if (path && (!best || path.gaps.length < best.gaps.length)) best = path;
    }
    memo.set(id, best);
    return best;
  }
  function breakPoint(edge) {
    const relation = relations.get(edge.id);
    if (!relation) return `${edge.id} 的前提 ${edge.from[0]} 已失效`;
    if (relation.state === 'review') return `联合解释 ${edge.id} 已暂停`;
    return `${edge.id} 的前提 ${edge.from.join('、')} 没有连到核心卡点`;
  }

  return activeNodes(graph).filter(n => n.kind === 'ude').map(({ id, label }) => {
    const path = explain(id);
    if (!path) {
      const reasons = graph.edges.filter(e => e.to === id).map(breakPoint);
      reasons.push('请查找其他原因');
      return { id, label, kind: 'unexplained', evidenceIds: [], reasons };
    }
    return { id, label, kind: path.gaps.length ? 'pending' : 'supported',
      reasons: [...path.reasons, ...path.gaps], evidenceIds: path.evidenceIds };
  });
}

function coverage(pains, coreCount) {
  const uncoveredIds = pains.filter(p => p.kind === 'unexplained').map(p => p.id);
  const coveredUdes = pains.length - uncoveredIds.length;
  return { totalUdes: pains.length, coveredUdes, uncoveredIds, coreCount,
    ratio: pains.length ? coveredUdes / pains.length : null };
}

// 首版判断的路径、引用和暂停条件。后续改判须另分版本，历史核对不能跟随新规则。
function evidencePathsV1(graph) {
  const { errors, nodes } = inspectGraph(graph);
  const relations = nodes ? classifyRelations(graph.edges, nodes) : new Map();
  const review = nodes ? [...relations.values()].filter(r => r.state === 'review') : null;
  const paths = errors.length ? [] : explainPains(graph, nodes, relations);
  const index = evidenceIndex(graph);
  const ambiguous = unique(paths.flatMap(p => p.evidenceIds)).filter(id => !index.get(id));
  if (ambiguous.length) errors.push(`证据编号 ${ambiguous.join('、')} 重复，请核对原始材料，在草稿中区分编号后重试。`);
  return { errors, relations, review, pains: errors.length ? [] : paths };
}

// 只核对已保存的结构化事实。旧纪元无判断时仅核对原图，不生成分类或解释。
export function matchesFrozenAssessment(graph, record) {
  if (!Object.hasOwn(record, 'assessment')) return !inspectGraph(graph, { allowRepeated: true }).errors.length;
  const a = record.assessment;
  const texts = values => Array.isArray(values) && values.every(value => clean(value));
  if (!a || !Array.isArray(a.pains) || !a.pains.length || !texts(a.gaps) || !texts(a.warnings) ||
      !isDeepStrictEqual(a.errors, []) || !isDeepStrictEqual(a.blockers, []) ||
      typeof a.coverageGap !== 'string' || Boolean(a.coverageGap) !== Boolean(clean(record.forceReason))) return false;

  const { errors, review, pains: paths } = evidencePathsV1(graph);
  if (errors.length || a.pains.length !== paths.length ||
      !isDeepStrictEqual(a.review, review) || a.warnings.length !== review.length) return false;
  for (const [i, path] of paths.entries()) {
    const pain = a.pains[i];
    if (pain?.id !== path.id || pain.label !== path.label || pain.kind !== path.kind ||
        !texts(pain.reasons) || !pain.reasons.length || !isDeepStrictEqual(pain.evidenceIds, path.evidenceIds)) return false;
  }
  const counts = coverage(a.pains, record.constraints.length);
  return isDeepStrictEqual(record.udeCoverage, counts) && Boolean(a.coverageGap) === (counts.ratio < 0.7);
}

export function computeUdeCoverage(graph) {
  return assessGraph(graph).udeCoverage;
}

/** 从原图读取全部痛点。格式错误时不产生覆盖数字，读图阶段不判断方案和验收标准。 */
export function assessGraph(graph) {
  const { errors, relations, review, pains } = evidencePathsV1(graph);
  const { constraints, injections } = lockedNodes(graph);
  const blockers = [];
  const gaps = [];
  if (errors.length) blockers.push(...errors, '请先修复上述图谱错误，再重新检查。');
  if (!constraints.length) blockers.push('请标出一个活跃的核心卡点（core_problem）。');
  if (!injections.length) blockers.push('请补充一个活跃的破局动作（injection）。');
  const missing = injections.filter(n => !clean(n.subordinate)).map(n => n.id);
  if (missing.length) gaps.push(`${missing.join('、')} 停做或降速安排未记录，请补充要暂停或放慢的工作。`);
  const udeCoverage = errors.length ? null : coverage(pains, constraints.length);
  let coverageGap = '';
  if (udeCoverage?.totalUdes === 0) {
    blockers.push('先写下一件实际发生的问题，再尝试定稿。');
    gaps.push('缺少解释痛点的证据，请核对原始记录。节点材料不能单独证明因果。');
  } else if (udeCoverage && udeCoverage.ratio < 0.7) {
    const { coveredUdes, totalUdes, ratio } = udeCoverage;
    coverageGap = `核心卡点仅覆盖 ${coveredUdes}/${totalUdes}（${percent(ratio)}%），低于 70%。请继续查找共同原因，若确属独立问题，请说明理由。`;
  }
  const warnings = (review ?? []).map(r =>
    `连线 ${r.edge.id} 待复核。${reviewReasons(r, graph)}，暂停这条对 ${r.edge.to} 的解释。请核对原前提或另找原因。`);
  return { relations, errors, udeCoverage, pains, review, constraints, injections, gaps, blockers, coverageGap, warnings };
}

export const percent = ratio => Number((ratio * 100).toFixed(2));

/** 只有非零分母的结构缺口允许例外。单独保存假设不表示假设已获得证据。 */
export function assessFreeze(assessment, { solution, criteria, forceReason = '' }) {
  const reasons = [...assessment.blockers];
  if (!clean(solution)) reasons.push('请用 --solution 写明要执行的方案。');
  if (!clean(criteria)) reasons.push('请用 --criteria 写明验收标准。');
  const reason = !reasons.length && assessment.coverageGap ? clean(forceReason) : '';
  const needsReason = assessment.coverageGap && !reason;
  const decision = reasons.length ? 'blocked' : needsReason ? 'needs-reason' : 'ready';
  if (needsReason) reasons.push(assessment.coverageGap + (decision === 'needs-reason' ? '请用 --force-reason 记录理由。' : ''));
  return { decision, reasons, forceReason: reason || null, solution: clean(solution), criteria: clean(criteria) };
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
    if (relation.state === 'unavailable') continue;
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

const classification = { supported: '有证据支持', pending: '待核', unexplained: '未解释' };

/** 只格式化已作出的判断。旧纪元没有判断时不得按新规则补算。 */
export function formatBasis(graph, assessment, { freeze, compact = false, warningPrefix = '' } = {}) {
  if (!assessment) {
    const unavailable = graph.edges.filter(repeatedPremise).map(e => `${repetition(e)}，不能用于推导。`);
    return { summary: '当时的痛点判断 Unknown', lines: ['此纪元未记录痛点分类和依据。', ...unavailable], attention: true };
  }
  const { constraints, injections, pains, udeCoverage: cov, blockers, gaps, coverageGap, warnings } = assessment;
  const counts = Object.entries(classification).map(([kind, label]) =>
    `${label} ${pains.filter(p => p.kind === kind).length}`).join('　');
  const summary = !cov ? '图谱有误，结构覆盖无法计算' : !cov.totalUdes ? '没有记录痛点，结构覆盖无法计算'
    : `结构覆盖 ${cov.coveredUdes}/${cov.totalUdes}　${counts}`;
  const evidence = evidenceIndex(graph);
  const lines = [];
  const problems = freeze ? freeze.reasons || [] : [...blockers, coverageGap].filter(Boolean);
  if (problems.length) lines.push((coverageGap ? warningPrefix : '') + '暂不能定稿。' + problems.join(' '));
  if (freeze?.forceReason) lines.push('独立问题例外：' + freeze.forceReason);
  const painLines = pains.map(p => {
    const refs = !compact && pains.length > 1 && p.evidenceIds.length ? '（' + p.evidenceIds.join('、') + '）' : '';
    return `${p.id}「${p.label}」${classification[p.kind]}${refs}。${p.reasons.join('。')}。`;
  });
  if (compact && painLines.length) lines.push(painLines.join(' '));
  else lines.push(...painLines);
  lines.push(...warnings.map(w => warningPrefix + w));
  if (pains.some(p => p.kind === 'pending')) {
    lines.push('建议先查原始记录，确认调整是否有用。也可保留假设，或继续找其他原因。');
  }
  const core = constraints.map(n => `${n.id}(${n.label}${n.constraintType ? ' · ' + CONSTRAINT_TYPE_LABEL_ZH[n.constraintType] : ''})`);
  const actions = injections.map(n => `${n.id}(${n.label}${clean(n.subordinate) ? ' | 停做：' + n.subordinate : ''})`);
  lines.push(`核心卡点：${core.join('、') || '未记录'}。破局动作：${actions.join('、') || '未记录'}。`, ...gaps);
  const ids = unique(pains.flatMap(p => p.evidenceIds));
  const sources = [];
  const materials = ids.length ? ids : unique(activeNodes(graph).flatMap(n => Array.isArray(n.evidence) ? n.evidence.map(e => e?.id) : []));
  for (const id of materials) {
    const ev = evidence.get(id);
    const source = `[${id}] ${ev === null ? '编号重复，来源不明' : ev?.source || '来源未记录'}`;
    if (!compact && ids.length && ev?.supportsEdge) lines.push(`${source} · ${ev.summary}`);
    else sources.push(source);
  }
  if (sources.length) lines.push((compact || !ids.length ? '材料：' : '节点材料：') + sources.join('、'));
  if (freeze) lines.push(`方案：${freeze.solution || '未记录'}。验收标准：${freeze.criteria || '未记录'}。`);
  else if (!problems.length) lines.push('定稿前请确认方案和验收标准。');
  return { summary, lines, attention: Boolean(problems.length || gaps.length || warnings.length || pains.some(p => p.kind !== 'supported')) };
}

const BRIEF = {
  open: { order: 0, note: '还没找到原因', count: '件还没找到原因' },
  clue: { order: 1, note: '有线索，还要对一下记录', count: '件有线索、等查记录' },
  done: { order: 2, note: '原因已有记录撑住', count: '件原因已坐实' }
};
const TONE = { unexplained: 'open', pending: 'clue', supported: 'done' };

/** 画布给经营者看的白话摘要。编号、证据和规则缺口留给 status 与 Agent。 */
export function formatBrief(assessment, freeze) {
  if (!assessment) return { summary: '这一版当时没有记下判断', items: [], next: '' };
  if (!assessment.udeCoverage) return { summary: '图里有几处连接要先理顺', items: [], next: '我先把图整理好，再请你看。' };
  const items = assessment.pains.map(p => ({ id: p.id, label: p.label, tone: TONE[p.kind], note: BRIEF[TONE[p.kind]].note }))
    .sort((a, b) => BRIEF[a.tone].order - BRIEF[b.tone].order);
  if (!items.length) return { summary: '还没写下具体遇到的麻烦', items, next: '先说一件最近真实发生、让你头疼的事就好。' };
  const parts = Object.keys(BRIEF).map(tone => [tone, items.filter(i => i.tone === tone).length])
    .filter(([, n]) => n).map(([tone, n]) => n + ' ' + BRIEF[tone].count);
  const summary = `${items.length} 件头疼的事：${parts.join('，')}`;
  const open = items.find(i => i.tone === 'open');
  let next;
  if (freeze) {
    next = `当时定下：${freeze.solution || '做法未记录'}；用「${freeze.criteria || '未记录'}」判断有没有改好。`;
    if (freeze.forceReason) next += `另有几件先单独处理：${freeze.forceReason}。`;
  } else if (open) next = `先聊聊「${open.label}」：它一般在什么情况下冒出来？说个大概，我来接到图上。`;
  else if (items.some(i => i.tone === 'clue')) next = '我先去翻记录把这些线索对实，查不到的再请你补一句。';
  else next = '原因都对上了，接下来一起定先改哪一处、怎么算改好了。';
  return { summary, items, next };
}

/** 没坐实的痛点都要挂着未关闭的追问，先问还没找到原因的。 */
export function unaskedPains(graph, assessment) {
  const asked = new Set((graph.questions || []).filter(q => q.status === 'open' || q.status === 'answered')
    .flatMap(q => q.anchorIds || []));
  const order = { unexplained: 0, pending: 1 };
  return (assessment?.pains || []).filter(p => p.kind in order && !asked.has(p.id))
    .sort((a, b) => order[a.kind] - order[b.kind]);
}

function unaskedLine(graph, assessment) {
  const pains = unaskedPains(graph, assessment);
  if (!pains.length) return [];
  return [`还没追问的待办(${pains.length})：${pains.map(p => `${p.id}「${p.label}」`).join('、')}。` +
    '每轮按此顺序挑 1–3 件，用 question add --anchors <痛点ID> 挂题，直到清空。'];
}

export function formatStatusSummary(graph, record) {
  const active = activeNodes(graph);
  const openAssumptions = active.filter(n => n.status === 'assumption');
  const openInbox = (graph.annotations || []).filter(a => a.status === 'open');
  const openQuestions = (graph.questions || []).filter(q => q.status === 'open');
  const answeredQuestions = (graph.questions || []).filter(q => q.status === 'answered');
  const groups = graph.groups || [];
  const assessment = record ? record.assessment : assessGraph(graph);
  const { summary, lines } = formatBasis(graph, assessment, { compact: true, freeze: record });
  const status = record ? `${record.id} 只读` : assessment.errors.length ? 'FAIL，运行 check 查看' : 'PASS';
  return [
    `[${graph.id}] ${graph.title} (v${graph.version}) | 校验状态：${status}`,
    `目标：${graph.goal}`,
    `节点：活跃 ${active.length} | 已推翻/归档 ${graph.nodes.length - active.length} | 连线 ${graph.edges.length} | 待复核 ${assessment?.review?.length ?? 'Unknown'} | 逻辑块 ${groups.length}(收起 ${groups.filter(g => g.collapsed).length}) | 冲突云 ${graph.cloud ? '已建' : '未建'}`,
    summary,
    ...lines,
    `待证假设(${openAssumptions.length})：${openAssumptions.map(n => n.id).join(', ') || '无'}`,
    ...unaskedLine(graph, record ? null : assessment),
    `顾问追问：待答 ${openQuestions.length} | 已答待消费 ${answeredQuestions.length} | 未读批注 ${openInbox.length}${openInbox.length + answeredQuestions.length ? '（运行 inbox 查看）' : ''}`,
  ].join('\n');
}
