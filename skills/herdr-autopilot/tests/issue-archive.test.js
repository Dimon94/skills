'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closeoutTree } = require('../scripts/issue-archive.js');

// 内存 Linear：get_issue / list_issues 与 Magpie 字段同形（id 为 key，uuid 另给）。
function fakeLinear(issues) {
  const byId = new Map(issues.map(i => [i.id, { archivedAt: null, ...i, uuid: `u-${i.id}` }]));
  const writes = [];
  const callLinear = (tool, args) => {
    if (tool === 'get_issue') return { ...byId.get(args.id) };
    if (tool === 'list_issues') {
      const kids = [...byId.values()].filter(i => i.parentId === args.parentId && (args.includeArchived || !i.archivedAt));
      return { issues: kids.map(i => ({ ...i })), hasNextPage: false };
    }
    throw new Error(`unexpected ${tool}`);
  };
  const archive = uuid => {
    const issue = [...byId.values()].find(i => i.uuid === uuid);
    writes.push(['archive', issue.id]);
    issue.archivedAt = '2026-12-21T10:37:52.578Z';
  };
  const syncIssue = (id, target) => {
    writes.push(['sync', id, target]);
    byId.get(id).statusType = 'completed';
  };
  return { byId, writes, opts: { callLinear, archive, syncIssue } };
}

test('DD-965 形状：Epic 下仍有进行中的 MMF 时零写入，只报 pending', () => {
  const l = fakeLinear([
    { id: 'DD-965', statusType: 'started' },
    { id: 'DD-972', parentId: 'DD-965', statusType: 'completed', archivedAt: '2026-12-21T10:38:04Z' },
    { id: 'DD-973', parentId: 'DD-965', statusType: 'started' },
  ]);
  const out = closeoutTree('DD-965', l.opts);
  assert.equal(out.closed, false);
  assert.deepEqual(out.pending, ['DD-973']);
  assert.deepEqual(l.writes, []);
});

test('DD-974 回放：Epic 全部后代终态时先关根票，再自叶到根归档并回读 archivedAt', () => {
  const l = fakeLinear([
    { id: 'DD-900', statusType: 'started' },
    { id: 'DD-901', parentId: 'DD-900', statusType: 'completed' },
    { id: 'DD-902', parentId: 'DD-901', statusType: 'completed' },
    { id: 'DD-903', parentId: 'DD-900', statusType: 'canceled', archivedAt: '2026-12-21T04:49:22Z' },
  ]);
  const out = closeoutTree('DD-900', l.opts);
  assert.equal(out.closed, true);
  assert.deepEqual(out.skipped, ['DD-903']);
  assert.deepEqual(l.writes, [
    ['sync', 'DD-900', 'done'], ['archive', 'DD-902'], ['archive', 'DD-901'], ['archive', 'DD-900'],
  ]);
  for (const id of ['DD-900', 'DD-901', 'DD-902']) assert.ok(l.byId.get(id).archivedAt, id);
  assert.deepEqual(closeoutTree('DD-900', l.opts).archived, [], '重跑幂等');
});

test('归档请求被接受但回读 archivedAt 为空时 fail-close，不把 request_accepted 当成功', () => {
  const l = fakeLinear([{ id: 'DD-976', statusType: 'completed' }]);
  l.opts.archive = () => {};
  assert.throws(() => closeoutTree('DD-976', l.opts), /DD-976 归档回读失败/);
});

test('GitHub 根票不支持归档，原样返回 unsupported', () => {
  const out = closeoutTree('https://github.com/o/r/issues/91', {});
  assert.equal(out.unsupported, true);
  assert.equal(out.closed, false);
});
