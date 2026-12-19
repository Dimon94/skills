import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlan } from '../scripts/lib.mjs';
import { extractPrototypeVariants, extractPrototypeViews, extractPrototypeControls, detectCollapsedInteractiveUi } from '../scripts/adapters.mjs';
import { startLiveServer } from '../scripts/serve.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

test('statechart 适配器：tla-ts 产物目录（含 chart.html）按状态图挂载并投影反例', () => {
  const dir = makeTempDir('tla-ts');
  try {
    writeFileSync(join(dir, 'chart.html'), '<html><body><div data-state="s0"></div><div data-state="s1"></div></body></html>');
    writeFileSync(join(dir, 'chart.mmd'), [
      'stateDiagram-v2',
      '  state "Count 0" as s0',
      '  state "Too many" as s1',
      '  [*] --> s0',
      '  s0 --> s1: inc',
      '  class s1 breaks'
    ].join('\n'));
    writeFileSync(join(dir, 'report.md'), [
      '# Counter',
      '',
      '1 rule breaks: small.',
      '',
      '## small',
      '',
      '1. Count 0 (count = 0)',
      '2. Too many (count = 3)',
      '',
      '## Hidden steps',
      '',
      '- tick'
    ].join('\n'));

    const loaded = loadPlan(dir);
    assert.equal(loaded.adapter, 'statechart');
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.spec.businessFlow.status, 'projected');
    assert.deepEqual(loaded.spec.businessFlow.counterexamples.map((t) => [t.rule, t.steps.length]), [['small', 2]]);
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

test('prototype 适配器：识别 $prototype/UI.md 的 VARIANTS 数组与 ?variant=A|B|C 注释并保留方案名', async () => {
  const dir = makeTempDir('proto-ui-md');
  try {
    writeFileSync(
      join(dir, 'index.html'),
      [
        '<!doctype html><html><head><title>选词漏斗原型</title></head><body>',
        '<!-- Three variants switched via ?variant=A|B|C -->',
        '<script>',
        'const VARIANTS = [',
        "  { key: 'A', name: 'A (经营矩阵总览)' },",
        "  { key: 'B', name: 'B (漏斗工作台 + 标签页)' },",
        "  { key: 'C', name: 'C (双栏分屏：队列 + 配额轨)' }",
        '];',
        '</script></body></html>'
      ].join('\n')
    );
    const loaded = loadPlan(dir, { adapter: 'prototype' });
    assert.equal(loaded.adapter, 'prototype');
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.plan.pages.length, 3);
    assert.deepEqual(loaded.plan.pages.map((p) => p.id), ['index-a', 'index-b', 'index-c']);
    assert.deepEqual(loaded.plan.pages.map((p) => p.variant), ['A', 'B', 'C']);
    assert.deepEqual(loaded.plan.pages.map((p) => p.name), [
      'A (经营矩阵总览)',
      'B (漏斗工作台 + 标签页)',
      'C (双栏分屏：队列 + 配额轨)'
    ]);
    assert.deepEqual(loaded.plan.pages.map((p) => p.path), [
      '/index.html?variant=A',
      '/index.html?variant=B',
      '/index.html?variant=C'
    ]);

    const srv = await startLiveServer({ planPath: dir, adapter: 'prototype' });
    try {
      const shellRes = await fetch(`${srv.baseUrl}/__smyw/`);
      const shellHtml = await shellRes.text();
      assert.equal(shellRes.status, 200);
      assert.match(shellHtml, /index-a/);
      assert.match(shellHtml, /index-b/);
      assert.match(shellHtml, /index-c/);

      const pageRes = await fetch(`${srv.baseUrl}/__smyw/local/index-b?variant=B`);
      assert.equal(pageRes.status, 200);
      assert.match(await pageRes.text(), /\/__smyw\/inject\.js/);

      const aprRes = await fetch(`${srv.baseUrl}/__smyw/api/approve`, {
        method: 'POST',
        headers: { 'X-SMYW-Token': srv.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: 1,
          feedbackMarkdown: '## 选定原型方案\n- 最终选择：方案 C',
          selectedPrototype: { mode: 'single', pageId: 'index-c', variant: 'C', label: 'C (双栏分屏：队列 + 配额轨)', note: '队列与配额同屏更直观' }
        })
      });
      const apr = await aprRes.json();
      assert.equal(apr.ok, true);
      const baseline = JSON.parse(readFileSync(apr.baselineFile, 'utf8'));
      assert.deepEqual(baseline.selectedPrototype, {
        mode: 'single',
        pageId: 'index-c',
        variant: 'C',
        label: 'C (双栏分屏：队列 + 配额轨)',
        note: '队列与配额同屏更直观'
      });
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractPrototypeVariants：覆盖管道枚举、字符串数组、includes、switch 与 data-variant-label', () => {
  assert.deepEqual(
    extractPrototypeVariants('<!-- ?variant=A|B|C -->'),
    [{ key: 'A', label: '' }, { key: 'B', label: '' }, { key: 'C', label: '' }]
  );
  assert.deepEqual(
    extractPrototypeVariants(`<script>const prototypeVariants = ['compact', 'split', 'board'];</script>`),
    [{ key: 'compact', label: '' }, { key: 'split', label: '' }, { key: 'board', label: '' }]
  );
  assert.deepEqual(
    extractPrototypeVariants(`<script>let cur = ['X', 'Y'].includes(params.get('variant')) ? params.get('variant') : 'X';</script>`),
    [{ key: 'X', label: '' }, { key: 'Y', label: '' }]
  );
  assert.deepEqual(
    extractPrototypeVariants(`<script>switch (variant) { case '1': break; case '2': break; }</script>`),
    [{ key: '1', label: '' }, { key: '2', label: '' }]
  );
  assert.deepEqual(
    extractPrototypeVariants(`<button data-variant="A" data-variant-label="紧凑视图">A</button><button data-variant="B" data-variant-label="分栏视图">B</button>`),
    [{ key: 'A', label: '紧凑视图' }, { key: 'B', label: '分栏视图' }]
  );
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

test('prototype 版本管理：按 HTML 内容变化自动递增、重复重载与重启幂等、支持 meta 显式覆写并刷新基线哈希', async () => {
  const dir = makeTempDir('proto-version');
  const htmlPath = join(dir, 'index.html');
  try {
    writeFileSync(htmlPath, '<!doctype html><html><head><title>原型</title></head><body><h1>v1</h1></body></html>');

    const checkOnly = loadPlan(dir, { adapter: 'prototype' });
    assert.equal(checkOnly.plan.version, 1);
    assert.equal(existsSync(join(dir, '.smyw-version.json')), false);

    const srv1 = await startLiveServer({ planPath: dir, adapter: 'prototype' });
    try {
      const s1 = await (await fetch(`${srv1.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv1.token } })).json();
      assert.equal(s1.version, 1);

      const shellJs = await (await fetch(`${srv1.baseUrl}/__smyw/shell.js`)).text();
      assert.match(shellJs, /落实到原型 HTML 文件/);

      const sameReload = srv1.reloadFromDisk('watch');
      assert.equal(sameReload.ok, true);
      assert.equal(sameReload.version, 1);

      writeFileSync(htmlPath, '<!doctype html><html><head><title>原型</title></head><body><h1>v2 layout</h1></body></html>');
      const bumped = srv1.reloadFromDisk('watch');
      assert.equal(bumped.ok, true);
      assert.equal(bumped.version, 2);

      const dupWatch = srv1.reloadFromDisk('watch');
      assert.equal(dupWatch.version, 2);

      const aprRes = await fetch(`${srv1.baseUrl}/__smyw/api/approve`, {
        method: 'POST',
        headers: { 'X-SMYW-Token': srv1.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 2, feedbackMarkdown: '确认 v2' })
      });
      const apr = await aprRes.json();
      assert.equal(apr.ok, true);
      assert.match(apr.baselineFile, /visual-baseline-v2\.json$/);
      const baseline = JSON.parse(readFileSync(apr.baselineFile, 'utf8'));
      assert.equal(baseline.version, 2);
      assert.notEqual(baseline.pages[0].sha256, checkOnly.baselineInputs[0].sha256);
    } finally {
      await srv1.close();
    }

    const srv2 = await startLiveServer({ planPath: dir, adapter: 'prototype' });
    try {
      const s2 = await (await fetch(`${srv2.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv2.token } })).json();
      assert.equal(s2.version, 2);

      writeFileSync(
        htmlPath,
        '<!doctype html><html><head><meta content="5" name="smyw-version"><title>原型</title></head><body><h1>explicit v5</h1></body></html>'
      );
      const explicitReload = srv2.reloadFromDisk('watch');
      assert.equal(explicitReload.version, 5);

      writeFileSync(htmlPath, '<!doctype html><html><head><title>原型</title></head><body><h1>auto v6</h1></body></html>');
      const nextAuto = srv2.reloadFromDisk('watch');
      assert.equal(nextAuto.version, 6);
    } finally {
      await srv2.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('plan 适配器：送审改写 plan.json 后旧确认失效，确认按钮重新可点', async () => {
  const dir = join(makeTempDir('rebind'), 'compare');
  mkdirSync(dir);
  const planFile = join(dir, 'plan.json');
  const plan = { title: '送审对比', summary: 's', version: 1, pages: [],
    backend: [{ id: 'b1', kind: 'service', title: '站点归属', items: [{ kind: 'function', name: 'bind' }] }] };
  writeFileSync(planFile, JSON.stringify(plan));
  const srv = await startLiveServer({ planPath: planFile });
  const live = async () => (await fetch(`${srv.baseUrl}/__smyw/api/state`, { headers: { 'X-SMYW-Token': srv.token } })).json();
  const state = async () => (await live()).approved;
  try {
    const apr = await fetch(`${srv.baseUrl}/__smyw/api/approve`, {
      method: 'POST', headers: { 'X-SMYW-Token': srv.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, feedbackMarkdown: '送审前确认' })
    });
    assert.equal((await apr.json()).ok, true);
    assert.equal(await state(), true);
    // autopilot 送审时把 head/planDigest 绑进 plan.json，版本号不变
    writeFileSync(planFile, JSON.stringify({ ...plan, head: 'a'.repeat(40) }, null, 2) + '\n');
    srv.reloadFromDisk('watch');
    assert.equal(await state(), false, '送审前的确认不得锁住送审后的确认按钮');
    assert.equal((await live()).approvalState, 'stale');
    writeFileSync(join(dir, '.live-inbox', 'approved-v1.md'), '# 方案已确认 (v1)\n');
    assert.deepEqual([await state(), (await live()).approvalState], [false, 'legacy'], '旧格式确认须显式提示重新确认');
  } finally {
    await srv.close();
    rmSync(join(dir, '..'), { recursive: true, force: true });
  }
});

test('daemon：已运行的服务代码版本落后时，按原端口换新进程，同版本则复用', async () => {
  const dir = makeTempDir('skew');
  const planFile = join(dir, 'plan.json');
  writeFileSync(planFile, JSON.stringify({ title: '升级', summary: 's', version: 1, pages: [], backend: [{ id: 'b1', kind: 'service', title: '服务', items: [{ kind: 'function', name: 'f' }] }] }));
  const serve = fileURLToPath(new URL('../scripts/serve.mjs', import.meta.url));
  const liveFile = join(dir, '.live.json');
  const start = () => { execFileSync(process.execPath, [serve, planFile, '--daemon']); return JSON.parse(readFileSync(liveFile, 'utf8')); };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  let current;
  try {
    const first = start();
    assert.equal(start().pid, first.pid, '同版本复用');
    writeFileSync(liveFile, JSON.stringify({ ...first, codeVersion: undefined }));
    current = start();
    assert.notEqual(current.pid, first.pid);
    assert.equal(current.port, first.port, '升级保留端口，已打开的页面地址不变');
    assert.ok(current.codeVersion);
    assert.equal(alive(first.pid), false, '旧进程须退出');
  } finally {
    if (current) process.kill(current.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prototype 适配器：通过 smyw-views 构建主页面 + 多级 Wireflow panels[] 树与 changes[]', async () => {
  const dir = makeTempDir('proto-views');
  try {
    writeFileSync(
      join(dir, 'index.html'),
      [
        '<!doctype html><html><head><title>分栏 Dock 原型</title></head><body>',
        '<div role="dialog" id="roster" style="display:none">Roster</div>',
        '<button id="open-roster">Open Roster</button>',
        '<button data-preset="5">5 Bots</button><button data-preset="12">12 Bots</button><button data-preset="20">20 Bots</button>',
        '<script type="application/json" id="smyw-views">',
        JSON.stringify([
          {
            id: 'main',
            name: '12 Bots · 主工作台默认态',
            query: 'preset=12',
            viewport: 960,
            changes: [{ id: 'chg-dock', type: 'added', title: '无装饰左动右叠分栏 Dock' }],
            panels: [
              {
                id: 'roster',
                name: 'Bot 名册搜索弹层',
                kind: 'popover',
                fromSelector: '#open-roster',
                triggerLabel: '点击 Open Roster',
                query: 'preset=12&roster=open',
                extract: '#roster',
                width: 360
              },
              {
                id: 'roster-running',
                name: '名册 · Running 筛选',
                kind: 'state',
                parent: 'roster',
                fromSelector: '[data-rfilter="running"]',
                triggerLabel: '切 Running Tab',
                query: 'preset=12&roster=open&rfilter=running',
                extract: '#roster',
                width: 360
              },
              {
                id: 'scale-20',
                name: '20 Bots · 满载溢出态',
                kind: 'state',
                fromSelector: '[data-preset="20"]',
                triggerLabel: '切换 20 Bots',
                query: 'preset=20',
                width: 860
              }
            ]
          }
        ]),
        '</script>',
        '<script>const p = new URLSearchParams(location.search); document.body.dataset.active = p.get("preset") || "12";</script>',
        '</body></html>'
      ].join('\n')
    );

    const parsed = extractPrototypeViews(readFileSync(join(dir, 'index.html'), 'utf8'));
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.views.length, 1);
    assert.equal(parsed.views[0].panels.length, 3);

    const loaded = loadPlan(dir, { adapter: 'prototype' });
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.plan.pages.length, 1);
    assert.equal(loaded.plan.pages[0].id, 'index-main');
    assert.equal(loaded.plan.pages[0].path, '/index.html?preset=12');
    assert.equal(loaded.plan.pages[0].viewport, 960);
    assert.equal(loaded.plan.pages[0].changes.length, 1);
    assert.equal(loaded.plan.pages[0].panels.length, 3);
    assert.equal(loaded.plan.pages[0].panels[1].parent, 'roster');

    const srv = await startLiveServer({ planPath: dir, adapter: 'prototype' });
    try {
      const shellRes = await fetch(`${srv.baseUrl}/__smyw/`);
      const shellHtml = await shellRes.text();
      assert.equal(shellRes.status, 200);
      assert.match(shellHtml, /index-main/);
      assert.match(shellHtml, /roster-running/);

      const shellJs = await (await fetch(`${srv.baseUrl}/__smyw/shell.js`)).text();
      assert.match(shellJs, /panel\.query/);

      const pageRes = await fetch(`${srv.baseUrl}/__smyw/local/index-main/index.html?preset=20`);
      assert.equal(pageRes.status, 200);
      assert.match(await pageRes.text(), /\/__smyw\/inject\.js/);
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prototype 适配器：smyw-views 非法 JSON、平铺无 Wireflow、悬空/成环 parent 或缺触发器时 fail-close', () => {
  const dir = makeTempDir('proto-views-bad');
  try {
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html><body><script type="application/json" id="smyw-views">{bad json</script></body></html>'
    );
    const badJson = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(badJson.errors.some((e) => /smyw-views.*JSON/i.test(e)));

    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html><body><script type="application/json" id="smyw-views">[{"id":"dup","name":"A"},{"id":"dup","name":"B"}]</script></body></html>'
    );
    const dupId = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(dupId.errors.some((e) => /重复/.test(e)));

    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html><body><script type="application/json" id="smyw-views">[{"id":"a","name":"A","query":"state=a"},{"id":"b","name":"B","query":"state=b"}]</script></body></html>'
    );
    const noQueryReader = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(noQueryReader.errors.some((e) => /URLSearchParams|location\.search/.test(e)));

    const flatDump = [
      '<!doctype html><html><body><script type="application/json" id="smyw-views">',
      JSON.stringify([
        { id: 'v1', name: '态1', query: 's=1' },
        { id: 'v2', name: '态2', query: 's=2' },
        { id: 'v3', name: '态3', query: 's=3' },
        { id: 'v4', name: '态4', query: 's=4' }
      ]),
      '</script><script>new URLSearchParams(location.search);</script></body></html>'
    ].join('');
    writeFileSync(join(dir, 'index.html'), flatDump);
    const flatRes = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(flatRes.errors.some((e) => /平铺|panels\[\]/.test(e)));

    const badPanels = [
      '<!doctype html><html><body><script type="application/json" id="smyw-views">',
      JSON.stringify([
        {
          id: 'main',
          name: '主页',
          panels: [
            { id: 'p1', name: '缺触发器', query: 's=1' },
            { id: 'p2', name: '成环A', parent: 'p3', fromSelector: '#a', triggerLabel: 'A', afterAction: 'click:#a' },
            { id: 'p3', name: '成环B', parent: 'p2', fromSelector: '#b', triggerLabel: 'B', afterAction: 'click:#b' }
          ]
        }
      ]),
      '</script><script>new URLSearchParams(location.search);</script></body></html>'
    ].join('');
    writeFileSync(join(dir, 'index.html'), badPanels);
    const panelErr = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(panelErr.errors.some((e) => /fromSelector/.test(e)));
    assert.ok(panelErr.errors.some((e) => /循环/.test(e)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prototype 适配器：含隐藏弹窗或交互多态却折叠为单画板时 fail-close，smyw-single-view 可显式豁免', () => {
  const dir = makeTempDir('proto-collapsed');
  try {
    const collapsedHtml = [
      '<!doctype html><html><head><title>单画板多交互</title></head><body>',
      '<button data-preset="5">5</button><button data-preset="12">12</button><button data-preset="20">20</button>',
      '<div class="roster" role="dialog" style="display:none">Roster</div>',
      '</body></html>'
    ].join('\n');
    assert.ok(detectCollapsedInteractiveUi(collapsedHtml).length >= 2);

    writeFileSync(join(dir, 'index.html'), collapsedHtml);
    const blocked = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(blocked.errors.some((e) => /smyw-views/.test(e)));

    const stateOnlyHtml = [
      '<!doctype html><html><body>',
      '<button data-state="idle">idle</button><button data-state="thinking">thinking</button><button data-state="error">error</button>',
      '</body></html>'
    ].join('\n');
    writeFileSync(join(dir, 'index.html'), stateOnlyHtml);
    const blockedState = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(blockedState.errors.some((e) => /data-state/.test(e)));

    const optOutHtml = stateOnlyHtml.replace('<body>', '<head><meta name="smyw-single-view" content="true"></head><body>');
    writeFileSync(join(dir, 'index.html'), optOutHtml);
    const allowed = loadPlan(dir, { adapter: 'prototype' });
    assert.deepEqual(allowed.errors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prototype 适配器：解析 smyw-controls、拦截指向 Preview Chrome 的 Wireflow，并验证壳层与 inject.js 隔离契约', async () => {
  const dir = makeTempDir('proto-controls');
  try {
    writeFileSync(
      join(dir, 'index.html'),
      [
        '<!doctype html><html><head><title>纯净设计面</title></head><body>',
        '<div class="bar" data-smyw-chrome>',
        '  <button data-preset="5">5</button><button data-preset="12">12</button><button data-preset="20">20</button>',
        '  <button id="btn-quiet">Quiet</button>',
        '</div>',
        '<main class="frame">',
        '  <button id="btn-open-roster">Open Roster</button>',
        '  <div id="roster" role="dialog" style="display:none">Roster</div>',
        '</main>',
        '<script type="application/json" id="smyw-controls">',
        JSON.stringify([
          { id: 'preset', label: '规模压测', kind: 'select', param: 'preset', default: '12', options: [{ value: '5', label: '5 Bots' }, { value: '12', label: '12 Bots' }, { value: '20', label: '20 Bots' }] },
          { id: 'reduced', label: '降级动效', kind: 'toggle', param: 'reduced', onValue: '1', offValue: '0', default: '0' },
          { id: 'quiet', label: 'Quiet Run', kind: 'action', action: 'click:#btn-quiet' }
        ]),
        '</script>',
        '<script type="application/json" id="smyw-views">',
        JSON.stringify([
          {
            id: 'main',
            name: '主工作台',
            panels: [
              { id: 'roster', name: '名册浮层', kind: 'popover', fromSelector: '#btn-open-roster', triggerLabel: '打开名册', query: 'roster=open', extract: '#roster', width: 360 }
            ]
          }
        ]),
        '</script>',
        '<script>new URLSearchParams(location.search);</script>',
        '</body></html>'
      ].join('\n')
    );

    const ctrl = extractPrototypeControls(readFileSync(join(dir, 'index.html'), 'utf8'));
    assert.deepEqual(ctrl.errors, []);
    assert.equal(ctrl.controls.length, 3);

    const loaded = loadPlan(dir, { adapter: 'prototype' });
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.plan.controls.length, 3);

    const srv = await startLiveServer({ planPath: dir, adapter: 'prototype' });
    try {
      const shellHtml = await (await fetch(`${srv.baseUrl}/__smyw/`)).text();
      assert.match(shellHtml, /\/__smyw\/shell\.js\?v=/);
      assert.match(shellHtml, /\/__smyw\/shell\.css\?v=/);

      const injectJs = await (await fetch(`${srv.baseUrl}/__smyw/inject.js`)).text();
      assert.match(injectJs, /\[data-smyw-chrome\]/);
      assert.match(injectJs, /\[data-smyw-panel-keep="ancestor"\]\s*>\s*\*:not\(\[data-smyw-panel-keep\]\)/);
      assert.match(injectJs, /smyw:run-action/);
    } finally {
      await srv.close();
    }

    // 反例：Wireflow 的 fromSelector 指向 data-smyw-chrome 内部控件必须 fail-close
    const badChromeWire = [
      '<!doctype html><html><body>',
      '<div class="bar" data-smyw-chrome><button id="btn-debug-20" data-preset="20">20</button></div>',
      '<main><button id="real-btn">Real</button></main>',
      '<script type="application/json" id="smyw-views">',
      JSON.stringify([
        {
          id: 'main',
          name: '主工作台',
          panels: [
            { id: 'p20', name: '20 Bots', kind: 'state', fromSelector: '#btn-debug-20', triggerLabel: '切20', query: 'preset=20' }
          ]
        }
      ]),
      '</script><script>new URLSearchParams(location.search);</script></body></html>'
    ].join('\n');
    writeFileSync(join(dir, 'index.html'), badChromeWire);
    const blocked = loadPlan(dir, { adapter: 'prototype' });
    assert.ok(blocked.errors.some((e) => /Preview Chrome|data-smyw-chrome/.test(e)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
