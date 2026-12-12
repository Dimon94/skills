#!/usr/bin/env node
// Headless Chromium E2E regression tests for smyw browser runtime (shell.js + inject.js + serve.mjs).
// Zero external dependencies: drives Chromium over CDP using Node's built-in WebSocket.
//
// Covers regressions discovered during real-world usage:
// 1. Default editing mode mounts all secondary panel iframes without swallowing panel-mount clicks
// 2. Converting a card to modal survives subsequent main-page edits (no blank/collapsed modal)
// 3. Secondary panel text edits sync into 1:1 interactive preview
// 4. Drag-relinking a panel wire updates 1:1 runtime (old trigger muted, new trigger opens panel)
// 5. Trigger Router fallback portal (__smyw_present=1) opens & Esc closes portal before exiting 1:1
// 6. Entering & exiting 1:1 interactive mode keeps canvas wires intact; live wire layer survives redraw
// 7. Agent attach-edits toggle pill & edits_absorbed scrubs Undo/Redo history
// 8. Right inspector sidebar collapses/reopens in canvas & doc views and persists across reload
// 9. Spec Business Flow keeps multiple self-loop labels readable
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLiveServer } from '../scripts/serve.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exampleDir = join(root, 'examples/risk-console');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChromeBinary() {
  if (process.env.SMYW_CHROME && existsSync(process.env.SMYW_CHROME)) return process.env.SMYW_CHROME;
  const staticPaths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  for (const p of staticPaths) if (existsSync(p)) return p;
  for (const bin of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      const hit = execFileSync('which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (hit && existsSync(hit)) return hit;
    } catch {}
  }
  const cacheDirs = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright')
  ];
  for (const base of cacheDirs) {
    if (!existsSync(base)) continue;
    for (const ent of readdirSync(base)) {
      if (!ent.startsWith('chromium')) continue;
      const sub = join(base, ent);
      for (const child of readdirSync(sub)) {
        for (const name of ['chrome-headless-shell', 'chrome', 'Chromium.app/Contents/MacOS/Chromium']) {
          const cand = join(sub, child, name);
          if (existsSync(cand)) return cand;
        }
      }
    }
  }
  return null;
}

function fetchJson(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => {
      let b = '';
      r.on('data', (c) => { b += c; });
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

function getFreePort() {
  return new Promise((res, rej) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on('error', rej);
  });
}

const chromeBin = findChromeBinary();
if (!chromeBin) {
  if (process.argv.includes('--require-browser')) {
    console.error('✖ No Chromium/Chrome binary found (set SMYW_CHROME to override)');
    process.exit(1);
  }
  console.log('↷ Skipped browser E2E tests (no Chromium/Chrome binary found)');
  process.exit(0);
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('✔ ' + name);
  } catch (e) {
    console.error('✖ ' + name);
    console.error(e);
    process.exitCode = 1;
  }
}

