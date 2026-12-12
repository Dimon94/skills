import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs, { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as kb from '../scripts/kb.mjs';
import { loadGraph, saveGraph } from '../scripts/lib.mjs';
import { startServer } from '../scripts/serve.mjs';
import { epochFixture } from './epoch-fixture.mjs';

const initialRoot = process.env.TOC_KB_ROOT;
const cli = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url));
const A = { outcome: 'unresolved', evidence: '首次观察 A', note: '第一期' };
const B = { outcome: 'resolved', evidence: '二次观察 B', note: '' };
const first = 'epoch-001';
const second = 'epoch-002';
const raw = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(raw(path));
const put = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const args = ({ outcome, evidence, note }) => ['--outcome', outcome, '--evidence', evidence, '--note', note];

function contents(root) {
  return Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]));
}

function fixture(t, { freeze = true, question = false, project = 'overseas', versionless = false } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'toc-epoch-'));
  const root = join(home, 'kb');
  const source = epochFixture(home);
  if (versionless) {
    const { version, ...graph } = json(source);
    put(source, graph);
  }
  process.env.TOC_KB_ROOT = root;
  t.after(() => {
    if (initialRoot === undefined) delete process.env.TOC_KB_ROOT;
    else process.env.TOC_KB_ROOT = initialRoot;
    rmSync(home, { recursive: true, force: true });
  });
  const env = { ...process.env, HOME: home, TOC_KB_ROOT: root };
  const { pDir, draftPath: draft } = kb.kbInit({ project, fromGraph: source });
  const index = join(pDir, 'index.json');
  const epoch = id => join(pDir, 'epochs', id);
  const record = id => join(epoch(id), 'record.json');
  const receipt = id => join(epoch(id), 'verification.json');
  const run = (...argv) => spawnSync(process.execPath, [cli, ...argv], { env, encoding: 'utf8' });
  function ok(...argv) {
    const result = run(...argv);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  function reject(pattern, ...argv) {
    const before = contents(pDir);
    const result = run(...argv);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, new RegExp(project));
    assert.match(result.stderr, pattern);
    assert.match(result.stderr, /核对|检查|请|重试|运行|查看/);
    assert.deepEqual(contents(pDir), before);
    return result.stderr;
  }
  const lock = () => kb.kbFreeze({ project, solution: '方案', criteria: '标准' });
  const verify = (v, epochId) => kb.kbVerify({ project, epochId, ...v });
  const list = (epochId = first) => kb.listVerifications({ project, epochId });
  if (question) ok('question', 'add', draft, '--id', 'q1', '--prompt', '继续吗', '--options', '是|否');
  if (freeze) lock();
  return { env, project, pDir, source, draft, index, epoch, record, receipt, ok, run, reject, lock, verify, list };
}

function frozen(f, id = first) {
  const { status, verification, verifications, ...facts } = json(f.record(id));
  const files = ['graph.json', 'summary.md', 'snapshot.png'].map(name => join(f.epoch(id), name));
  return [facts, ...files.map(path => existsSync(path) ? readFileSync(path) : null)];
}

function checkCommit(f, id, expected) {
  const history = f.list(id);
  assert.deepEqual(history.map(({ verifiedAt, ...v }) => v), expected);
  for (const v of history) assert.equal(new Date(v.verifiedAt).toISOString(), v.verifiedAt);
  const last = history.at(-1);
  const record = json(f.record(id));
  const index = json(f.index);
  assert.deepEqual(record.verifications, history);
  assert.deepEqual(record.verification, last);
  assert.deepEqual(json(f.receipt(id)), last);
  assert.equal(record.status, last.outcome);
  const meta = index.epochs.find(e => e.id === id);
  assert.equal(meta.verifiedAt, last.verifiedAt);
  assert.equal(meta.status, last.outcome);
  assert.equal(meta.outcome, last.outcome);
  assert.equal(index.currentEpoch, id);
  assert.equal(index.draftParentEpoch, id);
  assert.equal(json(f.draft).parentEpoch, id);
  return history;
}

