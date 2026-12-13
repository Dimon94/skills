'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { appendDecision, readDecisions, extractAttention } = require('../scripts/decisions.js');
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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('topology.planTopology 将无依赖互斥 MMF 映到 Autopilot-full，依赖链与写冲突映到 Autopilot-stack', () => {
  const plan = planTopology([
    { id: 'M1', blockedBy: [], writeSet: ['skills/to-spec'] },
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
