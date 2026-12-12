import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeRelations, computeUdeCoverage, loadGraph, projectCollapsedGraph } from '../scripts/lib.mjs';
import { buildMermaid, exportMarkdown } from '../scripts/export-md.mjs';
import { startServer } from '../scripts/serve.mjs';
import { epochFixture } from './epoch-fixture.mjs';

const cliPath = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url));
const v19 = new URL('../examples/overseas-video-selection/graph.json', import.meta.url);

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toc-relations-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'graph.json');
  copyFileSync(v19, file);
  const env = { ...process.env, HOME: dir, TOC_KB_ROOT: join(dir, 'kb') };
  delete env.FORCE_COLOR;
  delete env.COLORTERM;
  const cli = (...args) => execFileSync(process.execPath, [cliPath, ...args], { encoding: 'utf8', env, stdio: 'pipe' });
  const out = join(dir, 'report.md');
  const report = () => {
    cli('export', file, '--out', out);
    return readFileSync(out, 'utf8');
  };
  return { file, out, cli, report };
}

function assertJoint(md) {
  assert.match(md, /n1 --> and_e1\b/);
  assert.match(md, /n2 --> and_e1\b/);
  assert.equal(md.match(/and_e1 --> n3\b/g)?.length, 1);
  assert.doesNotMatch(md, /n2 --> n3/);
  assert.match(md, /e1.*n1.*且.*n2.*n3.*反推 JTBD/);
}

test('v19 导出随前提失效、补证和恢复重算，保留原说明和独立单因', (t) => {
  const { cli, file, report } = fixture(t);
  cli('node', 'set-status', file, 'n1', '--status', 'refuted');
  const md = report();
  assert.doesNotMatch(md, /n2 --> n3|and_e1/);
  assert.match(md, /n3 --> n4/);
  assert.match(md, /e1.*n1.*且.*n2.*n3.*反推 JTBD/);
  for (const text of [md, cli('inspect', file, 'e1'), cli('inspect', file, 'n3')]) {
    assert.match(text, /e1.*待复核/);
    assert.match(text, /n1 已推翻/);
  }
  assert.match(cli('check', file), /WARN: .*e1.*n1 已推翻/);
  assert.match(cli('status', file), /待复核 1\b/);
  cli('node', 'set-status', file, 'n1', '--status', 'verified', '--source', '复查', '--evidence', '核对记录');
  assertJoint(report());
  assert.doesNotMatch(cli('inspect', file, 'e1'), /待复核/);
  cli('node', 'set-status', file, 'n2', '--status', 'assumption');
  assertJoint(report());
  assert.match(cli('inspect', file, 'e1'), /n2 待验证假设/);
});

test('画布刷新和历史切换按原图解释，不写入复核状态或问答', async (t) => {
  const { cli, file } = fixture(t);
  cli('kb', 'init', 'history', '--from', epochFixture(dirname(file)));
  const draft = cli('kb', 'draft-path', 'history').trim();
  cli('group', 'add', draft, '--id', 'g', '--label', '共同前提', '--nodes', 'n1,n2', '--collapsed');
  cli('kb', 'freeze', 'history', '--solution', '测试', '--criteria', '测试', '--no-snapshot');
  const live = await startServer({ graphPath: draft, writeLiveFile: false });
  t.after(() => live.server.close());
  async function state(query = '') {
    const res = await fetch(live.url + '/api/state' + query, { headers: { 'X-TOC-Token': live.token } });
    assert.equal(res.status, 200);
    return res.json();
  }
  const before = await state();
  const original = before.graph.edges[0];
  assert.equal(before.projected.edges[0].gate, 'and');
  cli('node', 'set-status', draft, 'n1', '--status', 'verified', '--archive');
  const saved = readFileSync(draft);
  const current = await state();
  assert.ok(!current.projected.edges.some((e) => e.to === 'n3'));
  assert.deepEqual(current.projected.review, [
    { edge: original, state: 'review', inactive: [{ id: 'n1', reason: 'archived' }] }
  ]);
  assert.doesNotMatch(current.mermaid, /n2 --> n3|and_e1/);
  const frozen = await state('?epoch=epoch-001');
  assert.equal(frozen.readonly, true);
  assert.deepEqual(frozen.projected, before.projected);
  assert.deepEqual(frozen.projected.edges[0].from, ['g']);
  const expanded = await state('?epoch=epoch-001&toggleGroup=g');
  assert.deepEqual(expanded.projected.edges[0].from, ['n1', 'n2']);
  assert.deepEqual(expanded.graph, frozen.graph);
  assert.deepEqual((await state('?epoch=epoch-001')).projected, frozen.projected);
  assert.deepEqual((await state()).projected, current.projected);
  assert.deepEqual(readFileSync(draft), saved);
});

