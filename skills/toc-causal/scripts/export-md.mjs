import { KIND_LABEL_ZH, STATUS_LABEL_ZH, activeNodes, analyzeRelations, formatRelation } from './lib.mjs';

function escMermaid(text) {
  return String(text || '').replace(/"/g, "'").replace(/\n/g, ' ');
}

export function buildMermaid(graph, relations = analyzeRelations(graph)) {
  const active = activeNodes(graph);
  const lines = ['flowchart BT'];

  const renderNodeLine = (n, indent = '  ') => {
    const tag = STATUS_LABEL_ZH[n.status] || n.status;
    const role = KIND_LABEL_ZH[n.kind] || n.kind;
    const label = escMermaid(`${role}｜${n.label} [${tag}]`);
    if (n.kind === 'core_problem') return `${indent}${n.id}[["${label}"]]:::${n.status}`;
    if (n.kind === 'injection') return `${indent}${n.id}(["${label}"]):::${n.status}`;
    return `${indent}${n.id}["${label}"]:::${n.status}`;
  };

  const groupedNodeIds = new Set();
  for (const g of graph.groups || []) {
    const members = (g.nodeIds || []).map((id) => active.find((n) => n.id === id)).filter(Boolean);
    if (!members.length) continue;
    lines.push(`  subgraph ${g.id}["${escMermaid(g.label)}"]`);
    for (const m of members) {
      groupedNodeIds.add(m.id);
      lines.push(renderNodeLine(m, '    '));
    }
    lines.push('  end');
  }

  for (const n of active) {
    if (!groupedNodeIds.has(n.id)) lines.push(renderNodeLine(n, '  '));
  }

  for (const { edge: e, state } of relations.values()) {
    if (state !== 'single' && state !== 'joint') continue;
    const targetNode = active.find((n) => n.id === e.to);
    const isRisk = targetNode && targetNode.kind === 'nbr';
    if (state === 'joint') {
      const hub = `and_${e.id}`;
      lines.push(`  ${hub}(("且"))`);
      for (const s of e.from) lines.push(`  ${s} --> ${hub}`);
      lines.push(isRisk ? `  ${hub} -.风险.-> ${e.to}` : `  ${hub} --> ${e.to}`);
    } else {
      lines.push(isRisk ? `  ${e.from[0]} -.风险.-> ${e.to}` : `  ${e.from[0]} --> ${e.to}`);
    }
  }

  lines.push('  classDef verified fill:#e8ffea,stroke:#00b42a,stroke-width:2px,color:#1f2329');
  lines.push('  classDef assumption fill:#fff7e8,stroke:#ff7d00,stroke-width:2px,color:#1f2329');
  lines.push('  classDef refuted fill:#ffece8,stroke:#f53f3f,stroke-dasharray:4 4,color:#86909c');
  return lines.join('\n');
}

export function exportMarkdown(graph, relations = analyzeRelations(graph)) {
  const active = activeNodes(graph);
  const refuted = graph.nodes.filter((n) => n.status === 'refuted' || n.archived);
  const verified = active.filter((n) => n.status === 'verified');
  const assumptions = active.filter((n) => n.status === 'assumption');
  const core = active.filter((n) => n.kind === 'core_problem');
  const injections = active.filter((n) => n.kind === 'injection');
  const nbrs = active.filter((n) => n.kind === 'nbr');

  const out = [];
  out.push(`# ${graph.title}`);
  out.push('');
  out.push(`- **图谱 ID**：\`${graph.id}\` | **版本**：v${graph.version}`);
  out.push(`- **目标**：${graph.goal}`);
  if (core.length) out.push(`- **核心卡点**：${core.map((n) => `\`${n.id}\` ${n.label}`).join('；')}`);
  if (injections.length) out.push(`- **破局动作**：${injections.map((n) => `\`${n.id}\` ${n.label}`).join('；')}`);
  if (nbrs.length) out.push(`- **需修剪风险**：${nbrs.map((n) => `\`${n.id}\` ${n.label}`).join('；')}`);
  out.push('');
  out.push('## 一、因果链路总览');
  out.push('');
  out.push('```mermaid');
  out.push(buildMermaid(graph, relations));
  out.push('```');
  out.push('');

  for (const { edge } of relations.values()) {
    const note = edge.note ? `。原说明：${edge.note}` : '';
    out.push(`- **${edge.id}**　${formatRelation(graph, edge, relations)}${note}`);
  }
  out.push('');

  if (graph.cloud) {
    const c = graph.cloud;
    out.push('## 二、核心冲突拆解');
    out.push('');
    out.push(`- **共同目标 (A)**：${c.goal}`);
    out.push(`- **需求 B**：${c.needB} → **动作 D**：${c.actionD}`);
    out.push(`- **需求 C**：${c.needC} → **对立动作 D'**：${c.actionDPrime}`);
    out.push('');
    if (Array.isArray(c.assumptions) && c.assumptions.length) {
      out.push('| ID | 所在边 | 隐含假设 | 状态 | 破局动作 |');
      out.push('|---|---|---|---|---|');
      for (const a of c.assumptions) {
        out.push(`| ${a.id} | ${a.edge} | ${a.text} | ${STATUS_LABEL_ZH[a.status] || a.status} | ${a.injection || '-'} |`);
      }
      out.push('');
    }
  }

  out.push('## 三、已核实实体与证据');
  out.push('');
  if (verified.length) {
    out.push('| ID | 角色 | 内容 | 证据来源与摘要 |');
    out.push('|---|---|---|---|');
    for (const n of verified) {
      const ev = (n.evidence || []).map((e) => `${e.source}：${e.summary}`).join('<br>');
      out.push(`| ${n.id} | ${KIND_LABEL_ZH[n.kind]} | ${n.label} | ${ev} |`);
    }
  } else {
    out.push('暂无已核实实体。');
  }
  out.push('');

  out.push('## 四、待验证假设清单');
  out.push('');
  if (assumptions.length) {
    for (const n of assumptions) {
      out.push(`- [ ] \`${n.id}\`（${KIND_LABEL_ZH[n.kind]}）${n.label}${n.detail ? ` — ${n.detail}` : ''}`);
    }
  } else {
    out.push('无待验证假设。');
  }
  out.push('');

  if (refuted.length) {
    out.push('## 五、已推翻假设与历史分支（防重踩坑）');
    out.push('');
    for (const n of refuted) {
      const ev = (n.evidence || []).map((e) => `${e.source}：${e.summary}`).join('；');
      out.push(`- ~~\`${n.id}\` ${n.label}~~${ev ? `（证伪依据：${ev}）` : ''}`);
    }
    out.push('');
  }

  if (graph.annotations && graph.annotations.length) {
    out.push('## 六、协作批注记录');
    out.push('');
    for (const a of graph.annotations) {
      const tgt = Array.isArray(a.targets) && a.targets.length > 1
        ? a.targets.map((t) => `${t.type}:${t.id}`).join(' + ')
        : `${a.targetType}:${a.targetId}`;
      out.push(`- [${a.status === 'resolved' ? 'x' : ' '}] \`${a.id}\` (${tgt} · ${a.kind}) ${a.text}`);
    }
    out.push('');
  }

  return out.join('\n');
}
