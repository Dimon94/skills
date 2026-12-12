import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addEvidence, assessFreeze, assessGraph } from '../scripts/lib.mjs';
import { loadEpochSnapshot } from '../scripts/kb.mjs';
import { startServer } from '../scripts/serve.mjs';

const cli = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url));
const read = file => JSON.parse(readFileSync(file));
const v19 = new URL('../examples/overseas-video-selection/graph.json', import.meta.url);
const node = (id, kind, label) => ({
  id, kind, label, status: 'verified', evidence: [{ id: 'ev-' + id, source: '发货记录', summary: label }]
});
const edge = (id, to, ...from) => ({ id, from, to, gate: from.length > 1 ? 'and' : 'single' });
const order = () => ({
  id: 'order', title: '延迟发货', goal: '当天发出', version: 1,
  nodes: [node('c', 'core_problem', '四点审核'), node('p', 'intermediate', '三点停收'),
    node('u', 'ude', '订单晚发'), { ...node('i', 'injection', '两点审核'), subordinate: '停掉四点审核' }],
  edges: [edge('joint', 'u', 'c', 'p'), edge('action', 'i', 'c')]
});
const proof = { source: '同批对照', summary: '提前审核的同批单当天发出' };
const options = ['--solution', '提前审核', '--criteria', '当天发出'];

async function project(t, graph) {
  const home = mkdtempSync(join(tmpdir(), 'toc-basis-'));
  const env = { HOME: home, TMPDIR: home, TOC_KB_ROOT: join(home, 'kb') };
  const dir = join(env.TOC_KB_ROOT, 'projects', 'order');
  const draft = join(dir, 'draft', 'graph.json');
  const record = join(dir, 'epochs', 'epoch-001', 'record.json');
  const snapshot = () => loadEpochSnapshot(dir, 'epoch-001').record;
  const files = () => readdirSync(dir, { recursive: true, withFileTypes: true }).map(entry =>
    [entry.parentPath, entry.name, entry.isFile() && readFileSync(join(entry.parentPath, entry.name), 'utf8')]);
  function run(...args) {
    const r = spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' });
    return { code: r.status, text: r.stdout + r.stderr };
  }
  function ok(...args) {
    const { code, text } = run(...args);
    assert.equal(code, 0, text);
    return text;
  }
  function reject(...args) {
    const before = files();
    const { code, text } = run(...args);
    assert.equal(code, 1, text);
    assert.deepEqual(files(), before);
    return text;
  }
  const seed = join(home, 'seed.json');
  writeFileSync(seed, JSON.stringify(graph));
  ok('kb', 'init', 'order', '--from', seed);
  const srv = await startServer({ graphPath: draft, writeLiveFile: false });
  t.after(() => {
    srv.server.close();
    rmSync(home, { recursive: true, force: true });
  });
  async function state(query = '') {
    const r = await fetch(srv.url + '/api/state' + query, { headers: { 'X-TOC-Token': srv.token } });
    assert.equal(r.status, 200);
    return r.json();
  }
  const freeze = ['kb', 'freeze', 'order', '--no-snapshot'];
  const bind = id => ok('evidence', 'add', draft, 'u', '--source', proof.source, '--summary', proof.summary, '--supports-edge', id);
  async function compare(allow, ...patterns) {
    const view = await state();
    const outputs = [ok('check', draft), ok('status', draft), view.basis.summary + ' ' + view.basis.lines.join(' '),
      (allow ? ok : reject)(...freeze, ...options)];
    for (const pattern of patterns) for (const text of outputs) assert.match(text, pattern);
    if (allow) assert.deepEqual(loadEpochSnapshot(dir, (await state()).currentEpoch).record.assessment, view.assessment);
    return view;
  }
  return { ok, reject, draft, record, snapshot, state, freeze, bind, compare };
}

test('S1/S3 原样 v19 不定稿，同源转述不替代原话或因果证据', async t => {
  const { compare, draft, reject, freeze, ok } = await project(t, read(v19));
  const view = await compare(false, /没有记录痛点/, /先写下一件实际发生的问题/, /n1.*缺少可验证/, /停做.*未记录/, /缺.*证据/);
  assert.equal(view.udeCoverage.ratio, null);
  assert.doesNotMatch(view.basis.summary, /%|0\/0/);
  assert.match(reject(...freeze, ...options, '--force-reason', '独立问题'), /先写下一件/);
  assert.match(ok('kb', 'list', 'order'), /EMPTY/);
  ok('evidence', 'add', draft, 'n2', '--source', '竞品买量调研', '--summary', '同一调研的转述');
  assert.match(ok('inspect', draft, 'n2'), /靠垂类素材买量赚钱[\s\S]*ev-n2-1.*9 个.*8 个[\s\S]*同一调研的转述/);
  ok('node', 'set-status', draft, 'n1', '--status', 'refuted');
  assert.match(ok('inspect', draft, 'e1'), /待复核.*n1 已推翻/);
  const after = await compare(false, /e1.*n1 已推翻/, /没有记录痛点/);
  assert.doesNotMatch(after.mermaid, /n2 --> n3/);
});

