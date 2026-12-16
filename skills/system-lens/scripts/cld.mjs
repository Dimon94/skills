// INPUT: CLD 模型（variables、links、loops、interventions）。OUTPUT: 回路清单、校验错误与 Markdown 片段。
// POS: system-lens 的 CLD Lens；选择依据与清单由 lib.mjs 统一校验。TEST: ../tests/lens.test.mjs。
import { text } from './shared.mjs';

export const MAX_LOOPS = 200;

// 每个回路以序号最小的变量开头，声明与计算结果才能逐字比较。
function canonical(path, order) {
  let start = 0;
  path.forEach((id, i) => { if (order.get(id) < order.get(path[start])) start = i; });
  return [...path.slice(start), ...path.slice(0, start)];
}

export function findLoops(model) {
  const ids = model.variables.map(v => v.id);
  const order = new Map(ids.map((id, i) => [id, i]));
  const sign = new Map(model.links.map(l => [`${l.from}>${l.to}`, l.polarity]));
  const next = new Map(ids.map(id => [id, []]));
  for (const l of model.links) next.get(l.from)?.push(l.to);

  const loops = [];
  for (const start of ids) {
    const s = order.get(start);
    const walk = (node, path) => {
      for (const to of next.get(node)) {
        if (to === start) {
          if (loops.length >= MAX_LOOPS) throw new Error(`回路超过 ${MAX_LOOPS} 个，请把模型拆成更小的子系统。`);
          loops.push(path);
        } else if (order.get(to) > s && !path.includes(to)) {
          walk(to, [...path, to]);
        }
      }
    };
    walk(start, [start]);
  }
  return loops.map(path => {
    const negatives = path.filter((id, i) => sign.get(`${id}>${path[(i + 1) % path.length]}`) === '-').length;
    return { path: canonical(path, order), type: negatives % 2 === 0 ? 'R' : 'B' };
  });
}

function checkStructure(model, errors) {
  if (!Array.isArray(model?.variables) || !Array.isArray(model?.links)) {
    errors.push('模型缺少 variables 或 links 数组');
    return false;
  }
  const before = errors.length;
  const ids = new Set();
  for (const v of model.variables) {
    if (!text(v?.id) || !text(v?.label)) errors.push(`变量缺少 id 或 label：${JSON.stringify(v)}`);
    else if (ids.has(v.id)) errors.push(`变量 id 重复：${v.id}`);
    else ids.add(v.id);
  }
  const pairs = new Set();
  const linked = new Set();
  for (const l of model.links) {
    const name = `${l?.from} -> ${l?.to}`;
    if (!ids.has(l?.from) || !ids.has(l?.to)) errors.push(`连线 ${name} 指向不存在的变量`);
    if (l?.from === l?.to) errors.push(`连线 ${name} 是自环`);
    if (!['+', '-'].includes(l?.polarity)) errors.push(`连线 ${name} 的 polarity 只能是 + 或 -`);
    if (!text(l?.evidence)) errors.push(`连线 ${name} 缺少 evidence（来源或依据）`);
    if (pairs.has(name)) errors.push(`连线 ${name} 重复`);
    pairs.add(name);
    linked.add(l?.from).add(l?.to);
  }
  for (const id of ids) if (!linked.has(id)) errors.push(`变量 ${id} 没有任何连线`);
  return errors.length === before;
}

function checkLoops(model, found, errors) {
  const order = new Map(model.variables.map((v, i) => [v.id, i]));
  const computed = new Map(found.map(l => [l.path.join('>'), l.type]));
  const declared = new Set();
  for (const loop of model.loops ?? []) {
    if (!text(loop?.id) || !Array.isArray(loop?.path) || !text(loop?.name)) {
      errors.push(`回路声明缺少 id、name 或 path：${JSON.stringify(loop)}`);
      continue;
    }
    const key = canonical(loop.path, order).join('>');
    if (!computed.has(key)) errors.push(`回路 ${loop.id} 不是模型里的闭合回路：${loop.path.join(' -> ')}`);
    else if (computed.get(key) !== loop.type) errors.push(`回路 ${loop.id} 声明为 ${loop.type}，按连线极性计算为 ${computed.get(key)}`);
    declared.add(key);
  }
  for (const l of found) {
    if (!declared.has(l.path.join('>'))) errors.push(`未声明的回路（${l.type}）：${l.path.join(' -> ')}`);
  }
}

function checkInterventions(model, errors) {
  const targets = new Set([...model.variables.map(v => v.id), ...(model.loops ?? []).map(l => l?.id)]);
  if (!Array.isArray(model.interventions) || model.interventions.length === 0) {
    errors.push('至少需要一个 Intervention Point');
    return;
  }
  for (const p of model.interventions) {
    const name = p?.id ?? JSON.stringify(p);
    if (!targets.has(p?.target)) errors.push(`干预点 ${name} 的 target 不是已有变量或回路`);
    if (!Number.isInteger(p?.leverage) || p.leverage < 1 || p.leverage > 12) errors.push(`干预点 ${name} 的 leverage 必须是 1–12 的整数（Meadows 杠杆点序号）`);
    if (p?.leverage >= 10 && !text(p?.leverageWhy)) errors.push(`干预点 ${name} 选了低杠杆（${p.leverage}），需在 leverageWhy 说明为什么不用更高杠杆`);
    for (const field of ['id', 'action', 'falsifiedIf', 'stopWhen']) {
      if (!text(p?.[field])) errors.push(`干预点 ${name} 缺少 ${field}`);
    }
  }
}

export function checkCld(model, errors) {
  if (!checkStructure(model, errors)) return { loops: [] };
  const loops = findLoops(model);
  if (loops.length === 0) {
    errors.push('模型里没有闭合回路：本案例不归 CLD，按切换条件以 structure=single-constraint 重选');
  }
  checkLoops(model, loops, errors);
  checkInterventions(model, errors);
  return { loops };
}

export function renderCld(model) {
  const label = new Map(model.variables.map(v => [v.id, v.label]));
  const lines = ['```mermaid', 'flowchart LR'];
  for (const v of model.variables) lines.push(`  ${v.id}["${v.label}"]`);
  for (const l of model.links) lines.push(`  ${l.from} -->|"${l.polarity}${l.delay ? ' 延迟' : ''}"| ${l.to}`);
  lines.push('```', '', '## 回路', '');
  for (const loop of model.loops ?? []) {
    const kind = loop.type === 'R' ? '增强' : '平衡';
    const archetype = loop.archetype ? `｜基模：${loop.archetype}` : '';
    lines.push(`- **${loop.id} ${loop.name}**（${kind}${archetype}）：${loop.path.map(id => label.get(id)).join(' → ')} → ${label.get(loop.path[0])}`);
  }
  lines.push('', '## 干预点', '');
  for (const p of model.interventions ?? []) {
    lines.push(`- **${p.id}**（杠杆点 ${p.leverage}，作用于 ${label.get(p.target) ?? p.target}）：${p.action}`, `  - 证伪条件：${p.falsifiedIf}`, `  - 停止条件：${p.stopWhen}`);
  }
  return lines;
}
