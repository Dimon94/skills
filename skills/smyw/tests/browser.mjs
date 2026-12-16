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
  await waitFor(`[...document.querySelectorAll('#smyw-canvas-layer iframe[data-smyw-frame="after"][data-smyw-panel]')].every((f) => f.contentDocument?.querySelector('[data-smyw-panel-keep="target"]'))`).catch(() => {});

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

  const openSpec = async (url, width, height, ready = `!!document.querySelector('.vflow .vf-entry, .vflow[data-flow-status="raw-only"]')`) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    await waitFor(`!!window.smyw && document.readyState === 'complete'`);
    await evalJs(`(async () => { await document.fonts.ready; window.smyw.setTab('spec'); })()`);
    await waitFor(ready);
  };
  const serveSpec = async (name, draft, plan) => {
    const dir = join(work, name);
    mkdirSync(dir);
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
    writeFileSync(join(dir, 'spec-draft.md'), draft);
    return { dir, spec: await startLiveServer({ planPath: join(dir, 'plan.json'), port: 0 }) };
  };
  const closeSpec = async (spec) => { spec.server.closeAllConnections(); await spec.close(); };

  await test('Spec Business Flow keeps both self-loop transitions readable without overlap', async () => {
    const transitions = ['T1 用户切换设置并完成保存', 'T2 上游更新后自动同步所有设置 [更新成功]'];
    const draft = ['## Business Flow', '```mermaid', 'stateDiagram-v2', ...transitions.map((text) => `  active --> active: ${text}`), '```'].join('\n');
    const { spec } = await serveSpec('spec-self-loop', draft, { id: 'spec-flow', title: '状态图', version: 1, pages: [] });
    try {
      await openSpec(spec.url, 1440, 900);
      const labels = await evalJs(`[...document.querySelectorAll('.vflow [data-spec-target="transition"]')].map((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        const txt = el.querySelector('.vf-txt');
        return { key: el.dataset.specKey, top, bottom, title: el.title, text: el.innerText.replace(/\\s+/g, ' '), clipped: txt.scrollWidth > txt.clientWidth + 1 || txt.scrollHeight > txt.clientHeight + 1 };
      })`);
      assert.deepEqual(labels.map((l) => l.title), transitions.map((t) => `active --> active: ${t}`));
      assert.deepEqual(labels.map((l) => l.text), ['↻ T1 用户切换设置并完成保存', '↻ T2 上游更新后自动同步所有设置 更新成功']);
      assert.ok(labels[0].bottom <= labels[1].top, 'self-loop transition labels overlap');
      assert.deepEqual(labels.map((l) => l.clipped), [false, false]);
    } finally {
      await closeSpec(spec);
    }
  });

  const m5Dir = join(root, 'tests/fixtures/dd-841-m5-v2');
  const m5Draft = readFileSync(join(m5Dir, 'spec-draft.md'), 'utf8');
  const m5Plan = JSON.parse(readFileSync(join(m5Dir, 'plan.json'), 'utf8'));
  const { specDisplay } = JSON.parse(readFileSync(join(m5Dir, 'prototype-display.json'), 'utf8'));
  const evidenceDir = process.env.SMYW_EVIDENCE_DIR || '';
  const prototypeTop = { 1639: 532, 1280: 525 };
  // 页面内的 A 视图判定：返回实测几何和违例列表，任何一条违例都判失败。
  const judgeA = (expected) => `(() => {
    const X = ${JSON.stringify(expected)};
    const fail = [];
    const R = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
    const overlap = (a, b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5;
    const flow = document.querySelector('.vflow');
    const fig = flow.querySelector(':scope > .vf-fig');
    const forks = [...fig.querySelectorAll('.vf-fork')].map((f) => ({ el: f, n: Number(f.style.getPropertyValue('--n')) }));
    const multi = forks.filter((f) => f.n > 1);
    const joins = [...fig.querySelectorAll('.vf-join')];
    const entry = fig.querySelector('[data-spec-target="entry"]');
    const shape = multi.map((f) => f.n).join(',');
    if (shape !== '2,3') fail.push('分叉形状应为 2,3，实为 ' + shape);
    if (joins.length !== 1) fail.push('汇合连线应恰一组，实为 ' + joins.length);
    const two = multi.find((f) => f.n === 2);
    const three = multi.find((f) => f.n === 3);
    const hubNode = joins[0]?.nextElementSibling?.querySelector(':scope > .vf-state');
    const hub = hubNode && { key: hubNode.dataset.specKey, cls: hubNode.className, bg: getComputedStyle(hubNode).backgroundColor, name: hubNode.querySelector('.vf-name').textContent };
    if (!hub || hub.key !== 'running' || !/\\bhub\\b/.test(hub.cls) || hub.name !== '运行中') fail.push('汇合后应接蓝色运行中，实为 ' + JSON.stringify(hub));
    else {
      const [r, g, b] = hub.bg.match(/\\d+/g).map(Number);
      if (!(b > r && b >= g)) fail.push('运行中底色不是蓝色：' + hub.bg);
    }
    const across = joins[0] ? [...joins[0].querySelectorAll('.vf-j-turn')].map((e) => R(e).w) : [];
    if (!across.some((w) => w > 4)) fail.push('汇入运行中的连线没有转弯');
    if (two && entry && R(two.el).y < R(entry).b) fail.push('两列分叉不在入口下方');
    if (three && hubNode && R(three.el).y < R(hubNode).b) fail.push('三列分叉不在运行中下方');
    const geo = { results: [], column3: [] };
    if (three) {
      const results = [...three.el.querySelectorAll(':scope > .vf-dest > .vf-state')];
      geo.results = results.map((el) => ({ key: el.dataset.specKey, ...R(el) }));
      if (results.length !== 3) fail.push('三列结果框数量为 ' + results.length);
      const bottoms = geo.results.map((r) => r.b);
      geo.bottomSpread = Math.max(...bottoms) - Math.min(...bottoms);
      if (!(geo.bottomSpread <= 2)) fail.push('三列底边差 ' + geo.bottomSpread);
      geo.resultTop = Math.min(...geo.results.map((r) => r.y));
      geo.prototypeTop = X.prototypeTop;
      geo.topDelta = geo.resultTop - X.prototypeTop;
      if (!(Math.abs(geo.topDelta) <= 12)) fail.push('结果框顶边与原型差 ' + geo.topDelta);
      const col3 = [...three.el.querySelectorAll(':scope > .vf-labels')].find((c) => c.style.gridColumn.startsWith('3'));
      geo.column3 = col3 ? [...col3.querySelectorAll('[data-spec-target="transition"]')].sort((a, b) => R(a).y - R(b).y).map((e) => e.dataset.specKey) : [];
      if (geo.column3.join() !== 'T6,T7,T8') fail.push('第三列自上而下为 ' + geo.column3.join());
    }
    const labels = [...fig.querySelectorAll('[data-spec-target="transition"]')];
    const boxes = [...fig.querySelectorAll('[data-spec-target="state"], [data-spec-target="entry"], [data-spec-target="end"]')];
    const flowBox = R(flow);
    geo.labels = labels.map((el) => {
      const txt = el.querySelector('.vf-txt');
      const parts = [...el.querySelectorAll('.vf-ev, .vf-cond')];
      const cs = parts.map((p) => getComputedStyle(p));
      return {
        key: el.dataset.specKey, ...R(el),
        text: [...el.querySelectorAll('.vf-ev, .vf-cond')].map((p) => p.innerText),
        clipped: [txt, ...parts].some((p) => p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1),
        hidden: cs.some((c) => c.visibility !== 'visible' || Number(c.opacity) < 1 || parseFloat(c.fontSize) < 11 || c.textOverflow === 'ellipsis' || c.webkitLineClamp !== 'none'),
      };
    });
    for (const l of geo.labels) {
      const want = X.text[l.key];
      if (JSON.stringify(l.text) !== JSON.stringify(want)) fail.push(l.key + ' 文字应为 ' + JSON.stringify(want) + '，实为 ' + JSON.stringify(l.text));
      if (l.clipped) fail.push(l.key + ' 文字被裁切');
      if (l.hidden) fail.push(l.key + ' 文字被隐藏或缩小');
      if (l.x < flowBox.x - 0.5 || l.r > flowBox.r + 0.5) fail.push(l.key + ' 超出流程卡');
    }
    const rects = [...geo.labels.map((l) => [l.key, l]), ...boxes.map((b) => [b.dataset.specKey + '@' + b.dataset.specLine, R(b)])];
    geo.overlaps = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (overlap(rects[i][1], rects[j][1])) geo.overlaps.push(rects[i][0] + '×' + rects[j][0]);
    if (geo.overlaps.length) fail.push('重叠：' + geo.overlaps.join(' '));
    for (let el = flow; el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.transform !== 'none' || (cs.zoom && cs.zoom !== '1') || (cs.scale && cs.scale !== 'none')) fail.push('流程卡祖先有缩放：' + el.className);
    }
    const sc = document.getElementById('smyw-doc-scroll');
    geo.scroll = { scrollWidth: sc.scrollWidth, clientWidth: sc.clientWidth, docScrollWidth: document.documentElement.scrollWidth, innerWidth, flowScrollWidth: flow.scrollWidth, flowClientWidth: flow.clientWidth };
    if (sc.scrollWidth > sc.clientWidth || document.documentElement.scrollWidth > innerWidth || flow.scrollWidth > flow.clientWidth) fail.push('出现横向溢出 ' + JSON.stringify(geo.scroll));
    const panels = ['.f-panel.f-left', '.f-panel.f-right'].map((s) => document.querySelector(s));
    geo.sidebars = panels.map((p) => p && !p.classList.contains('collapsed') ? Math.round(R(p).w) : 0);
    if (geo.sidebars.some((w) => w < 200)) fail.push('侧栏未展开 ' + geo.sidebars);
    const pick = document.querySelector('[data-spec-pick="transition"]');
    geo.inspector = pick ? Object.fromEntries([...pick.querySelectorAll('[data-pick]')].map((r) => [r.dataset.pick, r.querySelector('.spec-pick-v').innerText])) : null;
    if (JSON.stringify(geo.inspector) !== JSON.stringify(X.inspector)) fail.push('右栏应为 ' + JSON.stringify(X.inspector) + '，实为 ' + JSON.stringify(geo.inspector));
    return { fail, geo };
  })()`;

  // 页面内的连线连续性判定：分叉刻度要落在实际列心上，汇合线要从该列竖线末端接起、经横线接到汇入竖线。
  // 只比较相邻线段的边界，不锁坐标、字号或颜色；容差 0.5 CSS px。
  const judgeLines = `(() => {
    const fail = [];
    const T = 0.5;
    const R = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom, c: r.x + r.width / 2 }; };
    const near = (a, b, t = T) => Math.abs(a - b) <= t;
    const forks = [...document.querySelectorAll('.vflow .vf-fork')].filter((f) => Number(f.style.getPropertyValue('--n')) > 1);
    const lines = { forks: [], joins: [] };
    forks.forEach((fork, f) => {
      const n = Number(fork.style.getPropertyValue('--n'));
      const cells = [...fork.querySelectorAll(':scope > .vf-labels')].sort((a, b) => parseInt(a.style.gridColumnStart) - parseInt(b.style.gridColumnStart));
      const centres = cells.map((c) => R(c).c);
      const bar = fork.previousElementSibling;
      const ticks = bar ? [...bar.querySelectorAll(':scope > .vf-tick')].map(R) : [];
      const span = bar?.querySelector(':scope > .vf-span');
      const entry = { n, centres, ticks: ticks.map((t) => t.c) };
      lines.forks.push(entry);
      if (ticks.length !== n) fail.push('分叉 ' + f + ' 刻度数 ' + ticks.length + ' ≠ ' + n);
      ticks.forEach((t, i) => {
        if (!near(t.c, centres[i])) fail.push('分叉 ' + f + ' 第 ' + (i + 1) + ' 列刻度 ' + t.c.toFixed(2) + ' 偏离列心 ' + centres[i].toFixed(2));
        if (!near(t.b, R(cells[i]).y, 1)) fail.push('分叉 ' + f + ' 第 ' + (i + 1) + ' 列刻度未接到列顶');
      });
      const spanStyle = span && getComputedStyle(span);
      if (!span) fail.push('分叉 ' + f + ' 缺横梁');
      else if (spanStyle.borderTopStyle === 'none' || !(parseFloat(spanStyle.borderTopWidth) > 0)) fail.push('分叉 ' + f + ' 横梁不可见');
      else if (ticks.length) {
        const s = R(span);
        entry.span = [s.x, s.r];
        if (!near(s.x, ticks[0].x) || !near(s.r, ticks.at(-1).r)) fail.push('分叉 ' + f + ' 横梁 [' + s.x.toFixed(2) + ',' + s.r.toFixed(2) + '] 两端未落在首末刻度');
        if (s.h < 2) fail.push('分叉 ' + f + ' 横梁没有向下的圆角边');
        ticks.forEach((t, i) => {
          const end = i === 0 || i === ticks.length - 1;
          if (end ? !(t.y > s.y && t.y <= s.b + T) : !near(t.y, s.y, 1)) fail.push('分叉 ' + f + ' 第 ' + (i + 1) + ' 列刻度未接横梁');
        });
      }
      const stubs = [...fork.querySelectorAll('.vf-stub')].map(R);
      for (let join = fork.nextElementSibling; join && join.classList.contains('vf-join'); join = join.nextElementSibling?.nextElementSibling) {
        const into = R(join.querySelector(':scope > .vf-j-in'));
        // 每个转角是一个盒子：列侧竖边接上方列线，底边（6px 圆角）横到中线，汇入竖线从底边接起。
        const turns = [...join.querySelectorAll(':scope > .vf-j-turn')];
        const j = { fork: f, into: into.c, ups: [] };
        lines.joins.push(j);
        if (turns.length !== Number(join.dataset.sources)) fail.push('汇合线转角数 ' + turns.length + ' ≠ 来源 ' + join.dataset.sources);
        turns.forEach((el, k) => {
          const turn = R(el);
          const right = el.classList.contains('r');
          const x = right ? turn.r - 0.5 : turn.x + 0.5;
          const above = stubs.filter((s) => near(s.c, x, 2)).sort((a, b) => b.b - a.b)[0];
          j.ups.push({ x, stub: above ? above.c : null, gapX: above ? x - above.c : null, gapY: above ? turn.y - above.b : null });
          if (!above || !near(above.c, x)) fail.push('汇合线 ' + k + ' 竖线 ' + x.toFixed(2) + ' 未对齐上方列线 ' + (above ? above.c.toFixed(2) : '无'));
          else if (!near(above.b, turn.y, 1)) fail.push('汇合线 ' + k + ' 竖线与上方列线纵向断开 ' + (turn.y - above.b).toFixed(2));
          const reach = right ? turn.x + 0.5 : turn.r - 0.5;
          if (!el.classList.contains('c') && !near(reach, into.c)) fail.push('汇合线 ' + k + ' 转角横线止于 ' + reach.toFixed(2) + '，未接汇入竖线 ' + into.c.toFixed(2));
          if (!near(into.y, turn.b - 1, 1)) fail.push('汇合线 ' + k + ' 汇入竖线未接转角底边');
        });
      }
    });
    return { fail, lines };
  })()`;

  const toastGone = async () => {
    for (let i = 0; i < 60 && await evalJs(`!!document.getElementById('smyw-toast')`); i++) await sleep(100);
    assert.equal(await evalJs(`!!document.getElementById('smyw-toast')`), false, '截屏前 toast 未消失');
  };
  // 页面内遮挡与溢出判定：状态框、结束框与转移点选目标两两不相交，页面与流程图都没有横向滚动。
  const judgeBoxes = `(() => {
    const fail = [];
    const R = (el) => el.getBoundingClientRect();
    const boxes = [...document.querySelectorAll('.vflow .vf-state, .vflow .vf-end, .vflow [data-spec-target="transition"], .vflow .vf-entry')]
      .map((el) => ({ el, key: el.dataset.specKey || el.className, r: R(el) }));
    for (const b of boxes) if (!(b.r.width > 0 && b.r.height > 0)) fail.push('不可见 ' + b.key);
    for (let i = 0; i < boxes.length; i++) for (let k = i + 1; k < boxes.length; k++) {
      const a = boxes[i], b = boxes[k];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 0.5 && h > 0.5) fail.push(a.key + ' 与 ' + b.key + ' 重叠 ' + w.toFixed(1) + '×' + h.toFixed(1));
    }
    for (const el of document.querySelectorAll('.vflow .vf-txt, .vflow .vf-name')) {
      if (el.scrollWidth > el.clientWidth + 1) fail.push('文字被截断 ' + el.textContent);
    }
    const flow = document.querySelector('.vflow');
    const doc = document.getElementById('smyw-doc-scroll');
    const overflow = Math.max(flow.scrollWidth - flow.clientWidth, doc ? doc.scrollWidth - doc.clientWidth : 0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) fail.push('横向溢出 ' + overflow);
    const nodes = boxes.filter((b) => b.el.matches('.vf-state')).map((b) => ({ key: b.key, x: b.r.x, y: b.r.y, w: b.r.width, h: b.r.height }));
    return { fail, nodes, overflow };
  })()`;
  const shoot = async (name, data) => {
    if (!evidenceDir) return;
    mkdirSync(evidenceDir, { recursive: true });
    await waitFor(`[...document.querySelectorAll('.stage-layer.fade-in')].every((el) => getComputedStyle(el).opacity === '1')`);
    await toastGone();
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(evidenceDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
    writeFileSync(join(evidenceDir, `${name}.json`), JSON.stringify(data, null, 2));
  };

  for (const [variant, plan] of [['raw', m5Plan], ['specDisplay', { ...m5Plan, specDisplay }]]) {
    for (const [width, height] of [[1639, 884], [1280, 800]]) {
      await test(`S3/S10 A 纵向视图 · ${variant} plan · ${width}×${height} · 选中 T7`, async () => {
        const { dir, spec } = await serveSpec(`spec-a-${variant}-${width}`, m5Draft, plan);
        try {
          const { businessFlow } = (await import('../scripts/lib.mjs')).projectSpecDraft(dir);
          const t7 = businessFlow.transitions.find((e) => e.key === 'T7');
          const expected = {
            prototypeTop: prototypeTop[width],
            text: Object.fromEntries(businessFlow.transitions.map((e) => {
              const shown = variant === 'raw' ? [e.event, e.condition] : [specDisplay[e.id].title, specDisplay[e.id].note];
              return [e.key, shown.filter(Boolean)];
            })),
            inspector: { trace: '运行中　→　本批无效', event: t7.event, condition: '原文未写条件', raw: t7.raw },
          };
          await openSpec(spec.url, width, height);
          await evalJs(`document.querySelector('.vflow [data-spec-target="transition"][data-spec-key="T7"][data-spec-line="${t7.line}"]').click()`);
          await waitFor(`!!document.querySelector('[data-spec-pick="transition"]')`);
          const { fail, geo } = await evalJs(judgeA(expected));
          const joined = await evalJs(judgeLines);
          fail.push(...joined.fail);
          geo.lines = joined.lines;
          if (evidenceDir) {
            mkdirSync(evidenceDir, { recursive: true });
            await waitFor(`[...document.querySelectorAll('.stage-layer.fade-in')].every((el) => getComputedStyle(el).opacity === '1')`);
            await toastGone();
            const shot = await send('Page.captureScreenshot', { format: 'png' });
            writeFileSync(join(evidenceDir, `s10-${variant}-${width}x${height}.png`), Buffer.from(shot.data, 'base64'));
            writeFileSync(join(evidenceDir, `s10-${variant}-${width}x${height}.json`), JSON.stringify({ variant, viewport: [width, height], fail, ...geo }, null, 2));
          }
          assert.deepEqual(fail, []);
        } finally {
          await closeSpec(spec);
        }
      });
    }
  }

  await test('S10 连线连续：2/3/4 列分叉的刻度、横梁与汇合转角共用实际列心', async () => {
    const draft = ['## Business Flow', '```mermaid', 'stateDiagram-v2',
      '  [*] --> a: T1 进入 a', '  [*] --> b: T2 进入 b', '  [*] --> hub: T3 直达 hub', '  [*] --> d: T4 进入 d',
      '  a --> hub: T5 a 汇入',
      '  hub --> e: T6 进入 e', '  hub --> hub2: T7 直达 hub2', '  hub --> g: T8 进入 g',
      '  e --> hub2: T9 e 汇入',
      '  hub2 --> p: T10 进入 p', '  hub2 --> hub3: T11 直达 hub3',
      '  p --> hub3: T12 p 汇入',
      '  hub3 --> ok: T13 通过', '  hub3 --> [*]: T14 放弃', '```'].join('\n');
    const { spec } = await serveSpec('spec-lines', draft, { id: 'spec-lines', title: '连线', version: 1, pages: [] });
    try {
      for (const [width, height] of [[1639, 884], [1280, 800]]) {
        await openSpec(spec.url, width, height);
        const { fail, lines } = await evalJs(judgeLines);
        assert.equal(lines.forks.map((f) => f.n).join(), '4,3,2,2', '样本应含 4、3、2 列分叉');
        assert.deepEqual(lines.joins.map((j) => j.ups.length), [2, 2, 2], '样本应含三组双源汇合线');
        assert.deepEqual(fail, [], `${width}×${height} ` + JSON.stringify(lines));
      }
    } finally {
      await closeSpec(spec);
    }
  });

  await test('DD-853 反例：删掉分叉横梁时连线判定必须失败', async () => {
    const { spec } = await serveSpec('spec-no-span', m5Draft, m5Plan);
    try {
      await openSpec(spec.url, 1639, 884);
      assert.deepEqual((await evalJs(judgeLines)).fail, []);
      await evalJs(`document.querySelectorAll('.vflow .vf-span').forEach((el) => el.remove())`);
      const { fail } = await evalJs(judgeLines);
      assert.ok(fail.some((f) => f.includes('缺横梁')), JSON.stringify(fail));
      await openSpec(spec.url, 1639, 884);
      await evalJs(`document.querySelectorAll('.vflow .vf-span').forEach((el) => { el.style.borderTopStyle = 'none'; })`);
      assert.ok((await evalJs(judgeLines)).fail.some((f) => f.includes('横梁不可见')));
      await openSpec(spec.url, 1639, 884);
      await evalJs(`document.querySelectorAll('.vflow .vf-span').forEach((el) => { el.style.borderTopWidth = '0px'; })`);
      assert.ok((await evalJs(judgeLines)).fail.some((f) => f.includes('横梁不可见')));
    } finally {
      await closeSpec(spec);
    }
  });

  await test('DD-853 同层两个多去向入口各自展开，T2 的线连到 b 而不接在 y 后面', async () => {
    const draft = ['## Business Flow', '```mermaid', 'stateDiagram-v2',
      '[*] --> a: T1 第一入口', '[*] --> b: T2 第二入口', 'a --> x: T3 正常', 'a --> y: T4 失败',
      'b --> z: T5 正常', 'b --> w: T6 失败', '```'].join('\n');
    const { spec } = await serveSpec('spec-hubs', draft, { id: 'spec-hubs', title: '双入口', version: 1, pages: [] });
    try {
      for (const [width, height] of [[1280, 800], [1639, 884]]) {
        await openSpec(spec.url, width, height);
        const own = await evalJs(`(() => {
          const col = (el) => el.closest('.vf-fork > *')?.style.gridColumnStart || null;
          const top = document.querySelector('.vflow .vf-fork');
          const cell = (key) => [...top.children].find((c) => c.querySelector('[data-spec-target="transition"][data-spec-key="' + key + '"]') && c.parentElement === top);
          const inside = (key, stateKey) => {
            const c = col(cell(key));
            return [...top.children].filter((k) => k.style.gridColumnStart === c).some((k) => k.querySelector('.vf-state[data-spec-key="' + stateKey + '"]'));
          };
          return {
            joins: document.querySelectorAll('.vflow .vf-join').length,
            states: [...document.querySelectorAll('.vflow .vf-state')].map((el) => el.dataset.specKey).sort(),
            transitions: [...document.querySelectorAll('.vflow [data-spec-target="transition"]')].map((el) => el.dataset.specKey).sort(),
            t1: ['a', 'x', 'y'].map((k) => inside('T1', k)), t1Wrong: ['b', 'z', 'w'].map((k) => inside('T1', k)),
            t2: ['b', 'z', 'w'].map((k) => inside('T2', k)), t2Wrong: ['a', 'x', 'y'].map((k) => inside('T2', k)),
          };
        })()`);
        assert.equal(own.joins, 0, '两个不同的多去向状态不应串成汇合线');
        assert.deepEqual(own.states, ['a', 'b', 'w', 'x', 'y', 'z']);
        assert.deepEqual(own.transitions, ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
        assert.deepEqual([own.t1, own.t2], [[true, true, true], [true, true, true]], JSON.stringify(own));
        assert.deepEqual([own.t1Wrong, own.t2Wrong], [[false, false, false], [false, false, false]], JSON.stringify(own));
        const lines = await evalJs(judgeLines);
        assert.deepEqual(lines.fail, [], JSON.stringify(lines.lines));
        assert.ok(lines.lines.forks.length >= 3, '入口与 a、b 都应有两列分叉');
        const boxes = await evalJs(judgeBoxes);
        assert.deepEqual(boxes.fail, []);
        await shoot(`hubs-${width}x${height}`, { viewport: [width, height], own, lines: lines.lines, ...boxes });
      }
    } finally {
      await closeSpec(spec);
    }
  });

  await test('DD-853 六条短入口转移在 1280 与 1639 宽下不遮挡、无横向滚动', async () => {
    const draft = ['## Business Flow', '```mermaid', 'stateDiagram-v2',
      ...[1, 2, 3, 4, 5, 6].map((i) => `[*] --> ${'abcdef'[i - 1]}: T${i} 入口${i}`), '```'].join('\n');
    const { spec } = await serveSpec('spec-six', draft, { id: 'spec-six', title: '六入口', version: 1, pages: [] });
    try {
      for (const [width, height] of [[1280, 800], [1639, 884]]) {
        await openSpec(spec.url, width, height);
        const keys = await evalJs(`[...document.querySelectorAll('.vflow [data-spec-target="transition"]')].map((el) => el.dataset.specKey)`);
        assert.deepEqual(keys, ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
        const boxes = await evalJs(judgeBoxes);
        assert.deepEqual(boxes.fail, [], JSON.stringify(boxes.nodes));
        assert.equal(boxes.nodes.length, 6);
        const lines = await evalJs(judgeLines);
        assert.deepEqual(lines.fail, []);
        await evalJs(`document.querySelector('.vflow [data-spec-key="T6"]').click()`);
        await waitFor(`!!document.querySelector('[data-spec-pick="transition"]')`);
        await shoot(`six-${width}x${height}`, { viewport: [width, height], lines: lines.lines, ...boxes });
      }
    } finally {
      await closeSpec(spec);
    }
  });

  // 六列入口落在两侧栏展开后的窄中栏：名字盒不互相压住、不顶出横向滚动，同层终态底线一致。
  const judgeSixColumns = `(() => {
    const flow = document.querySelector('.vflow');
    const all = (sel) => [...flow.querySelectorAll(sel)].map((el) => el.getBoundingClientRect());
    const names = all('.vf-name');
    const bottoms = all('.vf-state').map((r) => r.bottom);
    const sidebars = ['.f-panel.f-left', '.f-panel.f-right'].map((s) => document.querySelector(s)).map((p) => p && !p.classList.contains('collapsed') ? Math.round(p.getBoundingClientRect().width) : 0);
    return {
      count: names.length,
      sidebars,
      overlap: Math.max(0, ...names.slice(1).map((r, i) => names[i].right - r.left)),
      overflow: flow.scrollWidth - flow.clientWidth,
      spread: Math.max(...bottoms) - Math.min(...bottoms),
    };
  })()`;

  await test('DD-853 六列长英文标识与多行中文状态名：不重叠、不溢出、终态底线对齐', async () => {
    const six = (states, decl = []) => ['## Business Flow', '```mermaid', 'stateDiagram-v2', ...decl,
      ...states.map((id, i) => `[*] --> ${id}: T${i + 1} 入口${i + 1}`), '```'].join('\n');
    const cn = ['已发布', '等待审核', '待执行', '待确认', '已关闭', '等待负责人确认结果'];
    const cases = [
      ['camel', six([1, 2, 3, 4, 5, 6].map((i) => 'awaitingConfirmation' + i))],
      ['snake', six([0, 1, 2, 3, 4, 5].map((i) => `stage_${i}_pending_review`))],
      ['cn', six(cn.map((_, i) => 'a' + i), cn.map((label, i) => `state "${label}" as a${i}`))],
    ];
    for (const [name, draft] of cases) {
      const { spec } = await serveSpec('spec-six-' + name, draft, { id: 'spec-six-' + name, title: '六列', version: 1, pages: [] });
      try {
        await openSpec(spec.url, 1280, 800);
        const geo = await evalJs(judgeSixColumns);
        assert.equal(geo.count, 6);
        assert.ok(geo.sidebars.every((w) => w >= 200), '侧栏未展开 ' + geo.sidebars);
        assert.equal(geo.overlap, 0, name + ' 名字重叠 ' + JSON.stringify(geo));
        assert.equal(geo.overflow, 0, name + ' 横向溢出 ' + JSON.stringify(geo));
        assert.ok(geo.spread <= 2, name + ' 终态底边差 ' + JSON.stringify(geo));
        const boxes = await evalJs(judgeBoxes);
        assert.deepEqual(boxes.fail, [], JSON.stringify(boxes.nodes));
        const lines = await evalJs(judgeLines);
        assert.deepEqual(lines.fail, []);
        await shoot(`six-long-${name}-1280x800`, { viewport: [1280, 800], geo, lines: lines.lines, ...boxes });
      } finally {
        await closeSpec(spec);
      }
    }
  });

  await test('DD-853 纯文字 Business Flow 展示本节原文；状态检查器展示真实原文行；章节按基线顺序', async () => {
    const text = m5Draft.replace(/## Business Flow[\s\S]*?(?=\n- R1)/, '## Business Flow\n仅人工复核，不自动放行。\n');
    const { dir, spec } = await serveSpec('spec-text-flow', text, m5Plan);
    try {
      const { businessFlow } = (await import('../scripts/lib.mjs')).projectSpecDraft(dir);
      await openSpec(spec.url, 1639, 884);
      assert.match(await evalJs(`document.querySelector('.vflow .vf-source')?.textContent || ''`), /仅人工复核，不自动放行。/);
      await evalJs(`document.querySelector('.vf-whole').click()`);
      await waitFor(`!!document.querySelector('[data-spec-pick="flow"]')`);
      const raw = await evalJs(`document.querySelector('[data-spec-pick="flow"] [data-pick="raw"]').textContent`);
      assert.match(raw, new RegExp('第 ' + businessFlow.sectionLine + ' 行'));
      assert.doesNotMatch(raw, /第 0 行/);
      const order = await evalJs(`[...document.querySelectorAll('#smyw-doc-scroll .doc-inner > .card .card-h .t')].map((el) => el.textContent)`);
      assert.deepEqual(order.filter((t) => ['业务流程', 'Problem Statement', 'Solution', 'Testing Decisions', 'Dependencies', 'Spec 原文'].includes(t)),
        ['业务流程', 'Problem Statement', 'Solution', 'Testing Decisions', 'Dependencies', 'Spec 原文'].filter((t) => order.includes(t)));
      assert.equal(order[0], '业务流程');
    } finally {
      await closeSpec(spec);
    }
    const { spec: m5Spec } = await serveSpec('spec-state-raw', m5Draft, m5Plan);
    try {
      await openSpec(m5Spec.url, 1639, 884);
      await evalJs(`document.querySelector('.vflow [data-spec-target="state"][data-spec-key="running"]').click()`);
      await waitFor(`!!document.querySelector('[data-spec-pick="state"]')`);
      const pick = await evalJs(`({ raw: document.querySelector('[data-spec-pick="state"] [data-pick="raw"]').textContent, id: document.querySelector('[data-spec-pick="state"] [data-pick="id"]').textContent })`);
      assert.match(pick.raw, /第 20 行/);
      assert.match(pick.raw, /state "运行中" as running/);
      assert.match(pick.id, /running/);
    } finally {
      await closeSpec(m5Spec);
    }
  });

  await test('S10 反例：八条都在的时间轴卡片版式被同一结构判定拒绝', async () => {
    const { dir, spec } = await serveSpec('spec-a-timeline', m5Draft, m5Plan);
    try {
      const { businessFlow } = (await import('../scripts/lib.mjs')).projectSpecDraft(dir);
      await openSpec(spec.url, 1639, 884);
      await evalJs(`(async () => {
        const { renderVerticalFlow } = await import('/__smyw/spec-flow.mjs');
        const flow = ${JSON.stringify(businessFlow)};
        const layout = { sections: [{ state: null, branches: flow.transitions.map((e) => ({ to: e.to, mode: 'terminal', transitions: [e] })) }], unreachable: [] };
        const view = renderVerticalFlow(flow, { layout });
        document.querySelector('.vflow').replaceWith(view);
        return view.flowCoverage.missing.length;
      })()`);
      const { fail } = await evalJs(judgeA({ prototypeTop: 532, text: {}, inspector: null }));
      assert.equal(businessFlow.transitions.length, 8);
      assert.ok(fail.some((f) => f.startsWith('分叉形状应为 2,3')), JSON.stringify(fail));
      assert.ok(fail.some((f) => f.startsWith('汇合连线应恰一组')), JSON.stringify(fail));
    } finally {
      await closeSpec(spec);
    }
  });

  await test('弹性 Spec 省略 Business Flow 与 N/A 时不误报未能画出业务流程图', async () => {
    const elasticDraft = [
      '## Problem Statement',
      '作者的技能可能只存在于本地文件夹。',
      '## Done Means',
      '- done means 无网络选择文件夹入库后可读。',
      '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| S1 | N/A | 空库 | 选目录入库 | 原件在原位 | #86 | 主窗口 |',
      '## Dependencies',
      'Repo: reefward',
    ].join('\n');
    const naDraft = [
      '## Problem Statement',
      '仅单步表单。',
      '## Business Flow',
      'N/A — 无跨步状态流转',
      '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| S1 | N/A | 空 | 提交 | 成功 | Spec | UI |',
    ].join('\n');
    for (const [slug, draft] of [['spec-elastic-no-flow', elasticDraft], ['spec-na-flow', naDraft]]) {
      const { spec } = await serveSpec(slug, draft, { id: slug, title: '我的 Skill · 管理本地文件夹', version: 1, pages: [] });
      try {
        await openSpec(spec.url, 1440, 900, `!!document.querySelector('[data-spec-card="scenarios"]')`);
        const snapshot = await evalJs(`({
          flowCard: !!document.querySelector('[data-spec-card="flow"]'),
          alertText: document.querySelector('.vf-alert')?.textContent || '',
          heroStat: document.querySelector('.doc-hero .stat')?.textContent || '',
          cards: [...document.querySelectorAll('#smyw-doc-scroll .doc-inner > .card .card-h .t')].map((el) => el.textContent),
        })`);
        assert.equal(snapshot.flowCard, false, `${slug} should not render empty flow error card`);
        assert.equal(snapshot.alertText, '', `${slug} should not render vf-alert`);
        assert.doesNotMatch(snapshot.heroStat, /0 转移/);
        assert.match(snapshot.heroStat, /1 场景/);
        assert.deepEqual(snapshot.cards.slice(0, 2), ['Problem Statement', 'Testing Decisions']);
      } finally {
        await closeSpec(spec);
      }
    }
  });

  await test('Prototype pages load relative CSS, scripts and images inside the smyw canvas', async () => {
    const dir = join(work, 'proto-assets');
    mkdirSync(join(dir, 'js'), { recursive: true });
    writeFileSync(join(dir, 'site.css'), '#app { color: rgb(1, 2, 3); }');
    writeFileSync(join(dir, 'js/data.js'), "document.getElementById('app').textContent = 'data-ok';");
    writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
    writeFileSync(join(dir, 'index.html'), [
      '<!doctype html><html><head><title>资源原型</title><link rel="stylesheet" href="site.css"></head>',
      '<body><a href="?variant=A">A</a><a href="?variant=B">B</a><img id="logo" src="logo.svg">',
      '<div id="app">empty</div><script src="js/data.js"></script></body></html>'
    ].join(''));
    const proto = await startLiveServer({ planPath: dir, port: 0 });
    try {
      await send('Page.navigate', { url: proto.url });
      const frame = `[...document.querySelectorAll('iframe')].find((f) => f.src.includes('__smyw_page=index-a'))`;
      await waitFor(`${frame}?.contentDocument?.getElementById('logo')?.complete`);
      const seen = await evalJs(`(() => {
        const doc = (${frame}).contentDocument;
        const app = doc.getElementById('app');
        return { text: app.textContent, color: doc.defaultView.getComputedStyle(app).color, logo: doc.getElementById('logo').naturalWidth };
      })()`);
      assert.deepEqual(seen, { text: 'data-ok', color: 'rgb(1, 2, 3)', logo: 8 });
    } finally {
      proto.server.closeAllConnections();
      await proto.close();
    }
  });

  await send('Emulation.clearDeviceMetricsOverride');
  assert.deepEqual(runtimeExceptions, [], 'Uncaught browser runtime exceptions occurred');
  ws.close();
} finally {
  chrome.kill('SIGKILL');
  await srv.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\nPassed ${passed} browser E2E regression tests.`);
