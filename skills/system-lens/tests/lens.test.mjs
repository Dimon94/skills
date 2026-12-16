// 行为：判定表分流与拒绝、回路极性、SSM 结构、Checklist Model 必填、模型校验 fail-close、知识库冻结版本链与引用校验。
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkModel, route } from '../scripts/lib.mjs';

const cli = new URL('../scripts/cli.mjs', import.meta.url).pathname;
const fixture = new URL('./fixtures/support-outsource.model.json', import.meta.url).pathname;
const ssmFixture = new URL('./fixtures/store-scheduling.model.json', import.meta.url).pathname;
const load = () => JSON.parse(readFileSync(fixture, 'utf8'));
const loadSsm = () => JSON.parse(readFileSync(ssmFixture, 'utf8'));
const errorsOf = model => checkModel(model).errors.join('\n');
const sel = (participants, domain, structure) => ({ participants, domain, structure });

test('不适用的局面直接拒绝，且拒绝优先于结构判断', () => {
  assert.equal(route(sel('coercive', 'complicated', 'single-constraint')).row, 'R1');
  assert.equal(route(sel('coercive', 'chaotic', 'feedback')).row, 'R1');
  assert.equal(route(sel('unknown', 'complicated', 'feedback')).row, 'R2');
  assert.equal(route(sel('pluralist', 'chaotic', 'feedback')).row, 'R3');
  assert.equal(route(sel('unitary', 'chaotic', 'feedback')).row, 'R3');
  assert.equal(route(sel('unitary', 'confused', 'feedback')).row, 'R4');
  assert.equal(route(sel('unitary', 'clear', 'single-constraint')).row, 'R5');
  assert.equal(route(sel('unitary', 'complicated', 'unknown')).verdict, 'reject');
});

test('适用的局面按结构分到 TOC、CLD 或两者，复杂局面只允许探针', () => {
  assert.deepEqual(route(sel('unitary', 'complicated', 'single-constraint')).lenses, ['toc']);
  assert.deepEqual(route(sel('unitary', 'complicated', 'feedback')).lenses, ['cld']);
  const both = route(sel('unitary', 'complex', 'both'));
  assert.deepEqual(both.lenses, ['cld', 'toc']);
  assert.equal(both.probeOnly, true);
  assert.deepEqual(route(sel('pluralist', 'complicated', 'unknown')).lenses, ['ssm']);
  assert.deepEqual(route(sel('pluralist', 'complex', 'feedback')).lenses, ['ssm']);
  assert.throws(() => route(sel('unitary', 'messy', 'feedback')), /domain 取值非法/);
});

test('参考模型通过校验：负边偶数为 R、奇数为 B', () => {
  const { errors, loops } = checkModel(load());
  assert.deepEqual(errors, []);
  assert.deepEqual(loops.map(l => l.type).sort(), ['B', 'R']);
});

test('漏声明回路或声明错极性时校验失败', () => {
  const missing = load();
  missing.loops.pop();
  assert.match(checkModel(missing).errors.join('\n'), /未声明的回路（R）/);

  const weak = load();
  weak.interventions[0].leverage = 12;
  assert.match(checkModel(weak).errors.join('\n'), /leverageWhy/);

  const wrong = load();
  wrong.loops[0].type = 'R';
  assert.match(checkModel(wrong).errors.join('\n'), /B1 声明为 R，按连线极性计算为 B/);
});

test('没有闭合回路的模型不归 CLD', () => {
  const chain = load();
  chain.links = chain.links.filter(l => l.to !== 'backlog');
  chain.loops = [];
  assert.match(checkModel(chain).errors.join('\n'), /没有闭合回路/);
});

