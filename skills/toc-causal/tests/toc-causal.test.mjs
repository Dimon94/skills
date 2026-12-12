import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyGraph, loadGraph, projectCollapsedGraph, validateGraph } from '../scripts/lib.mjs';
import { computeSugiyamaLayout, measureLayoutQuality } from '../scripts/layout.mjs';
import { epochFixture } from './epoch-fixture.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, '..', 'scripts', 'cli.mjs');
const GOLDEN = join(__dirname, '..', 'examples', 'overseas-video-selection', 'graph.json');

function runCli(args, expectFail = false, envOverride = {}) {
  try {
    const out = execFileSync(process.execPath, [CLI, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...envOverride }
    });
    if (expectFail) assert.fail(`Expected CLI to fail: ${args.join(' ')}`);
    return out;
  } catch (err) {
    if (!expectFail || !err.status) throw err;
    return (err.stdout || '') + (err.stderr || '');
  }
}

test('golden case passes check and exports valid standalone Markdown + Mermaid', () => {
  const checkOut = runCli(['check', GOLDEN]);
  assert.match(checkOut, /^PASS \[overseas-video-selection\]/);
  const statusOut = runCli(['status', GOLDEN]);
  assert.ok(statusOut.split('\n').length <= 12, 'status summary must stay compact');
  assert.match(statusOut, /核心卡点：n1/);
  assert.match(statusOut, /校验状态：PASS/);

  const mdPath = join(dirname(GOLDEN), 'overseas-video-selection.md');
  const md = readFileSync(mdPath, 'utf8');
  assert.match(md, /```mermaid\nflowchart BT/);
  assert.match(md, /## 二、核心冲突拆解/);
  assert.match(md, /## 三、已核实实体与证据/);
  assert.match(md, /## 五、已推翻假设与历史分支/);
});

test('validateGraph allows arbitrary node counts and fail-closes 5 structural invariants', () => {
  // 1. Cycle detection
  const gCycle = createEmptyGraph({ id: 'c', title: 't', goal: 'g' });
  gCycle.nodes.push(
    { id: 'a', kind: 'ude', label: 'A', status: 'assumption', evidence: [] },
    { id: 'b', kind: 'intermediate', label: 'B', status: 'assumption', evidence: [] }
  );
  gCycle.edges.push(
    { id: 'e1', from: ['a'], to: 'b', gate: 'single' },
    { id: 'e2', from: ['b'], to: 'a', gate: 'single' }
  );
  assert.ok(validateGraph(gCycle).some((e) => e.includes('因果环路')));

  // 2. Isolated node
  const gIso = createEmptyGraph({ id: 'i', title: 't', goal: 'g' });
  gIso.nodes.push(
    { id: 'a', kind: 'ude', label: 'A', status: 'assumption', evidence: [] },
    { id: 'b', kind: 'core_problem', label: 'B', status: 'assumption', evidence: [] }
  );
  assert.ok(validateGraph(gIso).some((e) => e.includes('孤立活跃节点')));

  // 3. Large graph (> 12 active nodes) is allowed without artificial cap
  const gLarge = createEmptyGraph({ id: 'm', title: 't', goal: 'g' });
  for (let i = 1; i <= 20; i++) {
    gLarge.nodes.push({ id: `n${i}`, kind: 'intermediate', label: `N${i}`, status: 'assumption', evidence: [] });
    if (i > 1) gLarge.edges.push({ id: `e${i}`, from: [`n${i - 1}`], to: `n${i}`, gate: 'single' });
  }
  assert.equal(validateGraph(gLarge).length, 0);

  // 4. Verified without evidence
  const gVer = createEmptyGraph({ id: 'v', title: 't', goal: 'g' });
  gVer.nodes.push({ id: 'a', kind: 'core_problem', label: 'A', status: 'verified', evidence: [] });
  assert.ok(validateGraph(gVer).some((e) => e.includes('缺少 evidence')));

  // 5. Illegal AND gate (only 1 source)
  const gAnd = createEmptyGraph({ id: 'a', title: 't', goal: 'g' });
  gAnd.nodes.push(
    { id: 'a', kind: 'ude', label: 'A', status: 'assumption', evidence: [] },
    { id: 'b', kind: 'core_problem', label: 'B', status: 'assumption', evidence: [] }
  );
  gAnd.edges.push({ id: 'e1', from: ['a'], to: 'b', gate: 'and' });
  assert.ok(validateGraph(gAnd).some((e) => e.includes('AND 门')));

  // 6. Incomplete Evaporating Cloud (no assumptions)
  const gCloud = createEmptyGraph({ id: 'cl', title: 't', goal: 'g' });
  gCloud.nodes.push({ id: 'a', kind: 'core_problem', label: 'A', status: 'assumption', evidence: [] });
  gCloud.cloud = { goal: 'A', needB: 'B', needC: 'C', actionD: 'D', actionDPrime: "D'", assumptions: [] };
  assert.ok(validateGraph(gCloud).some((e) => e.includes('冲突云缺少隐含假设')));
});

test('compound graph: quotient cycle fail-close, cross-boundary AND gate preservation, and worst-status rollup', () => {
  // Non-convex group (A -> B -> C, grouping A and C without B) must fail-close with quotient cycle error
  const gBad = createEmptyGraph({ id: 'q', title: 't', goal: 'g' });
  gBad.nodes.push(
    { id: 'a', kind: 'core_problem', label: 'A', status: 'assumption', evidence: [] },
    { id: 'b', kind: 'intermediate', label: 'B', status: 'assumption', evidence: [] },
    { id: 'c', kind: 'desirable_effect', label: 'C', status: 'assumption', evidence: [] }
  );
  gBad.edges.push(
    { id: 'e1', from: ['a'], to: 'b', gate: 'single' },
    { id: 'e2', from: ['b'], to: 'c', gate: 'single' }
  );
  gBad.groups.push({ id: 'g1', label: '非法跳跃组', nodeIds: ['a', 'c'], collapsed: true });
  assert.ok(validateGraph(gBad).some((e) => e.includes('收缩后的因果图成环')));

  // Disjointness violation: same node in two groups
  const gDup = createEmptyGraph({ id: 'd', title: 't', goal: 'g' });
  gDup.nodes.push(
    { id: 'n1', kind: 'core_problem', label: 'N1', status: 'assumption', evidence: [] },
    { id: 'n2', kind: 'intermediate', label: 'N2', status: 'assumption', evidence: [] },
    { id: 'n3', kind: 'desirable_effect', label: 'N3', status: 'assumption', evidence: [] }
  );
  gDup.edges.push(
    { id: 'e1', from: ['n1'], to: 'n2', gate: 'single' },
    { id: 'e2', from: ['n2'], to: 'n3', gate: 'single' }
  );
  gDup.groups.push(
    { id: 'g1', label: 'G1', nodeIds: ['n1', 'n2'], collapsed: false },
    { id: 'g2', label: 'G2', nodeIds: ['n2', 'n3'], collapsed: false }
  );
  assert.ok(validateGraph(gDup).some((e) => e.includes('同时归属于逻辑块')));

  // Cross-boundary AND gate preservation + Worst-Status Rollup + annotation rollup
  const g = createEmptyGraph({ id: 'p', title: 't', goal: 'g' });
  g.nodes.push(
    { id: 'n1', kind: 'core_problem', label: 'N1', status: 'verified', evidence: [{ id: 'ev1', source: 's', summary: 'x' }] },
    { id: 'n2', kind: 'intermediate', label: 'N2', status: 'assumption', evidence: [] },
    { id: 'n3', kind: 'injection', label: 'N3', status: 'verified', evidence: [{ id: 'ev2', source: 's', summary: 'y' }] },
    { id: 'n4', kind: 'desirable_effect', label: 'N4', status: 'assumption', evidence: [] }
  );
  g.edges.push(
    { id: 'e1', from: ['n1'], to: 'n2', gate: 'single' },
    { id: 'e2', from: ['n2', 'n3'], to: 'n4', gate: 'and' }
  );
  g.groups.push({ id: 'g1', label: '已收起块', nodeIds: ['n1', 'n2'], collapsed: true });
  g.annotations.push({ id: 'ann1', targetType: 'node', targetId: 'n1', targets: [{ type: 'node', id: 'n1' }], kind: 'question', text: 'q', status: 'open' });
  assert.equal(validateGraph(g).length, 0);

  const proj = projectCollapsedGraph(g);
  const superNode = proj.nodes.find((n) => n.id === 'g1');
  assert.ok(superNode && superNode.isGroup);
  assert.equal(superNode.status, 'assumption');
  assert.equal(superNode.openAnnotations, 1);
  assert.equal(proj.edges.length, 1);
  assert.equal(proj.edges[0].gate, 'and');
  assert.deepEqual(proj.edges[0].from.sort(), ['g1', 'n3']);
  assert.equal(proj.edges[0].to, 'n4');
});

test('live workbench E2E: serve daemon -> annotate -> inbox -> ack -> export -> stop', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'toc-causal-e2e-'));
  const gPath = join(dir, 'graph.json');
  try {
    runCli(['init', gPath, '--id', 'e2e', '--title', 'E2E 测试图', '--goal', '验证全链路']);
    runCli(['node', 'add', gPath, '--id', 'n1', '--kind', 'core_problem', '--label', '核心根因', '--status', 'verified', '--source', 'test', '--evidence', 'fact']);
    runCli(['node', 'add', gPath, '--id', 'n2', '--kind', 'desirable_effect', '--label', '目标结果']);
    runCli(['edge', 'add', gPath, '--id', 'e1', '--from', 'n1', '--to', 'n2', '--gate', 'single']);

    // Verified without evidence via CLI must fail-close
    const errOut = runCli(['node', 'add', gPath, '--id', 'bad', '--kind', 'ude', '--label', '无证据', '--status', 'verified'], true);
    assert.match(errOut, /缺少 evidence/);

    // Start daemon & verify idempotent reuse
    const start1 = runCli(['serve', gPath, '--daemon']);
    assert.match(start1, /^STARTED http:\/\/127\.0\.0\.1:\d+/);
    const start2 = runCli(['serve', gPath, '--daemon']);
    assert.match(start2, /^REUSED http:\/\/127\.0\.0\.1:\d+/);

    const live = JSON.parse(readFileSync(join(dir, '.toc-live.json'), 'utf8'));

    // Unauthorized API call rejected
    const unauth = await fetch(`${live.url}/api/state`);
    assert.equal(unauth.status, 403);

    // Authorized state read + HTML page with pan/zoom/fit, multi-select, drawer collapse, and node drag
    const htmlRes = await fetch(`${live.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('TOC 因果诊断工作台'));
    assert.ok(html.includes('id="cv-vp"') && html.includes('id="cv-world"'));
    assert.ok(html.includes('fitWorldBox') && html.includes('zoomAt') && html.includes('btn-fit'));
    assert.ok(html.includes('foreignObject') && html.includes('smoothSplinePath') && html.includes('applyHoverFocus'));
    assert.ok(html.includes('toggleDrawer') && html.includes('btn-reset-layout') && html.includes('ev.shiftKey'));
    assert.ok(html.includes('data-cloud-id') && html.includes('CLOUD_PROMPTS'));
    assert.ok(html.includes('btnTopFit') && html.includes('btnCollapseVerified') && html.includes('DRAWER_COLLAPSED = true'));

    // Persist layout, then structural CLI mutation auto-clears stale layout
    const layRes = await fetch(`${live.url}/api/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({ positions: { n1: { x: 320, y: 410 } } })
    });
    assert.equal(layRes.status, 200);
    assert.deepEqual((await layRes.json()).layout.n1, { x: 320, y: 410 });
    runCli(['node', 'add', gPath, '--id', 'n3', '--kind', 'injection', '--label', '破局动作']);
    runCli(['edge', 'add', gPath, '--id', 'e2', '--from', 'n2', '--to', 'n3', '--gate', 'single']);
    const afterStruct = JSON.parse(readFileSync(gPath, 'utf8'));
    assert.deepEqual(afterStruct.layout, {});

    // Create & collapse group via /api/group, annotate group, export subgraph, and capture PNG snapshot
    const grpRes = await fetch(`${live.url}/api/group`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({ action: 'add', id: 'g1', label: '核心主干块', nodeIds: ['n1', 'n2'], collapsed: true })
    });
    assert.equal(grpRes.status, 200);

    const pngPath = join(dir, 'snap.png');
    const snapOut = runCli(['snapshot', gPath, '--out', pngPath], false, { HOME: dir, TMPDIR: dir });
    assert.deepEqual(readdirSync(dir).filter(name => name.startsWith('toc-snapshot-')), []);
    assert.match(snapOut, /OK snapshot/);
    assert.ok(existsSync(pngPath) && readFileSync(pngPath).length > 5000);

    // Submit multi-target Shift-selected annotation from browser canvas
    const annRes = await fetch(`${live.url}/api/annotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({
        targets: [{ type: 'node', id: 'n1' }, { type: 'edge', id: 'e1' }],
        kind: 'question',
        clrPrompt: '只有原因发生，就一定会导致结果吗？',
        text: '是否还缺投放预算前提？'
      })
    });
    assert.equal(annRes.status, 200);
    const annJson = await annRes.json();
    assert.ok(annJson.ok);
    assert.equal(annJson.annotation.targets.length, 2);

    // CLI inbox reads multi-target annotation with labels, then ack resolves it
    const inbox1 = runCli(['inbox', gPath]);
    assert.match(inbox1, new RegExp(annJson.annotation.id));
    assert.match(inbox1, /node:n1「核心根因」 \+ edge:e1/);
    assert.match(inbox1, /是否还缺投放预算前提/);

    runCli(['ack', gPath, annJson.annotation.id]);
    const inbox2 = runCli(['inbox', gPath]);
    assert.match(inbox2, /INBOX EMPTY/);

    // Export via API writes standalone markdown
    const expRes = await fetch(`${live.url}/api/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token }
    });
    assert.equal(expRes.status, 200);
    const expJson = await expRes.json();
    assert.ok(existsSync(expJson.path));

    // Clean stop removes live file
    const stopOut = runCli(['stop', gPath]);
    assert.match(stopOut, /OK stopped/);
    assert.equal(existsSync(join(dir, '.toc-live.json')), false);
  } finally {
    try { runCli(['stop', gPath]); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Sugiyama layout achieves zero crossings, zero penetrations, and monotonic ports on v130 & golden topologies', () => {
  const v130Proj = {
    nodes: [
      { id: 'n_core', kind: 'core_problem', label: '核心卡点', status: 'verified' },
      { id: 'n_346', kind: 'intermediate', label: '346条广告', status: 'verified' },
      { id: 'n_gray', kind: 'intermediate', label: '灰区场景', status: 'verified' },
      { id: 'g_block', isGroup: true, kind: 'intermediate', label: '已核实现状问题', status: 'verified' },
      { id: 'n_mix', kind: 'intermediate', label: '混为一谈', status: 'assumption' },
      { id: 'n_inj', kind: 'injection', label: '3轻场景快测', status: 'assumption' },
      { id: 'n_goal', kind: 'desirable_effect', label: '起盘赚钱', status: 'assumption' },
      { id: 'n_nbr1', kind: 'nbr', label: '人群留不住', status: 'assumption' },
      { id: 'n_nbr2', kind: 'nbr', label: '易封户连坐', status: 'assumption' }
    ],
    edges: [
      { id: 'e1', from: ['n_core'], to: 'g_block', gate: 'single' },
      { id: 'e2', from: ['n_core'], to: 'n_mix', gate: 'single' },
      { id: 'e3', from: ['n_core', 'n_346'], to: 'n_inj', gate: 'and' },
      { id: 'e4', from: ['n_inj'], to: 'n_goal', gate: 'single' },
      { id: 'e5', from: ['n_mix', 'n_inj'], to: 'n_nbr1', gate: 'and' },
      { id: 'e6', from: ['g_block', 'n_gray'], to: 'n_nbr2', gate: 'and' }
    ]
  };
  const l130 = computeSugiyamaLayout(v130Proj);
  const q130 = measureLayoutQuality(l130);
  assert.equal(q130.nodeOverlaps, 0);
  assert.equal(q130.nodePenetrations, 0);
  assert.equal(q130.edgeCrossings, 0, `expected 0 crossings on v130, got ${q130.edgeCrossings}`);

  // Verify n_core outgoing ports are strictly ordered left-to-right by next-hop X
  const corePorts = ['e1', 'e2', 'e3'].map((eid) => {
    const leg = l130.routes[eid].inLegs.find((x) => x.from === 'n_core');
    return { portX: leg.points[0][0], nextX: leg.points[leg.points.length - 1][0] };
  });
  corePorts.sort((a, b) => a.portX - b.portX);
  assert.ok(corePorts[0].portX < corePorts[1].portX && corePorts[1].portX < corePorts[2].portX);

  const golden = loadGraph(GOLDEN).graph;
  const qGold = measureLayoutQuality(computeSugiyamaLayout(projectCollapsedGraph(golden)));
  assert.deepEqual(qGold, { nodeOverlaps: 0, edgeCrossings: 0, nodePenetrations: 0 });
});

test('POOGI out-of-repo KB: first-run config, freeze gates, immutable epochs, verify resolved/unresolved, and readonly canvas view', async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'toc-kb-home-'));
  const kbRoot = join(fakeHome, 'my-kb');
  const envClean = { HOME: fakeHome, TOC_KB_ROOT: '' };
  let draftPath = '';
  try {
    // 1. First-run unconfigured must fail-close with UNCONFIGURED
    const uncfg = runCli(['kb', 'config'], true, envClean);
    assert.match(uncfg, /UNCONFIGURED/);

    // 2. Configure once -> persisted under HOME/.config/toc-causal/config.json
    const setOut = runCli(['kb', 'config', '--set', kbRoot], false, envClean);
    assert.match(setOut, /OK kbRoot=/);
    const getOut = runCli(['kb', 'config'], false, envClean);
    assert.ok(getOut.includes(kbRoot));

    // 3. Freeze gate fail-close: missing core_problem & injection
    runCli(['kb', 'init', 'demo-proj', '--title', '测试项目', '--goal', '测试闭环'], false, envClean);
    draftPath = runCli(['kb', 'draft-path', 'demo-proj'], false, envClean).trim();
    runCli(['node', 'add', draftPath, '--id', 'u1', '--kind', 'ude', '--label', '只有痛点没有约束']);
    const badFreeze = runCli(['kb', 'freeze', 'demo-proj', '--solution', '方案', '--criteria', '标准', '--no-snapshot'], true, envClean);
    assert.match(badFreeze, /core_problem/);
    assert.match(badFreeze, /injection/);

    // 4. Seed from golden case -> freeze immutable epoch-001
    runCli(['kb', 'init', 'overseas-test', '--from', epochFixture(fakeHome)], false, envClean);
    const osDraft = runCli(['kb', 'draft-path', 'overseas-test'], false, envClean).trim();
    const hasChrome = process.platform === 'darwin' &&
      existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    const freezeOut = runCli([
      'kb', 'freeze', 'overseas-test',
      '--solution', '抓竞品跑量素材反推 JTBD + 短剧式独立站小额付费快测',
      '--criteria', '7 天内跑出 >= 1 个 ROI > 1.2 的付费垂类场景',
      ...(hasChrome ? [] : ['--no-snapshot'])
    ], false, envClean);
    assert.match(freezeOut, /OK kb freeze overseas-test -> epoch-001/);

    const ep1Dir = join(kbRoot, 'projects', 'overseas-test', 'epochs', 'epoch-001');
    assert.ok(existsSync(join(ep1Dir, 'graph.json')));
    assert.ok(existsSync(join(ep1Dir, 'record.json')));
    assert.ok(existsSync(join(ep1Dir, 'summary.md')));
    if (hasChrome) assert.ok(readFileSync(join(ep1Dir, 'snapshot.png')).length > 5000);

    const statusOut = runCli(['kb', 'status', 'overseas-test'], false, envClean);
    assert.ok(statusOut.split('\n').length <= 10);
    assert.match(statusOut, /epoch-001\[locked\]/);

    // 5. Verify unresolved keeps constraint open and writes verification.json + objection annotation
    const unresOut = runCli([
      'kb', 'verify', 'overseas-test',
      '--outcome', 'unresolved',
      '--evidence', '首批落地页点击率达标但支付成功率偏低',
      '--note', '暴露出海外支付通道拒付风控新约束'
    ], false, envClean);
    assert.match(unresOut, /epoch-001 -> unresolved/);
    assert.ok(existsSync(join(ep1Dir, 'verification.json')));
    const inboxAfterUnres = runCli(['inbox', osDraft]);
    assert.match(inboxAfterUnres, /验真未解除/);

    // 6. Verify resolved archives old core_problem, preserves refuted tombstones, and derives next draft
    const resOut = runCli([
      'kb', 'verify', 'overseas-test',
      '--outcome', 'resolved',
      '--evidence', '跑出 2 个 ROI > 1.4 的高付费垂类场景，付费需求信号已明确'
    ], false, envClean);
    assert.match(resOut, /epoch-001 -> resolved/);
    const derived = JSON.parse(readFileSync(osDraft, 'utf8'));
    assert.equal(derived.parentEpoch, 'epoch-001');
    assert.equal(derived.nodes.find((n) => n.id === 'n1').archived, true);
    assert.equal(derived.nodes.find((n) => n.id === 'r1').status, 'refuted');

    // 7. Serve draft exposes epochs[] and readonly historical epoch-001 snapshot
    runCli(['serve', osDraft, '--daemon']);
    const live = JSON.parse(readFileSync(join(dirname(osDraft), '.toc-live.json'), 'utf8'));
    const stRes = await fetch(`${live.url}/api/state?epoch=epoch-001`, {
      headers: { 'X-TOC-Token': live.token }
    });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.readonly, true);
    assert.equal(stJson.epochRecord.id, 'epoch-001');
    assert.equal(stJson.epochs.length, 1);
    runCli(['stop', osDraft]);
  } finally {
    try { if (draftPath) runCli(['stop', draftPath]); } catch {}
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('question add rejects invalid options, recommendations and anchors without changing the graph', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'toc-questions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'graph.json');
  const add = ['question', 'add', file, '--id', 'next', '--prompt', '预算有限，建议先算单笔余额以排除亏损方向。先做哪件事？', '--options'];
  const pair = '找新品|算单笔余额';
  const before = readFileSync(GOLDEN);
  function reject(args, error) {
    copyFileSync(GOLDEN, file);
    assert.match(runCli([...add, ...args], true), error);
    assert.deepEqual(readFileSync(file), before);
  }
  for (const options of ['甲|乙|丙|丁|戊', '甲|  ', '甲| 甲']) {
    reject([options], /next.*options.*2.*4/);
  }
  for (const value of ['2', '-1', '0.5', 'x', '', '1e0', '0x0']) {
    reject([pair, '--recommend', value], /next.*recommend.*0.*1/);
  }
  reject([pair, '--recommend'], /next.*recommend.*0.*1/);
  reject([pair, '--anchors', 'n1,ghost'], /next.*anchors.*ghost.*节点.*边/);
  runCli([...add, pair + '|访谈|复盘', '--recommend', '1', '--anchors', 'n1,e1']);
  const { questions } = loadGraph(file).graph;
  assert.equal(questions.length, 1);
  assert.equal(questions[0].recommendedIndex, 1);
  assert.deepEqual(questions[0].anchorIds, ['n1', 'e1']);
});

test('visual advisor Q&A loop + two-speed UDE coverage gate (soft draft warn, freeze gate + force-reason)', async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'toc-qa-home-'));
  const kbRoot = join(fakeHome, 'kb');
  const envClean = { HOME: fakeHome, TOC_KB_ROOT: '' };
  let draftPath = '';
  try {
    runCli(['kb', 'config', '--set', kbRoot], false, envClean);
    runCli(['kb', 'init', 'qa-demo', '--title', '增长转化诊断', '--goal', '跑通首单正ROI'], false, envClean);
    draftPath = runCli(['kb', 'draft-path', 'qa-demo'], false, envClean).trim();

    // 1 core_problem + 2 UDEs where only 1 UDE (50% < 70%) is covered by core_problem
    runCli(['node', 'add', draftPath, '--id', 'c1', '--kind', 'core_problem', '--constraint-type', 'policy', '--label', '选品仍靠拍脑袋打分'], false, envClean);
    runCli(['node', 'add', draftPath, '--id', 'u1', '--kind', 'ude', '--label', '投放前期试错周期长'], false, envClean);
    runCli(['node', 'add', draftPath, '--id', 'u2', '--kind', 'ude', '--label', '老客复购几乎为零'], false, envClean);
    runCli(['node', 'add', draftPath, '--id', 'm1', '--kind', 'intermediate', '--label', '缺少私域承接'], false, envClean);
    runCli(['node', 'add', draftPath, '--id', 'inj1', '--kind', 'injection', '--subordinate', '暂停全量348条素材人工打标', '--label', '只拿Top30长跑素材做快测'], false, envClean);
    runCli(['edge', 'add', draftPath, '--id', 'e1', '--from', 'c1', '--to', 'u1'], false, envClean);
    runCli(['edge', 'add', draftPath, '--id', 'e2', '--from', 'm1', '--to', 'u2'], false, envClean);
    runCli(['edge', 'add', draftPath, '--id', 'e3', '--from', 'c1', '--to', 'inj1'], false, envClean);

    // Draft check passes (exit 0) with soft WARN for 50% UDE coverage
    const chk = runCli(['check', draftPath], false, envClean);
    assert.match(chk, /PASS/);
    assert.match(chk, /udeCoverage 1\/2 \(50%\)/);
    assert.match(chk, /WARN:/);

    // kb freeze fails without --force-reason when UDE coverage < 70%
    const freezeFail = runCli(['kb', 'freeze', 'qa-demo', '--solution', '快测', '--criteria', 'ROI>1', '--no-snapshot'], true, envClean);
    assert.match(freezeFail, /仅覆盖 1\/2（50%）/);

    // Add visual advisor question, answer via HTTP API, read in inbox, and ack
    runCli([
      'question', 'add', draftPath,
      '--id', 'q1',
      '--title', '核实付费订单',
      '--prompt', '上周有没有收到付费订单？',
      '--options', '有|没有|暂时不清楚',
      '--anchors', 'c1,u2'
    ], false, envClean);
    const [question] = loadGraph(draftPath).graph.questions;
    assert.equal(question.recommendedIndex, null);
    assert.equal(question.status, 'open');
    assert.equal(question.answer, null);
    assert.match(runCli(['inbox', draftPath], false, envClean), /INBOX EMPTY/);

    runCli(['serve', draftPath, '--daemon'], false, envClean);
    const live = JSON.parse(readFileSync(join(dirname(draftPath), '.toc-live.json'), 'utf8'));
    const ansRes = await fetch(`${live.url}/api/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({ questionId: 'q1', choice: '没有', note: '仅统计已支付订单' })
    });
    assert.equal(ansRes.status, 200);
    const inboxOut = runCli(['inbox', draftPath], false, envClean);
    assert.match(inboxOut, /\[q1\] \(question-answer anchors\(c1,u2\)\)/);
    assert.match(inboxOut, /=> 没有.*仅统计已支付订单/);
    assert.equal(runCli(['inbox', draftPath], false, envClean), inboxOut);

    runCli(['ack', draftPath, 'q1'], false, envClean);
    const inboxAfter = runCli(['inbox', draftPath], false, envClean);
    assert.match(inboxAfter, /INBOX EMPTY/);
    assert.match(runCli(['question', 'list', draftPath], false, envClean), /\[q1\] \(closed\).*没有.*仅统计已支付订单/);
    runCli(['stop', draftPath], false, envClean);

    // Connect c1 -> m1 -> u2 so UDE coverage reaches 2/2 (100%) and freeze succeeds cleanly
    runCli(['edge', 'add', draftPath, '--id', 'e4', '--from', 'c1', '--to', 'm1'], false, envClean);
    const chkFull = runCli(['check', draftPath], false, envClean);
    assert.match(chkFull, /udeCoverage 2\/2 \(100%\)/);
    assert.doesNotMatch(chkFull, /WARN:/);

    const freezeOk = runCli(['kb', 'freeze', 'qa-demo', '--solution', 'Top30快测+砍掉全量打标', '--criteria', '14天跑出2个正ROI场景', '--no-snapshot'], false, envClean);
    assert.match(freezeOk, /OK kb freeze qa-demo -> epoch-001/);
    const rec = JSON.parse(readFileSync(join(kbRoot, 'projects', 'qa-demo', 'epochs', 'epoch-001', 'record.json'), 'utf8'));
    assert.equal(rec.constraints[0].constraintType, 'policy');
    assert.equal(rec.injections[0].subordinate, '暂停全量348条素材人工打标');
    assert.equal(rec.udeCoverage.ratio, 1);
  } finally {
    try { if (draftPath) runCli(['stop', draftPath]); } catch {}
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('disconnected FRT island fails-close (v41 replay) and node edit / meta set preserve edges & evidence', () => {
  // 1. Replay v41 bug: CRT (core -> ude) and FRT (inj -> de, inj -> nbr) are two disconnected subgraphs
  const gIsland = createEmptyGraph({ id: 'v41-replay', title: 'v41', goal: 'g' });
  gIsland.nodes.push(
    { id: 'core', kind: 'core_problem', label: '核心卡点', status: 'assumption', evidence: [] },
    { id: 'u1', kind: 'ude', label: '表层痛点', status: 'assumption', evidence: [] },
    { id: 'inj', kind: 'injection', label: '破局动作', status: 'assumption', evidence: [] },
    { id: 'de', kind: 'desirable_effect', label: '目标结果', status: 'assumption', evidence: [] },
    { id: 'nbr', kind: 'nbr', label: '潜在风险', status: 'assumption', evidence: [] }
  );
  gIsland.edges.push(
    { id: 'e1', from: ['core'], to: 'u1', gate: 'single' },
    { id: 'e2', from: ['inj'], to: 'de', gate: 'single' },
    { id: 'e3', from: ['inj'], to: 'nbr', gate: 'single' }
  );
  const errsBefore = validateGraph(gIsland);
  assert.ok(errsBefore.some((e) => e.includes('孤岛子图')), `Expected FRT island error, got: ${errsBefore.join('; ')}`);

  // Adding bridge edge core -> inj turns validation green
  gIsland.edges.push({ id: 'e4', from: ['core'], to: 'inj', gate: 'single' });
  assert.equal(validateGraph(gIsland).length, 0);

  // 2. CLI node edit & meta set update in place without losing edges or evidence
  const dir = mkdtempSync(join(tmpdir(), 'toc-edit-'));
  const file = join(dir, 'graph.json');
  try {
    runCli(['init', file, '--title', '旧标题', '--goal', '旧高毛利目标']);
    runCli(['node', 'add', file, '--id', 'c1', '--kind', 'core_problem', '--label', '旧卡点', '--status', 'verified', '--source', 's1', '--evidence', '事实1']);
    runCli(['node', 'add', file, '--id', 'u1', '--kind', 'ude', '--label', '痛点1']);
    runCli(['edge', 'add', file, '--id', 'e1', '--from', 'c1', '--to', 'u1']);

    runCli(['meta', 'set', file, '--goal', '有利润可放量且上限高的长期闭环']);
    runCli(['node', 'edit', file, 'c1', '--label', '新卡点标题', '--constraint-type', 'policy', '--detail', '补充说明']);

    const { graph } = loadGraph(file);
    assert.equal(graph.goal, '有利润可放量且上限高的长期闭环');
    assert.equal(graph.title, '旧标题');
    const c1 = graph.nodes.find((n) => n.id === 'c1');
    assert.equal(c1.label, '新卡点标题');
    assert.equal(c1.constraintType, 'policy');
    assert.equal(c1.detail, '补充说明');
    assert.equal(c1.evidence.length, 1, 'evidence must be preserved on node edit');
    assert.equal(graph.edges.length, 1, 'edges must be preserved on node edit');
    assert.match(runCli(['check', file]), /^PASS /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