test('历史导出与冻结图一致，草稿另存，拒绝非法或未登记纪元', async (t) => {
  const { cli, file, out } = fixture(t);
  cli('kb', 'init', 'export', '--from', epochFixture(dirname(file)));
  const draft = cli('kb', 'draft-path', 'export').trim();
  const project = dirname(dirname(draft));
  const index = join(project, 'index.json');
  const beforeFreeze = readFileSync(index);
  const frozen = join(project, 'epochs', 'epoch-001', 'graph.json');
  cli('kb', 'freeze', 'export', '--solution', '测试', '--criteria', '测试', '--no-snapshot');
  const original = readFileSync(frozen);
  cli('kb', 'verify', 'export', '--outcome', 'resolved', '--evidence', '测试');
  cli('export', frozen, '--out', out);
  const live = await startServer({ graphPath: draft, writeLiveFile: false });
  t.after(() => live.server.close());
  const post = (body) => fetch(live.url + '/api/export', {
    method: 'POST', headers: { 'X-TOC-Token': live.token }, body: JSON.stringify(body)
  });
  const history = await (await post({ epoch: 'epoch-001' })).json();
  assert.equal(history.ok, true);
  assertJoint(history.markdown);
  assert.equal(history.markdown, readFileSync(out, 'utf8'));
  assert.equal(dirname(history.path), dirname(draft));
  const current = await (await post()).json();
  assert.match(current.markdown, /e1.*待复核.*n1 已归档/);
  assert.notEqual(current.path, history.path);

  writeFileSync(current.path, '保留草稿报告');
  writeFileSync(index, JSON.stringify({ ...JSON.parse(readFileSync(index)), epochs: [] }));
  const conflict = await post({ epoch: 'epoch-001' });
  assert.equal(conflict.status, 500);
  assert.match((await conflict.json()).error, /索引.*冲突/);
  writeFileSync(index, beforeFreeze);
  for (const [epoch, status] of [['', 400], [null, 400], ['../epoch-001', 400], ['epoch-001', 404], ['epoch-999', 404]]) {
    const res = await post({ epoch });
    assert.equal(res.status, status);
    assert.match((await res.json()).error, /纪元/);
  }
  assert.equal(readFileSync(current.path, 'utf8'), '保留草稿报告');
  assert.equal(readFileSync(history.path, 'utf8'), history.markdown);
  assert.deepEqual(readFileSync(frozen), original);
});

test('收起只合并可见端点，保留每条且门，展开还原', () => {
  const { graph } = loadGraph(fileURLToPath(v19));
  graph.edges.push({ id: 'other', gate: 'and', from: ['n2', 'n1'], to: 'n3' });
  for (const [members, from, to] of [
    [[['n1', 'n2']], ['g0'], 'n3'],
    [[['n1', 'r1'], ['n2', 'r2']], ['g0', 'g1'], 'n3'],
    [[['n1', 'n3']], ['n2'], 'g0'],
    [[['n1', 'n2', 'n3']], [], 'g0']
  ]) {
    graph.groups = members.map((nodeIds, i) => ({ id: 'g' + i, nodeIds, collapsed: true }));
    const edges = projectCollapsedGraph(graph).edges.filter((e) => e.to === to);
    assert.deepEqual(edges.map((e) => e.id), from.length ? ['e1', 'other'] : []);
    for (const edge of edges) {
      assert.deepEqual(edge.from.sort(), from);
      assert.equal(edge.gate, 'and');
    }
    assertJoint(exportMarkdown(graph));
    for (const group of graph.groups) group.collapsed = false;
    assert.deepEqual(projectCollapsedGraph(graph).edges[0].from, ['n1', 'n2']);
  }
});

test('三因缺一即停止整条推导，独立关系仍可达，已推翻优先于归档', () => {
  const { graph } = loadGraph(fileURLToPath(v19));
  graph.nodes.find((n) => n.id === 'n3').kind = 'ude';
  graph.edges[0].from.push('n8');
  const n2 = graph.nodes.find((n) => n.id === 'n2');
  assert.equal(computeUdeCoverage(graph).coveredUdes, 1);
  n2.archived = true;
  assert.equal(computeUdeCoverage(graph).coveredUdes, 0);
  assert.doesNotMatch(buildMermaid(graph), /and_e1|--> n3/);
  n2.status = 'refuted';
  graph.nodes.find((n) => n.id === 'n8').archived = true;
  graph.edges.push({ id: 'independent', gate: 'single', from: ['n1'], to: 'n3' });
  const { review, edges } = projectCollapsedGraph(graph);
  assert.deepEqual(review[0].inactive, [{ id: 'n2', reason: 'refuted' }, { id: 'n8', reason: 'archived' }]);
  assert.deepEqual(edges.filter((e) => e.to === 'n3').map((e) => e.id), ['independent']);
  assert.equal(computeUdeCoverage(graph).coveredUdes, 1);
  assert.match(buildMermaid(graph), /n1 --> n3/);
  assert.match(exportMarkdown(graph), /e1.*n2 已推翻.*n8 已归档/);

  graph.nodes.find((n) => n.id === 'n3').archived = true;
  const relations = analyzeRelations(graph);
  assert.equal(relations.has('e1'), false);
  assert.equal(relations.has('independent'), false);
  assert.equal(relations.has('e2'), false);
  assert.equal(graph.edges[0].to, 'n3');
});

test('缺引用须指出边和节点，拒绝覆盖已有报告', (t) => {
  const { cli, file, out } = fixture(t);
  const { graph } = loadGraph(file);
  graph.nodes = graph.nodes.filter((n) => n.id !== 'n1');
  writeFileSync(file, JSON.stringify(graph));
  writeFileSync(out, '保留原件\r\n');
  for (const args of [['check', file], ['export', file, '--out', out]]) {
    assert.throws(() => cli(...args), (err) => err.status === 1 && /e1.*n1/.test(err.stderr));
  }
  assert.equal(readFileSync(out, 'utf8'), '保留原件\r\n');
  assert.throws(() => exportMarkdown(graph), /e1.*n1/);
});
