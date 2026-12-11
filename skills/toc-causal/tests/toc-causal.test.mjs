import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyGraph, validateGraph } from '../scripts/lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, '..', 'scripts', 'cli.mjs');
const GOLDEN = join(__dirname, '..', 'examples', 'overseas-video-selection', 'graph.json');

function runCli(args, expectFail = false) {
  try {
    const out = execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (expectFail) assert.fail(`Expected CLI to fail: ${args.join(' ')}`);
    return out;
  } catch (err) {
    if (!expectFail) throw err;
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

test('validateGraph fail-closes all 6 structural invariants', () => {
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

  // 3. Exceeding 12 active nodes (while refuted nodes do not count toward limit)
  const gMax = createEmptyGraph({ id: 'm', title: 't', goal: 'g' });
  for (let i = 1; i <= 13; i++) {
    gMax.nodes.push({ id: `n${i}`, kind: 'intermediate', label: `N${i}`, status: 'assumption', evidence: [] });
    if (i > 1) gMax.edges.push({ id: `e${i}`, from: [`n${i - 1}`], to: `n${i}`, gate: 'single' });
  }
  assert.ok(validateGraph(gMax).some((e) => e.includes('超过硬上限 12')));
  gMax.nodes[12].status = 'refuted';
  assert.equal(validateGraph(gMax).length, 0);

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
    assert.ok(html.includes('foreignObject') && html.includes('ty + nodeH / 2 + 44'));
    assert.ok(html.includes('toggleDrawer') && html.includes('btn-reset-layout') && html.includes('ev.shiftKey'));
    assert.ok(html.includes('data-cloud-id') && html.includes('CLOUD_PROMPTS'));

    // Persist and reset custom node layout via /api/layout
    const layRes = await fetch(`${live.url}/api/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({ positions: { n1: { x: 320, y: 410 } } })
    });
    assert.equal(layRes.status, 200);
    assert.deepEqual((await layRes.json()).layout.n1, { x: 320, y: 410 });
    const resetRes = await fetch(`${live.url}/api/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TOC-Token': live.token },
      body: JSON.stringify({ reset: true })
    });
    assert.equal(resetRes.status, 200);
    assert.deepEqual((await resetRes.json()).layout, {});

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
