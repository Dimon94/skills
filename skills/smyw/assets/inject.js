// smyw Injected Page SDK (runs inside proxied Before / After iframes).
// Figma UI3-inspired crisp 1px zoom-compensated Shadow DOM overlays + lossless replayable DOM editing.
(() => {
  if (window.__smyw) return;
  const scriptEl = document.currentScript;
  const params = new URLSearchParams(scriptEl ? (scriptEl.src.split('?')[1] || '') : '');
  const nameMatch = /^smyw:(before|after):([^:]+)(?::(.+))?$/.exec(window.name || '');
  let pageParams;
  try { pageParams = new URLSearchParams(window.location.search || ''); } catch { pageParams = new URLSearchParams(''); }
  const SIDE = params.get('side') || (nameMatch ? nameMatch[1] : 'after');
  const PAGE_ID = params.get('page') || (nameMatch ? nameMatch[2] : '');
  const PANEL_ID = params.get('panel') || (nameMatch && nameMatch[3] ? nameMatch[3] : '');
  // Isolated present-mode preview (floating portal layer opened by the Shell's Trigger Router fallback)
  const IS_PRESENT = params.get('present') === '1' || pageParams.get('__smyw_present') === '1';
  const IS_INTERACT_PROTO = pageParams.get('__smyw_interact') === '1' && !PANEL_ID;
  const HAS_CSS = params.get('css') === '1';
  const HAS_PATCH = params.get('patch') === '1';
  const VER = params.get('v') || '1';

  // Minimal document CSS (removed / moved-out / inline text edit / placeholders)
  const docStyle = document.createElement('style');
  docStyle.id = '__smyw_doc_css';
  docStyle.textContent = `
    [data-smyw-chrome] { display: none !important; }
    html.__smyw_interact_pad body { padding-top: 56px !important; box-sizing: border-box !important; }
    html.__smyw_center_interact, html.__smyw_center_interact body { min-height: 100vh !important; box-sizing: border-box !important; }
    html.__smyw_center_interact body {
      display: flex !important; flex-direction: column !important;
      justify-content: center !important; align-items: center !important;
      padding-top: 56px !important; padding-bottom: 24px !important;
    }
    html.__smyw_center_interact body > *:not(#__smyw_host) { width: 100%; }
    html.__smyw_diff [data-smyw-chg="removed"],
    html.__smyw_diff [data-smyw-user-chg="removed"] { opacity: .42 !important; text-decoration: line-through !important; }
    html:not(.__smyw_diff) [data-smyw-chg="removed"],
    html:not(.__smyw_diff) [data-smyw-user-chg="removed"] { display: none !important; }
    [data-smyw-moved-out="1"] { display: none !important; }
    i[data-smyw-ghost="1"] { display: block !important; height: 0 !important; width: 100% !important; margin: 0 !important; padding: 0 !important; pointer-events: none !important; }
    html.__smyw_picking, html.__smyw_picking * { cursor: crosshair !important; }
    html.__smyw_editing, html.__smyw_editing * { cursor: default !important; user-select: none !important; }
    html.__smyw_editing.__smyw_dragging, html.__smyw_editing.__smyw_dragging * { cursor: grabbing !important; }
    html.__smyw_editing [contenteditable="plaintext-only"],
    html.__smyw_editing [contenteditable="true"] {
      cursor: text !important; user-select: text !important;
      outline: 1.5px solid #0D99FF !important; outline-offset: 2px !important; caret-color: #0D99FF !important;
    }
    .smyw-user-placeholder {
      border: 1.5px dashed #9747FF; background: #F1E9FF; color: #6B21A8;
      border-radius: 6px; padding: 10px 12px; font: 500 12px/1.45 Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      display: flex; align-items: center; gap: 8px; margin: 6px 0;
    }
    .smyw-user-ov-mask, .smyw-ui-mask {
      position: fixed; inset: 0; background: rgba(0,0,0,.42); z-index: 1200;
      display: none; align-items: center; justify-content: center; padding: 24px;
      font-family: var(--smyw-font, Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif);
      color: var(--smyw-text, rgba(0,0,0,.88));
    }
    .smyw-user-ov-mask.open, .smyw-ui-mask.open { display: flex; }
    .smyw-user-ov-mask.drawer, .smyw-ui-mask.drawer { justify-content: flex-end; padding: 0; }
    .smyw-user-ov-box, .smyw-ui-box {
      background: var(--smyw-surface, #fff); border-radius: var(--smyw-radius-lg, 10px);
      box-shadow: 0 18px 48px rgba(0,0,0,.2); border: 1px solid var(--smyw-border, rgba(0,0,0,.08));
      width: 460px; max-width: 92vw; max-height: 85vh; overflow: hidden;
      display: flex; flex-direction: column;
    }
    .smyw-user-ov-box { padding: 16px; gap: 12px; overflow: auto; }
    .smyw-user-ov-mask.drawer .smyw-user-ov-box,
    .smyw-ui-mask.drawer .smyw-ui-box { border-radius: 0; height: 100vh; max-height: 100vh; width: 480px; }
    .smyw-user-ov-head, .smyw-ui-head {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      font-weight: 600; font-size: 15px; line-height: 1.4;
      padding: 16px 20px; border-bottom: 1px solid var(--smyw-border, rgba(0,0,0,.08));
    }
    .smyw-user-ov-head { padding: 0 0 10px; }
    .smyw-ui-body { padding: 18px 20px; overflow-y: auto; flex: 1; font-size: 13px; line-height: 1.6; display: flex; flex-direction: column; gap: 12px; }
    .smyw-ui-foot {
      display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      padding: 12px 20px; border-top: 1px solid var(--smyw-border, rgba(0,0,0,.08));
    }
    .smyw-ui-btn {
      height: 32px; padding: 0 14px; border-radius: var(--smyw-radius, 6px); cursor: pointer;
      border: 1px solid var(--smyw-border, #d9d9d9); background: var(--smyw-surface, #fff);
      color: var(--smyw-text, rgba(0,0,0,.88)); font: 500 13px/1 var(--smyw-font, inherit);
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    }
    .smyw-ui-btn.primary { background: var(--smyw-primary, #0D99FF); border-color: var(--smyw-primary, #0D99FF); color: var(--smyw-primary-fg, #fff); }
    .smyw-ui-btn.danger { background: var(--smyw-danger, #F24822); border-color: var(--smyw-danger, #F24822); color: #fff; }
  `;
  (document.head || document.documentElement).appendChild(docStyle);

  let diffOn = SIDE === 'after' && params.get('diff') !== '0' && !IS_PRESENT;
  let dimOn = false;
  let showFn = false;
  let canvasMode = !IS_PRESENT;
  let zoomK = 1;
  let picking = false;
  let editing = false;
  let focusId = null;
  let focusTimer = null;
  let pinCounter = 0;
  const pinIndexById = new Map();
  const titleById = new Map();
  const metaById = new Map();
  let commentPins = [];
  let watchedAnchors = [];
  let lastAnchorsJson = '';
  let panelConfig = null;
  let panelRoot = null;
  let panelMounted = false;
  let patchLoaded = false;

  // User Edit Layer state
  let currentEditOps = [];
  const undoFns = [];
  let selectedEditEl = null;
  let selectedEditLocator = null;
  let inlineEditingEl = null;
  let internalDrag = null;
  let suppressClick = false;
  let activeDrop = null;
  let activeUndo = undoFns;          // undo sink used by applySingleOp (main list or a per-panel list)
  let opScope;                       // op resolution scope: undefined = default, false = whole document, Element = scoped
  let lastReplayKey = '';            // idempotent replay key
  let interactMode = false;          // 1:1 interactive preview (Shell "交互预览")
  let panelMetaMap = {};             // { [panelId]: { extract } } for deferred panel-scoped edits
  const panelEditState = new Map();  // panelId -> { container, key, undo: [] }

  // Synchronous synthetic-click pass-through gate: while > 0 every smyw capture gate lets events through
  let synthDepth = 0;

  // Trigger Router state
  let routes = [];
  let routesRev = -1;
  const routeSessions = new Map();   // routeId -> { kind: 'dom' | 'native', node, restore, panelId }
  const routeOpeningUntil = new Map(); // routeId -> lock expiry (anti double-fire, 1.5s)

  if (diffOn) document.documentElement.classList.add('__smyw_diff');

  // Isolated Shadow DOM overlay on <html> — :host !important prevents target app CSS leaks
  const host = document.createElement('div');
  host.id = '__smyw_overlay_host';
  host.style.setProperty('--k', '1');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host {
        all: initial !important;
        position: fixed !important; inset: 0 !important;
        pointer-events: none !important; z-index: 2147483646 !important; overflow: visible !important;
      }
      .layer {
        position: fixed; inset: 0; pointer-events: none; overflow: visible;
        font-family: Inter, "SF Pro Text", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
        --s: calc(1px / var(--k, 1));
      }
      .dim-svg { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; display: none; }
      .box { position: fixed; box-sizing: border-box; pointer-events: none; border: 0; border-radius: 0; background: none; }
      .box.added { box-shadow: inset 0 0 0 var(--s) #14AE5C; }
      .box.modified { outline: var(--s) dashed #FFA629; outline-offset: calc(-1 * var(--s)); }
      .box.removed {
        outline: var(--s) dashed #F24822; outline-offset: calc(-1 * var(--s));
        background: repeating-linear-gradient(135deg, rgba(242,72,34,.07) 0 4px, transparent 4px 8px);
      }
      .box.ghost-line { height: 0 !important; border-top: calc(1.5px / var(--k, 1)) dashed #F24822 !important; }
      .box.user-edit, .box.moved-in { box-shadow: inset 0 0 0 var(--s) #9747FF; }
      .box.focus { box-shadow: inset 0 0 0 calc(2px / var(--k, 1)) #0D99FF, 0 0 0 calc(3px / var(--k, 1)) rgba(13,153,255,.28) !important; outline: none !important; }
      :host([data-editing="1"]) .box:not(.edit-sel):not(.focus) { opacity: .35; }
      .box.edit-sel { box-shadow: inset 0 0 0 calc(1.5px / var(--k, 1)) #0D99FF !important; outline: none !important; background: none !important; opacity: 1 !important; }
      .box.edit-sel i {
        position: absolute; width: calc(7px / var(--k, 1)); height: calc(7px / var(--k, 1));
        background: #fff; border: var(--s) solid #0D99FF; box-sizing: border-box;
        transform: translate(-50%, -50%);
      }
      .size-tag {
        position: fixed; pointer-events: none; background: #0D99FF; color: #fff;
        font: 500 11px/16px Inter, "SF Pro Text", -apple-system, sans-serif;
        padding: 0 5px; border-radius: 3px; white-space: nowrap;
        transform: translateX(-50%) scale(calc(1 / var(--k, 1))); transform-origin: 50% 0;
      }
      .tag-pill {
        position: fixed; pointer-events: none; padding: 0 5px; border-radius: 3px;
        font: 500 10px/16px Inter, -apple-system, "PingFang SC", sans-serif; color: #fff; white-space: nowrap;
        transform: scale(calc(1 / var(--k, 1))); transform-origin: 0 100%;
      }
      .tag-pill.moved-out { background: #F24822; }
      .tag-pill.moved-in { background: #9747FF; }
      .tag-pill.intent { background: #9747FF; }
      .fn-pill {
        position: fixed; pointer-events: none; padding: 0 5px; border-radius: 3px;
        background: #1E1E1E; color: rgba(255,255,255,.92);
        font: 500 10px/16px "JetBrains Mono", "SF Mono", ui-monospace, monospace;
        white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis;
        transform: scale(calc(1 / var(--k, 1))); transform-origin: 0 100%;
      }
      .pin {
        position: fixed; pointer-events: auto; cursor: pointer; user-select: none;
        min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px 9px 9px 2px;
        color: #fff; font: 600 10px/18px Inter, -apple-system, sans-serif;
        display: inline-flex; align-items: center; justify-content: center;
        border: 0; box-shadow: 0 0 0 1.5px #fff, 0 1px 3px rgba(0,0,0,.22);
      }
      .pin.added { background: #14AE5C; }
      .pin.modified { background: #FFA629; }
      .pin.removed { background: #F24822; }
      .cmt {
        position: fixed; pointer-events: auto; cursor: pointer; user-select: none;
        background: #1E1E1E; color: #fff; border: 0; border-radius: 9px 9px 9px 2px;
        font: 600 10px/18px Inter, -apple-system, sans-serif;
        padding: 0 6px; height: 18px; box-shadow: 0 0 0 1.5px #fff, 0 1px 3px rgba(0,0,0,.25);
      }
      .pick-box {
        position: fixed; pointer-events: none; display: none; border: 0; background: none;
        box-shadow: inset 0 0 0 calc(1px / var(--k, 1)) #0D99FF; border-radius: 0;
      }
      .pick-tag {
        position: fixed; pointer-events: none; display: none;
        background: none; color: #0D99FF; padding: 0;
        font: 500 11px/16px Inter, "SF Pro Text", -apple-system, "PingFang SC", sans-serif;
        white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis;
        transform: scale(calc(1 / var(--k, 1))); transform-origin: 0 100%;
        text-shadow: 0 0 3px #fff, 0 0 6px #fff;
      }
      .drop-line { position: fixed; pointer-events: none; display: none; background: #0D99FF; }
      .drop-line::before, .drop-line::after {
        content: ""; position: absolute; width: calc(6px / var(--k, 1)); height: calc(6px / var(--k, 1));
        border-radius: 50%; background: #fff; border: calc(1.5px / var(--k, 1)) solid #0D99FF; box-sizing: border-box;
      }
      .drop-line.h::before { left: 0; top: 50%; transform: translate(-50%, -50%); }
      .drop-line.h::after  { right: 0; top: 50%; transform: translate(50%, -50%); }
      .drop-line.v::before { top: 0; left: 50%; transform: translate(-50%, -50%); }
      .drop-line.v::after  { bottom: 0; left: 50%; transform: translate(-50%, 50%); }
      .drop-box {
        position: fixed; pointer-events: none; display: none;
        border: 0; background: rgba(13,153,255,.06);
        box-shadow: inset 0 0 0 calc(1.5px / var(--k, 1)) #0D99FF;
      }
      .toast {
        position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        background: #1E1E1E; color: #fff; padding: 7px 14px; border-radius: 8px;
        font: 500 12px/18px Inter, -apple-system, sans-serif;
        box-shadow: 0 8px 24px rgba(0,0,0,.22); opacity: 0; pointer-events: none; transition: opacity .15s;
      }
      .toast.open { opacity: 1; }
      .focus-spot {
        position: fixed; display: none; box-sizing: border-box; pointer-events: none; z-index: 8;
        background: rgba(13, 153, 255, .14);
        box-shadow: inset 0 0 0 calc(2.5px / var(--k, 1)) #0D99FF, 0 0 0 calc(6px / var(--k, 1)) rgba(13, 153, 255, .24);
      }
      .focus-spot.active { display: block; animation: smyw-spot 3s cubic-bezier(.2, 0, .2, 1) forwards; }
      .focus-spot-lbl {
        position: fixed; display: none; pointer-events: none; z-index: 9;
        background: #0D99FF; color: #fff; padding: 2px 8px; border-radius: 5px;
        font: 600 11px/16px Inter, "SF Pro Text", -apple-system, "PingFang SC", sans-serif;
        box-shadow: 0 2px 10px rgba(13, 153, 255, .38); white-space: nowrap; max-width: 280px;
        overflow: hidden; text-overflow: ellipsis;
        transform: translateY(-100%) scale(calc(1 / var(--k, 1))); transform-origin: 0 100%;
      }
      .focus-spot-lbl.active { display: block; animation: smyw-spot-lbl 3s cubic-bezier(.2, 0, .2, 1) forwards; }
      @keyframes smyw-spot {
        0%   { opacity: 0; box-shadow: inset 0 0 0 calc(2.5px / var(--k, 1)) #0D99FF, 0 0 0 calc(16px / var(--k, 1)) rgba(13, 153, 255, .44); }
        10%  { opacity: 1; box-shadow: inset 0 0 0 calc(2.5px / var(--k, 1)) #0D99FF, 0 0 0 calc(5px / var(--k, 1)) rgba(13, 153, 255, .26); }
        34%  { opacity: 1; box-shadow: inset 0 0 0 calc(2.5px / var(--k, 1)) #0D99FF, 0 0 0 calc(11px / var(--k, 1)) rgba(13, 153, 255, .34); }
        58%  { opacity: 1; box-shadow: inset 0 0 0 calc(2.5px / var(--k, 1)) #0D99FF, 0 0 0 calc(5px / var(--k, 1)) rgba(13, 153, 255, .24); }
        84%  { opacity: 1; }
        100% { opacity: 0; }
      }
      .multi-box {
        position: fixed; pointer-events: none;
        border: calc(2px / var(--k, 1)) solid #0D99FF;
        background: rgba(13, 153, 255, .10);
        border-radius: calc(4px / var(--k, 1));
        box-sizing: border-box;
      }
      .multi-badge {
        position: absolute; top: calc(-10px / var(--k, 1)); left: calc(-10px / var(--k, 1));
        min-width: calc(18px / var(--k, 1)); height: calc(18px / var(--k, 1));
        padding: 0 calc(4px / var(--k, 1));
        border-radius: 999px; background: #0D99FF; color: #fff;
        font: 700 calc(10px / var(--k, 1))/calc(18px / var(--k, 1)) -apple-system, BlinkMacSystemFont, sans-serif;
        text-align: center; box-shadow: 0 calc(1px / var(--k, 1)) calc(4px / var(--k, 1)) rgba(13, 153, 255, .35);
      }
      @keyframes smyw-spot-lbl {
        0%   { opacity: 0; }
        8%   { opacity: 1; }
        84%  { opacity: 1; }
        100% { opacity: 0; }
      }
    </style>
    <svg class="dim-svg" id="dim-svg"></svg>
    <div class="layer" id="boxes"></div>
    <div class="layer" id="multi-boxes"></div>
    <div class="layer" id="pins"></div>
    <div class="focus-spot" id="focus-spot"></div>
    <div class="focus-spot-lbl" id="focus-spot-lbl"></div>
    <div class="pick-box" id="pick-box"></div>
    <div class="pick-tag" id="pick-tag"></div>
    <div class="drop-box" id="drop-box"></div>
    <div class="drop-line" id="drop-line"></div>
    <div class="toast" id="toast"></div>
  `;
  document.documentElement.appendChild(host);

  const dimSvg = shadow.getElementById('dim-svg');
  const boxesLayer = shadow.getElementById('boxes');
  const multiBoxesLayer = shadow.getElementById('multi-boxes');
  const pinsLayer = shadow.getElementById('pins');
  let multiSelectItems = [];
  const focusSpot = shadow.getElementById('focus-spot');
  const focusSpotLbl = shadow.getElementById('focus-spot-lbl');
  const pickBox = shadow.getElementById('pick-box');
  const pickTag = shadow.getElementById('pick-tag');
  const dropBox = shadow.getElementById('drop-box');
  const dropLine = shadow.getElementById('drop-line');
  const toastEl = shadow.getElementById('toast');
  let focusNode = null;

  function post(type, payload) {
    try { window.parent.postMessage(Object.assign({ type, side: SIDE, page: PAGE_ID, panel: PANEL_ID || '' }, payload || {}), '*'); } catch {}
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Real hit-test occlusion check (prevents wireframe bleed-through over open modals/drawers)
  function hitBelongsTo(node, hit) {
    if (!hit) return false;
    return hit === node || node.contains(hit) || hit.contains(node);
  }
  function isPointOccluded(node, px, py) {
    if (px < 0 || py < 0 || px >= window.innerWidth || py >= window.innerHeight) return true;
    const hit = document.elementFromPoint(px, py);
    return !hitBelongsTo(node, hit);
  }
  function isNodeOccluded(node, r) {
    const padX = Math.min(12, r.width * 0.25);
    const padY = Math.min(12, r.height * 0.25);
    const pts = [
      [r.left + r.width * 0.5, r.top + r.height * 0.5],
      [r.left + padX, r.top + padY],
      [r.right - padX, r.top + padY],
      [r.left + padX, r.bottom - padY],
      [r.right - padX, r.bottom - padY]
    ];
    for (const [px, py] of pts) {
      if (!isPointOccluded(node, px, py)) return false;
    }
    return true;
  }

  function clippedRect(node) {
    const r = node.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    let cur = node.parentElement;
    while (cur && cur !== document.documentElement) {
      const cs = getComputedStyle(cur);
      const ov = cs.overflow + ' ' + cs.overflowX + ' ' + cs.overflowY;
      if (/(hidden|auto|scroll|clip)/.test(ov)) {
        const cr = cur.getBoundingClientRect();
        left = Math.max(left, cr.left);
        top = Math.max(top, cr.top);
        right = Math.min(right, cr.right);
        bottom = Math.min(bottom, cr.bottom);
      }
      cur = cur.parentElement;
    }
    left = Math.max(left, 0);
    top = Math.max(top, 0);
    right = Math.min(right, window.innerWidth);
    bottom = Math.min(bottom, window.innerHeight);
    if (right - left < 2 || bottom - top < 2) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  // ---- Shared DOM helpers (visibility / waiting / synthetic clicks) ----
  function safeQuery(sel, root) {
    if (!sel) return null;
    try { return (root || document).querySelector(sel); } catch { return null; }
  }
  function safeQueryAll(sel, root) {
    if (!sel) return [];
    try { return [...(root || document).querySelectorAll(sel)]; } catch { return []; }
  }
  function isShownEl(node) {
    if (!node || node.nodeType !== 1 || !node.isConnected) return false;
    const r = node.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(node);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    return true;
  }
  function delay(ms) { return new Promise((res) => setTimeout(res, ms)); }
  function waitForEl(sel, timeout = 1500, opts = {}) {
    return new Promise((resolve) => {
      if (!sel) { resolve(null); return; }
      const pick = () => {
        const list = safeQueryAll(sel);
        if (!list.length) return null;
        if (opts.visible) return list.find(isShownEl) || null;
        return list.find(isShownEl) || list[0];
      };
      const now = pick();
      if (now) { resolve(now); return; }
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        try { obs.disconnect(); } catch {}
        clearInterval(poll);
        clearTimeout(timer);
        resolve(v);
      };
      const obs = new MutationObserver(() => { const n = pick(); if (n) finish(n); });
      try { obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'] }); } catch {}
      const poll = setInterval(() => { const n = pick(); if (n) finish(n); }, 60);
      const timer = setTimeout(() => finish(null), timeout);
    });
  }
  // Fire a full synchronous pointer/mouse/click sequence. synthDepth lets it pass through every smyw capture
  // gate (edit/pick/route) so React/Vue/etc. lazy-mounted popups open even while edit mode is active.
  function fireSynthClick(target) {
    if (!target || target.nodeType !== 1) return false;
    synthDepth++;
    try {
      const r = target.getBoundingClientRect();
      const base = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      const ptr = { pointerId: 1, pointerType: 'mouse', isPrimary: true };
      try { target.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, base, ptr, { buttons: 1 }))); } catch {}
      try { target.dispatchEvent(new MouseEvent('mousedown', Object.assign({}, base, { buttons: 1 }))); } catch {}
      try { target.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, base, ptr, { buttons: 0 }))); } catch {}
      try { target.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, base, { buttons: 0 }))); } catch {}
      try { target.click(); } catch {}
    } finally {
      synthDepth--;
    }
    return true;
  }
  function parsePlanSteps(action) {
    if (Array.isArray(action)) return action.filter((s) => s && s.sel).map((s) => ({ kind: s.kind === 'open' ? 'open' : 'click', sel: String(s.sel) }));
    const out = [];
    for (const step of String(action || '').split(';').map((s) => s.trim()).filter(Boolean)) {
      if (step.startsWith('click:')) out.push({ kind: 'click', sel: step.slice(6).trim() });
      else if (step.startsWith('open:')) out.push({ kind: 'open', sel: step.slice(5).trim() });
    }
    return out.filter((s) => s.sel);
  }

  // ---- Robust Element Locator & Semantic Target Normalization ----
  const STATE_CLS = /(^is-|^has-|active$|selected$|open$|opened$|hover$|focus$|focused$|checked$|disabled$|loading$|^loading|expanded$|visible$|^__smyw|^css-[a-z0-9]{5,}$|^sc-[a-z0-9]+|__[a-z0-9]{5,}$)/i;
  // Framework auto-increment ids are unstable across reloads/renders (React useId, rc-*, radix, headlessui, el-id, mui)
  const UNSTABLE_ID = /^(:r[0-9a-z]*:|rc-|radix-|headlessui-|el-id-|mui-)/i;
  function isStableId(id) { return !!id && !/^\d/.test(id) && !UNSTABLE_ID.test(id); }
  function cssPath(node, opts = {}) {
    if (!node || node.nodeType !== 1) return '';
    if (node.dataset && node.dataset.smywEid) return `[data-smyw-eid="${CSS.escape(node.dataset.smywEid)}"]`;
    if (node.dataset && node.dataset.smywId) return `[data-smyw-id="${CSS.escape(node.dataset.smywId)}"]`;
    if (isStableId(node.id)) return '#' + CSS.escape(node.id);
    const tid = node.getAttribute('data-testid');
    if (tid) return `[data-testid="${CSS.escape(tid)}"]`;
    // Inside a panel iframe compute the path relative to panelRoot (re-resolvable in the 1:1 page via scopeExtract)
    const scope = opts.scope !== undefined ? opts.scope
      : (PANEL_ID && panelRoot && panelRoot.isConnected && node !== panelRoot && panelRoot.contains(node) ? panelRoot : null);
    const countIn = (sel) => {
      try { return scope ? scope.querySelectorAll(sel).length : document.querySelectorAll(sel).length; } catch { return 0; }
    };
    const parts = [];
    let cur = node;
    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== scope && parts.length < 16) {
      if (cur.dataset && cur.dataset.smywEid) { parts.unshift(`[data-smyw-eid="${CSS.escape(cur.dataset.smywEid)}"]`); break; }
      if (cur.dataset && cur.dataset.smywId) { parts.unshift(`[data-smyw-id="${CSS.escape(cur.dataset.smywId)}"]`); break; }
      if (isStableId(cur.id)) { parts.unshift('#' + CSS.escape(cur.id)); break; }
      let seg = cur.tagName.toLowerCase();
      const cls = [...cur.classList].filter((c) => c && !STATE_CLS.test(c)).slice(0, 2);
      if (cls.length) seg += '.' + cls.map((c) => CSS.escape(c)).join('.');
      if (cur.parentElement) {
        const sibs = [...cur.parentElement.children].filter((x) => x.tagName === cur.tagName);
        if (sibs.length > 1) seg += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      }
      parts.unshift(seg);
      const candidate = parts.join(' > ');
      if (countIn(candidate) === 1) return candidate;
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function elemTextSample(node) {
    if (!node) return '';
    return (node.innerText || node.getAttribute('placeholder') || node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  }
  function elemLabel(node) {
    if (!node) return '';
    const txt = elemTextSample(node);
    const tag = node.tagName.toLowerCase();
    return txt ? `${tag} · ${txt.slice(0, 24)}${txt.length > 24 ? '…' : ''}` : tag;
  }

  function normalizeTarget(raw, deep) {
    if (!raw || raw === host || host.contains(raw) || raw === document.body || raw === document.documentElement) return null;
    let node = raw;
    // Lift SVG child elements to HTML parent
    if (node.ownerSVGElement) node = node.ownerSVGElement.parentElement || node.ownerSVGElement;
    if (node.tagName && node.tagName.toLowerCase() === 'svg' && node.parentElement && node.parentElement !== document.body) {
      node = node.parentElement;
    }
    if (!node || node === document.body || node === document.documentElement) return null;
    if (PANEL_ID && panelRoot && !panelRoot.contains(node)) return null;
    if (node.getAttribute('data-smyw-ghost') === '1' || node.getAttribute('data-smyw-moved-out') === '1') return null;
    if (!deep) {
      // Single click lifts inner <span> inside a button/link/tab to the semantic interactive root
      const interactive = node.closest('button, a, label, [role="button"], [role="tab"]');
      if (interactive && interactive !== document.body && (!panelRoot || panelRoot.contains(interactive))) node = interactive;
    }
    return node;
  }

  function buildLocator(node) {
    if (!node || node.nodeType !== 1) return null;
    const loc = { sel: cssPath(node), tag: node.tagName.toLowerCase(), text: elemTextSample(node).slice(0, 48) };
    if (node.dataset && node.dataset.smywEid) loc.eid = node.dataset.smywEid;
    if (node.dataset && node.dataset.smywId) loc.chg = node.dataset.smywId;
    if (isStableId(node.id)) loc.id = node.id;
    const attr = node.getAttribute('data-testid') || node.getAttribute('name') || node.getAttribute('aria-label');
    if (attr) loc.attr = attr;
    return loc;
  }

  // Default resolution scope: inside a mounted panel iframe, locators are relative to panelRoot
  function defaultScope() {
    return (PANEL_ID && panelRoot && panelRoot.isConnected) ? panelRoot : null;
  }
  function resolveLocator(loc, scopeArg) {
    if (!loc) return null;
    const scope = scopeArg !== undefined ? scopeArg : (opScope !== undefined ? (opScope || null) : defaultScope());
    const within = (n) => !!n && (!scope || scope === n || scope.contains(n));
    const qsa = (sel) => {
      const out = [];
      try {
        if (scope) {
          if (scope.matches(sel)) out.push(scope);
          scope.querySelectorAll(sel).forEach((n) => out.push(n));
        } else {
          document.querySelectorAll(sel).forEach((n) => out.push(n));
        }
      } catch {}
      return out;
    };
    if (typeof loc === 'string') return qsa(loc)[0] || null;
    if (loc.eid) { const n = qsa(`[data-smyw-eid="${CSS.escape(loc.eid)}"]`)[0]; if (n) return n; }
    if (loc.chg) { const n = qsa(`[data-smyw-id="${CSS.escape(loc.chg)}"]`)[0]; if (n) return n; }
    if (loc.id && isStableId(loc.id)) { const n = document.getElementById(loc.id); if (within(n)) return n; }
    if (loc.sel) {
      const list = qsa(loc.sel);
      if (list.length === 1) return list[0];
      if (list.length > 1 && loc.text) {
        const hit = list.find((x) => elemTextSample(x).includes(loc.text.slice(0, 16)));
        if (hit) return hit;
      }
      if (list.length) return list[0];
    }
    if (loc.tag && loc.text) {
      const exact = qsa(loc.tag).find((x) => elemTextSample(x) === loc.text);
      if (exact) return exact;
    }
    return null;
  }

  // Clean clone of all smyw/id attributes so locators never collide
  const STRIP_ATTRS = ['id', 'data-smyw-id', 'data-smyw-chg', 'data-smyw-eid', 'data-smyw-user-chg', 'data-smyw-moved-out', 'data-smyw-moved-in', 'data-smyw-intent', 'contenteditable'];
  function sanitizeClone(root) {
    const cleanOne = (elNode) => STRIP_ATTRS.forEach((a) => elNode.removeAttribute(a));
    cleanOne(root);
    root.querySelectorAll('*').forEach(cleanOne);
    return root;
  }

  // ---- Coalesced Overlay Render + Figma Focus Dim Veil + Hotspots + Anchors ----
  let rafScheduled = false;
  let lastHotspotsJson = '';
  function scheduleLayout() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      layoutOverlay();
    });
  }

  function renderDimVeil(cutouts) {
    // Serene Figma white focus veil (available whenever Spotlight toggle D is enabled)
    if (!dimOn || !diffOn || SIDE !== 'after' || PANEL_ID || !cutouts.length) {
      dimSvg.style.display = 'none';
      dimSvg.innerHTML = '';
      return;
    }
    const W = window.innerWidth || 1400;
    const H = window.innerHeight || 900;
    const parts = [`M0 0 H${W} V${H} H0 Z`];
    cutouts.forEach((r) => {
      const x = Math.max(0, r.left - 3), y = Math.max(0, r.top - 3);
      parts.push(`M${x} ${y} H${x + r.width + 6} V${y + r.height + 6} H${x} Z`);
    });
    dimSvg.style.display = 'block';
    dimSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    dimSvg.innerHTML = `<path d="${parts.join(' ')}" fill="rgba(255, 255, 255, 0.62)" fill-rule="evenodd"/>`;
  }

  function renderMultiBoxes() {
    multiBoxesLayer.innerHTML = '';
    if (!multiSelectItems.length) return;
    for (const item of multiSelectItems) {
      if (!item || !item.selector) continue;
      let el = null;
      try { el = document.querySelector(item.selector); } catch {}
      if (!el || el === host || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) continue;
      const box = document.createElement('div');
      box.className = 'multi-box';
      box.style.left = r.left + 'px';
      box.style.top = r.top + 'px';
      box.style.width = r.width + 'px';
      box.style.height = r.height + 'px';
      const badge = document.createElement('span');
      badge.className = 'multi-badge';
      badge.textContent = String(item.index || '');
      box.appendChild(badge);
      multiBoxesLayer.appendChild(box);
    }
  }

  function layoutOverlay() {
    boxesLayer.innerHTML = '';
    pinsLayer.innerHTML = '';
    renderMultiBoxes();
    const hotspots = [];
    const dimCutouts = [];
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;

    if (SIDE === 'after' && diffOn && (!PANEL_ID || panelRoot)) {
      const scopeRoot = panelRoot || document;

      // 1. Agent-marked changes
      scopeRoot.querySelectorAll('[data-smyw-chg]').forEach((node) => {
        const chg = node.getAttribute('data-smyw-chg');
        const id = node.getAttribute('data-smyw-id');
        if (!chg || chg === 'unchanged') return;
        const r = clippedRect(node);
        if (!r || isNodeOccluded(node, r)) return;
        dimCutouts.push(r);

        const box = document.createElement('div');
        box.className = 'box ' + chg + (focusId && id === focusId ? ' focus' : '');
        box.style.left = r.left + 'px';
        box.style.top = r.top + 'px';
        box.style.width = r.width + 'px';
        box.style.height = r.height + 'px';
        boxesLayer.appendChild(box);

        if (showFn && id) {
          const meta = metaById.get(id);
          const fnTxt = meta && (meta.fn || meta.component);
          if (fnTxt) {
            const fp = document.createElement('div');
            fp.className = 'fn-pill';
            fp.textContent = meta.fn ? `fn ${meta.fn}` : `<${meta.component}>`;
            fp.style.left = r.left + 'px';
            fp.style.top = Math.max(0, r.top - (2 / zoomK)) + 'px';
            boxesLayer.appendChild(fp);
          }
        }

        if (id) {
          let num = pinIndexById.get(id);
          if (!num) { num = ++pinCounter; pinIndexById.set(id, num); }
          const title = titleById.get(id) || ('改动 #' + num);
          const pinX = clamp(r.left + 4, 4, Math.max(4, r.right - 22));
          const pinY = clamp(r.top + 4, 4, Math.max(4, r.bottom - 22));

          hotspots.push({
            kind: 'pin',
            id,
            num,
            type: chg,
            title,
            x: Math.round(r.left + scrollX),
            y: Math.round(r.top + scrollY),
            boxX: Math.round(r.left + scrollX),
            boxY: Math.round(r.top + scrollY),
            boxW: Math.round(r.width),
            boxH: Math.round(r.height)
          });

          if (!canvasMode && !editing) {
            const pin = document.createElement('button');
            pin.type = 'button';
            pin.className = 'pin ' + chg;
            pin.textContent = String(num);
            pin.title = title;
            pin.style.left = pinX + 'px';
            pin.style.top = pinY + 'px';
            pin.addEventListener('click', (e) => {
              e.preventDefault(); e.stopPropagation();
              post('smyw:select-change', { id });
            });
            pinsLayer.appendChild(pin);
          }
        }
      });

      // 2. Moved-out 0-height ghost line markers
      scopeRoot.querySelectorAll('i[data-smyw-ghost="1"]').forEach((g) => {
        const r = g.getBoundingClientRect();
        if (r.width < 4) return;
        const line = document.createElement('div');
        line.className = 'box ghost-line';
        line.style.left = r.left + 'px';
        line.style.top = r.top + 'px';
        line.style.width = r.width + 'px';
        boxesLayer.appendChild(line);
      });

      // 3. User direct-edit highlights (purple #9747FF)
      scopeRoot.querySelectorAll('[data-smyw-user-chg], [data-smyw-intent]').forEach((node) => {
        if (node.getAttribute('data-smyw-moved-out') === '1') return;
        const r = clippedRect(node);
        if (!r || isNodeOccluded(node, r)) return;
        dimCutouts.push(r);
        const uchg = node.getAttribute('data-smyw-user-chg');
        const movedIn = node.getAttribute('data-smyw-moved-in') === '1';
        const intent = node.getAttribute('data-smyw-intent');
        const cls = uchg === 'removed' ? 'removed' : movedIn ? 'moved-in' : 'user-edit';

        const box = document.createElement('div');
        box.className = 'box ' + cls;
        box.style.left = r.left + 'px';
        box.style.top = r.top + 'px';
        box.style.width = r.width + 'px';
        box.style.height = r.height + 'px';
        boxesLayer.appendChild(box);

        if ((movedIn || intent) && !(editing && node === selectedEditEl)) {
          const pill = document.createElement('div');
          pill.className = 'tag-pill ' + (movedIn ? 'moved-in' : 'intent');
          pill.textContent = movedIn ? '移入' : intent;
          pill.style.left = r.left + 'px';
          pill.style.top = Math.max(18 / zoomK, r.top - (2 / zoomK)) + 'px';
          boxesLayer.appendChild(pill);
        }
      });
    }

    // 4. Figma-style Edit Selection Box (1.5px #0D99FF + 4 corner handles + W × H size pill!)
    if (editing && selectedEditEl && document.contains(selectedEditEl)) {
      const sr = clippedRect(selectedEditEl);
      if (sr) {
        const sb = document.createElement('div');
        sb.className = 'box edit-sel';
        sb.style.left = sr.left + 'px';
        sb.style.top = sr.top + 'px';
        sb.style.width = sr.width + 'px';
        sb.style.height = sr.height + 'px';
        [['0%', '0%'], ['100%', '0%'], ['0%', '100%'], ['100%', '100%']].forEach(([lx, ty]) => {
          const hnd = document.createElement('i');
          hnd.style.left = lx;
          hnd.style.top = ty;
          sb.appendChild(hnd);
        });
        boxesLayer.appendChild(sb);

        const sz = document.createElement('div');
        sz.className = 'size-tag';
        sz.textContent = `${Math.round(sr.width)} × ${Math.round(sr.height)}`;
        sz.style.left = (sr.left + sr.width / 2) + 'px';
        sz.style.top = (sr.bottom + (6 / zoomK)) + 'px';
        boxesLayer.appendChild(sz);
      }
    }

    renderDimVeil(dimCutouts);

    // Keep 3-second spotlight aligned during zoom/scroll
    if (focusNode && document.contains(focusNode) && focusSpot.classList.contains('active')) {
      const fr = clippedRect(focusNode);
      if (fr) {
        focusSpot.style.left = fr.left + 'px';
        focusSpot.style.top = fr.top + 'px';
        focusSpot.style.width = fr.width + 'px';
        focusSpot.style.height = fr.height + 'px';
        focusSpotLbl.style.left = fr.left + 'px';
        focusSpotLbl.style.top = Math.max(22 / zoomK, fr.top - (6 / zoomK)) + 'px';
      }
    }

    // 5. Comment count badges (Before & After)
    if (commentPins.length && !PANEL_ID) {
      const grouped = new Map();
      for (const c of commentPins) {
        if (c.kind && c.kind !== 'node') continue;
        if (c.page && PAGE_ID && c.page !== PAGE_ID) continue;
        if ((c.side || 'after') !== SIDE) continue;
        const key = c.selector || (c.changeId ? `[data-smyw-id="${CSS.escape(c.changeId)}"]` : '');
        if (!key) continue;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(c);
      }
      for (const [sel, list] of grouped.entries()) {
        let node = null;
        try { node = document.querySelector(sel); } catch {}
        if (!node) continue;
        const r = clippedRect(node);
        if (!r || isNodeOccluded(node, r)) continue;
        const cx = clamp(r.right - 18, 6, Math.max(6, window.innerWidth - 36));
        const cy = clamp(r.top + 4, 4, Math.max(4, window.innerHeight - 24));
        hotspots.push({
          kind: 'comment',
          id: list[0].id,
          selector: sel,
          count: list.length,
          title: list.map((x) => x.text).join('\n'),
          x: Math.round(r.right + scrollX),
          y: Math.round(r.top + scrollY)
        });
        if (!canvasMode && !editing) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cmt';
          b.textContent = String(list.length);
          b.title = list.map((x) => x.text).join('\n');
          b.style.left = cx + 'px';
          b.style.top = cy + 'px';
          b.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            post('smyw:open-comment', { id: list[0].id, selector: sel });
          });
          pinsLayer.appendChild(b);
        }
      }
    }

    if (SIDE === 'after' && !PANEL_ID) {
      const json = JSON.stringify(hotspots);
      if (json !== lastHotspotsJson) {
        lastHotspotsJson = json;
        post('smyw:hotspots', { hotspots });
      }
    }

    // 6. Watched trigger anchors for Figma hierarchical flow wires
    if (watchedAnchors.length) {
      const out = {};
      for (const a of watchedAnchors) {
        let node = null;
        if (a.selector) {
          try {
            const cand = document.querySelector(a.selector);
            if (cand) {
              const cr = cand.getBoundingClientRect();
              if (cr.width || cr.height) node = cand;
            }
          } catch {}
        }
        if (!node && a.changeId) {
          try {
            const cand = document.querySelector(`[data-smyw-id="${CSS.escape(a.changeId)}"]`);
            if (cand) {
              const cr = cand.getBoundingClientRect();
              if (cr.width || cr.height) node = cand;
            }
          } catch {}
        }
        if (!node) continue;
        const r = node.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        out[a.key] = {
          x: Math.round(r.right + scrollX),
          y: Math.round(r.top + r.height / 2 + scrollY),
          left: Math.round(r.left + scrollX),
          top: Math.round(r.top + scrollY),
          w: Math.round(r.width),
          h: Math.round(r.height)
        };
      }
      const aJson = JSON.stringify(out);
      if (aJson !== lastAnchorsJson) {
        lastAnchorsJson = aJson;
        post('smyw:anchors', { anchors: out });
      }
    }
  }

  const markResizeObs = new ResizeObserver(() => scheduleLayout());

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '').trim();
    return t.content.firstElementChild;
  }

  function mark(node, id, type = 'modified', meta) {
    if (!node || node.nodeType !== 1) return node;
    const cid = String(id || ('chg-' + (++pinCounter)));
    const chg = ['added', 'modified', 'removed', 'unchanged'].includes(type) ? type : 'modified';
    if (node.getAttribute('data-smyw-id') !== cid) node.setAttribute('data-smyw-id', cid);
    if (node.getAttribute('data-smyw-chg') !== chg) node.setAttribute('data-smyw-chg', chg);
    if (typeof meta === 'string') titleById.set(cid, meta);
    else if (meta && typeof meta === 'object') {
      if (meta.title) titleById.set(cid, meta.title);
      metaById.set(cid, meta);
    }
    if (!pinIndexById.has(cid)) pinIndexById.set(cid, ++pinCounter);
    try { markResizeObs.observe(node); } catch {}
    scheduleLayout();
    return node;
  }

  function ready(selector, fn, opts = {}) {
    let ran = false;
    const run = () => {
      const target = typeof selector === 'string' ? document.querySelector(selector) : selector;
      if (!target) return false;
      if (!opts.repeat && ran) return true;
      ran = true;
      try { fn(target); } catch (err) { console.error('[smyw patch]', err); post('smyw:patch-error', { message: String(err && err.message || err) }); }
      return true;
    };
    if (run() && !opts.repeat) return;
    const obs = new MutationObserver((records) => {
      if (records.every((r) => r.target === host || host.contains(r.target))) return;
      if (run() && !opts.repeat) obs.disconnect();
    });
    const root = document.body || document.documentElement;
    if (root) obs.observe(root, { childList: true, subtree: true });
    setTimeout(() => { if (!opts.repeat) obs.disconnect(); }, opts.timeout || 15000);
  }

  function insert(selector, pos, html, meta) {
    ready(selector, (target) => {
      const node = typeof html === 'string' ? el(html) : html;
      if (!node) return;
      if (pos === 'replace') target.replaceWith(node);
      else target.insertAdjacentElement(pos || 'beforeend', node);
      if (meta && meta.id) mark(node, meta.id, meta.type || 'added', meta);
    });
  }

  function remove(selector, meta) {
    ready(selector, (target) => {
      if (meta && meta.id) mark(target, meta.id, 'removed', meta);
      else { target.setAttribute('data-smyw-chg', 'removed'); scheduleLayout(); }
    });
  }

  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = String(msg || '');
    toastEl.classList.add('open');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('open'), 2400);
  }

  // ---- Framework-Agnostic Theme Extraction, Semantic Harvesting & CSSOM Dead-Class Audit ----
  const harvestedBtns = { default: null, primary: null, danger: null };
  let pageTheme = {
    font: '', text: '', surface: '#ffffff', border: 'rgba(0,0,0,.12)',
    radius: '6px', radiusLg: '10px', primary: '#0D99FF', primaryFg: '#ffffff', danger: '#F24822'
  };

  function parseRgba(str) {
    const m = String(str || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] !== undefined ? Number(m[4]) : 1 };
  }
  function rgbSaturation(c) {
    if (!c) return 0;
    return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
  }
  function rgbLuminance(c) {
    if (!c) return 1;
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  }
  function isReddish(c) {
    return !!c && c.a > 0.35 && c.r >= 165 && c.r > c.g * 1.45 && c.r > c.b * 1.45;
  }
  function isVisibleBox(node, minW = 20, minH = 16) {
    if (!node || node === host || host.contains(node)) return false;
    if (node.closest('[data-smyw-moved-out="1"], .smyw-user-ov-mask, .smyw-ui-mask')) return false;
    const cs = getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = node.getBoundingClientRect();
    return r.width >= minW && r.height >= minH;
  }

  function classifyButtonsAndTheme() {
    if (!document.body) return;
    const bcs = getComputedStyle(document.body);
    pageTheme.font = bcs.fontFamily || pageTheme.font;
    pageTheme.text = bcs.color || pageTheme.text;

    let defBtn = null, priBtn = null, danBtn = null;
    const btns = [...document.querySelectorAll('button, [role="button"]')];
    for (const b of btns) {
      if (!isVisibleBox(b, 32, 22)) continue;
      const r = b.getBoundingClientRect();
      if (r.width > 360 || r.height > 64) continue;
      const txt = (b.textContent || '').trim();
      if (!txt || txt.length > 24) continue;
      const cs = getComputedStyle(b);
      const bg = parseRgba(cs.backgroundColor);
      const fg = parseRgba(cs.color);
      const bc = parseRgba(cs.borderTopColor);
      const hasBorder = parseFloat(cs.borderTopWidth) > 0 && bc && bc.a > 0.08;
      const solidBg = bg && bg.a > 0.6;
      const sat = solidBg ? rgbSaturation(bg) : 0;
      const lum = solidBg ? rgbLuminance(bg) : 1;

      if (!danBtn && (isReddish(bg) || (isReddish(fg) && hasBorder))) {
        danBtn = b;
        pageTheme.danger = isReddish(bg) ? cs.backgroundColor : cs.color;
      } else if (!priBtn && solidBg && (sat >= 45 || (lum < 0.25 && fg && rgbLuminance(fg) > 0.7)) && !isReddish(bg)) {
        priBtn = b;
        pageTheme.primary = cs.backgroundColor;
        pageTheme.primaryFg = cs.color;
        if (cs.borderRadius && cs.borderRadius !== '0px') pageTheme.radius = cs.borderRadius;
      } else if (!defBtn && (hasBorder || (solidBg && lum > 0.75))) {
        defBtn = b;
        if (hasBorder) pageTheme.border = cs.borderTopColor;
        if (cs.borderRadius && cs.borderRadius !== '0px' && pageTheme.radius === '6px') pageTheme.radius = cs.borderRadius;
      }
      if (defBtn && priBtn && danBtn) break;
    }

    // Strip transient state classes (loading/active/open/disabled…) so harvested templates never look "stuck"
    const stableCls = (b) => {
      const raw = typeof b.className === 'string' ? b.className : (b.getAttribute('class') || '');
      return raw.split(/\s+/).filter((c) => c && !STATE_CLS.test(c)).join(' ');
    };
    harvestedBtns.default = defBtn ? { cls: stableCls(defBtn), style: defBtn.getAttribute('style') || '' } : null;
    harvestedBtns.primary = priBtn ? { cls: stableCls(priBtn), style: priBtn.getAttribute('style') || '' } : null;
    harvestedBtns.danger = danBtn ? { cls: stableCls(danBtn), style: danBtn.getAttribute('style') || '' } : null;

    // Sample a visible card-like container for surface/border/radiusLg
    for (const c of document.querySelectorAll('div, section, article')) {
      if (!isVisibleBox(c, 220, 80)) continue;
      const cs = getComputedStyle(c);
      const bg = parseRgba(cs.backgroundColor);
      const hasBorder = parseFloat(cs.borderTopWidth) > 0;
      const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
      if (bg && bg.a > 0.85 && (hasBorder || hasShadow) && cs.borderRadius && cs.borderRadius !== '0px') {
        pageTheme.surface = cs.backgroundColor;
        if (hasBorder) pageTheme.border = cs.borderTopColor;
        pageTheme.radiusLg = cs.borderRadius;
        break;
      }
    }

    const root = document.documentElement;
    root.style.setProperty('--smyw-font', pageTheme.font);
    root.style.setProperty('--smyw-text', pageTheme.text);
    root.style.setProperty('--smyw-surface', pageTheme.surface);
    root.style.setProperty('--smyw-border', pageTheme.border);
    root.style.setProperty('--smyw-radius', pageTheme.radius);
    root.style.setProperty('--smyw-radius-lg', pageTheme.radiusLg);
    root.style.setProperty('--smyw-primary', pageTheme.primary);
    root.style.setProperty('--smyw-primary-fg', pageTheme.primaryFg);
    root.style.setProperty('--smyw-danger', pageTheme.danger);
    return { defBtn, priBtn, danBtn };
  }

  // ---- Project-Native Component Harvester (100% Semantic + ComputedStyle, 0 Framework Hardcoding) ----
  function harvestPalette() {
    const found = classifyButtonsAndTheme();
    if (SIDE !== 'after' || PANEL_ID || !found) return;
    const seen = new Set();
    const items = [];
    const add = (id, label, group, icon, native, html) => {
      if (seen.has(id)) return;
      seen.add(id);
      items.push({ id, label, group, icon, native, html });
    };
    const cloneNodeClean = (node, textOverride) => {
      if (!node) return null;
      const c = sanitizeClone(node.cloneNode(true));
      c.style.width = '';
      [c, ...c.querySelectorAll('[class]')].forEach((n) => {
        const keep = [...n.classList].filter((cls) => !STATE_CLS.test(cls));
        if (keep.length !== n.classList.length) n.setAttribute('class', keep.join(' '));
      });
      c.removeAttribute('disabled');
      c.removeAttribute('aria-busy');
      if (textOverride != null) c.textContent = textOverride;
      return c.outerHTML;
    };

    const priBtn = cloneNodeClean(found.priBtn, '主要按钮');
    const defBtn = cloneNodeClean(found.defBtn, '普通按钮');
    const danBtn = cloneNodeClean(found.danBtn, '危险按钮');

    // Semantic pill/tag detection (compact inline badge with bg or border)
    let tagNode = null;
    for (const n of document.querySelectorAll('span, div, a')) {
      if (n.closest('button, input, select, textarea, nav')) continue;
      if (n.children.length > 1 || !isVisibleBox(n, 24, 16)) continue;
      const r = n.getBoundingClientRect();
      if (r.height > 28 || r.width > 160) continue;
      const txt = (n.textContent || '').trim();
      if (!txt || txt.length > 14) continue;
      const cs = getComputedStyle(n);
      const bg = parseRgba(cs.backgroundColor);
      const hasBg = bg && bg.a > 0.15 && rgbSaturation(bg) > 12;
      const hasBorder = parseFloat(cs.borderTopWidth) > 0;
      if ((hasBg || hasBorder) && parseFloat(cs.borderRadius) >= 2) { tagNode = n; break; }
    }
    const tagEl = cloneNodeClean(tagNode, '状态标签');

    // Semantic text input detection
    let inputNode = null;
    for (const inp of document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea')) {
      if (isVisibleBox(inp, 80, 22)) { inputNode = inp; break; }
    }
    const inputEl = cloneNodeClean(inputNode, null);

    // Semantic card container detection (clones container class + optional header/body classes!)
    let cardEl = null;
    let cardNative = false;
    for (const c of document.querySelectorAll('div, section, article')) {
      if (!isVisibleBox(c, 220, 80)) continue;
      const r = c.getBoundingClientRect();
      if (r.width > window.innerWidth * 0.92) continue;
      const cs = getComputedStyle(c);
      const bg = parseRgba(cs.backgroundColor);
      const hasBorder = parseFloat(cs.borderTopWidth) > 0;
      const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
      if (bg && bg.a > 0.85 && (hasBorder || hasShadow) && c.className && typeof c.className === 'string') {
        const outerCls = c.className.trim();
        const ch = [...c.children];
        const headCls = ch[0] && ch[0].className && ch[0].getBoundingClientRect().height <= 64 ? ch[0].className.trim() : '';
        const bodyCls = ch[1] && ch[1].className ? ch[1].className.trim() : '';
        if (outerCls) {
          cardNative = true;
          cardEl = headCls && bodyCls
            ? `<div class="${outerCls.replace(/"/g, '&quot;')}"><div class="${headCls.replace(/"/g, '&quot;')}">新增卡片</div><div class="${bodyCls.replace(/"/g, '&quot;')}">双击可直接修改这里的文字内容</div></div>`
            : `<div class="${outerCls.replace(/"/g, '&quot;')}" style="padding:14px"><div style="font-weight:600;margin-bottom:6px">新增卡片</div><div style="font-size:13px;opacity:.75">双击可直接修改这里的文字内容</div></div>`;
          break;
        }
      }
    }
    if (!cardEl) {
      cardEl = `<div style="background:var(--smyw-surface,#fff);border:1px solid var(--smyw-border,#e6e6e6);border-radius:var(--smyw-radius-lg,8px);padding:14px"><div style="font-weight:600;margin-bottom:6px">新增卡片</div><div style="font-size:13px;opacity:.72">双击可直接修改这里的文字内容</div></div>`;
    }

    if (priBtn) add('tpl-btn-pri', '主按钮', '按钮与标签', 'btn', true, priBtn);
    if (defBtn) add('tpl-btn-def', '普通按钮', '按钮与标签', 'btn', true, defBtn);
    if (danBtn) add('tpl-btn-dan', '危险按钮', '按钮与标签', 'btn', true, danBtn);
    if (tagEl) add('tpl-tag', '状态标签', '按钮与标签', 'tag', true, tagEl);
    add('tpl-card', '信息卡片', '容器与区块', 'card', cardNative, cardEl);
    if (inputEl) add('tpl-input', '输入框', '表单控件', 'input', true, inputEl);
    add('tpl-heading', '区块标题', '基础块', 'type', false, `<h3 style="font-size:15px;font-weight:600;margin:4px 0">新增标题</h3>`);
    add('tpl-text', '说明文字', '基础块', 'type', false, `<p style="font-size:13px;opacity:.72;margin:4px 0">补充说明文案（双击修改）</p>`);
    add('tpl-placeholder', '需求占位块', '基础块', 'placeholder', false, `<div class="smyw-user-placeholder">待实现功能区块（双击填写说明）</div>`);

    post('smyw:palette', { items });
  }

  // ---- Neutral Theme-Adaptive Overlay Primitives (Zero Framework Assumptions) ----
  function createOverlay(kind, opts = {}) {
    const id = opts.id || ('smyw-ov-' + Date.now().toString(36));
    let existing = document.getElementById(id);
    if (existing) existing.remove();
    const mask = document.createElement('div');
    mask.id = id;
    mask.className = 'smyw-ui-mask' + (kind === 'drawer' ? ' drawer' : '');
    const box = document.createElement('div');
    box.className = 'smyw-ui-box';
    if (opts.width) box.style.width = (typeof opts.width === 'number' ? opts.width + 'px' : opts.width);

    const head = document.createElement('div');
    head.className = 'smyw-ui-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = opts.title || (kind === 'drawer' ? '抽屉详情' : '确认操作');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = (harvestedBtns.default && harvestedBtns.default.cls) || 'smyw-ui-btn';
    closeBtn.textContent = '关闭';
    closeBtn.onclick = () => mask.classList.remove('open');
    head.append(titleSpan, closeBtn);

    const body = document.createElement('div');
    body.className = 'smyw-ui-body';
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body instanceof Node) body.appendChild(opts.body);

    box.append(head, body);
    if (opts.footer) {
      const foot = document.createElement('div');
      foot.className = 'smyw-ui-foot';
      if (typeof opts.footer === 'string') foot.innerHTML = opts.footer;
      else if (opts.footer instanceof Node) foot.appendChild(opts.footer);
      box.appendChild(foot);
    }
    mask.appendChild(box);
    mask.addEventListener('click', (e) => { if (e.target === mask) mask.classList.remove('open'); });
    document.body.appendChild(mask);
    return {
      el: mask,
      box,
      open: () => mask.classList.add('open'),
      close: () => mask.classList.remove('open')
    };
  }

  // ---- Universal Runtime CSSOM Dead-Class Auditor (Works on ANY CSS Framework) ----
  const AUDIT_IGNORE_CLS = /^(smyw-|__smyw|js-|is-|has-)|^(open|active|selected|disabled|hidden|show|loading|focus|hover)$/;
  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = cur;
    }
    return prev[n];
  }
  // Returns { defined:Set, incomplete:boolean }. Follows @import sheets + adoptedStyleSheets; any cross-origin
  // (SecurityError) sheet marks the rule set incomplete so dead-class reports would be false positives.
  function collectCssomInfo() {
    const defined = new Set();
    let incomplete = false;
    const seen = new Set();
    const walkSheet = (sheet) => {
      if (!sheet || seen.has(sheet)) return;
      seen.add(sheet);
      if (sheet.ownerNode && sheet.ownerNode.id === '__smyw_doc_css') return;
      let rules = null;
      try { rules = sheet.cssRules; } catch { incomplete = true; return; }
      walkRules(rules);
    };
    const walkRules = (list) => {
      if (!list) return;
      for (const rule of list) {
        if (rule.styleSheet) walkSheet(rule.styleSheet); // @import
        if (rule.selectorText) {
          const re = /\.((?:\\.|[A-Za-z0-9_-])+)/g;
          let m;
          while ((m = re.exec(rule.selectorText))) {
            const name = m[1].replace(/\\(.)/g, '$1');
            if (name && !/^\d/.test(name)) defined.add(name);
          }
        }
        let inner = null;
        try { inner = rule.cssRules; } catch {}
        if (inner && inner.length) walkRules(inner);
      }
    };
    for (const sheet of document.styleSheets) walkSheet(sheet);
    try { for (const sheet of (document.adoptedStyleSheets || [])) walkSheet(sheet); } catch {}
    return { defined, incomplete };
  }
  function suggestClosestCssom(cls, defined) {
    const lc = cls.toLowerCase();
    const out = [];
    for (const k of defined) {
      const lk = k.toLowerCase();
      const dist = levenshtein(lc, lk);
      const maxLen = Math.max(lc.length, lk.length);
      const contains = lk.includes(lc) || lc.includes(lk);
      if (dist <= Math.max(2, Math.floor(maxLen * 0.42)) || (contains && lc.length >= 4)) {
        out.push({ name: k, score: contains ? Math.min(dist, 1.5) : dist, dist });
      }
    }
    out.sort((x, y) => (x.score - y.score) || (x.dist - y.dist) || (x.name.length - y.name.length));
    return out.slice(0, 2).map((x) => x.name);
  }
  let lastAuditJson = '';
  function auditUnmatchedClasses() {
    if (SIDE !== 'after' || IS_PRESENT) return;
    const { defined, incomplete } = collectCssomInfo();
    if (!defined.size) return;
    if (incomplete) {
      // Cross-origin sheets are unreadable → we cannot prove any class is dead; never report false positives.
      const json = JSON.stringify({ incomplete: true });
      if (json !== lastAuditJson) { lastAuditJson = json; post('smyw:style-audit', { issues: [], incomplete: true }); }
      return;
    }

    // Scope: panelRoot if panel preview, else Patch-marked subtrees + newly added overlays/standalone page
    const roots = [];
    if (panelRoot) {
      roots.push(panelRoot);
    } else if (!HAS_PATCH) {
      if (document.body) roots.push(document.body);
    } else {
      document.querySelectorAll('[data-smyw-id], [data-smyw-chg], [data-smyw-eid]').forEach((n) => roots.push(n));
    }

    const checkedEls = new Set();
    const issueMap = new Map();
    const inspectNode = (elNode) => {
      if (!elNode || elNode.nodeType !== 1 || checkedEls.has(elNode) || elNode === host || host.contains(elNode)) return;
      checkedEls.add(elNode);
      for (const cls of elNode.classList) {
        if (!cls || AUDIT_IGNORE_CLS.test(cls) || defined.has(cls)) continue;
        if (!issueMap.has(cls)) {
          issueMap.set(cls, {
            cls,
            suggestions: [],
            sample: elemLabel(elNode),
            count: 1
          });
        } else {
          issueMap.get(cls).count++;
        }
      }
    };
    for (const r of roots) {
      inspectNode(r);
      if (r.querySelectorAll) r.querySelectorAll('*').forEach(inspectNode);
    }
    // Truncate first, then run the O(|defined|·L²) Levenshtein suggestions only for the reported 12
    const issues = [...issueMap.values()].slice(0, 12);
    issues.forEach((it) => { it.suggestions = suggestClosestCssom(it.cls, defined); });
    const json = JSON.stringify(issues);
    if (json !== lastAuditJson) {
      lastAuditJson = json;
      if (issues.length) {
        console.warn('[smyw style-audit] 发现未命中任何样式表的类名:', issues);
      }
      post('smyw:style-audit', { issues });
    }
  }

  // ---- Lossless Replayable User Edit Engine ----
  function resetUserEdits() {
    for (let i = undoFns.length - 1; i >= 0; i--) {
      try { undoFns[i](); } catch {}
    }
    undoFns.length = 0;
  }

  function findDirectTextNode(elNode) {
    for (const ch of elNode.childNodes) {
      if (ch.nodeType === 3 && ch.nodeValue && ch.nodeValue.trim()) return ch;
    }
    return null;
  }

  function isTextDirectlyEditable(elNode) {
    if (!elNode) return false;
    if (elNode.tagName === 'INPUT' || elNode.tagName === 'TEXTAREA') return true;
    return !!findDirectTextNode(elNode) || !elNode.children.length;
  }

  function getEditableText(elNode) {
    if (!elNode) return '';
    if (elNode.tagName === 'INPUT' || elNode.tagName === 'TEXTAREA') return elNode.getAttribute('placeholder') || elNode.value || '';
    const tn = findDirectTextNode(elNode);
    if (tn) return tn.nodeValue.trim();
    if (!elNode.children.length) return elNode.textContent.trim();
    return '';
  }

  // Safe text update: NEVER wipes child elements of a container
  function applyTextChange(elNode, nextText) {
    if (elNode.tagName === 'INPUT' || elNode.tagName === 'TEXTAREA') {
      const prevPh = elNode.getAttribute('placeholder');
      elNode.setAttribute('placeholder', nextText);
      return () => {
        if (prevPh === null) elNode.removeAttribute('placeholder');
        else elNode.setAttribute('placeholder', prevPh);
      };
    }
    const tn = findDirectTextNode(elNode);
    if (tn) {
      const prev = tn.nodeValue;
      tn.nodeValue = nextText;
      return () => { tn.nodeValue = prev; };
    }
    if (!elNode.children.length) {
      const prev = elNode.textContent;
      elNode.textContent = nextText;
      return () => { elNode.textContent = prev; };
    }
    return null;
  }

  function applySingleOp(op) {
    if (!op || !op.op) return true;

    if (op.op === 'insert') {
      const anchor = resolveLocator(op.to && op.to.locator);
      if (!anchor) return false;
      const node = el(op.html || `<div class="smyw-user-placeholder">${op.label || '新增块'}</div>`);
      if (!node) return false;
      sanitizeClone(node);
      node.setAttribute('data-smyw-eid', op.id);
      node.setAttribute('data-smyw-user-chg', 'added');
      anchor.insertAdjacentElement(op.to.pos || 'afterend', node);
      activeUndo.push(() => { try { node.remove(); } catch {} });
      return true;
    }

    const target = resolveLocator(op.target);
    if (!target) return false;

    if (op.op === 'text') {
      const revertTxt = applyTextChange(target, op.to ?? '');
      if (!revertTxt) return false;
      const prevChg = target.getAttribute('data-smyw-user-chg');
      target.setAttribute('data-smyw-user-chg', 'modified');
      activeUndo.push(() => {
        revertTxt();
        if (prevChg === null) target.removeAttribute('data-smyw-user-chg');
        else target.setAttribute('data-smyw-user-chg', prevChg);
      });
      return true;
    }

    if (op.op === 'hide') {
      const prev = target.getAttribute('data-smyw-user-chg');
      target.setAttribute('data-smyw-user-chg', 'removed');
      activeUndo.push(() => {
        if (prev === null) target.removeAttribute('data-smyw-user-chg');
        else target.setAttribute('data-smyw-user-chg', prev);
      });
      return true;
    }

    if (op.op === 'dup') {
      const clone = sanitizeClone(target.cloneNode(true));
      clone.setAttribute('data-smyw-eid', op.id);
      clone.setAttribute('data-smyw-user-chg', 'added');
      target.insertAdjacentElement('afterend', clone);
      activeUndo.push(() => { try { clone.remove(); } catch {} });
      return true;
    }

    if (op.op === 'move') {
      const dest = resolveLocator(op.to && op.to.locator);
      if (!dest || dest === target || target.contains(dest)) return false;
      const alreadyMoved = target.getAttribute('data-smyw-moved-in') === '1';
      const prevOut = target.getAttribute('data-smyw-moved-out');
      target.setAttribute('data-smyw-moved-out', '1');
      // 0-height ghost line at true original position only (no intermediate ghost bloat)
      let ghost = null;
      if (!alreadyMoved) {
        ghost = document.createElement('i');
        ghost.setAttribute('data-smyw-ghost', '1');
        target.insertAdjacentElement('beforebegin', ghost);
      }
      const clone = sanitizeClone(target.cloneNode(true));
      clone.setAttribute('data-smyw-eid', op.id);
      clone.setAttribute('data-smyw-user-chg', 'added');
      clone.setAttribute('data-smyw-moved-in', '1');
      dest.insertAdjacentElement(op.to.pos || 'afterend', clone);
      activeUndo.push(() => {
        try { clone.remove(); } catch {}
        if (ghost) { try { ghost.remove(); } catch {} }
        if (prevOut === null) target.removeAttribute('data-smyw-moved-out');
        else target.setAttribute('data-smyw-moved-out', prevOut);
      });
      return true;
    }

    if (op.op === 'style') {
      const prevStyle = target.getAttribute('style');
      const prevCls = target.className;
      const prevChg = target.getAttribute('data-smyw-user-chg');
      const set = op.set || {};
      if (set.width !== undefined) target.style.width = set.width;
      if (set.layout === 'row') { target.style.display = 'flex'; target.style.flexDirection = 'row'; target.style.flexWrap = 'wrap'; target.style.gap = '10px'; }
      else if (set.layout === 'col') { target.style.display = 'flex'; target.style.flexDirection = 'column'; target.style.gap = '10px'; }
      else if (set.layout === 'grid2') { target.style.display = 'grid'; target.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))'; target.style.gap = '12px'; }
      else if (set.layout === 'grid3') { target.style.display = 'grid'; target.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))'; target.style.gap = '12px'; }
      if (set.variant === 'primary' || set.variant === 'danger' || set.variant === 'default') {
        const tpl = harvestedBtns[set.variant];
        if (tpl && tpl.cls) {
          target.className = tpl.cls;
          target.style.backgroundColor = '';
          target.style.borderColor = '';
          target.style.color = '';
        } else if (set.variant === 'primary') {
          target.style.backgroundColor = pageTheme.primary;
          target.style.borderColor = pageTheme.primary;
          target.style.color = pageTheme.primaryFg;
        } else if (set.variant === 'danger') {
          target.style.backgroundColor = pageTheme.danger;
          target.style.borderColor = pageTheme.danger;
          target.style.color = '#ffffff';
        } else {
          target.style.backgroundColor = pageTheme.surface;
          target.style.borderColor = pageTheme.border;
          target.style.color = pageTheme.text;
        }
      }
      target.setAttribute('data-smyw-user-chg', 'modified');
      activeUndo.push(() => {
        if (prevStyle === null) target.removeAttribute('style');
        else target.setAttribute('style', prevStyle);
        target.className = prevCls;
        if (prevChg === null) target.removeAttribute('data-smyw-user-chg');
        else target.setAttribute('data-smyw-user-chg', prevChg);
      });
      return true;
    }

    if (op.op === 'convert') {
      const kind = op.kind || 'modal';
      const triggerText = op.trigger || ('打开「' + (op.label || '详情') + '」');
      const prevOut = target.getAttribute('data-smyw-moved-out');
      target.setAttribute('data-smyw-moved-out', '1');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = (harvestedBtns.default && harvestedBtns.default.cls) || 'smyw-ui-btn';
      btn.style.alignSelf = 'flex-start';
      btn.style.width = 'fit-content';
      btn.textContent = triggerText;
      btn.setAttribute('data-smyw-eid', op.id + '-btn');
      btn.setAttribute('data-smyw-user-chg', 'added');
      target.insertAdjacentElement('beforebegin', btn);

      const ovId = 'smyw-user-ov-' + op.id;
      const mask = document.createElement('div');
      mask.id = ovId;
      mask.className = 'smyw-user-ov-mask' + (kind === 'drawer' ? ' drawer' : '');
      const box = document.createElement('div');
      box.className = 'smyw-user-ov-box';
      const head = document.createElement('div');
      head.className = 'smyw-user-ov-head';
      head.innerHTML = `<span>${(op.label || '弹层').replace(/</g, '&lt;')}</span>`;
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = btn.className;
      closeBtn.textContent = '关闭';
      closeBtn.onclick = () => mask.classList.remove('open');
      head.appendChild(closeBtn);
      const clone = sanitizeClone(target.cloneNode(true));
      box.append(head, clone);
      mask.appendChild(box);
      document.body.appendChild(mask);
      btn.onclick = () => mask.classList.add('open');

      activeUndo.push(() => {
        try { btn.remove(); } catch {}
        try { mask.remove(); } catch {}
        if (prevOut === null) target.removeAttribute('data-smyw-moved-out');
        else target.setAttribute('data-smyw-moved-out', prevOut);
      });
      return true;
    }

    if (op.op === 'intent') {
      const prev = target.getAttribute('data-smyw-intent');
      target.setAttribute('data-smyw-intent', op.text || '待调整');
      activeUndo.push(() => {
        if (prev === null) target.removeAttribute('data-smyw-intent');
        else target.setAttribute('data-smyw-intent', prev);
      });
      return true;
    }

    return true;
  }

  function opAppliesToPage(op) {
    return !!(op && op.op && op.op !== 'relink' && !(op.page && PAGE_ID && op.page !== PAGE_ID));
  }

  // Idempotent replay: identical relevant op lists never tear down + rebuild the DOM again.
  function replayEdits(ops, opts = {}) {
    currentEditOps = Array.isArray(ops) ? ops : [];
    if (SIDE !== 'after') return;
    if (HAS_PATCH && !patchLoaded) return;

    // relink ops are Trigger Router data, never DOM mutations
    const relevant = [];
    const deferredByPanel = new Map();
    for (const op of currentEditOps) {
      if (!opAppliesToPage(op)) continue;
      const opPanel = op.panel || '';
      if (opPanel) {
        // Panel-scoped edits apply inside that panel iframe (or a synthetic child panel converted from it)…
        if (PANEL_ID === opPanel || PANEL_ID === ('user-panel-' + op.id)) { relevant.push(op); continue; }
        // …or, in the 1:1 interactive preview, lazily onto the live panel container once it is in the DOM
        if (!PANEL_ID && interactMode) {
          if (!deferredByPanel.has(opPanel)) deferredByPanel.set(opPanel, []);
          deferredByPanel.get(opPanel).push(op);
        }
        continue;
      }
      relevant.push(op);
    }
    deferredPanelOps = deferredByPanel;

    const opsKey = JSON.stringify(relevant) + '|' + (panelRoot && panelRoot.isConnected ? 'p1' : 'p0');
    if (!opts.force && opsKey === lastReplayKey) {
      syncDeferredPanelEdits();
      return;
    }
    lastReplayKey = opsKey;

    const panelWasConnected = !!(panelRoot && panelRoot.isConnected);
    // An undo cycle can recreate the extracted panel node itself (convert → user-panel mask); re-adopt the new
    // node in place so later panel-scoped ops resolve relative to it (no plan re-run, no 140px white collapse).
    const readoptPanel = () => {
      if (!PANEL_ID || !panelWasConnected || !panelRoot || panelRoot.isConnected || !panelConfig || !panelConfig.extract) return false;
      const old = panelRoot;
      const list = safeQueryAll(panelConfig.extract).filter((n) => n !== host && n !== old);
      const again = list.find(isShownEl) || list[0];
      if (!again) return false;
      if (old.classList.contains('open') && !again.classList.contains('open')) again.classList.add('open');
      adoptPanelRoot(again);
      return true;
    };
    resetUserEdits();
    const orphans = [];
    activeUndo = undoFns;
    for (const op of relevant) {
      const opPanel = op.panel || '';
      if (opPanel) readoptPanel();
      if (opPanel && opPanel === PANEL_ID) {
        // Panel-relative locators: wait for the mounted panelRoot (finishPanelMount replays again)
        if (!(panelRoot && panelRoot.isConnected) && panelConfig && panelConfig.extract) continue;
        opScope = (panelRoot && panelRoot.isConnected) ? panelRoot : false;
      } else if (opPanel) {
        // Synthetic child panel (user-panel-<id>): the source op was recorded relative to its parent panel
        const meta = panelMetaMap && panelMetaMap[opPanel];
        opScope = (meta && meta.extract && findPanelContainer(meta.extract)) || false;
      } else {
        opScope = false;
      }
      let ok = false;
      try { ok = applySingleOp(op); } catch (err) { console.warn('[smyw edit]', err); ok = false; }
      opScope = undefined;
      if (!ok && op.id && (opPanel ? PANEL_ID === opPanel : !PANEL_ID)) orphans.push(op.id);
    }
    opScope = undefined;
    if (selectedEditLocator) selectedEditEl = resolveLocator(selectedEditLocator);
    if (!PANEL_ID) {
      post('smyw:edit-orphans', { ids: orphans });
    }
    // Keep Inspector synchronized after replay (both main page & secondary panels)
    if (editing && selectedEditEl && document.contains(selectedEditEl)) notifyEditSelection(selectedEditEl);
    // An undo/redo cycle may have detached the extracted panel node — re-adopt, else full remount
    if (PANEL_ID && panelRoot && !panelRoot.isConnected && panelWasConnected && !readoptPanel()) {
      panelMounted = false;
      panelRoot = null;
      applyPanelMount();
    } else if (PANEL_ID && panelConfig && !panelMounted) {
      applyPanelMount();
    }
    syncDeferredPanelEdits();
    scheduleSizeReport();
    scheduleLayout();
  }

  // ---- 1:1 Interactive Preview: lazily apply panel-scoped edits onto live panel containers ----
  let deferredPanelOps = new Map();
  let deferredSyncTimer = null;
  function findPanelContainer(extract) {
    const list = safeQueryAll(extract).filter((n) => n !== host && !host.contains(n));
    if (!list.length) return null;
    return list.find(isShownEl) || list[0];
  }
  function undoPanelState(st) {
    for (let i = st.undo.length - 1; i >= 0; i--) { try { st.undo[i](); } catch {} }
    st.undo.length = 0;
  }
  function syncDeferredPanelEdits() {
    if (SIDE !== 'after' || PANEL_ID) return;
    const want = (interactMode && deferredPanelOps) ? deferredPanelOps : new Map();
    // Drop states for panels with no remaining ops (undo → lossless cleanup)
    for (const [pid, st] of [...panelEditState.entries()]) {
      if (!want.has(pid)) { undoPanelState(st); panelEditState.delete(pid); }
    }
    let changed = false;
    for (const [pid, ops] of want.entries()) {
      const meta = panelMetaMap && panelMetaMap[pid];
      const extract = meta && meta.extract;
      const st = panelEditState.get(pid);
      if (!extract) { if (st) { undoPanelState(st); panelEditState.delete(pid); changed = true; } continue; }
      const key = JSON.stringify(ops) + '|' + extract;
      const best = findPanelContainer(extract);
      // Keep the current container unless it went away or a different, actually visible instance opened
      const stValid = !!(st && st.container && st.container.isConnected &&
        !(best && best !== st.container && isShownEl(best) && !isShownEl(st.container)));
      // Lazy-rendered panel bodies may not contain targets yet → bounded retries on later mutations
      if (st && st.key === key && stValid && (!st.failed || st.retries >= 12)) continue;
      const container = stValid ? st.container : best;
      const retries = (st && st.key === key && st.container === container) ? (st.retries || 0) + 1 : 0;
      if (st) { undoPanelState(st); panelEditState.delete(pid); changed = true; }
      if (!container) continue;
      const next = { container, key, undo: [], failed: 0, retries };
      activeUndo = next.undo;
      for (const op of ops) {
        opScope = container;
        let ok = false;
        try { ok = applySingleOp(op); } catch (err) { console.warn('[smyw edit]', err); }
        if (!ok) next.failed++;
        opScope = undefined;
      }
      activeUndo = undoFns;
      opScope = undefined;
      panelEditState.set(pid, next);
      changed = true;
    }
    if (changed) { scheduleSizeReport(); scheduleLayout(); }
  }
  function scheduleDeferredSync() {
    if (PANEL_ID || SIDE !== 'after') return;
    if (!interactMode && !panelEditState.size) return;
    clearTimeout(deferredSyncTimer);
    deferredSyncTimer = setTimeout(syncDeferredPanelEdits, 80);
  }

  // ---- Drop Target Computation (Lifts to block/flex/grid containers, skips table cells/ghosts) ----
  const CONTAINER_TAGS = new Set(['DIV', 'SECTION', 'MAIN', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'FORM', 'UL', 'OL', 'NAV']);
  const BAD_DROP_TAGS = new Set(['TD', 'TH', 'TR', 'THEAD', 'TBODY', 'TABLE', 'SVG', 'PATH']);
  function computeDropTarget(clientX, clientY, ignoreNode) {
    const raw = document.elementFromPoint(clientX, clientY);
    if (!raw || raw === host || host.contains(raw) || raw === document.documentElement || raw === document.body) return null;
    let node = normalizeTarget(raw, false);
    if (!node) return null;
    while (node && node !== document.body && BAD_DROP_TAGS.has(node.tagName)) {
      node = node.parentElement;
    }
    if (!node || node === document.body || node === document.documentElement) return null;
    if (ignoreNode && (node === ignoreNode || ignoreNode.contains(node))) return null;
    const r = node.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) return null;
    const parent = node.parentElement;
    const pcs = parent ? getComputedStyle(parent) : null;
    const isRow = pcs && ((pcs.display.includes('flex') && pcs.flexDirection.startsWith('row')) || pcs.display.includes('grid'));
    const isContainer = CONTAINER_TAGS.has(node.tagName) && r.width > 120 && r.height > 48;

    let pos = 'afterend';
    if (isContainer) {
      const rx = (clientX - r.left) / Math.max(1, r.width);
      const ry = (clientY - r.top) / Math.max(1, r.height);
      const ratio = isRow ? rx : ry;
      if (ratio < 0.22) pos = 'beforebegin';
      else if (ratio > 0.78) pos = 'afterend';
      else pos = 'beforeend';
    } else {
      const ratio = isRow ? (clientX - r.left) / Math.max(1, r.width) : (clientY - r.top) / Math.max(1, r.height);
      pos = ratio < 0.5 ? 'beforebegin' : 'afterend';
    }
    return { node, r, pos, isRow };
  }

  function showDropIndicator(dt) {
    activeDrop = dt;
    if (!dt) {
      dropLine.style.display = 'none';
      dropBox.style.display = 'none';
      return;
    }
    const { r, pos, isRow } = dt;
    const thick = 2 / zoomK;
    if (pos === 'beforeend') {
      dropLine.style.display = 'none';
      dropBox.style.display = 'block';
      dropBox.style.left = r.left + 'px';
      dropBox.style.top = r.top + 'px';
      dropBox.style.width = r.width + 'px';
      dropBox.style.height = r.height + 'px';
    } else {
      dropBox.style.display = 'none';
      dropLine.style.display = 'block';
      dropLine.className = 'drop-line ' + (isRow ? 'v' : 'h');
      if (isRow) {
        dropLine.style.left = (pos === 'beforebegin' ? r.left - thick / 2 : r.right - thick / 2) + 'px';
        dropLine.style.top = r.top + 'px';
        dropLine.style.width = thick + 'px';
        dropLine.style.height = r.height + 'px';
      } else {
        dropLine.style.left = r.left + 'px';
        dropLine.style.top = (pos === 'beforebegin' ? r.top - thick / 2 : r.bottom - thick / 2) + 'px';
        dropLine.style.width = r.width + 'px';
        dropLine.style.height = thick + 'px';
      }
    }
  }

  // ---- Selection & Safe Inline Text Edit ----
  function notifyEditSelection(node, opts) {
    selectedEditEl = node;
    selectedEditLocator = node ? buildLocator(node) : null;
    scheduleLayout();
    if (!node) { post('smyw:edit-selected', { target: null }); return; }
    const cs = getComputedStyle(node);
    const parent = node.parentElement;
    const sibs = parent ? [...parent.children].filter((x) => x !== host && x.getAttribute('data-smyw-ghost') !== '1' && x.getAttribute('data-smyw-moved-out') !== '1') : [];
    const idx = sibs.indexOf(node);
    const supportsVariant = node.tagName === 'BUTTON' || node.getAttribute('role') === 'button';
    post('smyw:edit-selected', {
      target: selectedEditLocator,
      shiftKey: !!(opts && opts.shiftKey),
      label: elemLabel(node),
      tag: node.tagName.toLowerCase(),
      text: getEditableText(node),
      textEditable: isTextDirectlyEditable(node),
      supportsVariant,
      width: node.style.width || '',
      display: cs.display,
      flexDirection: cs.flexDirection,
      isRemoved: node.getAttribute('data-smyw-user-chg') === 'removed',
      canMoveUp: idx > 0 && (!panelRoot || node !== panelRoot),
      canMoveDown: idx >= 0 && idx < sibs.length - 1 && (!panelRoot || node !== panelRoot),
      hasParent: !!(parent && parent !== document.body && parent !== document.documentElement && (!panelRoot || (node !== panelRoot && panelRoot.contains(parent)))),
      parentLabel: parent ? elemLabel(parent) : ''
    });
  }

  function startInlineTextEdit(node) {
    if (!node || inlineEditingEl) return;
    if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') {
      notifyEditSelection(node);
      post('smyw:edit-focus-text', {});
      return;
    }
    const tn = findDirectTextNode(node);
    const editTarget = (!node.children.length || tn) ? node : null;
    if (!editTarget) {
      notifyEditSelection(node);
      post('smyw:edit-focus-text', {});
      return;
    }
    inlineEditingEl = editTarget;
    const origNodes = [...editTarget.childNodes];
    const origTnVal = tn ? tn.nodeValue : editTarget.textContent;
    const beforeText = getEditableText(editTarget);

    // Focus iframe window first so keyboard input lands inside contenteditable
    try { window.focus(); } catch {}
    editTarget.setAttribute('contenteditable', 'plaintext-only');
    editTarget.focus();
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editTarget);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {}

    const finish = (commit) => {
      if (inlineEditingEl !== editTarget) return;
      inlineEditingEl = null;
      editTarget.removeAttribute('contenteditable');
      editTarget.removeEventListener('keydown', onKey);
      editTarget.removeEventListener('blur', onBlur);
      const nextText = editTarget.innerText.trim();
      // Preserve original DOM nodes (safe for React/Vue reconcilers)
      if (tn) {
        tn.nodeValue = origTnVal;
        editTarget.replaceChildren(...origNodes);
      } else {
        editTarget.textContent = origTnVal;
      }
      if (commit && nextText !== beforeText) {
        const loc = buildLocator(editTarget);
        post('smyw:edit-commit', {
          op: 'text',
          target: loc,
          from: beforeText,
          to: nextText,
          label: elemLabel(editTarget),
          desc: `修改文字「${beforeText.slice(0, 18)}」→「${nextText.slice(0, 18)}」`
        });
      }
      scheduleLayout();
    };
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    };
    const onBlur = () => finish(true);
    editTarget.addEventListener('keydown', onKey);
    editTarget.addEventListener('blur', onBlur);
  }

  // ---- Runtime Trigger Router (1:1 interactive preview only) ----
  // mute = old entry A (blocked + hint), trigger = new entry B (runs route.plan to open the target panel).
  const ROUTE_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'touchstart'];
  function routerActive() {
    return SIDE === 'after' && !PANEL_ID && !IS_PRESENT && !canvasMode && !editing && !picking && routes.length > 0 && synthDepth === 0;
  }
  function implicitRole(n) {
    const explicit = n.getAttribute('role');
    if (explicit) return explicit;
    const tag = n.tagName;
    if (tag === 'BUTTON' || (tag === 'INPUT' && /^(button|submit|reset)$/i.test(n.type || ''))) return 'button';
    if (tag === 'A' && n.hasAttribute('href')) return 'link';
    if (tag === 'SELECT') return 'combobox';
    return '';
  }
  function resolveSpecEls(spec) {
    const out = new Set();
    if (!spec) return out;
    if (spec.eid) {
      safeQueryAll(`[data-smyw-eid="${CSS.escape(spec.eid)}"]`).forEach((n) => out.add(n));
      if (out.size) return out;
    }
    if (spec.id && isStableId(spec.id)) {
      const n = document.getElementById(spec.id);
      if (n) { out.add(n); return out; }
    }
    if (!spec.sel) return out;
    let scopes = [null];
    if (spec.scopeExtract) {
      scopes = safeQueryAll(spec.scopeExtract);
      if (!scopes.length) return out;
    }
    const seen = new Set();
    let cands = [];
    for (const s of scopes) {
      try {
        if (s && s.matches(spec.sel) && !seen.has(s)) { seen.add(s); cands.push(s); }
        (s || document).querySelectorAll(spec.sel).forEach((n) => { if (!seen.has(n)) { seen.add(n); cands.push(n); } });
      } catch {}
    }
    cands = cands.filter((n) => n !== host && !host.contains(n));
    if (cands.length > 1) {
      // Disambiguate by role → aria-label → text, keeping the previous set whenever a filter empties it
      const narrow = (fn) => { const f = cands.filter(fn); if (f.length) cands = f; };
      if (spec.role) narrow((n) => implicitRole(n) === spec.role);
      if (spec.aria) narrow((n) => (n.getAttribute('aria-label') || '') === spec.aria);
      if (spec.text) { const t = String(spec.text).slice(0, 16); narrow((n) => elemTextSample(n).includes(t)); }
    }
    cands.forEach((n) => out.add(n));
    return out;
  }
  function hasPopupAttrs(n) {
    if (!n || n.nodeType !== 1) return false;
    const hp = n.getAttribute('aria-haspopup');
    return (hp != null && hp !== 'false') || n.hasAttribute('aria-expanded') || n.getAttribute('role') === 'combobox';
  }
  function findRouteHit(path) {
    const trig = routes.map((r) => ({ r, set: resolveSpecEls(r.trigger) }));
    const mute = routes.filter((r) => r.mute).map((r) => ({ r, set: resolveSpecEls(r.mute) }));
    // Innermost-first; at each depth a route trigger (B) wins over a mute (A)
    for (const n of path) {
      if (!n || n.nodeType !== 1) continue;
      if (n === host) return null;
      if (n === document.body || n === document.documentElement) break;
      for (const t of trig) if (t.set.has(n)) return { kind: 'route', route: t.r, node: n };
      for (const m of mute) if (m.set.has(n)) return { kind: 'mute', route: m.r, node: n };
    }
    return null;
  }
  function waitForNewVisible(extract, before, timeout) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = () => {
        const fresh = safeQueryAll(extract).find((n) => !before.has(n) && n !== host && isShownEl(n));
        if (fresh) { resolve(fresh); return; }
        if (Date.now() - t0 >= timeout) { resolve(null); return; }
        setTimeout(tick, 40);
      };
      tick();
    });
  }
  let sessionWatchTimer = null;
  function ensureSessionWatch() {
    if (sessionWatchTimer) return;
    sessionWatchTimer = setInterval(() => {
      const now = Date.now();
      for (const [rid, s] of [...routeSessions.entries()]) {
        if (s.node && isShownEl(s.node)) { s.hiddenSince = 0; continue; }
        if (!s.hiddenSince) s.hiddenSince = now;
        else if (now - s.hiddenSince > 250) routeSessions.delete(rid); // closed by the app itself
      }
      if (!routeSessions.size) { clearInterval(sessionWatchTimer); sessionWatchTimer = null; }
    }, 300);
  }
  async function runRoute(route, triggerNode) {
    const now = Date.now();
    if (now < (routeOpeningUntil.get(route.id) || 0)) return; // per-route anti double-fire lock (1.5s)
    const existing = routeSessions.get(route.id);
    if (existing && existing.node && isShownEl(existing.node)) return;
    routeSessions.delete(route.id);
    routeOpeningUntil.set(route.id, now + 1500);
    const extract = route.extract || '';
    const before = new Set(safeQueryAll(extract).filter(isShownEl));
    const steps = parsePlanSteps(route.plan);
    const restores = [];
    let native = false;
    let ok = steps.length > 0;
    for (const step of steps) {
      const target = await waitForEl(step.sel, 600);
      if (!target) { ok = false; break; }
      if (step.kind === 'open') {
        if (!target.classList.contains('open')) {
          target.classList.add('open');
          restores.push(() => target.classList.remove('open'));
        }
      } else {
        native = true;
        fireSynthClick(target);
      }
      await delay(30);
    }
    let opened = null;
    if (ok) opened = extract ? await waitForNewVisible(extract, before, 600) : (triggerNode || null);
    const undoDom = () => { for (let i = restores.length - 1; i >= 0; i--) { try { restores[i](); } catch {} } };
    if (!opened) {
      undoDom();
      post('smyw:route-portal', { routeId: route.id, panelId: route.panelId || '', page: PAGE_ID });
      return;
    }
    if (extract) {
      routeSessions.set(route.id, {
        kind: native ? 'native' : 'dom',
        node: opened,
        restore: native ? null : undoDom,
        panelId: route.panelId || '',
        hiddenSince: 0
      });
      ensureSessionWatch();
    }
    scheduleDeferredSync();
  }
  function routeGate(e) {
    if (!routerActive()) return;
    if (e.type !== 'touchstart' && typeof e.button === 'number' && e.button !== 0) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const hit = findRouteHit(path);
    if (!hit) return;
    if (hit.kind === 'mute') {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'click' || e.type === 'touchstart') toast('此入口已改连至新按钮');
      return;
    }
    const route = hit.route;
    // Popup-ish triggers (open on down events) cannot be stacked reliably → treated like 'replace'
    const needsDownGate = route.conflict === 'replace' || hasPopupAttrs(hit.node);
    if (needsDownGate) {
      // touchstart: stop only (preventDefault would suppress the click we route on)
      if (e.cancelable && e.type !== 'touchstart') e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'click') runRoute(route, hit.node);
      return;
    }
    // 'stack': let B's own behavior run, then open the routed panel on the next task
    if (e.type === 'click') setTimeout(() => runRoute(route, hit.node), 0);
  }
  ROUTE_EVENTS.forEach((t) => window.addEventListener(t, routeGate, { capture: true, passive: false }));

  function applyTriggerRoutes(d) {
    const rev = Number(d.rev);
    if (Number.isFinite(rev)) {
      if (rev < routesRev) return; // out-of-order message
      routesRev = rev;
    }
    const next = Array.isArray(d.routes) ? d.routes.filter((r) => r && r.id && r.trigger) : [];
    const nextIds = new Set(next.map((r) => r.id));
    let needReload = false;
    for (const [rid, s] of [...routeSessions.entries()]) {
      if (nextIds.has(rid)) continue;
      routeSessions.delete(rid);
      if (!s.node || !isShownEl(s.node)) continue;
      if (s.kind === 'dom' && s.restore) { try { s.restore(); } catch {} }
      else needReload = true;
    }
    routes = next;
    if (needReload) post('smyw:route-need-reload', { reason: 'relink-undone' });
  }

  // ---- Picker & Pointer-Based Edit Interactions ----
  let lastHover = null;
  let hoverRaf = false;
  let hoverPt = null;
  function setPicking(on) {
    picking = !!on;
    if (picking) setEditing(false);
    document.documentElement.classList.toggle('__smyw_picking', picking);
    if (!picking) { pickBox.style.display = 'none'; pickTag.style.display = 'none'; lastHover = null; }
  }
  function setEditing(on) {
    editing = !!on && SIDE === 'after';
    if (editing) { picking = false; document.documentElement.classList.remove('__smyw_picking'); }
    document.documentElement.classList.toggle('__smyw_editing', editing);
    if (editing) host.setAttribute('data-editing', '1');
    else host.removeAttribute('data-editing');
    if (!editing) {
      pickBox.style.display = 'none';
      pickTag.style.display = 'none';
      showDropIndicator(null);
      internalDrag = null;
      selectedEditEl = null;
      selectedEditLocator = null;
      lastHover = null;
    }
    scheduleLayout();
  }

  function updateHoverBox(cx, cy, deep) {
    const raw = document.elementFromPoint(cx, cy);
    const target = editing ? normalizeTarget(raw, deep) : (raw && raw !== host && !host.contains(raw) && raw !== document.body && raw !== document.documentElement ? raw : null);
    if (!target) { pickBox.style.display = 'none'; pickTag.style.display = 'none'; lastHover = null; return; }
    if (target !== lastHover) {
      lastHover = target;
      pickTag.textContent = elemLabel(target);
    }
    const r = target.getBoundingClientRect();
    pickBox.style.display = 'block';
    pickBox.style.left = r.left + 'px';
    pickBox.style.top = r.top + 'px';
    pickBox.style.width = r.width + 'px';
    pickBox.style.height = r.height + 'px';
    pickTag.style.display = 'block';
    pickTag.style.left = r.left + 'px';
    pickTag.style.top = Math.max(0, r.top - (4 / zoomK)) + 'px';
  }

  // Pure Pointer Events for Drag (NO preventDefault on pointerdown!)
  window.addEventListener('pointerdown', (e) => {
    if (synthDepth > 0) return;
    if (picking) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!editing || inlineEditingEl || e.button !== 0) return;
    const raw = document.elementFromPoint(e.clientX, e.clientY);
    const target = normalizeTarget(raw, e.metaKey || e.ctrlKey);
    if (!target) return;
    e.stopImmediatePropagation();
    suppressClick = false;
    internalDrag = { node: target, sx: e.clientX, sy: e.clientY, pid: e.pointerId, dragging: false, shift: !!e.shiftKey };
    try { document.documentElement.setPointerCapture(e.pointerId); } catch {}
  }, true);

  window.addEventListener('pointermove', (e) => {
    if (internalDrag && e.pointerId === internalDrag.pid) {
      const screenDist = Math.hypot(e.clientX - internalDrag.sx, e.clientY - internalDrag.sy) * zoomK;
      if (!internalDrag.dragging && screenDist > 6) {
        internalDrag.dragging = true;
        document.documentElement.classList.add('__smyw_dragging');
      }
      if (internalDrag.dragging) {
        pickBox.style.display = 'none';
        pickTag.style.display = 'none';
        showDropIndicator(computeDropTarget(e.clientX, e.clientY, internalDrag.node));
      }
      return;
    }
    if ((!picking && !editing) || inlineEditingEl) return;
    hoverPt = { x: e.clientX, y: e.clientY, deep: e.metaKey || e.ctrlKey };
    if (hoverRaf) return;
    hoverRaf = true;
    requestAnimationFrame(() => {
      hoverRaf = false;
      if ((!picking && !editing) || !hoverPt || inlineEditingEl || (internalDrag && internalDrag.dragging)) return;
      updateHoverBox(hoverPt.x, hoverPt.y, hoverPt.deep);
    });
  }, true);

  function endDrag(e, cancel) {
    if (!internalDrag || (e && e.pointerId !== undefined && e.pointerId !== internalDrag.pid)) return;
    const drag = internalDrag;
    const drop = activeDrop;
    internalDrag = null;
    showDropIndicator(null);
    document.documentElement.classList.remove('__smyw_dragging');
    if (e && e.pointerId !== undefined) {
      try { document.documentElement.releasePointerCapture(e.pointerId); } catch {}
    }
    if (drag.dragging) {
      suppressClick = true;
      if (!cancel && drop && drop.node && drop.node !== drag.node && !drag.node.contains(drop.node)) {
        const posLabel = drop.pos === 'beforebegin' ? '之前' : drop.pos === 'afterend' ? '之后' : '内部';
        post('smyw:edit-commit', {
          op: 'move',
          target: buildLocator(drag.node),
          to: { locator: buildLocator(drop.node), pos: drop.pos },
          label: elemLabel(drag.node),
          desc: `将 ${elemLabel(drag.node)} 移动到 ${elemLabel(drop.node)} ${posLabel}`
        });
      }
      return;
    }
    // Select right on pointerup so disabled buttons are selectable too
    if (!cancel && editing && !inlineEditingEl) {
      notifyEditSelection(drag.node, { shiftKey: drag.shift || !!(e && e.shiftKey) });
    }
  }
  window.addEventListener('pointerup', (e) => { if (synthDepth > 0) return; endDrag(e, false); }, true);
  window.addEventListener('pointercancel', (e) => endDrag(e, true), true);
  window.addEventListener('blur', () => { internalDrag = null; showDropIndicator(null); document.documentElement.classList.remove('__smyw_dragging'); });
  document.documentElement.addEventListener('mouseleave', () => { pickBox.style.display = 'none'; pickTag.style.display = 'none'; lastHover = null; });
  document.addEventListener('dragstart', (e) => { if (editing) e.preventDefault(); }, true);

  window.addEventListener('mousedown', (e) => {
    if (synthDepth > 0) return;
    if (picking || (editing && !inlineEditingEl)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  window.addEventListener('click', (e) => {
    if (synthDepth > 0) return;
    if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (picking) {
      e.preventDefault(); e.stopImmediatePropagation();
      const target = lastHover || e.target;
      if (!target || target === host || target === document.body || target === document.documentElement) return;
      const r = target.getBoundingClientRect();
      post('smyw:picked', {
        selector: cssPath(target),
        changeId: target.closest('[data-smyw-id]')?.getAttribute('data-smyw-id') || null,
        label: elemLabel(target),
        shiftKey: !!e.shiftKey,
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
      });
      return;
    }
    if (editing && !inlineEditingEl) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('dblclick', (e) => {
    if (synthDepth > 0) return;
    if (!editing || inlineEditingEl) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const raw = document.elementFromPoint(e.clientX, e.clientY) || selectedEditEl;
    const target = normalizeTarget(raw, true);
    if (!target) return;
    notifyEditSelection(target);
    startInlineTextEdit(target);
  }, true);

  // ---- Height Measurement & Secondary Panel Isolation ----
  let lastReportedH = 0;
  let sizeTimer = null;
  function measureContentHeight() {
    if (panelRoot) {
      const r = panelRoot.getBoundingClientRect();
      return Math.max(120, Math.ceil(Math.max(panelRoot.scrollHeight || 0, r.height || 0)));
    }
    if (!document.body) return 0;
    let maxB = 0;
    const vh = window.innerHeight || 900;
    const walk = (root, depth) => {
      for (const elNode of root.children) {
        if (elNode === host) continue;
        const r = elNode.getBoundingClientRect();
        if (!r.height && !elNode.children.length) continue;
        const cs = getComputedStyle(elNode);
        if (cs.display === 'none' || cs.position === 'fixed' || cs.visibility === 'hidden') continue;
        if (elNode.children.length > 0 && r.height >= vh - 2 && depth < 5) walk(elNode, depth + 1);
        else {
          const b = r.bottom + window.scrollY;
          if (b > maxB) maxB = b;
        }
      }
    };
    walk(document.body, 0);
    return Math.ceil(maxB + 28);
  }
  function scheduleSizeReport() {
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => {
      const h = measureContentHeight();
      const minH = panelRoot ? 100 : 300;
      if (h >= minH && Math.abs(h - lastReportedH) > 10) {
        lastReportedH = h;
        post('smyw:size', { height: h });
      }
      scheduleLayout();
    }, 120);
  }

  // Stepwise async panel mount: every plan step runs exactly once (toggle buttons are never clicked
  // shut by a retry loop); each step waits up to 1.5s for its own target.
  let panelMounting = false;
  let panelMountToken = 0;
  function applyPanelMount() {
    if (!PANEL_ID || !panelConfig || panelMounted || panelMounting) return;
    if (SIDE === 'after' && HAS_PATCH && !patchLoaded) return;
    const token = ++panelMountToken;
    const cfg = panelConfig;
    panelMounting = true;
    (async () => {
      try {
        await delay(60);
        if (token !== panelMountToken) return;
        const { action, extract } = cfg;
        // Already open (remount after an undo cycle / React re-render) → never re-run the plan
        let target = extract ? (safeQueryAll(extract).find((n) => n !== host && isShownEl(n)) || null) : null;
        if (!target) {
          for (const step of parsePlanSteps(action)) {
            if (token !== panelMountToken) return;
            const node = await waitForEl(step.sel, 1500);
            if (!node) { console.warn('[smyw panel] plan step target not found:', step.sel); continue; }
            if (step.kind === 'open') node.classList.add('open');
            else fireSynthClick(node);
            await delay(40);
          }
          if (token !== panelMountToken) return;
          if (!extract) { panelMounted = true; scheduleSizeReport(); return; }
          // The extract may be created by a user edit (convert → user-panel) whose target only exists now
          if (!safeQuery(extract) && SIDE === 'after' && currentEditOps.length) { lastReplayKey = ''; replayEdits(currentEditOps); }
          target = await waitForEl(extract, 2200);
        }
        if (token !== panelMountToken) return;
        if (!target) {
          console.warn('[smyw panel] extract target not found:', extract);
          if (IS_PRESENT) post('smyw:present-close', { reason: 'mount-failed' });
          return;
        }
        finishPanelMount(target);
      } finally {
        if (token === panelMountToken) panelMounting = false;
      }
    })();
  }

  const PANEL_ATTRS = ['data-smyw-panel-keep', 'data-smyw-present-hide', 'data-smyw-present-clear'];
  function writePanelCss() {
    let ps = document.getElementById('__smyw_panel_css');
    if (!ps) {
      ps = document.createElement('style');
      ps.id = '__smyw_panel_css';
      (document.head || document.documentElement).appendChild(ps);
    }
    if (IS_PRESENT) {
      // Present mode: keep the panel's own radius/shadow and natural centered / right-docked layout;
      // only the surrounding page is hidden so the Shell's 1:1 page shows through underneath.
      ps.textContent = `
        html, body { background: transparent !important; background-image: none !important; }
        body > *:not([data-smyw-panel-keep]) { display: none !important; }
        [data-smyw-present-hide="1"] { visibility: hidden !important; }
        [data-smyw-present-clear="1"] {
          background: transparent !important; background-image: none !important;
          box-shadow: none !important; border-color: transparent !important;
        }
      `;
      return;
    }
    ps.textContent = `
      html, body { background: #fff !important; min-height: 0 !important; height: auto !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }
      body > *:not([data-smyw-panel-keep]),
      [data-smyw-panel-keep="ancestor"] > *:not([data-smyw-panel-keep]) { display: none !important; }
      [data-smyw-panel-keep="ancestor"] {
        position: static !important; inset: auto !important; display: block !important;
        width: 100% !important; height: auto !important; min-height: 0 !important; max-height: none !important;
        background: transparent !important; padding: 0 !important; margin: 0 !important;
        box-shadow: none !important; z-index: auto !important;
      }
      [data-smyw-panel-keep="target"] {
        position: static !important; inset: auto !important; display: block !important;
        width: 100% !important; max-width: 100% !important; height: auto !important; max-height: none !important;
        margin: 0 !important; box-shadow: none !important; border-radius: 0 !important;
        transform: none !important; animation: none !important;
      }
    `;
  }
  // Mark target + ancestor chain (no edit replay; safe to call mid-replay)
  function adoptPanelRoot(target) {
    panelRoot = target;
    panelMounted = true;
    // Present mode: sub-layers already opened inside the panel survive a re-adopt
    const prevLayers = (IS_PRESENT && document.body) ? [...document.body.children].filter((c) => c.getAttribute('data-smyw-panel-keep') === 'ancestor') : [];
    document.querySelectorAll('[data-smyw-panel-keep], [data-smyw-present-hide], [data-smyw-present-clear]').forEach((x) => {
      PANEL_ATTRS.forEach((a) => x.removeAttribute(a));
    });
    const chain = [];
    let cur = target;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      cur.setAttribute('data-smyw-panel-keep', cur === target ? 'target' : 'ancestor');
      chain.push(cur);
      cur = cur.parentElement;
    }
    if (IS_PRESENT) {
      const inChain = new Set(chain);
      for (const anc of chain) {
        if (anc === target) continue;
        const pos = getComputedStyle(anc).position;
        // In-flow layout containers lose their page background; fixed overlay wrappers keep their scrim
        if (pos !== 'fixed') anc.setAttribute('data-smyw-present-clear', '1');
        for (const ch of anc.children) {
          if (inChain.has(ch) || ch === host || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(ch.tagName)) continue;
          // Fixed siblings are masks/scrims of the panel itself → keep; in-flow page content → hide
          if (getComputedStyle(ch).position !== 'fixed') ch.setAttribute('data-smyw-present-hide', '1');
        }
      }
    }
    prevLayers.forEach((c) => { if (c.isConnected && !c.hasAttribute('data-smyw-panel-keep')) c.setAttribute('data-smyw-panel-keep', 'ancestor'); });
    writePanelCss();
    try { markResizeObs.observe(target); } catch {}
    if (IS_PRESENT) startPresentWatch();
  }
  function finishPanelMount(target) {
    adoptPanelRoot(target);
    // Replay key includes panel-connected state → panel-scoped edits now re-apply relative to panelRoot
    if (SIDE === 'after') replayEdits(currentEditOps);
    requestAnimationFrame(() => { scheduleSizeReport(); scheduleLayout(); auditUnmatchedClasses(); });
  }

  // ---- Present mode: keep later sub-layers (selects/popovers/nested dialogs) + report panel closing ----
  let presentWatchTimer = null;
  let presentClosed = false;
  function startPresentWatch() {
    if (!IS_PRESENT || presentWatchTimer || !document.body) return;
    let seenShown = false;
    let hiddenSince = 0;
    const check = () => {
      if (presentClosed || !panelMounted) return;
      const root = panelRoot;
      if (root && isShownEl(root)) { seenShown = true; hiddenSince = 0; return; }
      // Framework re-render may swap the node for the same (still open) panel → re-adopt instead of closing
      const ext = panelConfig && panelConfig.extract;
      const again = ext ? safeQueryAll(ext).find((n) => n !== root && n !== host && isShownEl(n)) : null;
      if (again) { finishPanelMount(again); return; }
      if (!seenShown) return;
      if (!hiddenSince) { hiddenSince = Date.now(); return; }
      if (Date.now() - hiddenSince >= 200) {
        presentClosed = true;
        clearInterval(presentWatchTimer);
        post('smyw:present-close', { reason: 'closed' });
      }
    };
    const layerObs = new MutationObserver((records) => {
      for (const r of records) {
        if (r.target === document.body) {
          r.addedNodes.forEach((n) => {
            if (n.nodeType !== 1 || n === host || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(n.tagName)) return;
            if (!n.hasAttribute('data-smyw-panel-keep')) n.setAttribute('data-smyw-panel-keep', 'ancestor');
          });
        }
      }
      requestAnimationFrame(check);
    });
    layerObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open'] });
    presentWatchTimer = setInterval(check, 150);
  }

  // ---- Wheel Forwarding (Zoom + Two-Finger Pan in Canvas Mode) & Key Forwarding ----
  window.addEventListener('scroll', () => scheduleLayout(), { capture: true, passive: true });
  window.addEventListener('resize', () => scheduleLayout(), { passive: true });

  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      post('smyw:wheel-zoom', { deltaY: e.deltaY, fx: e.clientX, fy: e.clientY });
      return;
    }
    if (canvasMode) {
      e.preventDefault();
      post('smyw:wheel-pan', { dx: e.deltaX, dy: e.deltaY });
    }
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (inlineEditingEl || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.code === 'Space' && canvasMode && (editing || picking)) {
      e.preventDefault();
      post('smyw:space', { down: true });
    } else if (e.key === 'Escape') {
      if (picking || editing) { e.preventDefault(); post('smyw:escape', {}); }
    } else if (mod && e.key === '0') {
      e.preventDefault(); post('smyw:fit-key', {});
    } else if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault(); post('smyw:edit-key', { key: e.shiftKey ? 'Redo' : 'Undo' });
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault(); post('smyw:edit-key', { key: 'Redo' });
    } else if (editing && (e.key === 'Delete' || e.key === 'Backspace') && selectedEditEl) {
      e.preventDefault(); post('smyw:edit-key', { key: 'Delete' });
    } else if (editing && mod && e.key.toLowerCase() === 'd' && selectedEditEl) {
      e.preventDefault(); post('smyw:edit-key', { key: 'Duplicate' });
    } else if (editing && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && selectedEditEl) {
      e.preventDefault(); post('smyw:edit-key', { key: e.key === 'ArrowUp' ? 'MoveUp' : 'MoveDown' });
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && canvasMode) post('smyw:space', { down: false });
  }, true);

  // ---- Messages from Parent Review Shell ----
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const d = e.data || {};
    if (!d || typeof d.type !== 'string') return;
    if (d.type === 'smyw:zoom') {
      zoomK = Math.max(0.1, Number(d.k) || 1);
      host.style.setProperty('--k', String(zoomK));
      scheduleLayout();
    } else if (d.type === 'smyw:set-diff') {
      diffOn = !!d.on;
      document.documentElement.classList.toggle('__smyw_diff', diffOn);
      scheduleLayout();
    } else if (d.type === 'smyw:set-dim') {
      dimOn = !!d.on;
      scheduleLayout();
    } else if (d.type === 'smyw:set-meta-badges') {
      showFn = !!d.showFn;
      if (d.metaMap && typeof d.metaMap === 'object') {
        Object.entries(d.metaMap).forEach(([id, info]) => metaById.set(id, info));
      }
      scheduleLayout();
    } else if (d.type === 'smyw:canvas-mode') {
      canvasMode = !!d.on;
      if (!canvasMode) { zoomK = 1; host.style.setProperty('--k', '1'); }
      scheduleLayout();
    } else if (d.type === 'smyw:set-picking') {
      setPicking(!!d.on);
    } else if (d.type === 'smyw:set-multi-select') {
      multiSelectItems = Array.isArray(d.items) ? d.items : [];
      scheduleLayout();
    } else if (d.type === 'smyw:set-editing') {
      setEditing(!!d.on);
    } else if (d.type === 'smyw:edits-replay') {
      if (typeof d.interactMode === 'boolean') interactMode = d.interactMode;
      if (d.panelMeta && typeof d.panelMeta === 'object') panelMetaMap = d.panelMeta;
      replayEdits(d.ops);
    } else if (d.type === 'smyw:trigger-routes') {
      applyTriggerRoutes(d);
    } else if (d.type === 'smyw:resync') {
      // Canvas became visible again: force fresh size / hotspot / anchor / audit reports
      lastReportedH = 0;
      lastHotspotsJson = '';
      lastAnchorsJson = '';
      lastAuditJson = '';
      scheduleSizeReport();
      scheduleLayout();
      scheduleDeferredSync();
      setTimeout(auditUnmatchedClasses, 240);
    } else if (d.type === 'smyw:edit-select') {
      const target = d.locator ? resolveLocator(d.locator) : null;
      notifyEditSelection(target);
    } else if (d.type === 'smyw:edit-select-parent') {
      if (selectedEditEl && selectedEditEl.parentElement && selectedEditEl.parentElement !== document.body && (!panelRoot || (selectedEditEl !== panelRoot && panelRoot.contains(selectedEditEl.parentElement)))) {
        notifyEditSelection(selectedEditEl.parentElement);
      }
    } else if (d.type === 'smyw:edit-move-sibling') {
      if (!selectedEditEl || !selectedEditEl.parentElement) return;
      const sibs = [...selectedEditEl.parentElement.children].filter((x) => x !== host && x.getAttribute('data-smyw-ghost') !== '1' && x.getAttribute('data-smyw-moved-out') !== '1');
      const idx = sibs.indexOf(selectedEditEl);
      const dir = d.dir === 'up' ? -1 : 1;
      const dest = sibs[idx + dir];
      if (!dest) return;
      post('smyw:edit-commit', {
        op: 'move',
        target: buildLocator(selectedEditEl),
        to: { locator: buildLocator(dest), pos: dir < 0 ? 'beforebegin' : 'afterend' },
        label: elemLabel(selectedEditEl),
        desc: `将 ${elemLabel(selectedEditEl)} ${dir < 0 ? '前移' : '后移'}到 ${elemLabel(dest)} ${dir < 0 ? '之前' : '之后'}`
      });
    } else if (d.type === 'smyw:palette-hover') {
      showDropIndicator(computeDropTarget(Number(d.x) || 0, Number(d.y) || 0, null));
    } else if (d.type === 'smyw:palette-drop') {
      const dt = computeDropTarget(Number(d.x) || 0, Number(d.y) || 0, null) || activeDrop;
      showDropIndicator(null);
      if (dt && dt.node && d.block) {
        const posLabel = dt.pos === 'beforebegin' ? '之前' : dt.pos === 'afterend' ? '之后' : '内部';
        post('smyw:edit-commit', {
          op: 'insert',
          blockId: d.block.id,
          label: d.block.label,
          html: d.block.html,
          to: { locator: buildLocator(dt.node), pos: dt.pos },
          desc: `在 ${elemLabel(dt.node)} ${posLabel}插入「${d.block.label}」`
        });
      }
    } else if (d.type === 'smyw:palette-cancel') {
      showDropIndicator(null);
    } else if (d.type === 'smyw:relink-hover') {
      const raw = document.elementFromPoint(Number(d.x) || 0, Number(d.y) || 0);
      const target = normalizeTarget(raw, false);
      if (!target) {
        pickBox.style.display = 'none';
        pickTag.style.display = 'none';
        lastHover = null;
      } else {
        lastHover = target;
        const r = target.getBoundingClientRect();
        pickBox.style.display = 'block';
        pickBox.style.left = r.left + 'px';
        pickBox.style.top = r.top + 'px';
        pickBox.style.width = r.width + 'px';
        pickBox.style.height = r.height + 'px';
        pickTag.style.display = 'block';
        pickTag.textContent = '连线至此 → ' + elemLabel(target);
        pickTag.style.left = r.left + 'px';
        pickTag.style.top = Math.max(0, r.top - (4 / zoomK)) + 'px';
      }
    } else if (d.type === 'smyw:relink-drop') {
      const raw = document.elementFromPoint(Number(d.x) || 0, Number(d.y) || 0);
      const target = normalizeTarget(raw, false) || lastHover;
      pickBox.style.display = 'none';
      pickTag.style.display = 'none';
      lastHover = null;
      if (target) {
        const loc = buildLocator(target);
        // Inside a panel iframe the selector is relative to panelRoot and re-scoped via scopeExtract at runtime
        const relScope = (PANEL_ID && panelRoot && panelRoot.isConnected && target !== panelRoot && panelRoot.contains(target)) ? panelRoot : null;
        let sel = (loc && loc.eid) ? (`[data-smyw-eid="${CSS.escape(loc.eid)}"]`)
          : (loc && loc.id && isStableId(loc.id)) ? ('#' + CSS.escape(loc.id))
          : cssPath(target, { scope: relScope });
        // Guarantee selector uniquely resolves to this exact element (within the scope when relative)
        let ok = false;
        try {
          const list = relScope ? relScope.querySelectorAll(sel) : document.querySelectorAll(sel);
          ok = list.length === 1 && list[0] === target;
        } catch {}
        if (!ok) {
          const full = [];
          let c = target;
          while (c && c.nodeType === 1 && c !== document.body && c !== relScope) {
            const idx = c.parentElement ? ([...c.parentElement.children].indexOf(c) + 1) : 1;
            full.unshift(`${c.tagName.toLowerCase()}:nth-child(${idx})`);
            c = c.parentElement;
          }
          if (full.length) sel = relScope ? full.join(' > ') : ('body > ' + full.join(' > '));
        }
        const roleAttr = implicitRole(target);
        const ariaAttr = target.getAttribute('aria-label') || '';
        const scopeExtract = relScope && panelConfig && panelConfig.extract ? panelConfig.extract : '';
        const tr = target.getBoundingClientRect();
        const sx = window.scrollX || 0, sy = window.scrollY || 0;
        post('smyw:relink-commit', {
          panelId: d.panelId || '',
          sourcePage: d.sourcePage || PAGE_ID,
          selector: sel,
          locator: Object.assign({}, loc, { sel }, roleAttr ? { role: roleAttr } : {}, ariaAttr ? { aria: ariaAttr } : {}, scopeExtract ? { scopeExtract } : {}),
          label: elemLabel(target),
          text: elemTextSample(target).slice(0, 24),
          role: roleAttr || undefined,
          aria: ariaAttr || undefined,
          scopeExtract: scopeExtract || undefined,
          anchor: (tr.width || tr.height) ? {
            x: Math.round(tr.right + sx),
            y: Math.round(tr.top + tr.height / 2 + sy),
            left: Math.round(tr.left + sx),
            top: Math.round(tr.top + sy),
            w: Math.round(tr.width),
            h: Math.round(tr.height)
          } : null
        });
      }
    } else if (d.type === 'smyw:relink-cancel') {
      pickBox.style.display = 'none';
      pickTag.style.display = 'none';
      lastHover = null;
    } else if (d.type === 'smyw:focus') {
      let node = null;
      if (d.id) node = document.querySelector(`[data-smyw-id="${CSS.escape(d.id)}"]`);
      if (!node && d.selector) { try { node = document.querySelector(d.selector); } catch {} }
      if (node) {
        focusId = node.getAttribute('data-smyw-id') || d.id || null;
        focusNode = node;
        const dur = Math.max(1200, Number(d.duration) || 3000);
        clearTimeout(focusTimer);
        if (!canvasMode) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const r = node.getBoundingClientRect();
        const fr = clippedRect(node) || r;
        const num = focusId ? pinIndexById.get(focusId) : null;
        const lbl = d.label || (focusId ? titleById.get(focusId) : '') || elemLabel(node);
        // Trigger fresh 3-second Figma-blue spotlight animation (works even if diffOn is off!)
        focusSpot.classList.remove('active');
        focusSpotLbl.classList.remove('active');
        focusSpot.style.animationDuration = dur + 'ms';
        focusSpotLbl.style.animationDuration = dur + 'ms';
        focusSpot.style.left = fr.left + 'px';
        focusSpot.style.top = fr.top + 'px';
        focusSpot.style.width = fr.width + 'px';
        focusSpot.style.height = fr.height + 'px';
        focusSpotLbl.textContent = (num ? `#${num} · ` : '定位 · ') + lbl;
        focusSpotLbl.style.left = fr.left + 'px';
        focusSpotLbl.style.top = Math.max(22 / zoomK, fr.top - (6 / zoomK)) + 'px';
        void focusSpot.offsetWidth;
        focusSpot.classList.add('active');
        focusSpotLbl.classList.add('active');
        focusTimer = setTimeout(() => {
          focusId = null;
          focusNode = null;
          focusSpot.classList.remove('active');
          focusSpotLbl.classList.remove('active');
          scheduleLayout();
        }, dur);
        post('smyw:focus-rect', {
          id: focusId,
          pan: !!d.pan,
          x: Math.round(r.left + window.scrollX),
          y: Math.round(r.top + window.scrollY),
          w: Math.round(r.width),
          h: Math.round(r.height)
        });
        scheduleLayout();
      }
    } else if (d.type === 'smyw:comments') {
      commentPins = Array.isArray(d.comments) ? d.comments : [];
      scheduleLayout();
    } else if (d.type === 'smyw:set-pin-map') {
      if (d.map && typeof d.map === 'object') {
        Object.entries(d.map).forEach(([id, info]) => {
          if (typeof info === 'number') pinIndexById.set(id, info);
          else if (info && typeof info === 'object') {
            if (info.num) pinIndexById.set(id, info.num);
            if (info.title) titleById.set(id, info.title);
            if (info.fn || info.component || info.note) metaById.set(id, info);
          }
        });
        scheduleLayout();
      }
    } else if (d.type === 'smyw:panel-config') {
      const nextCfg = { action: d.action || '', extract: d.extract || '' };
      const changed = !panelConfig || panelConfig.action !== nextCfg.action || panelConfig.extract !== nextCfg.extract;
      panelConfig = nextCfg;
      // A different config cancels an in-flight mount; an identical resend never re-runs (toggle-safe) steps
      if (changed && !panelMounted && panelMounting) { panelMountToken++; panelMounting = false; }
      applyPanelMount();
      setTimeout(auditUnmatchedClasses, 240);
    } else if (d.type === 'smyw:watch-anchors') {
      watchedAnchors = Array.isArray(d.anchors) ? d.anchors : [];
      lastAnchorsJson = '';
      scheduleLayout();
    } else if (d.type === 'smyw:run-action' && d.action) {
      (async () => {
        for (const step of parsePlanSteps(String(d.action))) {
          const node = await waitForEl(step.sel, 1000);
          if (!node) continue;
          if (step.kind === 'open') node.classList.add('open');
          else fireSynthClick(node);
          await delay(40);
        }
        scheduleSizeReport();
        scheduleLayout();
      })();
    }
  });

  if (IS_INTERACT_PROTO) {
    const syncInteractCenter = () => {
      if (!document.body) return;
      document.documentElement.classList.add('__smyw_interact_pad');
      document.documentElement.classList.remove('__smyw_center_interact');
      let maxBottom = 0;
      for (const ch of document.body.children) {
        if (ch.id === '__smyw_host' || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(ch.tagName)) continue;
        const st = getComputedStyle(ch);
        if (st.display === 'none' || st.position === 'fixed' || st.position === 'absolute') continue;
        maxBottom = Math.max(maxBottom, ch.getBoundingClientRect().height);
      }
      if (maxBottom > 0 && maxBottom < window.innerHeight - 88) {
        document.documentElement.classList.add('__smyw_center_interact');
      }
    };
    window.addEventListener('load', () => { syncInteractCenter(); setTimeout(syncInteractCenter, 120); });
    window.addEventListener('resize', syncInteractCenter);
  }

  window.__smyw = {
    side: SIDE, page: PAGE_ID, panel: PANEL_ID,
    ready, el, mark, insert, remove, toast, cssPath, elemLabel,
    modal: (opts) => createOverlay('modal', opts),
    drawer: (opts) => createOverlay('drawer', opts),
    auditStyles: auditUnmatchedClasses
  };

  function loadAssets() {
    const domObs = new MutationObserver((records) => {
      if (records.every((r) => r.target === host || host.contains(r.target))) return;
      if (records.some((r) => r.type === 'childList')) scheduleSizeReport();
      else scheduleLayout();
      scheduleDeferredSync();
    });
    if (document.body) {
      domObs.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'open', 'aria-hidden']
      });
    }

    if (SIDE !== 'after' || !PAGE_ID) {
      applyPanelMount();
      scheduleSizeReport();
      return;
    }
    if (HAS_CSS) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `/__smyw/patch/${encodeURIComponent(PAGE_ID)}.css?v=${encodeURIComponent(VER)}`;
      (document.head || document.documentElement).appendChild(link);
    }
    if (HAS_PATCH) {
      const s = document.createElement('script');
      s.src = `/__smyw/patch/${encodeURIComponent(PAGE_ID)}.js?v=${encodeURIComponent(VER)}`;
      s.onload = () => {
        patchLoaded = true;
        if (currentEditOps.length) replayEdits(currentEditOps);
        applyPanelMount();
        harvestPalette();
        post('smyw:patch-ready', {});
        scheduleSizeReport();
        setTimeout(() => { harvestPalette(); auditUnmatchedClasses(); scheduleLayout(); }, 240);
      };
      s.onerror = () => post('smyw:patch-error', { message: `无法加载补丁脚本 ${PAGE_ID}.js` });
      document.body.appendChild(s);
    } else {
      patchLoaded = true;
      if (currentEditOps.length) replayEdits(currentEditOps);
      applyPanelMount();
      harvestPalette();
      post('smyw:patch-ready', {});
      scheduleSizeReport();
      setTimeout(auditUnmatchedClasses, 240);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadAssets);
  else loadAssets();
  window.addEventListener('load', scheduleSizeReport);
  post('smyw:frame-loaded', {});
})();