test('S1 冻结事实、完整验真历史和最近摘要可从 CLI 与历史画布读回', async t => {
  const f = fixture(t);
  writeFileSync(join(f.epoch(first), 'snapshot.png'), Buffer.from([137, 80, 78, 71, 0, 255]));
  const before = frozen(f);
  const query = ['kb', 'list', f.project, '--epoch', first];
  assert.match(f.ok(...query), /EMPTY/);
  assert.deepEqual(f.list(), []);
  f.ok('kb', 'verify', f.project, ...args(A));
  const [a] = checkCommit(f, first, [A]);
  assert.match(f.ok('inbox', f.draft), /验真未解除.*首次观察 A.*第一期/);
  assert.deepEqual(json(f.draft).edges, json(f.source).edges);
  f.ok('kb', 'verify', f.project, ...args(B));
  const [original, b] = checkCommit(f, first, [A, B]);
  assert.deepEqual(original, a);
  const output = f.ok(...query);
  assert.ok(output.indexOf(A.evidence) < output.indexOf(B.evidence));
  for (const v of [a, b]) for (const value of Object.values(v)) assert.ok(output.includes(value), value);
  assert.match(f.ok('kb', 'list', f.project), /epoch-001 \[resolved\]/);
  const status = f.ok('kb', 'status', f.project);
  assert.match(status, /epoch-001\[resolved\]/);
  assert.doesNotMatch(status, /首次观察|二次观察/);
  assert.match(f.ok('inspect', f.draft, 'n1'), /已归档[\s\S]*二次观察 B/);
  assert.match(f.ok('inspect', f.draft, 'r1'), /已推翻/);
  const server = await startServer({ graphPath: f.draft, port: 0, writeLiveFile: false });
  t.after(() => server.server.close());
  const res = await fetch(server.url + '/api/state?epoch=' + first, { headers: { 'X-TOC-Token': server.token } });
  const view = await res.json();
  assert.equal(view.readonly, true);
  assert.deepEqual(view.epochRecord.verification, b);
  assert.ok(!('verifications' in view.epochRecord));
  assert.deepEqual(view.graph, json(join(f.epoch(first), 'graph.json')));
  assert.deepEqual(frozen(f), before);
});

for (const v of [A, B]) test('S2 保留冻结后改名和编辑历程 ' + v.outcome, t => {
  const f = fixture(t);
  const before = frozen(f);
  for (const [i, observation] of (v === A ? [A, B] : [B]).entries()) {
    const title = i ? '再补录' : '冻结后补录';
    f.ok('meta', 'set', f.draft, '--title', title);
    const edited = json(f.draft);
    assert.equal(edited.version, 20 + i * 2);
    f.verify(observation);
    const result = json(f.draft);
    assert.equal(result.title, title);
    assert.equal(result.version, edited.version + 1);
    assert.deepEqual(result.history.slice(0, -1), edited.history);
    assert.match(f.ok('status', f.draft), new RegExp(title));
    checkCommit(f, first, i ? [A, B] : [v]);
    assert.deepEqual(frozen(f), before);
  }
});

for (const edit of ['evidence', 'answer', 'sameVersion', 'goal', 'edge']) test('S3 草稿冲突保留补录 ' + edit, async t => {
  const f = fixture(t, { question: edit === 'answer' });
  const afterA = ['answer', 'sameVersion'].includes(edit);
  if (afterA) f.verify(A);
  if (edit === 'answer') {
    const server = await startServer({ graphPath: f.draft, port: 0, writeLiveFile: false });
    t.after(() => server.server.close());
    const res = await fetch(server.url + '/api/answer', {
      method: 'POST', headers: { 'X-TOC-Token': server.token },
      body: JSON.stringify({ questionId: 'q1', choice: '是', note: '追问补录' })
    });
    assert.equal(res.status, 200);
  } else if (edit === 'evidence') {
    f.ok('evidence', 'add', f.draft, 'n1', '--source', '实测', '--summary', '新增证据');
  } else if (edit === 'goal') {
    f.ok('meta', 'set', f.draft, '--title', '冻结后补录', '--goal', '新目标');
  } else {
    const graph = json(f.draft);
    if (edit === 'edge') graph.edges[0].note = '新增关系说明';
    else graph.nodes[0].label = '同版本补录';
    put(f.draft, graph);
  }
  const error = f.reject(/草稿.*冲突/, 'kb', 'verify', f.project, ...args(B));
  assert.match(error, /inspect|inbox|draft-path/);
  if (edit === 'answer') assert.match(f.ok('inbox', f.draft), /追问补录/);
  if (edit === 'evidence') assert.match(f.ok('inspect', f.draft, 'n1'), /新增证据/);
  assert.deepEqual(f.list().map(v => v.evidence), afterA ? [A.evidence] : []);
});