test('冻结写入知识库，新版本取代旧版本，崩溃残留目录不占用编号', () => {
  const kb = mkdtempSync(join(tmpdir(), 'system-lens-kb-'));
  const env = { ...process.env, TOC_KB_ROOT: kb };
  const run = (...args) => execFileSync('node', [cli, ...args], { env, encoding: 'utf8' });

  run('freeze', 'support', fixture, '--criteria', '四周内重复咨询下降');
  const dir = join(kb, 'projects', 'support', 'lenses', 'cld');
  mkdirSync(join(dir, 'epoch-002')); // 模拟写到一半崩溃
  run('freeze', 'support', fixture, '--criteria', '复核');

  const record = JSON.parse(readFileSync(join(dir, 'epoch-003', 'record.json'), 'utf8'));
  assert.equal(record.supersedes, 'epoch-001');
  assert.deepEqual(record.route.lenses, ['cld']);
  assert.match(readFileSync(join(dir, 'epoch-003', 'summary.md'), 'utf8'), /取代 `epoch-001`/);
  assert.deepEqual(run('list', 'support').trim().split('\n').map(l => l.split('\t')[0]), ['cld/epoch-001', 'cld/epoch-003']);

  const bad = join(kb, 'bad.json');
  writeFileSync(bad, JSON.stringify({ ...load(), loops: [] }));
  const failed = spawnSync('node', [cli, 'freeze', 'support', bad, '--criteria', 'x'], { env, encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /未声明的回路/);
});

test('Checklist Model 五项缺一、重复或改变结论却不写怎么改时校验失败', () => {
  const missing = load();
  missing.checklist = missing.checklist.filter(c => c.model !== 'base-rate');
  assert.match(errorsOf(missing), /base-rate 未执行/);

  const dup = load();
  dup.checklist.push(dup.checklist[0]);
  assert.match(errorsOf(dup), /inversion 重复/);

  const silent = load();
  delete silent.checklist.find(c => c.changesConclusion).revision;
  assert.match(errorsOf(silent), /incentives 改变了结论/);

  const noConclusion = loadSsm();
  delete noConclusion.conclusion;
  assert.match(errorsOf(noConclusion), /缺少 conclusion/);
});

test('SSM 参考模型通过校验，候选 Accommodation 不能冒充已确认', () => {
  assert.deepEqual(checkModel(loadSsm()).errors, []);

  const confirmed = loadSsm();
  confirmed.accommodations[0].status = 'confirmed';
  assert.match(errorsOf(confirmed), /pending-confirmation/);

  const single = loadSsm();
  single.worldviews = single.worldviews.slice(0, 1);
  assert.match(errorsOf(single), /worldviews 至少需要 2 项/);

  const orphan = loadSsm();
  orphan.rootDefinitions = orphan.rootDefinitions.filter(r => r.worldview !== 'W3');
  assert.match(errorsOf(orphan), /世界观 W3 没有根定义/);

  const partial = loadSsm();
  delete partial.rootDefinitions[0].catwoe.owners;
  assert.match(errorsOf(partial), /owners/);

  const unitary = loadSsm();
  unitary.selection.participants = 'unitary';
  unitary.selection.structure = 'feedback';
  assert.match(errorsOf(unitary), /不归 SSM/);
});

test('引用的 TOC 纪元与回流来源必须已冻结', () => {
  const kb = mkdtempSync(join(tmpdir(), 'system-lens-kb-'));
  const env = { ...process.env, TOC_KB_ROOT: kb };
  const freeze = path => spawnSync('node', [cli, 'freeze', 'shop', path, '--criteria', 'x'], { env, encoding: 'utf8' });

  const toc = { ...load(), lens: 'toc', tocEpoch: 'epoch-001',
    selection: { ...load().selection, structure: 'single-constraint' } };
  for (const k of ['nodes', 'links', 'loops', 'interventions']) delete toc[k];
  const tocPath = join(kb, 'toc.json');
  writeFileSync(tocPath, JSON.stringify(toc));
  assert.deepEqual(checkModel(toc).errors, []);
  assert.match(freeze(tocPath).stderr, /toc-causal 纪元不存在/);

  assert.equal(freeze(ssmFixture).status, 0);
  const rerouted = { ...load(), reroutedFrom: { epoch: 'epoch-002', confirmation: '三方 12-20 会上确认 A1' } };
  const reroutedPath = join(kb, 'rerouted.json');
  writeFileSync(reroutedPath, JSON.stringify(rerouted));
  assert.match(freeze(reroutedPath).stderr, /SSM 版本不存在：epoch-002/);
  rerouted.reroutedFrom.epoch = 'epoch-001';
  writeFileSync(reroutedPath, JSON.stringify(rerouted));
  assert.equal(freeze(reroutedPath).status, 0);

  const listed = execFileSync('node', [cli, 'list', 'shop'], { env, encoding: 'utf8' });
  assert.deepEqual(listed.trim().split('\n').map(l => l.split('\t')[0]), ['cld/epoch-001', 'ssm/epoch-001']);
});
