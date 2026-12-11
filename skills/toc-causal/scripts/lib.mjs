import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const NODE_KINDS = ['ude', 'intermediate', 'core_problem', 'injection', 'desirable_effect', 'nbr'];
export const NODE_STATUSES = ['verified', 'assumption', 'refuted'];
export const EDGE_GATES = ['single', 'and'];
export const CLOUD_EDGES = ['B-D', "C-D'", "D-D'"];
export const ANNOTATION_KINDS = ['question', 'evidence', 'objection', 'suggestion'];
export const MAX_MAIN_NODES = 12;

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
    cloud: null,
    annotations: [],
    history: [{ version: 1, at: now, summary: '初始化因果图谱' }]
  };
}

export function loadGraph(filePath) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    throw new Error(`找不到图谱文件：${abs}。请先运行 init 创建。`);
  }
  const raw = readFileSync(abs, 'utf8');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw new Error(`图谱文件格式无效：${abs} 缺少 nodes 或 edges 数组。`);
  }
  data.annotations = Array.isArray(data.annotations) ? data.annotations : [];
  data.history = Array.isArray(data.history) ? data.history : [];
  return { abs, dir: dirname(abs), graph: data };
}

export function saveGraph(filePath, graph, changeSummary) {
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  if (changeSummary) {
    graph.version = (Number(graph.version) || 0) + 1;
    graph.history = Array.isArray(graph.history) ? graph.history : [];
    graph.history.push({ version: graph.version, at: new Date().toISOString(), summary: changeSummary });
  }
  const tmp = `${abs}.tmp.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(graph, null, 2) + '\n', 'utf8');
  renameSync(tmp, abs);
  return graph;
}

export function activeNodes(graph) {
  return graph.nodes.filter((n) => !n.archived && n.status !== 'refuted');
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
  }

  const active = activeNodes(graph);
  if (active.length > MAX_MAIN_NODES) {
    errors.push(`主视图活跃节点数为 ${active.length}，超过硬上限 ${MAX_MAIN_NODES}；请折叠次要节点或归档已推翻分支。`);
  }

  const edgeIds = new Set();
  const connected = new Set();
  for (const e of graph.edges) {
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

  const cycle = detectCycle(graph.nodes, graph.edges);
  if (cycle) {
    errors.push(`图谱存在因果环路：${cycle.join(' -> ')}；请检查因果倒置或拆解环路。`);
  }

  if (!allowIsolated && active.length > 1) {
    const isolated = active.filter((n) => !connected.has(n.id)).map((n) => n.id);
    if (isolated.length > 0) {
      errors.push(`存在孤立活跃节点：${isolated.join(', ')}；请用 edge add 接入因果链或归档。`);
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

  return errors;
}

export function formatStatusSummary(graph) {
  const active = activeNodes(graph);
  const refuted = graph.nodes.filter((n) => n.status === 'refuted' || n.archived);
  const core = active.filter((n) => n.kind === 'core_problem');
  const injections = active.filter((n) => n.kind === 'injection');
  const openAssumptions = active.filter((n) => n.status === 'assumption');
  const openInbox = (graph.annotations || []).filter((a) => a.status === 'open');
  const errors = validateGraph(graph);
  const lines = [
    `[${graph.id}] ${graph.title} (v${graph.version})`,
    `目标：${graph.goal}`,
    `节点：活跃 ${active.length}/${MAX_MAIN_NODES} | 已推翻/归档 ${refuted.length} | 连线 ${graph.edges.length} | 冲突云 ${graph.cloud ? '已建' : '未建'}`,
    `核心卡点：${core.length ? core.map((n) => `${n.id}(${n.label})`).join('；') : '未标定'}`,
    `破局动作：${injections.length ? injections.map((n) => `${n.id}(${n.label})`).join('；') : '未标定'}`,
    `待证假设(${openAssumptions.length})：${openAssumptions.length ? openAssumptions.map((n) => n.id).join(', ') : '无'}`,
    `未读批注：${openInbox.length} 条${openInbox.length ? '（运行 inbox 查看）' : ''}`,
    `校验状态：${errors.length === 0 ? 'PASS' : `FAIL (${errors.length} 项，运行 check 查看)`}`
  ];
  return lines.join('\n');
}