const work = mkdtempSync(join(tmpdir(), 'smyw-browser-test-'));
cpSync(exampleDir, work, { recursive: true });
const planPath = join(work, 'plan.json');
const srv = await startLiveServer({ planPath, port: 0, driver: 'queue' });
const cdpPort = await getFreePort();
const chrome = spawn(chromeBin, [
  '--headless', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${cdpPort}`,
  '--window-size=1440,900',
  'about:blank'
], { stdio: 'ignore' });

let ws = null;
const runtimeExceptions = [];

try {
  let target = null;
  for (let i = 0; i < 50; i++) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${cdpPort}/json/list`);
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {}
    await sleep(120);
  }
  if (!target) throw new Error('Failed to connect to headless Chromium CDP');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 1;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message));
      else res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      runtimeExceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = msgId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expression) => {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await evalJs(expression)) return;
      await sleep(100);
    }
    assert.fail(`Browser did not reach: ${expression}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: srv.url });
  await sleep(2000);

  await test('Default edit mode mounts all secondary panel iframes without swallowing clicks', async () => {
    const res = await evalJs(`(() => {
      const st = window.smyw.state;
      const frames = [...document.querySelectorAll('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-panel]')];
      const mounted = frames.map((f) => {
        const root = f.contentDocument?.querySelector('[data-smyw-panel-keep="target"]');
        return { panel: f.dataset.smywPanel, hasRoot: !!root, len: root ? root.textContent.trim().length : 0 };
      });
      return { editing: st.editing, count: frames.length, mounted };
    })()`);
    assert.equal(res.editing, true);
    assert.equal(res.count, 4);
    for (const m of res.mounted) {
      assert.equal(m.hasRoot, true, `panel ${m.panel} did not mount`);
      assert.ok(m.len > 10, `panel ${m.panel} rendered empty`);
    }
  });

  await test('Converted modal stays populated after subsequent main-page edits', async () => {
    const res = await evalJs(`(async () => {
      const postFrom = (frame, msg) => frame.contentWindow.eval('window.parent.postMessage(' + JSON.stringify(msg) + ', "*")');
      const mainAfter = document.querySelector('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-page="risk-orders"]:not([data-smyw-panel])');
      const doc = mainAfter.contentDocument;
      const card = doc.querySelector('[data-smyw-id="chg-ai"]') || doc.querySelector('[data-smyw-id]');
      const cardSel = '[data-smyw-id="' + card.getAttribute('data-smyw-id') + '"]';

      postFrom(mainAfter, {
        type: 'smyw:edit-commit', op: 'convert', page: 'risk-orders', panel: '',
        target: { sel: cardSel }, kind: 'modal', label: '归因弹窗', trigger: '打开归因'
      });
      await new Promise((r) => setTimeout(r, 1500));

      const convOp = window.smyw.state.editOps.find((o) => o.op === 'convert');
      const convPanelId = convOp ? 'user-panel-' + convOp.id : null;
      const convFrame = document.querySelector('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-panel="' + convPanelId + '"]');
      const beforeLen = convFrame?.contentDocument?.querySelector('[data-smyw-panel-keep="target"]')?.textContent.trim().length || 0;

      // Trigger another edit on main page
      const titleEl = doc.querySelector('.ant-breadcrumb strong, th, button');
      const titleSel = titleEl.id ? '#' + titleEl.id : '.ant-breadcrumb strong';
      postFrom(mainAfter, {
        type: 'smyw:edit-commit', op: 'text', page: 'risk-orders', panel: '',
        target: { sel: titleSel }, from: titleEl.textContent.trim(), to: '新页面标题'
      });
      await new Promise((r) => setTimeout(r, 700));

      const afterLen = convFrame?.contentDocument?.querySelector('[data-smyw-panel-keep="target"]')?.textContent.trim().length || 0;
      window.smyw.doUndo();
      window.smyw.doUndo();
      await new Promise((r) => setTimeout(r, 300));
      return { convPanelId, beforeLen, afterLen, opsLeft: window.smyw.state.editOps.length };
    })()`);
    assert.ok(res.convPanelId);
    assert.ok(res.beforeLen > 10);
    assert.equal(res.afterLen, res.beforeLen);
    assert.equal(res.opsLeft, 0);
  });

  await test('Wire relink + panel text edit work live in 1:1 interactive preview & preserve canvas wires on exit', async () => {
    const res = await evalJs(`(async () => {
      const postFrom = (frame, msg) => frame.contentWindow.eval('window.parent.postMessage(' + JSON.stringify(msg) + ', "*")');
      const mainAfter = document.querySelector('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-page="risk-orders"]:not([data-smyw-panel])');
      const pnFrame = document.querySelector('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-page="risk-orders"][data-smyw-panel="panel-rules"]');
      const pnRoot = pnFrame.contentDocument.querySelector('[data-smyw-panel-keep="target"]');
      const pnTitle = pnRoot.querySelector('.ant-modal-title span, h3, strong') || pnRoot.firstElementChild;
      const pnTitleSel = pnTitle.id ? '#' + pnTitle.id : '.ant-modal-title span';

      // Edit text inside secondary panel
      postFrom(pnFrame, {
        type: 'smyw:edit-commit', op: 'text', page: 'risk-orders', panel: 'panel-rules',
        target: { sel: pnTitleSel }, from: pnTitle.textContent.trim(), to: 'RULES_EDITED_E2E'
      });
      // Relink panel-rules from #p-open-rules -> #p-switch
      postFrom(mainAfter, {
        type: 'smyw:relink-commit', panelId: 'panel-rules', sourcePage: 'risk-orders',
        selector: '#p-switch', text: '自动刷新', label: '#p-switch', locator: { sel: '#p-switch', text: '自动刷新' }
      });
      await new Promise((r) => setTimeout(r, 400));

      // Enter 1:1 interactive preview
      window.smyw.setMode('interact');
      await new Promise((r) => setTimeout(r, 1400));

      const ia = document.querySelector('#smyw-doc-layer iframe[data-smyw-interact="1"]');
      const isVis = (el) => {
        if (!el) return false;
        const cs = ia.contentWindow.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      };

      // Old trigger must be muted
      ia.contentDocument.querySelector('#p-open-rules').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 350));
      const oldOpened = isVis(ia.contentDocument.querySelector('#m-rules .ant-modal'));

      // New trigger opens modal with edited text
      ia.contentDocument.querySelector('#p-switch').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 700));
      const modalEl = ia.contentDocument.querySelector('#m-rules .ant-modal');
      const newOpened = isVis(modalEl);
      const hasEditedText = !!modalEl?.textContent.includes('RULES_EDITED_E2E');

      // Exit 1:1 mode back to canvas -> wires and live-wire layer must remain intact
      window.smyw.setMode('canvas');
      await new Promise((r) => setTimeout(r, 400));
      const staticWires = document.querySelectorAll('#cv-wire-static path').length;
      const liveG = document.getElementById('cv-wire-live');
      const sentinel = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      sentinel.id = 'test-live-sentinel';
      liveG.appendChild(sentinel);
      window.smyw.render();
      await new Promise((r) => setTimeout(r, 100));
      const liveSurvived = !!document.getElementById('test-live-sentinel');
      sentinel.remove();

      return { oldOpened, newOpened, hasEditedText, staticWires, liveSurvived };
    })()`);
    assert.equal(res.oldOpened, false);
    assert.equal(res.newOpened, true);
    assert.equal(res.hasEditedText, true);
    assert.equal(res.staticWires, 4);
    assert.equal(res.liveSurvived, true);
  });

  await test('Trigger Router fallback portal opens with __smyw_present=1 and Esc closes portal first', async () => {
    const res = await evalJs(`(async () => {
      window.smyw.setMode('interact');
      await new Promise((r) => setTimeout(r, 1200));
      const ia = document.querySelector('#smyw-doc-layer iframe[data-smyw-interact="1"]');
      ia.contentWindow.eval('window.parent.postMessage({ type: "smyw:route-portal", routeId: "r1", panelId: "panel-rules", page: "risk-orders" }, "*")');
      await new Promise((r) => setTimeout(r, 800));

      const portal = document.getElementById('smyw-ia-portal');
      const portalFrame = portal?.querySelector('iframe[data-smyw-portal="1"]');
      const portalSrc = portalFrame?.getAttribute('src') || '';
      const portalMounted = !!portalFrame?.contentDocument?.querySelector('[data-smyw-panel-keep="target"]');

      // First Escape closes portal ONLY (stays in interact mode)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      const portalAfterEsc1 = !!document.getElementById('smyw-ia-portal');
      const modeAfterEsc1 = window.smyw.state.mode;

      // Second Escape exits interact mode back to canvas
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      const modeAfterEsc2 = window.smyw.state.mode;

      return { portalSrc, portalMounted, portalAfterEsc1, modeAfterEsc1, modeAfterEsc2 };
    })()`);
    assert.match(res.portalSrc, /__smyw_present=1/);
    assert.equal(res.portalMounted, true);
    assert.equal(res.portalAfterEsc1, false);
    assert.equal(res.modeAfterEsc1, 'interact');
    assert.equal(res.modeAfterEsc2, 'canvas');
  });

  await test('Agent attach-edits toggle pill works and edits_absorbed scrubs Undo stack', async () => {
    const res = await evalJs(`(async () => {
      window.smyw.state.rightTab = 'agent';
      window.smyw.render();
      const pill = document.querySelector('.chat-ctx-pill');
      const pillBefore = pill?.textContent.trim() || '';
      pill?.click();
      await new Promise((r) => setTimeout(r, 80));
      const attachAfterClick = window.smyw.state.attachEdits;
      const pillAfter = document.querySelector('.chat-ctx-pill')?.textContent.trim() || '';

      // Re-enable attach and submit edits to live server
      document.querySelector('.chat-ctx-pill')?.click();
      const boot = JSON.parse(document.getElementById('smyw-boot').textContent);
      const ops = window.smyw.state.editOps.map((o) => ({ id: o.id, op: o.op, page: o.page }));
      await fetch('/__smyw/api/edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': boot.token },
        body: JSON.stringify({ ops })
      });
      await fetch('/__smyw/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': boot.token },
        body: JSON.stringify({ text: '落地这些修改', edits: ops })
      });
      await fetch('/__smyw/api/agent/next', { headers: { 'X-SMYW-Token': boot.token } });
      return { pillBefore, attachAfterClick, pillAfter, submittedIds: ops.map((o) => o.id) };
    })()`);
    assert.match(res.pillBefore, /附带 2 处编辑/);
    assert.equal(res.attachAfterClick, false);
    assert.match(res.pillAfter, /不附带编辑/);

    // Bump plan version on disk and reply -> triggers edits_absorbed SSE event
    const sp = JSON.parse(readFileSync(planPath, 'utf8'));
    sp.version = 2;
    writeFileSync(planPath, JSON.stringify(sp, null, 2));
    const replyRes = await fetch(srv.baseUrl + '/__smyw/api/agent/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': srv.token },
      body: JSON.stringify({ text: '已落地为 v2' })
    });
    const replyJson = await replyRes.json();
    assert.deepEqual(replyJson.absorbed, res.submittedIds);
    await sleep(600);

    // Undo after absorption must NOT resurrect absorbed edits!
    const afterAbsorb = await evalJs(`(() => {
      const beforeUndo = window.smyw.state.editOps.length;
      window.smyw.doUndo();
      const afterUndo = window.smyw.state.editOps.length;
      return { beforeUndo, afterUndo };
    })()`);
    assert.equal(afterAbsorb.beforeUndo, 0);
    assert.equal(afterAbsorb.afterUndo, 0);
  });

  await test('Right sidebar collapses/reopens in canvas view without header overflow and persists across reload', async () => {
    const waitFor = async (expression) => {
      for (let attempt = 0; attempt < 30; attempt++) {
        if (await evalJs(expression)) return;
        await sleep(100);
      }
      assert.fail(`Browser did not reach: ${expression}`);
    };

    await send('Page.navigate', { url: srv.url });
    await waitFor('!!document.getElementById("smyw-right-panel")');

    // Open zoom menu and verify header + tab bar controls stay inside #smyw-right-panel
    const beforeCollapse = await evalJs(`(() => {
      const panel = document.getElementById('smyw-right-panel');
      panel.querySelector('.zoom-btn')?.click();
      const head = panel.querySelector('.p-head');
      const collapseBtn = panel.querySelector('button[title="收起右侧检查器"]');
      const zoomBtn = panel.querySelector('.zoom-btn');
      const zoomMenuVisible = !!panel.querySelector('.zoom-menu');
      const pr = panel.getBoundingClientRect();
      const headControls = [...head.querySelectorAll('button')];
      const maxHeadRight = headControls.reduce((m, el) => Math.max(m, el.getBoundingClientRect().right), 0);
      const cr = collapseBtn?.getBoundingClientRect();
      const zr = zoomBtn?.getBoundingClientRect();
      return {
        hasCollapseBtn: !!collapseBtn,
        collapseInside: !!cr && cr.width > 0 && cr.right <= pr.right + 0.5,
        headOverflow: head.scrollWidth > head.clientWidth + 1 || maxHeadRight > pr.right + 0.5,
        zoomInside: !!zr && zr.width > 0 && zr.right <= pr.right + 0.5,
        zoomMenuVisible
      };
    })()`);
    assert.equal(beforeCollapse.hasCollapseBtn, true, 'collapse button missing in canvas mode');
    assert.equal(beforeCollapse.collapseInside, true, 'collapse button clipped outside right panel');
    assert.equal(beforeCollapse.headOverflow, false, 'right panel header overflows horizontally');
    assert.equal(beforeCollapse.zoomInside, true, 'zoom button clipped outside right panel');
    assert.equal(beforeCollapse.zoomMenuVisible, true, 'zoom menu did not open');

    // Click collapse button -> right panel collapses, reopen pill appears, zoom menu closes, .app gets r-off
    const afterCollapse = await evalJs(`(() => {
      const panel = document.getElementById('smyw-right-panel');
      panel.querySelector('button[title="收起右侧检查器"]').click();
      const reopen = document.getElementById('smyw-right-reopen');
      return {
        collapsed: panel.classList.contains('collapsed'),
        rOff: document.querySelector('.app').classList.contains('r-off'),
        reopenVisible: getComputedStyle(reopen).display !== 'none',
        zoomMenuStillOpen: !!panel.querySelector('.zoom-menu')
      };
    })()`);
    assert.equal(afterCollapse.collapsed, true);
    assert.equal(afterCollapse.rOff, true);
    assert.equal(afterCollapse.reopenVisible, true);
    assert.equal(afterCollapse.zoomMenuStillOpen, false);

    // Reload page -> collapsed state persists
    await send('Page.reload');
    await waitFor('!!document.getElementById("smyw-right-panel")');
    const afterReloadCollapsed = await evalJs(`(() => {
      const panel = document.getElementById('smyw-right-panel');
      const reopen = document.getElementById('smyw-right-reopen');
      return {
        collapsed: panel.classList.contains('collapsed'),
        rOff: document.querySelector('.app').classList.contains('r-off'),
        reopenVisible: getComputedStyle(reopen).display !== 'none'
      };
    })()`);
    assert.equal(afterReloadCollapsed.collapsed, true, 'collapsed state did not persist across reload');
    assert.equal(afterReloadCollapsed.rOff, true);
    assert.equal(afterReloadCollapsed.reopenVisible, true);

    // Entering 1:1 interact mode hides reopen pill; returning to canvas shows it again
    const interactCheck = await evalJs(`(async () => {
      window.smyw.setMode('interact');
      await new Promise((r) => setTimeout(r, 150));
      const reopenInInteract = getComputedStyle(document.getElementById('smyw-right-reopen')).display !== 'none';
      window.smyw.setMode('canvas');
      await new Promise((r) => setTimeout(r, 150));
      const reopenBackCanvas = getComputedStyle(document.getElementById('smyw-right-reopen')).display !== 'none';
      return { reopenInInteract, reopenBackCanvas };
    })()`);
    assert.equal(interactCheck.reopenInInteract, false);
    assert.equal(interactCheck.reopenBackCanvas, true);

    // Click reopen pill -> expands right panel and persists expanded state across reload
    const afterReopen = await evalJs(`(() => {
      document.getElementById('smyw-right-reopen').click();
      const panel = document.getElementById('smyw-right-panel');
      const reopen = document.getElementById('smyw-right-reopen');
      return {
        collapsed: panel.classList.contains('collapsed'),
        rOff: document.querySelector('.app').classList.contains('r-off'),
        reopenVisible: getComputedStyle(reopen).display !== 'none'
      };
    })()`);
    assert.equal(afterReopen.collapsed, false);
    assert.equal(afterReopen.rOff, false);
    assert.equal(afterReopen.reopenVisible, false);

    await send('Page.reload');
    await waitFor('!!document.getElementById("smyw-right-panel")');
    const afterReloadExpanded = await evalJs(`document.getElementById('smyw-right-panel').classList.contains('collapsed')`);
    assert.equal(afterReloadExpanded, false, 'expanded state did not persist across reload');
  });

  await test('Manual review copies current feedback, expires old comments and confirms the new version', async () => {
    const dir = join(work, 'manual-review');
    cpSync(exampleDir, dir, { recursive: true });
    const manualPlan = join(dir, 'plan.json');
    const manual = await startLiveServer({ planPath: manualPlan, port: 0 });
    const reviewText = () => evalJs(`document.getElementById('smyw-doc-scroll').innerText`);
    const confirmReview = () => evalJs(`document.querySelector('.doc-bar #live-approve-btn').click()`);
    const feedback = () => evalJs(`(async () => {
      let copied;
      navigator.clipboard.writeText = async (value) => { copied = value; };
      [...document.querySelectorAll('.doc-bar button')]
        .find((b) => b.textContent.trim() === '复制 Markdown').click();
      return copied;
    })()`);
    try {
      await send('Page.navigate', { url: manual.url });
      await waitFor('window.smyw?.plan?.version === 1');
      await evalJs(`(() => {
        const button = (label) => [...document.querySelectorAll('button')]
          .find((b) => b.textContent.trim() === label);
        [...document.querySelectorAll('button .r-txt')]
          .find((el) => el.textContent.includes('AI 风险归因摘要'))
          .closest('button').click();
        button('批注').click();
        const input = document.querySelector('textarea[placeholder="写下具体修改意见…"]');
        input.value = 'v1 回执栏需要短句';
        input.dispatchEvent(new Event('input'));
        button('添加批注').click();
        window.smyw.setTab('feedback');
      })()`);
      assert.match(await reviewText(), /v1 回执栏需要短句/);
      const copiedV1 = await feedback();
      manual.reloadFromDisk();
      assert.match(await reviewText(), /v1 回执栏需要短句/);
      await confirmReview();
      await waitFor(`document.querySelector('.doc-bar #live-approve-btn')?.textContent === '已确认'`);

      const next = JSON.parse(readFileSync(manualPlan, 'utf8'));
      next.version = 2;
      writeFileSync(manualPlan, JSON.stringify(next));
      await waitFor('window.smyw?.plan?.version === 2');
      assert.doesNotMatch(await reviewText(), /v1 回执栏需要短句/);
      assert.match(copiedV1, /v1 回执栏需要短句/);
      assert.equal(await evalJs(`document.querySelector('.doc-bar #live-approve-btn').disabled`), false);
      assert.doesNotMatch(await feedback(), /v1 回执栏需要短句/);
      await evalJs('window.smyw.doUndo()');
      assert.doesNotMatch(await feedback(), /v1 回执栏需要短句/);

      await send('Page.reload');
      await waitFor('window.smyw?.plan?.version === 2');
      await evalJs("window.smyw.setTab('feedback')");
      assert.doesNotMatch(await feedback(), /v1 回执栏需要短句/);
      assert.equal(await evalJs(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Agent')`), false);
      await confirmReview();
      await waitFor(`document.querySelector('.doc-bar #live-approve-btn')?.textContent === '已确认'`);
      const receipt = readFileSync(join(manual.inboxDir, 'approved-v2.md'), 'utf8');
      assert.match(receipt, /^# 方案已确认 \(v2\)/);
      assert.doesNotMatch(receipt, /v1 回执栏需要短句/);
    } finally {
      manual.server.closeAllConnections();
      await manual.close();
    }
  });

  await test('Spec 合同默认可读全文，换版和单改正文后不残留旧稿', async () => {
    const dir = join(work, 'spec-review');
    mkdirSync(dir);
    const planPath = join(dir, 'plan.json');
    const draft = join(dir, 'spec-draft.md');
    const writePlan = version => writeFileSync(planPath, JSON.stringify({
      version, title: '独立验证', pages: [], questions: version === 1
        ? ['整批耗时上限？', '已有失败怎么办？'] : [{ id: 'q1', q: '是否继续？', options: ['继续', '暂停'] }],
    }));
    const original = [
      '## Problem Statement', '检查容易漏跑。', '## Solution', '冻结清单。',
      '## Implementation Decisions', '保留 <sample> & 原文。', '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |', '|---|---|---|---|---|---|---|',
      '| S1 | T1 | 有两项 | 执行 | 均通过 | 已确认清单 | CLI |',
      '## Further Notes', '保留末段。'
    ].join('\n');
    writePlan(1);
    writeFileSync(draft, original);
    const live = await startLiveServer({ planPath, port: 0 });
    try {
      await send('Page.navigate', { url: live.url });
      await waitFor(`location.href === ${JSON.stringify(live.url)} && !!document.querySelector('#smyw-doc-scroll')`);
      const text = `document.querySelector('#smyw-doc-scroll').innerText`;
      assert.ok((await evalJs(text)).includes(original), '首屏 Spec 合同漏了原文');
      await evalJs(`window.smyw.setTab('feedback')`);
      assert.deepEqual(await evalJs(`[...document.querySelectorAll('.dq-q')].map(e => e.innerText)`),
        ['整批耗时上限？', '已有失败怎么办？']);
      for (const reply of ['九成', '交回确认']) {
        await evalJs(`document.querySelector('.dq-more').click()`);
        await evalJs(`{
          const input = [...document.querySelectorAll('.dq-custom input')].at(-1);
          input.value = ${JSON.stringify(reply)};
          input.dispatchEvent(new Event('input'));
        }`);
      }
      const feedback = await evalJs(`document.getElementById('smyw-fb-out').value`);
      assert.ok(feedback.includes('**整批耗时上限？** → 九成'));
      assert.ok(feedback.includes('**已有失败怎么办？** → 交回确认'));
      await evalJs(`window.smyw.setTab('spec')`);
      writeFileSync(draft, '## Solution\n分批验证。');
      writePlan(2);
      await waitFor('window.smyw.plan.version === 2');
      assert.match(await evalJs(text), /分批验证/);
      assert.doesNotMatch(await evalJs(text), /保留末段/);
      writeFileSync(draft, '## Solution\n取消整批。');
      await waitFor(`${text}.includes('取消整批。')`);
      assert.doesNotMatch(await evalJs(text), /分批验证/);
      await evalJs(`window.smyw.setTab('feedback')`);
      assert.equal(await evalJs(`document.querySelector('.dq-q').innerText`), '是否继续？');
      assert.deepEqual(await evalJs(`[...document.querySelectorAll('.dq-opts button')].map(e => e.innerText)`), ['继续', '暂停']);
    } finally {
      live.server.closeAllConnections();
      await live.close();
    }
  });

  await test('Spec Business Flow separates self-loop labels and preserves their full hover text', async () => {
    const dir = join(work, 'spec-flow');
    mkdirSync(dir);
    const planPath = join(dir, 'plan.json');
    const transitions = [
      'T1 用户切换设置并完成保存',
      'T2 上游更新后自动同步所有设置 [更新成功]'
    ];
    writeFileSync(planPath, JSON.stringify({ id: 'spec-flow', title: '状态图', version: 1, pages: [] }));
    writeFileSync(join(dir, 'spec-draft.md'), [
      '## Business Flow', '```mermaid', 'stateDiagram-v2',
      ...transitions.map((text) => `  active --> active: ${text}`), '```'
    ].join('\n'));
    const spec = await startLiveServer({ planPath, port: 0 });
    try {
      await send('Page.navigate', { url: spec.url });
      await waitFor(`!!document.querySelector('svg[aria-label="业务流程图"]')`);
      const labels = await evalJs(`(async () => {
        await document.fonts.ready;
        return [...document.querySelectorAll('svg[aria-label="业务流程图"] g > text')]
          .filter((label) => /^T[12] /.test(label.textContent))
          .map((label) => {
            const { top, bottom } = label.getBoundingClientRect();
            return { top, bottom, title: label.parentElement.querySelector('title')?.textContent };
          });
      })()`);
      assert.deepEqual(labels.map((label) => label.title), transitions);
      assert.ok(labels[0].bottom <= labels[1].top, 'self-loop transition labels overlap');
    } finally {
      spec.server.closeAllConnections();
      await spec.close();
    }
  });

  assert.deepEqual(runtimeExceptions, [], 'Uncaught browser runtime exceptions occurred');
  ws.close();
} finally {
  chrome.kill('SIGKILL');
  await srv.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\nPassed ${passed}/9 browser E2E regression tests.`);