for (const recorded of [false, true]) test('S4 旧纪元只读，重发也不可接管草稿 ' + recorded, t => {
  const f = fixture(t);
  if (recorded) f.verify(A);
  f.ok('meta', 'set', f.draft, '--title', '第二纪元');
  f.lock();
  for (const v of [B, A]) {
    const msg = f.reject(/epoch-001/, 'kb', 'verify', f.project, '--epoch', first, ...args(v));
    assert.match(msg, /epoch-002/);
    assert.match(msg, /kb list .*--epoch epoch-001/);
  }
  assert.equal(json(f.index).draftParentEpoch, second);
  assert.equal(json(f.draft).title, '第二纪元');
  assert.equal(f.list().length, recorded ? 1 : 0);
  assert.deepEqual(f.list(second), []);
});

test('S5 已收录的甲返回原时间及当前索引，不重复派生或覆盖编辑', t => {
  const f = fixture(t);
  const a = f.verify(A);
  for (const epochId of [undefined, first]) {
    const before = contents(f.pDir);
    const result = f.verify(A, epochId);
    assert.deepEqual(result.verification, a.verification);
    assert.deepEqual(result.index, json(f.index));
    assert.deepEqual(contents(f.pDir), before);
    if (!epochId) {
      f.verify(B);
      f.ok('meta', 'set', f.draft, '--title', '复诊后改名');
    }
  }
  checkCommit(f, first, [A, B]);
});

test('S6 按项目、纪元和去首尾空白的完整元组去重', t => {
  const f = fixture(t);
  const v = { outcome: A.outcome, evidence: A.evidence };
  const a = f.verify(v);
  f.ok('kb', 'verify', f.project, ...args({ ...v, evidence: '  ' + v.evidence + ' ', note: '  ' }));
  assert.deepEqual(f.list(), [a.verification]);
  const changed = { ...v, note: '第二期' };
  f.verify(changed);
  checkCommit(f, first, [{ ...v, note: '' }, changed]);
  f.lock();
  f.verify(v);
  checkCommit(f, second, [{ ...v, note: '' }]);
  assert.equal(f.list(first).length, 2);
  kb.kbInit({ project: 'other', fromGraph: f.source });
  kb.kbFreeze({ project: 'other', solution: '另一方案', criteria: '另一标准' });
  kb.kbVerify({ project: 'other', ...v });
  assert.equal(kb.listVerifications({ project: 'other', epochId: first }).length, 1);
});

function asLegacy(f) {
  const record = json(f.record(first));
  delete record.verifications;
  put(f.record(first), record);
  const index = json(f.index);
  delete index.draftFingerprint;
  put(f.index, index);
  return { record, index };
}

for (const variant of ['record', 'file', 'both', 'different', 'broken', 'unowned']) test('S7 旧版单条 ' + variant, t => {
  const f = fixture(t);
  const a = f.verify(A).verification;
  const { record, index } = asLegacy(f);
  if (variant === 'file') put(f.record(first), { ...record, verification: null });
  if (variant === 'unowned') put(f.index, { ...index, draftParentEpoch: null });
  if (variant === 'record') rmSync(f.receipt(first));
  if (variant === 'different') put(f.receipt(first), { ...a, evidence: '不同的观察' });
  if (variant === 'broken') writeFileSync(f.receipt(first), '{');
  if (['different', 'broken'].includes(variant)) {
    f.reject(/资料|记录/, 'kb', 'list', f.project, '--epoch', first);
    f.reject(/资料|记录/, 'kb', 'verify', f.project, ...args(A));
    return;
  }
  const before = contents(f.pDir);
  assert.deepEqual(kb.loadEpochSnapshot(f.pDir, first).record.verification, a);
  assert.deepEqual(f.list(), [a]);
  assert.deepEqual(f.verify(A).verification, a);
  assert.deepEqual(contents(f.pDir), before);
  if (variant === 'unowned') {
    f.reject(/草稿.*冲突/, 'kb', 'verify', f.project, ...args(B));
    return;
  }
  f.verify(B);
  assert.deepEqual(checkCommit(f, first, [A, B])[0], a);
});