for (const [status, kind, summary] of [
  ['verified', 'supported', /结构覆盖 1\/1.*有证据支持 1.*待核 0.*未解释 0/],
  ['assumption', 'pending', /结构覆盖 1\/1.*有证据支持 0.*待核 1.*未解释 0/],
  ['refuted', 'unexplained', /结构覆盖 0\/1.*有证据支持 0.*待核 0.*未解释 1/]
]) test('S2 同一联合关系只改停收状态 ' + status, async t => {
  const { ok, draft, bind, compare, state } = await project(t, order());
  bind('joint');
  ok('node', 'set-status', draft, 'p', '--status', status);
  const before = (await state()).assessment;
  ok('group', 'add', draft, '--id', 'g', '--nodes', 'c,p', '--label', '审核与收件', '--collapsed');
  const view = await compare(status !== 'refuted', summary, /订单晚发/, /停掉四点审核/,
    status === 'refuted' ? /p 已推翻.*三点停收/ : /同批对照/);
  assert.deepEqual(view.assessment, before);
  assert.deepEqual(view.assessment.pains.map(p => p.kind), [kind]);
  if (status === 'refuted') assert.ok(!view.projected.edges.some(e => e.to === 'u'));
  else assert.deepEqual((await state('?epoch=epoch-001&toggleGroup=g')).assessment, before);
});

function batch(count, covered) {
  const graph = order();
  graph.nodes = graph.nodes.filter(n => n.id !== 'u');
  graph.edges = [edge('action', 'i', 'c')];
  for (let i = 0; i < count; i++) {
    graph.nodes.push(node('u' + i, 'ude', '订单' + i));
    graph.edges.push(edge('e' + i, 'u' + i, i < covered ? 'c' : 'p'));
  }
  return graph;
}

test('S4 低于七成的例外只存一次，复诊保留原理由和四项缺口', async t => {
  const { ok, reject, freeze, compare, state, snapshot } = await project(t, batch(10, 6));
  await compare(false, /6\/10/, /未解释 4/, /订单9/);
  assert.match(reject(...freeze, ...options, '--force-reason', '  '), /--force-reason/);
  ok(...freeze, ...options, '--force-reason', '  另外四单独立发运 ');
  assert.deepEqual(ok('kb', 'list', 'order').match(/epoch-\d+/g), ['epoch-001']);
  const record = snapshot();
  assert.equal(record.forceReason, '另外四单独立发运');
  assert.deepEqual(record.udeCoverage.uncoveredIds, ['u6', 'u7', 'u8', 'u9']);
  ok('kb', 'verify', 'order', '--outcome', 'unresolved', '--evidence', '仍晚发');
  assert.match(ok('kb', 'list', 'order', '--epoch', 'epoch-001'), /仍晚发/);
  const history = await state('?epoch=epoch-001');
  assert.deepEqual(history.assessment, record.assessment);
  assert.match(history.basis.lines.join(' '), /另外四单独立发运/);
  await (await project(t, batch(10, 7))).compare(true, /7\/10/, /未解释 3/);
  const near = assessGraph(batch(33, 23));
  assert.equal(assessFreeze(near, { solution: '调整', criteria: '当天' }).decision, 'needs-reason');
});

test('S5 理由不能代替必填项或修复坏引用，只缺停做可存，追问无预选', async t => {
  const { ok, draft, reject, freeze, state, compare } = await project(t, order());
  const force = [...freeze, '--force-reason', '独立'];
  assert.match(reject(...force, '--criteria', '当天'), /--solution/);
  assert.match(reject(...force, '--solution', '提前'), /--criteria/);
  for (const [id, kind] of [['c', 'core_problem'], ['i', 'injection']]) {
    ok('node', 'edit', draft, id, '--kind', 'intermediate');
    assert.match(reject(...force, ...options), new RegExp(kind));
    ok('node', 'edit', draft, id, '--kind', kind);
  }
  const original = read(draft);
  const damaged = read(draft);
  damaged.edges[0].from[1] = 'gone';
  writeFileSync(draft, JSON.stringify(damaged));
  for (const text of [reject('check', draft), reject(...force, ...options), ok('status', draft)]) {
    assert.match(text, /joint.*gone/);
    assert.doesNotMatch(text, /\d+%/);
  }
  assert.equal((await state()).udeCoverage, null);
  writeFileSync(draft, JSON.stringify(original));
  ok('node', 'edit', draft, 'i', '--subordinate', '');
  const ask = ['question', 'add', draft, '--id'];
  ok(...ask, 'fact', '--prompt', '这批货最后几点还能入仓？', '--options', '三点|五点|待查');
  ok(...ask, 'choice', '--prompt', '建议先查记录，能判断改排班是否有用。下一步？', '--options', '先查记录|保留假设|另找原因', '--recommend', '0');
  const view = await compare(true, /停做.*未记录/);
  assert.deepEqual(view.graph.questions.map(q => [q.recommendedIndex, q.answer]), [[null, null], [0, null]]);
});

