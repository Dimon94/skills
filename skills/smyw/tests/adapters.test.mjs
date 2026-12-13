import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlan } from '../scripts/lib.mjs';
import { startLiveServer } from '../scripts/serve.mjs';

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), `smyw-adapter-${prefix}-`));
}

test('prototype 适配器：零 plan.json 直挂 UI 原型与变体，确认后冻结视觉基线', async () => {
  const dir = makeTempDir('proto');
  try {
    writeFileSync(join(dir, 'moodboard.html'), '<html><head><title>方向参考</title></head><body><h1>Moodboard</h1></body></html>');
    writeFileSync(
      join(dir, 'index.html'),
      '<html><head><title>设置页原型</title></head><body><a href="?variant=A">A</a><a href="?variant=B">B</a></body></html>'
    );
    const loaded = loadPlan(dir);
    assert.equal(loaded.adapter, 'prototype');
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.plan.pages.length, 3);
    assert.deepEqual(loaded.plan.pages.map((p) => p.id), ['index-a', 'index-b', 'moodboard']);

    const srv = await startLiveServer({ planPath: dir });
    try {
      const stateRes = await fetch(`${srv.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv.token } });
      const state = await stateRes.json();
      assert.equal(state.adapter, 'prototype');

      const pageRes = await fetch(`${srv.baseUrl}/__smyw/local/index-a`);
      const pageHtml = await pageRes.text();
      assert.equal(pageRes.status, 200);
      assert.match(pageHtml, /\/__smyw\/inject\.js/);

      const aprRes = await fetch(`${srv.baseUrl}/__smyw/api/approve`, {
        method: 'POST',
        headers: { 'X-SMYW-Token': srv.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 1, feedbackMarkdown: '选择变体 A 作为基线' })
      });
      const apr = await aprRes.json();
      assert.equal(apr.ok, true);
      assert.ok(apr.baselineFile && existsSync(apr.baselineFile));
      const baseline = JSON.parse(readFileSync(apr.baselineFile, 'utf8'));
      assert.equal(baseline.format, 'smyw-visual-baseline@1');
      assert.equal(baseline.pages.length, 2);
      assert.ok(baseline.pages.every((p) => /^[a-f0-9]{64}$/.test(p.sha256)));
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('statechart 适配器：直挂 .mmd + report.md + decision-table.md 投影违约叠层与判定表', async () => {
  const dir = makeTempDir('statechart');
  try {
    writeFileSync(join(dir, 'model.mmd'), [
      'stateDiagram-v2',
      '  state "待支付" as unpaid',
      '  state "已支付" as paid',
      '  [*] --> unpaid',
      '  unpaid --> paid: Pay',
      '  class paid breaks'
    ].join('\n'));
    writeFileSync(join(dir, 'report.md'), [
      '### R1 breaks in paid',
      '1. Init -> unpaid',
      '2. Pay -> paid'
    ].join('\n'));
    writeFileSync(join(dir, 'decision-table.md'), [
      '| 编号 | 支付状态 | 重复请求 | 预期输出 | 级别 |',
      '| --- | --- | --- | --- | --- |',
      '| D1 | paid | 是 | 拒绝重复扣款 | P1 |',
      '| D2 | 证据不完整 | 任意 | Unknown | P1 |'
    ].join('\n'));

    const loaded = loadPlan(dir);
    assert.equal(loaded.adapter, 'statechart');
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.plan.pages.length, 0);
    assert.equal(loaded.spec.available, true);
    assert.equal(loaded.spec.businessFlow.status, 'projected');
    assert.equal(loaded.spec.businessFlow.counterexamples.length, 1);
    assert.equal(loaded.spec.decisionTables.length, 1);
    assert.equal(loaded.spec.decisionTables[0].rows.length, 2);

    const srv = await startLiveServer({ planPath: dir });
    try {
      const stateRes = await fetch(`${srv.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv.token } });
      const state = await stateRes.json();
      assert.equal(state.adapter, 'statechart');
      assert.equal(state.spec.decisionTables.length, 1);
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('audit 适配器：直挂 decisions.tsv + Attention，按行标记批注坐标并安全隔离证据预览', async () => {
  const dir = makeTempDir('audit');
  const outside = join(tmpdir(), `smyw-secret-${Date.now()}.txt`);
  try {
    mkdirSync(join(dir, 'evidence'), { recursive: true });
    writeFileSync(join(dir, 'evidence', 'slice1.diff'), '+ added guard\n');
    writeFileSync(outside, 'top-secret');
    writeFileSync(join(dir, 'decisions.tsv'), [
      'timestamp\tslice\tdecision\tstatus\treason\tevidence',
      '2026-12-13T08:00:00Z\tslice-1\t弹性 Spec 落地\tpass\t全量绿灯\tevidence/slice1.diff',
      '2026-12-13T08:30:00Z\tslice-2\t独立验真\tblock\t发现边界 P1\tevidence/slice1.diff'
    ].join('\n'));

    const loaded = loadPlan(join(dir, 'decisions.tsv'));
    assert.equal(loaded.adapter, 'audit');
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.audit.rows.length, 2);
    assert.equal(loaded.audit.attentionCount, 1);

    const srv = await startLiveServer({ planPath: join(dir, 'decisions.tsv') });
    try {
      const stateRes = await fetch(`${srv.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv.token } });
      const state = await stateRes.json();
      assert.equal(state.adapter, 'audit');
      assert.equal(state.audit.attentionCount, 1);

      const pageRes = await fetch(`${srv.baseUrl}/__smyw/local/morning-audit`);
      const html = await pageRes.text();
      assert.equal(pageRes.status, 200);
      assert.match(html, /data-smyw-id="row-1"/);
      assert.match(html, /data-smyw-id="row-2"/);
      assert.match(html, /\/__smyw\/inject\.js/);

      const evOk = await fetch(`${srv.baseUrl}/__smyw/evidence?path=evidence/slice1.diff`);
      assert.equal(evOk.status, 200);
      assert.equal(await evOk.text(), '+ added guard\n');

      const evEscape = await fetch(`${srv.baseUrl}/__smyw/evidence?path=${encodeURIComponent(outside)}`);
      assert.equal(evEscape.status, 403);
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { force: true });
  }
});

test('未知 --adapter 或空 decisions.tsv 显式 fail-close', () => {
  const dir = makeTempDir('bad');
  try {
    writeFileSync(join(dir, 'decisions.tsv'), '');
    assert.throws(() => loadPlan(dir, { adapter: 'unknown' }), /不支持的 --adapter/);
    const emptyAudit = loadPlan(join(dir, 'decisions.tsv'));
    assert.ok(emptyAudit.errors.length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