for (const fault of ['丢失序列', '标准矛盾', '日期非法', '异项目']) test('S7 拒读拒写且原件不变 ' + fault, t => {
  const f = fixture(t);
  f.verify(A);
  if (fault === '丢失序列') {
    f.verify(B);
    const { verifications, ...record } = json(f.record(first));
    put(f.record(first), record);
  } else {
    const { record, index } = asLegacy(f);
    if (fault === '标准矛盾') record.criteria = '另一标准';
    if (fault === '异项目') record.project = ' other ';
    if (fault === '日期非法') {
      index.epochs[0].verifiedAt = record.verification.verifiedAt = '2026-02-31T00:00:00.000Z';
      put(f.receipt(first), record.verification);
      put(f.index, index);
    }
    put(f.record(first), record);
  }
  f.reject(/冲突/, 'kb', 'list', f.project, '--epoch', first);
  assert.throws(() => kb.readProjectEpochs(f.draft, first), /冲突/);
  for (const v of [A, B, { ...B, evidence: '新观察' }]) f.reject(/冲突/, 'kb', 'verify', f.project, ...args(v));
});

test('S7 旧版空白项目名可查可续，当前稿指纹不属于上一代', t => {
  const f = fixture(t);
  const original = f.verify(A).verification;
  const { record, index } = asLegacy(f);
  const padded = ' ' + f.project + ' ';
  put(f.index, { ...index, project: padded });
  put(f.record(first), { ...record, project: padded });
  assert.match(f.ok('kb', 'list', padded), /epoch-001 \[unresolved\]/);
  assert.match(f.ok('kb', 'list', f.project, '--epoch', first), /首次观察 A/);
  f.lock();
  f.verify(B);
  assert.deepEqual(f.list(), [original]);
  f.reject(/epoch-002/, 'kb', 'verify', padded, '--epoch', first, ...args(A));
});

test('S7 缺版本的旧图首次验真保留冻结原件，草稿归属仍须可核实', t => {
  const f = fixture(t, { versionless: true });
  const before = frozen(f);
  const index = json(f.index);
  put(f.index, { ...index, draftParentEpoch: null });
  f.reject(/草稿.*冲突/, 'kb', 'verify', f.project, ...args(A));
  put(f.index, index);
  f.ok('kb', 'verify', f.project, ...args(A));
  f.verify(A);
  checkCommit(f, first, [A]);
  assert.equal(json(f.draft).version, 1);
  assert.deepEqual(frozen(f), before);
});

test('S7 冻结图损坏后追加不能清空草稿', t => {
  const f = fixture(t);
  const a = f.verify(A).verification;
  const path = join(f.epoch(first), 'graph.json');
  put(path, { ...json(path), nodes: [], edges: [] });
  f.reject(/冻结.*冲突|损坏/, 'kb', 'verify', f.project, ...args(B));
  assert.deepEqual(f.list(), [a]);
});

for (const variant of ['原稿', '缺版本', '关系补录']) test('S7 旧版解除后联合边只剩单因，核对整稿 ' + variant, t => {
  const f = fixture(t, { versionless: variant === '缺版本' });
  const b = f.verify(B).verification;
  asLegacy(f);
  const draft = json(f.draft);
  const edge = draft.edges.find(e => e.id === 'e1');
  edge.from = ['n2'];
  edge.gate = 'single';
  if (variant === '关系补录') edge.note = '后来改写';
  if (variant === '缺版本') {
    // 6c663a3 首次保存时才给旧图追加 version。
    const version = draft.version;
    delete draft.version;
    draft.version = version;
  }
  put(f.draft, draft);
  f.ok('meta', 'set', f.draft, '--title', '补录标题');
  if (variant === '关系补录') return f.reject(/草稿.*冲突/, 'kb', 'verify', f.project, ...args(A));
  f.verify(A);
  assert.deepEqual(checkCommit(f, first, [B, A])[0], b);
  assert.deepEqual(json(f.draft).edges, json(f.source).edges);
  assert.equal(json(f.draft).title, '补录标题');
});