test('S6 独立路径优先，节点材料、旧命题和其他边都不能自动获证', async t => {
  const { ok, draft, reject, bind, compare, snapshot } = await project(t, order());
  ok('node', 'set-status', draft, 'p', '--status', 'refuted');
  ok('edge', 'add', draft, '--id', 'other', '--from', 'c', '--to', 'u');
  for (const [id, source, summary] of [['missing', '甲', '乙'], ['action', '甲', '乙'], ['other', ' ', '乙'], ['other', '甲', '  ']]) {
    reject('evidence', 'add', draft, 'u', '--source', source, '--summary', summary, '--supports-edge', id);
  }
  await compare(true, /结构覆盖 1\/1.*待核 1/, /other.*缺少对应的因果证据/);
  bind('other');
  const view = await compare(true, /有证据支持 1/, /joint.*p 已推翻/, /ev-u-2/);
  assert.equal(view.assessment.pains.length, 1);
  ok('node', 'edit', draft, 'u', '--label', '订单少发');
  await compare(true, /结构覆盖 1\/1.*待核 1/, /joint.*p 已推翻/);
  assert.equal(snapshot().assessment.pains[0].label, '订单晚发');
  assert.match(ok('inspect', draft, 'u'), /ev-u-2.*同批对照.*other.*订单晚发/);
  assert.match(ok('inspect', draft, 'other'), /ev-u-2.*订单晚发/);
});

test('S6 多段推导逐段核对，换前提、改前提详情都使原支持失效', () => {
  const graph = order();
  graph.nodes.push(node('m', 'intermediate', '错过收件'), node('x', 'intermediate', '另一窗口停收'));
  graph.edges[0].to = 'm';
  graph.edges.push(edge('last', 'u', 'm'), edge('window', 'i', 'x'));
  const kind = () => assessGraph(graph).pains[0].kind;
  addEvidence(graph, 'u', { ...proof, supportsEdge: 'last' });
  assert.equal(kind(), 'pending');
  addEvidence(graph, 'm', { ...proof, supportsEdge: 'joint' });
  assert.equal(kind(), 'supported');
  graph.nodes[1].detail = '截止时间有变';
  assert.equal(kind(), 'pending');
  delete graph.nodes[1].detail;
  graph.edges[0].from[1] = 'x';
  graph.edges.push(edge('link', 'p', 'i'));
  assert.equal(kind(), 'pending');
  graph.edges.push(edge('direct', 'u', 'c'));
  addEvidence(graph, 'u', { ...proof, supportsEdge: 'direct' });
  assert.equal(kind(), 'supported');
  graph.nodes[0].label = '改为早班审核';
  assert.equal(kind(), 'pending');
});

test('S7 补录标题及两次验真不改定稿依据，旧纪元不回填', async t => {
  const { ok, draft, state, freeze, record, snapshot } = await project(t, order());
  ok(...freeze, ...options);
  const before = snapshot().assessment;
  assert.equal(before.pains[0].kind, 'pending');
  ok('meta', 'set', draft, '--title', '补录');
  for (const [outcome, evidence] of [['unresolved', '仍晚发'], ['resolved', '当天发出']]) {
    ok('kb', 'verify', 'order', '--outcome', outcome, '--evidence', evidence);
    assert.deepEqual(snapshot().assessment, before);
    assert.equal(read(draft).title, '补录');
  }
  assert.match(ok('kb', 'list', 'order', '--epoch', 'epoch-001'), /仍晚发[\s\S]*当天发出/);
  const history = await state('?epoch=epoch-001');
  assert.deepEqual(history.assessment, before);
  assert.match(history.basis.lines.join(' '), /停掉四点审核/);
  const legacy = read(record);
  delete legacy.assessment;
  writeFileSync(record, JSON.stringify(legacy));
  const old = await state('?epoch=epoch-001');
  assert.match(old.basis.summary, /Unknown/);
  assert.equal(old.assessment, null);
  assert.equal(snapshot().assessment, null);
  assert.deepEqual(read(record), legacy);
});
