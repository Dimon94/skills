'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { appendDecision, startRun, readDecisions, extractAttention } = require('../scripts/decisions.js');
const { planTopology, contiguousVerifiedPrefix, canReuseVerification, computePatchId } = require('../scripts/topology.js');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `adr0026-${prefix}-`));
}

test('decisions.tsv 追加写入不覆写历史行，attention 确定性提炼异常并输出 Attention.md', () => {
  const dir = tempDir('decisions');
  try {
    const tsv = path.join(dir, 'decisions.tsv');
    const out = path.join(dir, 'Attention.md');
    appendDecision(tsv, { slice: 'slice-1', decision: '弹性 Spec 校验', status: 'pass', reason: '39/39 通过', evidence: 'logs/s1.txt' });
    appendDecision(tsv, { slice: 'slice-2', decision: '独立验真\t换行\n测试', status: 'block', reason: '发现 P1 边界缺陷', evidence: 'diffs/s2.diff' });
    appendDecision(tsv, { slice: 'slice-3', decision: '重试告警', status: 'warn', reason: '首次超时后恢复', evidence: 'logs/s3.txt' });

    const { rows } = readDecisions(tsv);
    assert.equal(rows.length, 3);
    assert.equal(rows[1].decision, '独立验真 换行 测试');

    const att = extractAttention(tsv, { outPath: out });
    assert.equal(att.total, 3);
    assert.equal(att.attentionCount, 2);
    assert.deepEqual(att.items.map((i) => i.slice), ['slice-2', 'slice-3']);
    assert.ok(fs.existsSync(out));
    assert.match(fs.readFileSync(out, 'utf8'), /row-2.*\[block\].*slice-2/);

    assert.throws(() => appendDecision(tsv, { slice: 's', decision: 'd', status: 'bogus' }), /非法 status/);

    const owned = appendDecision(tsv, {
      slice: 'slice-4',
      decision: '环境恢复',
      status: 'fail',
      failureOwner: 'env',
      reason: 'worktree lock stale',
      evidence: 'logs/s4.txt',
    });
    assert.equal(owned.failureOwner, 'env');
    assert.equal(owned.reason, 'owner=env: worktree lock stale');
    assert.throws(() => appendDecision(tsv, { slice: 's', decision: 'd', status: 'fail', failureOwner: 'ghost' }), /非法 failureOwner/);

    const att2 = extractAttention(tsv, { outPath: out });
    assert.match(att2.markdown, /owner=env: worktree lock stale/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('decisions.startRun 跨会话拼接记录前序时间范围且不触发 attention 误报', () => {
  const dir = tempDir('decisions-start');
  try {
    const tsv = path.join(dir, 'decisions.tsv');
    const first = startRun(tsv, { evidence: 'thread-1', timestamp: '2026-12-13T01:00:00Z' });
    assert.equal(first.priorRows, 0);
    assert.equal(first.slice, 'start');
    assert.equal(first.status, 'info');

    appendDecision(tsv, { slice: 'slice-1', decision: '完成基线', status: 'pass', reason: 'ok', evidence: 'sha1', timestamp: '2026-12-13T02:00:00Z' });
    const resumed = startRun(tsv, { evidence: 'thread-2', reason: '次日续跑', timestamp: '2026-12-14T01:00:00Z' });
    assert.equal(resumed.priorRows, 2);
    assert.equal(resumed.priorRange, '2026-12-13T01:00:00Z..2026-12-13T02:00:00Z');
    assert.match(resumed.decision, /resume ledger \(prior 2 rows: 2026-12-13T01:00:00Z\.\.2026-12-13T02:00:00Z\)/);

    const att = extractAttention(tsv);
    assert.equal(att.attentionCount, 0);
    assert.throws(() => startRun(tsv, {}), /缺少必填字段 evidence/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('topology.planTopology 将无依赖互斥 MMF 映到 Autopilot-full，依赖链与写冲突映到 Autopilot-stack', () => {
  const plan = planTopology([
    { id: 'M1', blockedBy: [], writeSet: ['skills/to-mmf'] },
    { id: 'M2', blockedBy: ['M1'], writeSet: ['skills/smyw'] },
    { id: 'M3', blockedBy: [], writeSet: ['skills/unrelated-a'] },
    { id: 'M4', blockedBy: [], writeSet: ['skills/shared'] },
    { id: 'M5', blockedBy: [], writeSet: ['skills/shared'] },
  ]);
  assert.equal(plan.invariant, '1 MMF = 1 MR');
  assert.deepEqual(plan.autopilot_full, ['M3']);
  assert.deepEqual(plan.autopilot_stack, [['M1', 'M2'], ['M4', 'M5']]);

  assert.throws(() => planTopology([{ id: 'A', blockedBy: ['B'] }, { id: 'B', blockedBy: ['A'] }]), /依赖成环/);
});

test('contiguousVerifiedPrefix 自底向上只合入连续已验真且 patch-id 未漂移的前缀', () => {
  const res = contiguousVerifiedPrefix([
    { id: 'M1', verified: true, verifiedPatchId: 'aaa', patchId: 'aaa' },
    { id: 'M2', verified: true, verifiedPatchId: 'bbb', patchId: 'ccc' },
    { id: 'M3', verified: true, verifiedPatchId: 'ddd', patchId: 'ddd' },
  ]);
  assert.deepEqual(res.mergeable, ['M1']);
  assert.deepEqual(res.blocked, [
    { id: 'M2', reason: 'patch_id_changed' },
    { id: 'M3', reason: 'blocked_by_lower_stack:M2:patch_id_changed' },
  ]);
  assert.equal(canReuseVerification({ previousPatchId: 'aaa', currentPatchId: 'aaa' }), true);
  assert.equal(canReuseVerification({ previousPatchId: 'aaa', currentPatchId: 'bbb' }), false);
});

test('computePatchId 在真实 Git 仓库中对无关 rebase 保持稳定，改动代码后变化', () => {
  const repo = tempDir('patchid');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  try {
    git('init');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'base\n');
    git('add', 'a.txt');
    git('commit', '-m', 'base');
    const base1 = git('rev-parse', 'HEAD');

    git('checkout', '-b', 'feat');
    fs.writeFileSync(path.join(repo, 'feat.txt'), 'hello\n');
    git('add', 'feat.txt');
    git('commit', '-m', 'feat');
    const feat1 = git('rev-parse', 'HEAD');
    const pid1 = computePatchId(repo, base1, feat1);
    assert.match(pid1, /^[a-f0-9]{40}$/);

    // 在 main 上推进无关提交，再 rebase feat
    git('checkout', '-');
    fs.writeFileSync(path.join(repo, 'other.txt'), 'other\n');
    git('add', 'other.txt');
    git('commit', '-m', 'other');
    const base2 = git('rev-parse', 'HEAD');

    git('checkout', 'feat');
    git('rebase', base2);
    const feat2 = git('rev-parse', 'HEAD');
    assert.notEqual(feat1, feat2);
    const pid2 = computePatchId(repo, base2, feat2);
    assert.equal(pid2, pid1);

    // 修改 feat 内容后 patch-id 必须变化
    fs.writeFileSync(path.join(repo, 'feat.txt'), 'hello changed\n');
    git('add', 'feat.txt');
    git('commit', '--amend', '--no-edit');
    const feat3 = git('rev-parse', 'HEAD');
    const pid3 = computePatchId(repo, base2, feat3);
    assert.notEqual(pid3, pid1);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('autopilot CLI 透传 decisions / topology，model-routing 支持 verifier 轴，lanes 单轴 verifier 放行', () => {
  const { runCli } = require('../scripts/autopilot.js');
  const { configKey } = require('../scripts/model-routing.js');
  const lanes = require('../scripts/lanes.js');

  assert.equal(configKey({ 'review-scope': 'whole-change', axis: 'verifier' }, null, true), 'review.whole-change.verifier');

  const dir = tempDir('ap-cli');
  try {
    const tsv = path.join(dir, 'decisions.tsv');
    const mmfs = path.join(dir, 'mmfs.json');
    fs.writeFileSync(mmfs, JSON.stringify([
      { id: 'M1', blockedBy: [] },
      { id: 'M2', blockedBy: ['M1'] },
      { id: 'M3', blockedBy: [] },
    ]));
    const apDec = runCli(['decisions', 'append', '--file', tsv, '--slice', 'M1', '--decision', '单轴验真通过', '--status', 'pass', '--reason', 'parent vs head 无回归']);
    assert.equal(apDec.exitCode, 0);
    const apTopo = runCli(['topology', 'plan', '--input', mmfs]);
    assert.equal(apTopo.exitCode, 0);
    assert.deepEqual(apTopo.output.autopilot_full, ['M3']);
    assert.deepEqual(apTopo.output.autopilot_stack, [['M1', 'M2']]);

    // lanes.evaluateMmfGate：单轴 verifier 在当前 head 上 pass 且 0 openFindings 时不要求旧双轴 standards/spec
    const head = '1'.repeat(40);
    const parent = '2'.repeat(40);
    const validAttestation = {
      parent,
      head,
      charter: { paths: ['S1: 主路径'], uncovered: [] },
      artifacts: [{ path: 'trace.json', sha256: 'f'.repeat(64) }],
      assertions: { visible: ['界面显示已停止'], sideEffects: ['decisions.tsv 新增一行'] },
    };
    const spec = { version: 1, planSha: 'a'.repeat(64), specSha: 'b'.repeat(64), tickets: ['DD-1'], mode: 'waived', scenarios: ['S1'] };
    const lane = {
      id: 'mmf-1', stage: 'mmf', tag: 'MMF', issue: 'DD-1', tree: dir,
      dispatch: { spec: 'DD-1', waves: [['DD-1']] },
    };
    const facts = {
      now: '2026-12-13T12:00:00Z',
      spec,
      waves: [['DD-1']],
      branch: 'feat/dd-1',
      epicKey: 'DD-999',
      treeHead: head,
      dispatchPending: [],
      openLeaves: [],
      manifest: { tickets: ['DD-1'], mode: 'waived' },
      verdict: { verdict: 'pass', head, planDigest: 'c'.repeat(64), gaps: [], scenarios: [{ id: 'S1' }], checks: [] },
      requiredChecks: [],
      reviews: [{ axis: 'verifier', lane: 'rev-v1', head, outcome: 'pass', openFindings: 0, attestation: validAttestation, created_at: '2026-12-13T11:59:00Z' }],
      invalidReviews: [],
      compare: { file: path.join(dir, 'compare.json'), version: 1, sha256: 'd'.repeat(64) },
    };
    const decision = lanes.decide(lane, 'awaiting_merge', facts);
    assert.equal(decision.kind, 'advance', JSON.stringify(decision));

    // 无 Preview 双锁的纯工程弹性 Spec + 单轴 verifier 完整走通 awaiting_merge（零 block）
    const elasticFacts = {
      ...facts,
      spec: { elastic: true, mode: 'waived', tickets: ['DD-1'], scenarios: ['S1'], specDigest: 'e'.repeat(64) },
      compare: null,
    };
    const elasticDecision = lanes.decide(lane, 'awaiting_merge', elasticFacts);
    assert.equal(elasticDecision.kind, 'advance', JSON.stringify(elasticDecision));
    assert.equal(elasticDecision.delivery.key.specLock, `elastic:${'e'.repeat(64)}`);

    // 含 UI 改动的弹性 Spec 缺 uiBaselineSha 或缺 compare 必须 block；补齐后放行且 uiBaselineSha 进入 specLock
    const uiNoBaseline = lanes.decide(lane, 'dispatch', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, hasUi: true },
    });
    assert.equal(uiNoBaseline.kind, 'blocked');
    assert.ok(uiNoBaseline.blocks.some((b) => b.gate === 'ui-gate'));

    const uiNoCompare = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, hasUi: true, uiBaselineSha: '9'.repeat(64) },
      compare: null,
    });
    assert.equal(uiNoCompare.kind, 'blocked');
    assert.ok(uiNoCompare.blocks.some((b) => b.gate === 'merge-confirmed'));

    const uiVerified = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, hasUi: true, uiBaselineSha: '9'.repeat(64) },
      compare: facts.compare,
    });
    assert.equal(uiVerified.kind, 'advance', JSON.stringify(uiVerified));
    assert.equal(uiVerified.delivery.key.specLock, `elastic:${'e'.repeat(64)}:ui:${'9'.repeat(64)}`);

    // 负向用例 1：verifier 缺 Verifiable Attestation 必须 block
    const noAtt = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      reviews: [{ axis: 'verifier', lane: 'rev-v1', head, outcome: 'pass', openFindings: 0, created_at: '2026-12-13T11:59:00Z' }],
    });
    assert.equal(noAtt.kind, 'blocked');
    assert.ok(noAtt.blocks.some((b) => b.gate === 'review' && /Verifiable Attestation|attestation/i.test(b.missing)));

    // 负向用例 2：attestation 缺副作用断言或 artifact sha256 非法或 parent === head 均必须 block
    for (const badAtt of [
      { ...validAttestation, parent: head },
      { ...validAttestation, head: '3'.repeat(40) },
      { ...validAttestation, charter: { paths: [], uncovered: [] } },
      { ...validAttestation, artifacts: [{ path: 'trace.json', sha256: 'not-a-sha' }] },
      { ...validAttestation, assertions: { visible: ['ok'], sideEffects: [] } },
    ]) {
      const bad = lanes.decide(lane, 'awaiting_merge', {
        ...elasticFacts,
        reviews: [{ axis: 'verifier', lane: 'rev-v1', head, outcome: 'pass', openFindings: 0, attestation: badAtt, created_at: '2026-12-13T11:59:00Z' }],
      });
      assert.equal(bad.kind, 'blocked', JSON.stringify(badAtt));
    }

    // 负向用例 3：弹性 Spec 无 verifier 且无显式豁免时，禁止静默回退旧双轴 standards/spec
    const twoAxisReviews = [
      { axis: 'standards', lane: 'rev-st', head, outcome: 'pass', openFindings: 0, created_at: '2026-12-13T11:58:00Z' },
      { axis: 'spec', lane: 'rev-sp', head, outcome: 'pass', openFindings: 0, created_at: '2026-12-13T11:59:00Z' },
    ];
    const twoAxisVerdict = {
      ...facts.verdict,
      checks: [{ name: 'Standards', status: 'pass' }, { name: 'Spec', status: 'pass' }],
    };
    const silentFallback = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      verdict: twoAxisVerdict,
      reviews: twoAxisReviews,
    });
    assert.equal(silentFallback.kind, 'blocked');
    assert.ok(silentFallback.blocks.some((b) => b.gate === 'review' && /verifier|静默回退/i.test(b.missing)));

    // 显式声明 docs-only verifierExemption 时允许跳过运行态差分；pure-library 与已废除的 legacy-two-axis 不可豁免
    for (const badKind of ['pure-library', 'legacy-two-axis']) {
      const rejected = lanes.decide(lane, 'awaiting_merge', {
        ...elasticFacts,
        spec: { ...elasticFacts.spec, verifierExemption: { kind: badKind, reason: `试图用 ${badKind} 跳过独立验真` } },
        verdict: twoAxisVerdict,
        reviews: twoAxisReviews,
      });
      assert.equal(rejected.kind, 'blocked', badKind);
    }

    const explicitExempt = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, verifierExemption: { kind: 'docs-only', reason: '纯文档改动无运行态产品' } },
      verdict: twoAxisVerdict,
      reviews: twoAxisReviews,
    });
    assert.equal(explicitExempt.kind, 'advance', JSON.stringify(explicitExempt));

    // deterministic-only 豁免：无需 LLM review 记录，但必须携带 implement.js 产出的 Verifier n/a 确定性回执
    const detOnlyVerdict = {
      ...facts.verdict,
      checks: [{ name: 'Verifier', status: 'n/a' }],
    };
    const detOnlyPass = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, verifierExemption: { kind: 'deterministic-only', reason: 'CI 与 AEL 门禁全绿，未命中 code-review §1.6 风险触发项' } },
      verdict: detOnlyVerdict,
      reviews: [],
    });
    assert.equal(detOnlyPass.kind, 'advance', JSON.stringify(detOnlyPass));

    // deterministic-only 若缺 Verifier n/a 回执仍必须阻断（fail-close）
    const detOnlyMissingReceipt = lanes.decide(lane, 'awaiting_merge', {
      ...elasticFacts,
      spec: { ...elasticFacts.spec, verifierExemption: { kind: 'deterministic-only', reason: '声称确定性通过但缺回执' } },
      verdict: { ...facts.verdict, checks: [] },
      reviews: [],
    });
    assert.equal(detOnlyMissingReceipt.kind, 'blocked');
    assert.ok(detOnlyMissingReceipt.blocks.some((b) => b.gate === 'review' && /deterministic-only/i.test(b.missing)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('autopilot.verifyAttestationOnDisk 核验 Execution Trace Artifact 存在、非空且 SHA-256 匹配', () => {
  const { verifyAttestationOnDisk } = require('../scripts/autopilot.js');
  const dir = tempDir('att-disk');
  try {
    const head = '1'.repeat(40);
    const parent = '2'.repeat(40);
    const traceFile = path.join(dir, 'trace.json');
    const content = Buffer.from(JSON.stringify({ steps: [{ action: 'click', ok: true }] }));
    fs.writeFileSync(traceFile, content);
    const sha = require('node:crypto').createHash('sha256').update(content).digest('hex');

    const okAtt = {
      parent,
      head,
      charter: { paths: ['S1'], uncovered: [] },
      artifacts: [{ path: 'trace.json', sha256: sha }],
      assertions: { visible: ['ok'], sideEffects: ['none: read-only check'] },
    };
    assert.equal(verifyAttestationOnDisk(okAtt, head, [dir]).ok, true);

    // 篡改内容后必须失败
    fs.writeFileSync(traceFile, 'tampered');
    const tampered = verifyAttestationOnDisk(okAtt, head, [dir]);
    assert.equal(tampered.ok, false);
    assert.match(tampered.reason, /sha256|摘要/i);

    // 空文件必须失败
    fs.writeFileSync(traceFile, '');
    const emptySha = require('node:crypto').createHash('sha256').update('').digest('hex');
    const emptyRes = verifyAttestationOnDisk({ ...okAtt, artifacts: [{ path: 'trace.json', sha256: emptySha }] }, head, [dir]);
    assert.equal(emptyRes.ok, false);
    assert.match(emptyRes.reason, /空/);

    // 不存在的文件必须失败
    const missing = verifyAttestationOnDisk({ ...okAtt, artifacts: [{ path: 'missing.json', sha256: sha }] }, head, [dir]);
    assert.equal(missing.ok, false);
    assert.match(missing.reason, /不存在|无法读取/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('E2E: 双槽 Ephemeral Environment 差分验真 → Verifiable Attestation + smyw audit 挂载 + Mutant 负向报红', async () => {
  const net = require('node:net');
  const http = require('node:http');
  const crypto = require('node:crypto');
  const { spawn, spawnSync } = require('node:child_process');
  const { verifyAttestationOnDisk } = require('../scripts/autopilot.js');
  const lanes = require('../scripts/lanes.js');
  const { resolve: resolveRequired, fingerprint } = require('../scripts/required-checks.js');

  const freePort = () => new Promise((res, rej) => {
    const s = net.createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  });
  const getJson = (port, urlPath) => new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port, path: urlPath }, (r) => {
      let body = '';
      r.on('data', (c) => { body += c; });
      r.on('end', () => res(JSON.parse(body)));
    }).on('error', rej);
  });

  const repo = tempDir('e2e-verifiable');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const write = (rel, text) => {
    const p = path.join(repo, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  };
  const slots = [];
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'e2e@example.com');
    git('config', 'user.name', 'E2E');

    const appSource = (ver) => `
      const http = require('node:http');
      const fs = require('node:fs');
      const path = require('node:path');
      const port = Number(process.env.VERIFY_PORT || 0);
      const dataDir = process.env.VERIFY_DATA_DIR || process.cwd();
      fs.mkdirSync(dataDir, { recursive: true });
      const srv = http.createServer((req, res) => {
        const logFile = path.join(dataDir, 'events.log');
        fs.appendFileSync(logFile, '${ver}:' + req.url + '\\n');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ version: '${ver}', slot: process.env.VERIFY_SLOT }));
      });
      if (require.main === module) srv.listen(port, '127.0.0.1', () => console.log('READY:' + port));
      module.exports = { version: '${ver}' };
    `;
    const skillDir = '.agents/skills/verify-miniapp';
    write('app.js', appSource('v1'));
    write(`${skillDir}/SKILL.md`, '---\nname: verify-miniapp\n---\n');
    write(`${skillDir}/check.js`,
      'const app = require(process.cwd() + "/app.js"); if (app.version !== "v2") { console.log("VERIFY: FAIL"); process.exit(1); } console.log("VERIFY: PASS");\n');
    git('add', '-A');
    git('commit', '-qm', 'parent v1');
    const parentSha = git('rev-parse', 'HEAD');

    write('app.js', appSource('v2'));
    git('add', 'app.js');
    git('commit', '-qm', 'head v2');
    const headSha = git('rev-parse', 'HEAD');

    const cov = {
      fingerprint: fingerprint(repo, headSha, ['app.js']),
      covers: ['app.js'],
      harness: [`${skillDir}/check.js`],
      run: ['node', `${skillDir}/check.js`],
      pass: 'VERIFY: PASS',
    };
    write(`${skillDir}/coverage.json`, JSON.stringify(cov, null, 2));
    git('add', '-A');
    git('commit', '-qm', 'confirm coverage');
    const verifiedHead = git('rev-parse', 'HEAD');

    // 双槽位 Ephemeral Environment 并排拉起 parent 与 head
    const startSlot = async (slot, sha) => {
      const slotDir = path.join(repo, `.ephemeral-${slot}`);
      const dataDir = path.join(slotDir, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      const appFile = path.join(slotDir, 'app.js');
      fs.writeFileSync(appFile, git('show', `${sha}:app.js`));
      const port = await freePort();
      const child = spawn(process.execPath, [appFile], {
        detached: true,
        env: { ...process.env, VERIFY_SLOT: slot, VERIFY_PORT: String(port), VERIFY_DATA_DIR: dataDir },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error(`slot ${slot} start timeout`)), 3000);
        child.stdout.on('data', (d) => { if (String(d).includes('READY:')) { clearTimeout(t); res(); } });
        child.on('exit', (c) => { clearTimeout(t); rej(new Error(`slot ${slot} exited ${c}`)); });
      });
      return { slot, port, slotDir, dataDir, pid: child.pid };
    };

    const sParent = await startSlot('parent', parentSha);
    const sHead = await startSlot('head', verifiedHead);
    slots.push(sParent, sHead);

    const [visParent, visHead] = await Promise.all([getJson(sParent.port, '/status'), getJson(sHead.port, '/status')]);
    const sideParent = fs.readFileSync(path.join(sParent.dataDir, 'events.log'), 'utf8').trim();
    const sideHead = fs.readFileSync(path.join(sHead.dataDir, 'events.log'), 'utf8').trim();

    const auditDir = tempDir('e2e-audit');
    const traceFile = path.join(auditDir, 'trace.json');
    const tracePayload = Buffer.from(JSON.stringify({
      parent: { sha: parentSha, visible: visParent, sideEffect: sideParent },
      head: { sha: verifiedHead, visible: visHead, sideEffect: sideHead },
    }, null, 2));
    fs.writeFileSync(traceFile, tracePayload);
    const traceSha = crypto.createHash('sha256').update(tracePayload).digest('hex');

    // 进程组清理后确认双进程已停且证据仍存留
    for (const s of slots) {
      try { process.kill(-s.pid, 'SIGTERM'); } catch {}
      fs.rmSync(s.slotDir, { recursive: true, force: true });
    }
    await new Promise((r) => setTimeout(r, 150));
    for (const s of slots) {
      let alive = true;
      try { process.kill(s.pid, 0); } catch { alive = false; }
      assert.equal(alive, false, `slot ${s.slot} process leaked`);
    }
    assert.ok(fs.existsSync(traceFile));
    assert.equal(git('status', '--porcelain'), '');

    // 写入 decisions.tsv 并由 smyw --adapter audit --check 零错误校验
    const tsvPath = path.join(auditDir, 'decisions.tsv');
    appendDecision(tsvPath, {
      slice: 'MMF-1',
      decision: 'parent vs head 差分验真通过',
      status: 'pass',
      reason: 'v1→v2 可见输出与落盘副作用均一致',
      evidence: 'trace.json',
    });
    const smywServe = path.resolve(__dirname, '../../smyw/scripts/serve.mjs');
    const smywCheck = spawnSync(process.execPath, [smywServe, tsvPath, '--adapter', 'audit', '--check'], { encoding: 'utf8' });
    assert.equal(smywCheck.status, 0, smywCheck.stderr || smywCheck.stdout);

    // 通过 Verifiable Attestation 磁盘核验与 lanes.decide 弹性 Spec 准入
    const attestation = {
      parent: parentSha,
      head: verifiedHead,
      charter: { paths: ['GET /status: parent(v1) vs head(v2)'], uncovered: [] },
      artifacts: [{ path: 'trace.json', sha256: traceSha }],
      assertions: { visible: ['parent=v1, head=v2'], sideEffects: ['events.log 隔离写入各自数据目录'] },
    };
    const diskCheck = verifyAttestationOnDisk(attestation, verifiedHead, [auditDir]);
    assert.equal(diskCheck.ok, true, JSON.stringify(diskCheck));

    const gateDecision = lanes.decide(
      { id: 'mmf-e2e', stage: 'mmf', tag: 'MMF', issue: 'DD-1', tree: repo, dispatch: { spec: 'DD-1', waves: [['DD-1']] } },
      'awaiting_merge',
      {
        now: '2026-12-13T12:00:00Z',
        spec: { elastic: true, mode: 'waived', tickets: ['DD-1'], scenarios: ['S1'], specDigest: 'e'.repeat(64) },
        waves: [['DD-1']],
        branch: 'feat/dd-1',
        epicKey: 'DD-999',
        treeHead: verifiedHead,
        dispatchPending: [],
        openLeaves: [],
        manifest: { tickets: ['DD-1'], mode: 'waived' },
        verdict: { verdict: 'pass', head: verifiedHead, planDigest: 'c'.repeat(64), gaps: [], scenarios: [{ id: 'S1' }], checks: [] },
        requiredChecks: [],
        reviews: [{ axis: 'verifier', lane: 'rev-e2e', head: verifiedHead, outcome: 'pass', openFindings: 0, attestation: { ...attestation, verified: true }, created_at: '2026-12-13T11:59:00Z' }],
        invalidReviews: [],
        compare: null,
      },
    );
    assert.equal(gateDecision.kind, 'advance', JSON.stringify(gateDecision));

    // Mutant 负向证明：破坏 app.js 行为并刷新指纹后，required-checks.js 必须确定性 fail
    write('app.js', appSource('mutant-broken'));
    git('add', 'app.js');
    git('commit', '-qm', 'inject mutant');
    const mutantSha = git('rev-parse', 'HEAD');
    write(`${skillDir}/coverage.json`, JSON.stringify({ ...cov, fingerprint: fingerprint(repo, mutantSha, ['app.js']) }, null, 2));
    git('add', `${skillDir}/coverage.json`);
    git('commit', '-qm', 'refresh fp for mutant');
    const mutantHead = git('rev-parse', 'HEAD');
    const mutantRes = resolveRequired(repo, verifiedHead, mutantHead);
    assert.equal(mutantRes.checks.length, 1);
    assert.equal(mutantRes.checks[0].status, 'fail', JSON.stringify(mutantRes.checks[0]));

    fs.rmSync(auditDir, { recursive: true, force: true });
  } finally {
    for (const s of slots) {
      try { process.kill(-s.pid, 'SIGKILL'); } catch {}
    }
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('AEL 薄 MMF 经 dev-dispatch.collectSpecChain 与 lanes.decide 全程无 Preview 双锁走通 awaiting_merge 与 merge_confirmed', () => {
  const lanes = require('../scripts/lanes.js');
  const { collectSpecChain } = require('../scripts/dev-dispatch.js');
  const aelBody = [
    '## Problem Statement',
    '提供 CLI 校验能力。',
    '',
    '## Done Means',
    '- `done means npm test 退出 0`',
    '',
    '## Dependencies',
    '- Repo: my-skills',
    '- AEL: .ael/changes/mmf-1.k',
    '- UI: none (纯 CLI)',
    '- Blocked by: None',
    '- Blocks: None',
  ].join('\n');

  const chain = collectSpecChain('DD-901', { repo: '/tmp/my-skills' }, {}, {
    readIssue: () => ({ description: aelBody }),
    childIssues: () => [],
  });
  assert.equal(chain.elastic, true);
  assert.equal(chain.ael, '.ael/changes/mmf-1.k');
  assert.equal(chain.hasUi, false);
  assert.deepEqual(chain.scenarios, []);
  assert.equal(chain.mode, 'waived');
  assert.deepEqual(chain.waves, [['DD-901']]);

  assert.throws(
    () => collectSpecChain('DD-902', { repo: '/tmp/my-skills' }, {}, {
      readIssue: () => ({ description: aelBody.replace('- UI: none (纯 CLI)\n', '') }),
      childIssues: () => [],
    }),
    (err) => err.evidenceRejected === true && err.gate === 'ui-gate'
  );

  const head = 'a'.repeat(40);
  const parent = 'b'.repeat(40);
  const lane = { id: 'mmf-ael', stage: 'dev', tree: { target: 'main' } };
  const baseFacts = {
    now: '2026-12-14T12:00:00Z',
    treeHead: head,
    branch: 'feat/dd-901-ael',
    branchSuffix: 'dd-901-ael',
    epicKey: null,
    dispatchPending: [],
    openLeaves: [],
    invalidReviews: [],
    requiredChecks: [],
    waves: [['DD-901']],
    spec: chain,
    verdict: { verdict: 'pass', head, planDigest: 'd'.repeat(64), gaps: [], scenarios: [], checks: [] },
    reviews: [{
      axis: 'verifier',
      lane: 'rev-v1',
      head,
      outcome: 'pass',
      openFindings: 0,
      attestation: {
        parent,
        head,
        charter: { paths: ['CLI check'], uncovered: [] },
        artifacts: [{ path: 'trace.json', sha256: 'c'.repeat(64) }],
        assertions: { visible: ['exit 0'], sideEffects: ['none: read-only'] },
        verified: true,
      },
      created_at: '2026-12-14T11:59:00Z',
    }],
  };

  const blockedAel = lanes.decide(lane, 'awaiting_merge', {
    ...baseFacts,
    aelCloseout: { ok: false, reason: '.ael/changes/mmf-1.k 未溶解' },
  });
  assert.equal(blockedAel.kind, 'blocked');
  assert.ok(blockedAel.blocks.some((b) => b.gate === 'ael-closeout'));

  const awaiting = lanes.decide(lane, 'awaiting_merge', { ...baseFacts, aelCloseout: { ok: true } });
  assert.equal(awaiting.kind, 'advance', JSON.stringify(awaiting));

  // 无子票 MMF（锁 waived）按 delegate 合同派 split 片：同票集时清单一致；票集不同仍拦截
  const delegated = lanes.decide(lane, 'awaiting_merge', {
    ...baseFacts, aelCloseout: { ok: true }, manifest: { tickets: baseFacts.spec.tickets, mode: 'sliced' },
  });
  assert.ok(!(delegated.blocks || []).some((b) => b.gate === 'dispatch'), JSON.stringify(delegated));
  const strayTicket = lanes.decide(lane, 'awaiting_merge', {
    ...baseFacts, aelCloseout: { ok: true }, manifest: { tickets: ['DD-404'], mode: 'sliced' },
  });
  assert.ok(strayTicket.blocks.some((b) => b.gate === 'dispatch'));
  assert.equal(awaiting.delivery.compare.file, 'elastic-no-preview');

  const confirmed = lanes.decide({ ...lane, delivery: awaiting.delivery }, 'merge_confirmed', {
    ...baseFacts,
    aelCloseout: { ok: true },
    approval: { at: '2026-12-14T12:05:00Z', sha256: awaiting.delivery.compare.sha256 },
  });
  assert.equal(confirmed.kind, 'advance', JSON.stringify(confirmed));
});

test('Mistake Class 1: topCallbackPrompt 与 SKILL.md 对齐 AEL thin MMF 与单轴 verifier，不注入旧 Spec 预览合同', () => {
  const lanes = require('../scripts/lanes.js');
  const prompt = lanes.topCallbackPrompt('coord-1', 'mmf');
  assert.doesNotMatch(prompt, /经 smyw 打开 Spec 预览/);
  assert.doesNotMatch(prompt, /交回 Spec 草稿/);
  assert.match(prompt, /AEL|UI:\s*none/);
  assert.match(prompt, /verifier|Verifiable Attestation/);
  assert.match(prompt, /Attention\.md/);

  const skillMd = fs.readFileSync(path.join(__dirname, '..', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(skillMd, /--axis <standards\|spec>/);
  assert.match(skillMd, /"axis":"verifier"/);
  assert.match(skillMd, /--no-preview/);
});

test('Mistake Class 2: UI: none 的 AEL thin MMF 支持 --no-preview 签核并经 merge_signoff resolve 走通 merge_confirmed', () => {
  const lanes = require('../scripts/lanes.js');
  const { parseDispatch } = require('../scripts/dev-dispatch.js');
  const ledger = {
    groups: { 'epic:JB-959': { id: 'g1', kind: 'epic', key: 'JB-959', group_key: 'epic:JB-959', owner_thread: 'coord-1' } },
    lanes: {
      m1: {
        id: 'm1', issue: 'JB-960', group_key: 'epic:JB-959', stage: 'mmf', launch: 'top', tag: 'M1',
        thread_id: 'thread-m1', owner_thread: 'coord-1', status: 'active',
        mmf_signoff: { status: 'required', preview: null, decisions: [] },
        proxy_decisions: [], wake: { event_seq: 0, acked_seq: 0, pending_handoff: null, stalled_reported_at: null },
        updated_at: '2026-12-15T00:00:00Z',
      },
    },
  };

  // 未传 --preview 也未传 --no-preview 必须 fail-close
  assert.throws(
    () => lanes.escalateLanePolicy(ledger, 'm1', { kind: 'mmf_signoff', 'no-proxy-decisions': true, reason: '对齐完成' }),
    /--preview|--no-preview/,
  );

  // 显式传 --no-preview 放行 UI: none 的 AEL thin MMF 签核
  lanes.escalateLanePolicy(ledger, 'm1', {
    kind: 'mmf_signoff', 'no-preview': true, 'no-proxy-decisions': true, reason: 'AEL thin MMF (UI: none) 已对齐 Epic',
  });
  assert.equal(ledger.lanes.m1.mmf_signoff.status, 'pending');
  assert.equal(ledger.lanes.m1.mmf_signoff.preview, null);
  assert.equal(ledger.lanes.m1.mmf_signoff.no_preview, true);

  lanes.resolveLanePolicy(ledger, 'm1');
  assert.equal(ledger.lanes.m1.mmf_signoff.status, 'approved');
  const parsed = parseDispatch(ledger, ledger.lanes.m1, { spec: 'JB-960', waves: '[["JB-960"]]' }, () => []);
  assert.equal(parsed.spec, 'JB-960');

  // merge_signoff 升级并 resolve 后，记录 merge_signoff.approved_at 供 elastic-no-preview 的 merge_confirmed 消费
  lanes.escalateLanePolicy(ledger, 'm1', { kind: 'merge_signoff', reason: '晨间审计 Attention.md 待确认' });
  lanes.resolveLanePolicy(ledger, 'm1');
  assert.equal(ledger.lanes.m1.merge_signoff?.status, 'approved');
  assert.ok(Date.parse(ledger.lanes.m1.merge_signoff?.approved_at) > 0);
});

test('AEL Closeout 实跑门禁、.ael/ specDigest 与可选场景保留', () => {
  const { collectAelCloseout } = require('../scripts/autopilot.js');
  const { collectSpecChain, aelTreeDigest } = require('../scripts/dev-dispatch.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ael-closeout-gate-'));
  try {
    // 1. 无 .ael/ 且未声明 AEL 时返回 null（不影响非 AEL 仓）
    assert.equal(collectAelCloseout({ path: root }, { elastic: true }), null);

    // 2. 声明了 AEL 但工作树缺 .ael/ 必须 fail-close
    const missingDir = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' });
    assert.equal(missingDir.ok, false);
    assert.match(missingDir.reason, /缺少 \.ael\//);

    // 3. 残留未溶解的 .ael/changes/<mmf>.k 必须 fail-close
    fs.mkdirSync(path.join(root, '.ael', 'changes'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ael', 'system.k'), 'v1\n');
    fs.writeFileSync(path.join(root, '.ael', 'changes', 'mmf-1.k'), 'waiver\n');
    const undissolved = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/changes/mmf-1.k' });
    assert.equal(undissolved.ok, false);
    assert.match(undissolved.reason, /未溶解.*\.ael\/changes\/mmf-1\.k/);

    // 4. 删除临时 overlay 后，按真实 CLI 退出码判定（0 通过、3 报 spec/readonly、1 报 check 失败）
    fs.rmSync(path.join(root, '.ael', 'changes', 'mmf-1.k'));
    const fakeAel = path.join(root, 'fake-ael.sh');
    fs.writeFileSync(fakeAel, '#!/bin/sh\necho "$FAKE_AEL_MSG" >&2\nexit "${FAKE_AEL_EXIT:-0}"\n', { mode: 0o755 });

    const readonlyFail = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' }, { ...process.env, AEL_BIN: fakeAel, FAKE_AEL_EXIT: '3' });
    assert.equal(readonlyFail.ok, false);
    assert.match(readonlyFail.reason, /spec\/readonly/);

    const checkFail = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' }, { ...process.env, AEL_BIN: fakeAel, FAKE_AEL_EXIT: '1', FAKE_AEL_MSG: 'pin/needs-update' });
    assert.equal(checkFail.ok, false);
    assert.match(checkFail.reason, /pin\/needs-update/);

    const ok = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' }, { ...process.env, AEL_BIN: fakeAel, FAKE_AEL_EXIT: '0' });
    assert.deepEqual(ok, { ok: true });

    // 4b. 存量仓 strict 报告超过 1MB 时仍按真实退出码判定，不得以 ENOBUFS 失败
    const loudAel = path.join(root, 'loud-ael.sh');
    fs.writeFileSync(loudAel, '#!/bin/sh\nhead -c 3000000 /dev/zero | tr "\\0" x\nexit "${FAKE_AEL_EXIT:-0}"\n', { mode: 0o755 });
    const loudOk = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' }, { ...process.env, AEL_BIN: loudAel, FAKE_AEL_EXIT: '0' });
    assert.deepEqual(loudOk, { ok: true });
    const loudFail = collectAelCloseout({ path: root }, { elastic: true, ael: '.ael/' }, { ...process.env, AEL_BIN: loudAel, FAKE_AEL_EXIT: '1' });
    assert.equal(loudFail.ok, false);
    assert.doesNotMatch(loudFail.reason, /ENOBUFS/);

    // 5. .ael/ 内容变更必须驱动 specDigest 变化，避免 2-block Repair 收敛死锁
    const d1 = aelTreeDigest(root);
    fs.writeFileSync(path.join(root, '.ael', 'system.k'), 'v2\n');
    const d2 = aelTreeDigest(root);
    assert.ok(d1 && d2 && d1 !== d2);

    // 6. AEL 薄 MMF 显式附带 Testing Decisions 时，collectSpecChain 不得丢弃场景表
    const aelWithScenarios = `## Problem Statement
约束跨域边界。
## Done Means
- done means ael check --strict 通过
## Testing Decisions
| id | covers | given | when | then | source | seam |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | N/A | 初始状态 | 调用入口 | 返回成功 | 用户确认 | CLI |
## Dependencies
- Repo: demo
- AEL: .ael/（稳态边界）
- UI: none（纯后端）
- Blocked by: 无
- Blocks: 无
`;
    const chain = collectSpecChain('JB-961', { path: root, repo: root }, process.env, {
      readIssue: () => ({ description: aelWithScenarios }),
      childIssues: () => [],
    });
    assert.equal(chain.ael, '.ael/');
    assert.deepEqual(chain.scenarios, ['S1']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