test('F2 旧版多卡点解除共用验真编号，核对旧稿仍可续写', t => {
  const f = fixture(t, { freeze: false });
  f.ok('node', 'edit', f.draft, 'n2', '--kind', 'core_problem');
  f.lock();
  f.verify(B);
  const { record } = asLegacy(f);
  const draft = json(f.draft);
  for (const { id } of record.constraints) {
    draft.nodes.find(n => n.id === id).evidence.at(-1).id = 'ev-verify-epoch-001';
  }
  put(f.draft, draft);
  f.verify(A);
  checkCommit(f, first, [B, A]);
});

test('S8 非法输入或未冻结项目拒绝写入，非法查询不能伪装空历史', t => {
  const f = fixture(t, { freeze: false });
  f.reject(/freeze/, 'kb', 'verify', f.project, ...args(A));
  f.lock();
  for (const recorded of [false, true]) {
    if (recorded) f.verify(A);
    f.reject(/evidence/, 'kb', 'verify', f.project, ...args({ ...B, evidence: '  ' }));
    f.reject(/outcome/, 'kb', 'verify', f.project, ...args({ ...B, outcome: 'maybe' }));
    for (const target of [['--epoch'], ['--epoch='], ['--epoch', '../bad'], ['--epoch', 'epoch-099']]) {
      f.reject(/epoch|纪元/, 'kb', 'verify', f.project, ...args(B), ...target);
      f.reject(/epoch|纪元/, 'kb', 'list', f.project, ...target);
    }
  }
});

