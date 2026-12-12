// ==========================================================================
// L3: spec-preview 拥有改动项提取，changes 与 check-tickets 共用 changeItems。
// L4: 纯读取 smyw plan.json，返回最外层的 { id, kind, change } 改动项。
// L5: 标记归 smyw 的 parseChangeFields。未知标记或改动 id 缺失、重复报 BLOCKED。
// L6: 按页面（changes/panels）、流程、后端的文档顺序收集。命中整项后跳过其子项。
// TEST: node --test skills/spec-preview/tests/change-items.test.mjs
// ==========================================================================
const { parseChangeFields } = require('../../smyw/scripts/plan-changes.cjs');
const { PreviewError } = require('./preview-error.cjs');
const changed = value => value !== undefined && value !== 'unchanged';
const addedOrRemoved = ({ change }) => change === 'added' || change === 'removed';
const item = ({ id, change }, kind) => ({ id, kind, change });
const changedItems = (entries = [], kind, field = 'change') =>
  entries
    .filter(entry => changed(entry[field]))
    .map(entry => ({ id: entry.id, kind, change: entry[field] }));

function pageItems(page) {
  if (addedOrRemoved(page)) return [item(page, 'page')];
  return [
    ...changedItems(page.changes, 'node', 'type'),
    ...changedItems(page.panels, 'node', 'change'),
  ];
}

function changeItems(input) {
  const { plan, errors } = parseChangeFields(input, { readLegacy: true });
  if (errors.length) throw new PreviewError('BLOCKED', errors.join('\n'));
  const { pages = [], flows = [], backend = [] } = plan;
  const items = [
    ...pages.flatMap(pageItems),
    ...flows.flatMap(flow => addedOrRemoved(flow) ? [item(flow, 'step')] : changedItems(flow.steps, 'step')),
    ...backend.flatMap(group => changed(group.change) ? [item(group, 'backend')] : changedItems(group.items, 'backend')),
  ];
  const ids = new Set();
  for (const { id, kind } of items) {
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
      throw new PreviewError('BLOCKED', `${kind} 改动项 id 缺失或重复（${id ?? ''}），请给每个改动项分配唯一 id。`);
    }
    ids.add(id);
  }
  return items;
}

module.exports = { changeItems };
