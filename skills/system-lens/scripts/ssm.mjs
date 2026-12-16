// INPUT: SSM 模型（worldviews、rootDefinitions、comparison、accommodations、absentParties）。OUTPUT: 校验错误与 Markdown 片段。
// POS: system-lens 的 SSM Lens；选择依据与清单由 lib.mjs 统一校验。TEST: ../tests/lens.test.mjs。
import { text } from './shared.mjs';

export const CATWOE = ['customers', 'actors', 'transformation', 'weltanschauung', 'owners', 'environment'];
export const PENDING = 'pending-confirmation';

function list(model, field, errors, min = 1) {
  const items = model?.[field];
  if (!Array.isArray(items) || items.length < min) {
    errors.push(`${field} 至少需要 ${min} 项`);
    return [];
  }
  return items;
}

function ids(items, kind, errors) {
  const seen = new Set();
  for (const item of items) {
    if (!text(item?.id)) errors.push(`${kind}缺少 id：${JSON.stringify(item)}`);
    else if (seen.has(item.id)) errors.push(`${kind} id 重复：${item.id}`);
    else seen.add(item.id);
  }
  return seen;
}

function checkWorldviews(model, errors) {
  const worldviews = list(model, 'worldviews', errors, 2);
  for (const w of worldviews) {
    for (const field of ['holder', 'view', 'quote']) {
      if (!text(w?.[field])) errors.push(`世界观 ${w?.id} 缺少 ${field}${field === 'quote' ? '（必须引用材料原文，不能替缺席方编立场）' : ''}`);
    }
  }
  return ids(worldviews, '世界观', errors);
}

function checkRootDefinitions(model, worldviewIds, errors) {
  const defs = list(model, 'rootDefinitions', errors);
  const covered = new Set();
  for (const d of defs) {
    if (!worldviewIds.has(d?.worldview)) errors.push(`根定义 ${d?.id} 的 worldview 不是已有世界观`);
    covered.add(d?.worldview);
    if (!text(d?.statement)) errors.push(`根定义 ${d?.id} 缺少 statement`);
    for (const field of CATWOE) {
      if (!text(d?.catwoe?.[field])) errors.push(`根定义 ${d?.id} 的 CATWOE 缺少 ${field}`);
    }
  }
  for (const id of worldviewIds) if (!covered.has(id)) errors.push(`世界观 ${id} 没有根定义`);
  return ids(defs, '根定义', errors);
}

function checkComparison(model, defIds, errors) {
  for (const c of list(model, 'comparison', errors)) {
    if (!defIds.has(c?.rootDefinition)) errors.push(`对照项「${c?.activity}」的 rootDefinition 不是已有根定义`);
    for (const field of ['activity', 'inReality']) {
      if (!text(c?.[field])) errors.push(`对照项缺少 ${field}：${JSON.stringify(c)}`);
    }
  }
}

function checkAccommodations(model, worldviewIds, errors) {
  const items = list(model, 'accommodations', errors);
  for (const a of items) {
    if (!text(a?.change)) errors.push(`Accommodation ${a?.id} 缺少 change`);
    if (a?.status !== PENDING) errors.push(`Accommodation ${a?.id} 的 status 只能是 ${PENDING}：是否被接受只能由各方本人确认`);
    if (!Array.isArray(a?.acceptedBy) || a.acceptedBy.length === 0) errors.push(`Accommodation ${a?.id} 的 acceptedBy 不能为空`);
    if (!Array.isArray(a?.opposedBy)) errors.push(`Accommodation ${a?.id} 缺少 opposedBy（没有反对方时写空数组）`);
    for (const w of [...(a?.acceptedBy ?? []), ...(a?.opposedBy ?? [])]) {
      if (!worldviewIds.has(w)) errors.push(`Accommodation ${a?.id} 引用了不存在的世界观 ${w}`);
    }
    if (a?.acceptedBy?.some(w => a?.opposedBy?.includes(w))) errors.push(`Accommodation ${a?.id} 同一世界观既接受又反对`);
  }
  ids(items, 'Accommodation ', errors);
}

function checkAbsentParties(model, errors) {
  const absent = model?.absentParties;
  if (!Array.isArray(absent)) {
    errors.push('缺少 absentParties：受影响却没出现在材料里的人；没有时写空数组并填 absentPartiesWhyNone');
    return;
  }
  if (absent.length === 0 && !text(model.absentPartiesWhyNone)) errors.push('absentParties 为空时必须写 absentPartiesWhyNone');
  for (const p of absent) {
    if (!text(p?.who) || !text(p?.stake)) errors.push(`缺席方缺少 who 或 stake：${JSON.stringify(p)}`);
  }
}

export function checkSsm(model, errors) {
  const worldviewIds = checkWorldviews(model, errors);
  const defIds = checkRootDefinitions(model, worldviewIds, errors);
  checkComparison(model, defIds, errors);
  checkAccommodations(model, worldviewIds, errors);
  checkAbsentParties(model, errors);
  return {};
}

export function renderSsm(model) {
  const holder = new Map((model.worldviews ?? []).map(w => [w.id, w.holder]));
  const names = ws => (ws ?? []).map(w => holder.get(w) ?? w).join('、') || '无';
  const lines = ['## 世界观与根定义', ''];
  for (const d of model.rootDefinitions ?? []) {
    const w = model.worldviews.find(x => x.id === d.worldview);
    lines.push(`- **${w?.holder ?? d.worldview}**：${d.statement}`, `  - 原文：「${w?.quote ?? 'Unknown'}」`,
      `  - CATWOE：C=${d.catwoe?.customers}｜A=${d.catwoe?.actors}｜T=${d.catwoe?.transformation}｜W=${d.catwoe?.weltanschauung}｜O=${d.catwoe?.owners}｜E=${d.catwoe?.environment}`);
  }
  lines.push('', '## 活动对照现实', '', '| 根定义 | 应有活动 | 现实 | 差距 |', '|---|---|---|---|');
  for (const c of model.comparison ?? []) lines.push(`| ${c.rootDefinition} | ${c.activity} | ${c.inReality} | ${c.gap ?? ''} |`);
  lines.push('', '## 候选 Accommodation（待各方确认）', '');
  for (const a of model.accommodations ?? []) lines.push(`- **${a.id}**：${a.change}`, `  - 接受：${names(a.acceptedBy)}｜反对：${names(a.opposedBy)}`);
  lines.push('', '## 缺席方', '');
  if (!model.absentParties?.length) lines.push(`- 无：${model.absentPartiesWhyNone ?? 'Unknown'}`);
  for (const p of model.absentParties ?? []) lines.push(`- **${p.who}**：${p.stake}`);
  return lines;
}