// Intercept the real CLI's filesystem boundary in a disposable process, including lost replies.
function instrument(v, stop, project) {
  const source = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    let n = 0;
    for (const op of ['writeFileSync', 'renameSync', 'unlinkSync']) {
      const apply = fs[op];
      fs[op] = (...args) => {
        const value = apply(...args);
        const path = args[op === 'renameSync' ? 1 : 0];
        if (typeof path !== 'string' || !path.startsWith(process.env.TOC_KB_ROOT) || !path.includes('.json')) return value;
        fs.writeSync(2, op + ' ' + path + '\\n');
        if (++n === ${stop}) process.exit(86);
        if (n === 1 && ${stop} === -1) {
          fs.writeSync(1, 'ready');
          fs.readSync(0, Buffer.alloc(1));
        }
        return value;
      };
    }
    syncBuiltinESMExports();
  `;
  return ['--import', 'data:text/javascript,' + encodeURIComponent(source), cli, 'kb', 'verify', project, ...args(v)];
}

function interruptAfterIndex(f, project = f.project) {
  const run = spawnSync(process.execPath, instrument(A, 8, project), { env: f.env, encoding: 'utf8' });
  assert.equal(run.status, 86, run.stderr);
  assert.match(run.stderr.trim(), /renameSync .*\/index\.json$/);
}

test('F3 验真重发与中断恢复也核对冻结依据，损坏时不发布下一步', t => {
  const f = fixture(t);
  f.verify(A);
  const record = json(f.record(first));
  record.assessment.pains[0].evidenceIds = ['gone'];
  put(f.record(first), record);
  f.reject(/冲突|损坏/, 'kb', 'verify', f.project, ...args(A));

  const other = fixture(t, { project: 'retry' });
  interruptAfterIndex(other);
  const path = join(other.epoch(first), 'graph.json');
  const graph = json(path);
  graph.nodes.find(n => n.id === 'n4').label = '另一项痛点';
  put(path, graph);
  other.reject(/冲突|损坏/, 'kb', 'verify', other.project, ...args(A));
});

test('S9 外侧空白不改变项目身份，冻结后可按原参数恢复', t => {
  const f = fixture(t, { project: 'P', freeze: false });
  f.ok('kb', 'freeze', ' P ', '--solution', 'S', '--criteria', 'C', '--no-snapshot');
  assert.deepEqual(f.list(), []);
  interruptAfterIndex(f, ' P ');
  f.ok('kb', 'verify', ' P ', ...args(A));
  checkCommit(f, first, [A]);
  const before = contents(f.pDir);
  f.verify(A);
  assert.deepEqual(contents(f.pDir), before);
});

for (const id of [first, second]) for (const v of [A, B]) {
  test('S9 有界检查 ' + id + ' / ' + v.outcome + '，遍历保存中断、重试与回执丢失', t => {
    const expected = v === A ? [A] : [A, B];
    for (let cut = 1; ; cut++) {
      const f = fixture(t);
      if (id === second) {
        f.verify(A);
        f.lock();
      }
      f.ok('meta', 'set', f.draft, '--title', '冻结后补录');
      const a = v === B ? f.verify(A).verification : null;
      const before = json(f.draft);
      const snapshots = [frozen(f), frozen(f, id)];
      const run = spawnSync(process.execPath, instrument(v, cut, f.project), { env: f.env, encoding: 'utf8' });
      if (run.status === 0) {
        for (const file of ['graph.json', 'index.json', 'record.json', 'verification.json']) assert.ok(run.stderr.includes(file));
        t.diagnostic('已重试 ' + (cut - 1) + ' 个文件写入、替换和提交边界');
      } else {
        assert.equal(run.status, 86, run.stderr);
        assert.doesNotMatch(run.stdout, /OK/);
        const query = f.run('kb', 'list', f.project, '--epoch', id);
        if (query.status === 0) {
          const complete = query.stdout.includes(v.evidence);
          assert.equal(json(f.draft).version, before.version + Number(complete));
          assert.equal(json(f.index).epochs.at(-1).outcome, complete ? v.outcome : a?.outcome ?? null);
        } else {
          assert.match(query.stderr, /重试/);
          assert.throws(() => kb.formatKbStatus(f.project), /重试/);
          assert.throws(() => kb.loadEpochSnapshot(f.pDir, id), /重试/);
        }
      }
      const saved = existsSync(f.receipt(id)) && json(f.receipt(id));
      f.ok('kb', 'verify', f.project, ...args(v));
      const history = checkCommit(f, id, expected);
      if (a) assert.deepEqual(history[0], a);
      if (saved?.evidence === v.evidence) assert.deepEqual(history.at(-1), saved);
      const graph = json(f.draft);
      assert.equal(graph.version, before.version + 1);
      assert.equal(graph.title, before.title);
      assert.deepEqual(graph.history.slice(0, -1), before.history);
      assert.equal(graph.history.at(-1).at, history.at(-1).verifiedAt);
      if (v === A) {
        assert.deepEqual(graph.annotations.slice(0, -1), before.annotations);
        assert.ok(graph.annotations.at(-1).text.includes(id + ' 验真未解除] ' + A.evidence));
      } else {
        assert.equal(graph.nodes.find(n => n.id === 'n1').evidence.filter(e => e.summary === B.evidence).length, 1);
      }
      assert.deepEqual([frozen(f), frozen(f, id)], snapshots);
      if (id === second) assert.deepEqual(f.list(first).map(entry => entry.evidence), [A.evidence]);
      const committed = contents(f.pDir);
      assert.deepEqual(f.verify(A, id).verification, history[0]);
      assert.deepEqual(contents(f.pDir), committed);
      if (run.status === 0) break;
    }
  });
}

test('S10 普通目录的 index.json 不影响独立图谱', t => {
  const f = fixture(t, { freeze: false });
  const other = join(f.env.HOME, 'index.json');
  const path = join(f.env.HOME, 'draft', 'graph.json');
  put(other, { items: [] });
  f.ok('init', path, '--title', 'T', '--goal', 'G');
  assert.equal(kb.readProjectEpochs(path), null);
  assert.equal(json(path).title, 'T');
  assert.deepEqual(json(other), { items: [] });
});

test('S10 恢复替换草稿时，软链编辑和过时写回都不能覆盖验真', t => {
  const f = fixture(t);
  const alias = join(f.env.HOME, 'working');
  symlinkSync(join(f.pDir, 'draft'), alias, 'dir');
  const path = join(alias, 'graph.json');
  const stale = loadGraph(path).graph;
  interruptAfterIndex(f);
  const rename = fs.renameSync;
  let edit;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === f.draft) edit = f.run('evidence', 'add', path, 'n1', '--source', 'field', '--summary', 'LATER');
    rename(from, to);
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  f.verify(A);
  assert.equal(edit.status, 1, edit.stdout);
  assert.match(edit.stderr, /重试/);
  assert.throws(() => saveGraph(path, stale, '过时修改'), /冲突/);
  f.ok('evidence', 'add', path, 'n1', '--source', 'field', '--summary', 'LATER');
  f.verify(A);
  assert.match(f.ok('inspect', f.draft, 'n1'), /LATER/);
  checkCommit(f, first, [A]);
});

for (const view of ['status', '画布', 'state', 'export']) test('S10 跨越中断和恢复不混读新索引与旧草稿 ' + view, async t => {
  const f = fixture(t);
  const exists = fs.existsSync, read = fs.readFileSync;
  let phase = 0;
  t.mock.method(fs, 'existsSync', path => {
    const found = exists(path);
    if (phase === 0 && path.endsWith('/.verification.json')) {
      phase++;
      interruptAfterIndex(f);
    }
    return found;
  });
  t.mock.method(fs, 'readFileSync', (path, ...options) => {
    const bytes = read(path, ...options);
    if (phase === 1 && path.endsWith('/draft/graph.json')) {
      phase++;
      f.ok('kb', 'verify', f.project, ...args(A));
    }
    return bytes;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  if (view === 'state' || view === 'export') {
    const live = await startServer({ graphPath: f.draft, writeLiveFile: false });
    t.after(() => live.server.close());
    const res = await fetch(live.url + '/api/' + view, {
      method: view === 'state' ? 'GET' : 'POST', headers: { 'X-TOC-Token': live.token }
    });
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /重试/);
  } else {
    const query = () => view === 'status' ? kb.formatKbStatus(f.project) : kb.readProjectEpochs(f.draft);
    assert.throws(query, /重试/);
  }
  assert.equal(phase, 2);
  assert.match(kb.formatKbStatus(f.project), /unresolved[\s\S]*v20/);
  assert.deepEqual(kb.readProjectEpochs(f.draft, first).view.record.verification, f.list()[0]);
});

test('S10 双进程重叠提交甲，竞争者重试得原回执，旧编辑不能盖掉新草稿', async t => {
  const f = fixture(t);
  const stale = loadGraph(f.draft).graph;
  const writer = spawn(process.execPath, instrument(A, -1, f.project), { env: f.env });
  const exit = once(writer, 'exit');
  try {
    await Promise.race([once(writer.stdout, 'data'), exit.then(() => assert.fail('未触发写入边界'))]);
    const competitor = f.run('kb', 'verify', f.project, ...args(A));
    assert.equal(competitor.status, 1);
    assert.match(competitor.stderr, /重试/);
    f.reject(/重试/, 'evidence', 'add', f.draft, 'n1', '--source', '现场', '--summary', '竞争补录');
  } finally {
    writer.stdin.end('1');
  }
  assert.equal((await exit)[0], 0);
  const [a] = checkCommit(f, first, [A]);
  assert.deepEqual(f.verify(A).verification, a);
  assert.throws(() => saveGraph(f.draft, stale, '过时修改'), /冲突/);
  assert.equal(json(f.draft).version, 20);
  assert.equal(json(f.draft).annotations.length, 1);
});

for (const cut of [2, 6, 10]) test('S10 中断后补入证据，恢复拒写第三种内容，边界 ' + cut, t => {
  const f = fixture(t);
  const run = spawnSync(process.execPath, instrument(A, cut, f.project), { env: f.env, encoding: 'utf8' });
  assert.equal(run.status, 86, run.stderr);
  f.ok('evidence', 'add', f.draft, 'n1', '--source', '现场', '--summary', '中断后补录');
  f.reject(/草稿.*冲突/, 'kb', 'verify', f.project, ...args(A));
  assert.match(f.ok('inspect', f.draft, 'n1'), /中断后补录/);
  assert.deepEqual(json(f.record(first)).verifications.map(v => v.evidence), cut === 2 ? [] : [A.evidence]);
});
