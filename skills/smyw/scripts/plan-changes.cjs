// L4: 新稿只接受标准标记。读旧预览时仅在内存中转换 DD-849 的 add、keep，保留锁定字节。
// TEST: node --test skills/smyw/tests/wireflow-spec.test.mjs skills/spec-preview/tests/change-items.test.mjs
const markers = new Set(['added', 'modified', 'removed', 'unchanged']);
const legacy = new Map([['add', 'added'], ['keep', 'unchanged']]);

function parseChangeFields(input, { readLegacy = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['plan 顶层必须是 JSON 对象'] };
  }
  const errors = [];
  const plan = { ...input };
  function parseList(parent, key, prefix, children = []) {
    if (parent[key] === undefined) return;
    if (!Array.isArray(parent[key])) {
      errors.push(`${prefix}${key} 必须是数组`);
      return;
    }
    const field = key === 'changes' ? 'type' : 'change';
    parent[key] = parent[key].map((entry, index) => {
      const path = `${prefix}${key}[${index}]`;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push(`${path} 必须是对象`);
        return entry;
      }
      const row = { ...entry };
      const value = row[field];
      if (readLegacy && field === 'change' && legacy.has(value)) row[field] = legacy.get(value);
      if (value !== undefined && !markers.has(row[field])) {
        errors.push(`${path}.${field} 请使用 ${[...markers].join(' / ')}。`);
      }
      for (const child of children) parseList(row, child, path + '.');
      return row;
    });
  }
  parseList(plan, 'pages', '', ['changes', 'panels']);
  parseList(plan, 'flows', '', ['steps']);
  parseList(plan, 'backend', '', ['items']);
  return { plan, errors };
}

module.exports = { parseChangeFields };
