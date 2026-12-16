import { renderVerticalFlow, resolveTarget } from '/__smyw/spec-flow.mjs';

(() => {
  'use strict';

  const boot = JSON.parse(document.getElementById('smyw-boot').textContent);
  let PLAN = boot.plan;
  let SPEC = boot.spec || { available: false, rawMarkdown: '', problem: '', solution: '', businessFlowMermaid: null, transitions: [], rules: [], scenarios: [], dependencies: [] };
  let REV = Number(boot.rev) || 1;
  const LIVE_TOKEN = boot.token || '';
  const LIVE_CHAT = LIVE_TOKEN && boot.driver !== 'manual';
  const STORAGE_KEY = 'smyw2:' + (boot.key || boot.hash || 'default');

  const STAGES = { prototype: '原型阶段', implementing: '实现中', done: '已完成' };
  const CHG_LBL = { added: '新增', modified: '修改', removed: '删除', unchanged: '未改' };
  const CHG_SYM = { added: '+', modified: '~', removed: '−', unchanged: '' };
  const ACTORS = { user: '用户', frontend: '前端', backend: '后端', db: '数据库', external: '外部', system: '系统' };
  const ACTOR_SHORT = { user: '用', frontend: '前', backend: '后', db: '库', external: '外', system: '系' };
  const ACTOR_ORDER = ['user', 'frontend', 'backend', 'db', 'external', 'system'];
  const KIND_LBL = { service: '服务', api: '接口', model: '数据表', job: '定时任务', config: '配置', field: '字段', index: '索引', function: '函数' };
  const PANEL_KIND_LBL = { modal: '弹窗', drawer: '抽屉', popover: '浮层', subpage: '子页面', state: '状态', panel: '次级面板' };
  const QUICK_TAGS = [
    '方向对，微调即可', '和现有页面不统一', '流程太复杂', '信息密度过高',
    '缺边界状态', '视觉层次不清', '操作路径太长', '文案不够清晰', '缺少错误/空态提示'
  ];
  const NODE_CATS = ['位置/布局', '交互方式', '组件类型', '样式/风格', '文案', '功能缺失', '冗余可删', '性能/体验', '数据/状态', '边界情况', '其他'];

  // ---- Inline Lucide SVG Icon Sprite (Zero CDN, Zero Emojis) ----
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    'pointer': '<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/>',
    'pen': '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
    'comment': '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    'columns': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
    'split': '<path d="M8 19H5c-1 0-2-1-2-2V7c0-1 1-2 2-2h3"/><path d="M16 5h3c1 0 2 1 2 2v10c0 1-1 2-2 2h-3"/><line x1="12" x2="12" y1="4" y2="20"/>',
    'eye': '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
    'contrast': '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>',
    'fn': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 17c2 0 2.8-1 2.8-2.8V10c0-2 1-3.3 3.2-3"/><path d="M9 11.2h5.7"/>',
    'layers': '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
    'undo': '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
    'redo': '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/>',
    'play': '<polygon points="6 3 20 12 6 21 6 3"/>',
    'layout': '<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="9" height="7" x="3" y="14" rx="1"/><rect width="5" height="7" x="16" y="14" rx="1"/>',
    'flow': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
    'db': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
    'inbox': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 10h8"/><path d="M8 14h4"/>',
    'search': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    'panel-right': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-left': '<path d="m15 18-6-6 6-6"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    'parent': '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'trash': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'rotate': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    'row': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>',
    'col': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
    'grid2': '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    'grid3': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
    'modal': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/>',
    'drawer': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
    'menu': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m16 10-4 4-4-4"/>',
    'popover': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    'btn': '<rect width="20" height="12" x="2" y="6" rx="2"/>',
    'card': '<rect width="18" height="18" x="3" y="3" rx="2"/>',
    'input': '<path d="M5 4h1a3 3 0 0 1 3 3 3 3 0 0 1 3-3h1"/><path d="M13 20h-1a3 3 0 0 1-3-3 3 3 0 0 1-3 3H5"/><path d="M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1"/><path d="M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7"/><path d="M9 7v10"/>',
    'type': '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
    'placeholder': '<path d="M5 3a2 2 0 0 0-2 2"/><path d="M19 3a2 2 0 0 1 2 2"/><path d="M21 19a2 2 0 0 1-2 2"/><path d="M5 21a2 2 0 0 1-2-2"/><path d="M9 3h1"/><path d="M9 21h1"/><path d="M14 3h1"/><path d="M14 21h1"/><path d="M3 9v1"/><path d="M21 9v1"/><path d="M3 14v1"/><path d="M21 14v1"/>',
    'bot': '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
    'alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    'chevrons-lr': '<path d="m9 7-5 5 5 5"/><path d="m15 7 5 5-5 5"/>',
    'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'arrow-up-right': '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
    'server': '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
    'table': '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
    'more': '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>'
  };

  function injectIconSprite() {
    if (document.getElementById('smyw-icons')) return;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'smyw-icons';
    svg.style.display = 'none';
    svg.innerHTML = Object.entries(ICONS).map(([id, body]) => `<symbol id="i-${id}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    document.body.prepend(svg);
  }
  function ic(name, size = 15) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ic');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.innerHTML = `<use href="#i-${name}"/>`;
    return svg;
  }

  function deepClone(x) { return JSON.parse(JSON.stringify(x)); }

  function loadPersisted() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
    catch { return {}; }
  }
  function commentStorageKey() {
    return `${STORAGE_KEY}:comments:v${Number(PLAN.version) || 1}`;
  }
  function loadComments(fallback = []) {
    try {
      const comments = JSON.parse(localStorage.getItem(commentStorageKey()));
      if (Array.isArray(comments)) return comments;
    } catch {}
    return fallback;
  }
  const saved = loadPersisted();
  const diskEdits = boot.savedEdits && typeof boot.savedEdits === 'object' ? boot.savedEdits : {};
  const hasDiskEdits = !!diskEdits.exists;
  const sameSavedVer = Number(saved.editVersion || 0) === (Number(PLAN.version) || 1);
  const initialOps = hasDiskEdits
    ? (Array.isArray(diskEdits.ops) ? diskEdits.ops : [])
    : (sameSavedVer && Array.isArray(saved.editOps) ? saved.editOps : []);
  const initialPlanEdits = hasDiskEdits
    ? (diskEdits.planEdits && typeof diskEdits.planEdits === 'object' ? diskEdits.planEdits : null)
    : (sameSavedVer && saved.planEdits && typeof saved.planEdits === 'object' ? saved.planEdits : null);

  function hasUiPages() {
    return Array.isArray(PLAN.pages) && PLAN.pages.length > 0;
  }
  function isPrototypeMode() {
    return PLAN.adapter === 'prototype';
  }
  function prototypePages() {
    return isPrototypeMode() && Array.isArray(PLAN.pages) ? PLAN.pages : [];
  }
  function prototypeControls() {
    return isPrototypeMode() && Array.isArray(PLAN.controls) ? PLAN.controls : [];
  }
  const protoControlsState = {};
  function initProtoControlsState() {
    for (const c of prototypeControls()) {
      if (c.param && protoControlsState[c.param] === undefined && c.default !== undefined) {
        protoControlsState[c.param] = String(c.default);
      }
    }
  }
  initProtoControlsState();
  function prototypeBadge(p, idx) {
    if (p && p.variant) return String(p.variant);
    return String(idx + 1);
  }
  function isMultiPrototype() {
    return prototypePages().filter((p) => p && p.variant).length > 1;
  }
  function artboardSplitLabel(p, side) {
    const chgCnt = Array.isArray(p.changes) ? p.changes.length : 0;
    if (isPrototypeMode()) {
      if (p.variant) {
        return p.name && p.name.startsWith(p.variant) ? `方案 ${p.name}` : `方案 ${p.variant} · ${p.name || p.id}`;
      }
      return p.name || p.id;
    }
    return side === 'before'
      ? `Before — ${p.name || p.id}`
      : `After — ${p.name || p.id}${chgCnt ? ` · ${chgCnt} 处改动` : ''}`;
  }
  function selectedPrototypeSummary() {
    const sel = state.selectedPrototype;
    if (!sel) return '';
    if (sel.mode === 'hybrid') return '组合方案';
    if (sel.variant) return `方案 ${sel.variant}`;
    return sel.label || sel.pageId || '';
  }
  function syncPrototypeChosenBadges() {
    const sel = state.selectedPrototype;
    document.querySelectorAll('.ab-frame').forEach((el) => {
      const chosen = !!(sel && sel.mode === 'single' && el.dataset.abPage === sel.pageId && el.dataset.abSide === 'after');
      el.classList.toggle('is-chosen', chosen);
      const badge = el.querySelector('.ab-chosen-tag');
      if (badge) badge.style.display = chosen ? '' : 'none';
    });
  }
  function choosePrototype(choice, { focus = true } = {}) {
    pushUndo();
    const prevNote = (state.selectedPrototype && state.selectedPrototype.note) || '';
    if (!choice) {
      state.selectedPrototype = null;
    } else if (choice === 'hybrid') {
      const same = state.selectedPrototype && state.selectedPrototype.mode === 'hybrid';
      state.selectedPrototype = same ? null : { mode: 'hybrid', pageId: '', variant: '', label: '组合方案', note: prevNote };
    } else {
      const pg = prototypePages().find((p) => p.id === choice);
      if (!pg) return;
      const same = state.selectedPrototype && state.selectedPrototype.mode === 'single' && state.selectedPrototype.pageId === pg.id;
      state.selectedPrototype = same
        ? null
        : { mode: 'single', pageId: pg.id, variant: pg.variant || '', label: pg.name || pg.id, note: prevNote };
      if (!same && focus) state.pageId = pg.id;
    }
    persist();
    syncPrototypeChosenBadges();
    syncFrameSelectionClasses();
    renderLeftPanel();
    renderRightPanel();
    renderProtoControlsBar();
    renderToolbar();
    if (state.tab === 'feedback') updateStageSlot(true);
    if (focus && state.selectedPrototype && state.selectedPrototype.mode === 'single' && state.tab === 'canvas' && state.mode === 'canvas') {
      requestAnimationFrame(() => focusArtboard(state.selectedPrototype.pageId, 'after', 0.45));
    }
  }
  function selectPrototypePage(pageId, { interact = false } = {}) {
    const pages = prototypePages();
    const target = pages.find((p) => p.id === pageId) || pages[0];
    if (!target) return;
    state.tab = 'canvas';
    state.pageId = target.id;
    if (interact) {
      state.mode = 'interact';
      state.editing = false;
      state.picking = false;
      persist();
      render();
      return;
    }
    if (state.mode === 'interact') {
      persist();
      render();
      return;
    }
    render();
    syncFrameSelectionClasses();
    requestAnimationFrame(() => focusArtboard(target.id, 'after', 0.45));
  }
  function stepPrototypePage(delta) {
    const pages = prototypePages();
    if (pages.length < 2) return;
    const idx = Math.max(0, pages.findIndex((p) => p.id === state.pageId));
    const next = pages[(idx + delta + pages.length) % pages.length];
    selectPrototypePage(next.id);
  }
  function defaultTab() {
    if (SPEC.available) return 'spec';
    if (hasUiPages()) return 'canvas';
    if (Array.isArray(PLAN.flows) && PLAN.flows.length > 0) return 'flows';
    if (Array.isArray(PLAN.backend) && PLAN.backend.length > 0) return 'backend';
    return 'spec';
  }

  const state = {
    tab: defaultTab(),
    mode: saved.mode === 'interact' ? 'interact' : 'canvas',
    pageId: (PLAN.pages && PLAN.pages[0] && PLAN.pages[0].id) || '',
    compare: saved.compare === 'wipe' ? 'wipe' : 'split',
    interactSide: saved.interactSide === 'before' ? 'before' : 'after',
    diffOn: saved.diffOn !== false,
    dimOn: !!saved.dimOn,
    showFn: !!saved.showFn,
    showPanels: saved.showPanels !== false,
    collapsedBranches: {},
    picking: false,
    editing: saved.mode !== 'interact',
    spacePan: false,
    leftTab: 'changes', // 'changes' | 'assets'
    rightTab: 'design', // 'design' | 'comment' | 'agent'
    leftCollapsed: saved.leftCollapsed !== undefined ? !!saved.leftCollapsed : window.innerWidth <= 1020,
    rightCollapsed: saved.rightCollapsed !== undefined ? !!saved.rightCollapsed : window.innerWidth <= 1020,
    zoomMenuOpen: false,
    selectedChangeId: null,
    spotlightChangeId: null,
    editSelected: null,
    editOps: initialOps,
    orphanOpIds: [],
    inflightEditIds: new Set(),
    attachEdits: true,
    planEdits: initialPlanEdits,
    palette: [],
    paletteQuery: '',
    pickedTarget: null,
    pickedTargets: [],
    specPick: null,
    cmtDraft: { category: '位置/布局', severity: '建议', text: '' },
    comments: loadComments(sameSavedVer && Array.isArray(saved.comments) ? saved.comments : []),
    answers: saved.answers && typeof saved.answers === 'object' ? saved.answers : {},
    selectedPrototype: saved.selectedPrototype && typeof saved.selectedPrototype === 'object' ? saved.selectedPrototype : null,
    tags: Array.isArray(saved.tags) ? saved.tags : [],
    styleRef: typeof saved.styleRef === 'string' ? saved.styleRef : '',
    globalNote: typeof saved.globalNote === 'string' ? saved.globalNote : '',
    resetArmed: false,
    deleteArmed: null,
    docView: ['diff', 'before', 'after'].includes(saved.docView) ? saved.docView : 'diff',
    onlyChanged: !!saved.onlyChanged,
    unfolded: {},
    composer: null, // { scope: 'flow'|'mod', id, actor?, kind?, method?, draft?, type?, cons?, path? }
    fbFilter: 'all', // 'all' | 'comments' | 'edits'
    customQOpen: {},
    wipePct: 50,
    cam: null,
    userMovedCam: false,
    artboardHeights: {},
    panelHeights: {},
    anchors: {},
    hotspots: {},
    styleAudit: {},
    pendingFocus: null,
    toast: null, // { msg, undoable }
    live: {
      sse: 'connecting',
      agentConnected: false,
      busy: false,
      busyStatus: '',
      approved: false,
      messages: [],
      streamingMsg: null,
      draft: '',
      unread: 0
    }
  };

  // ---- Unified Undo / Redo Stack ----
  const undoStack = [];
  const redoStack = [];
  function snapshotData() {
    return deepClone({
      editOps: state.editOps,
      planEdits: state.planEdits,
      comments: state.comments,
      answers: state.answers,
      selectedPrototype: state.selectedPrototype,
      tags: state.tags,
      styleRef: state.styleRef,
      globalNote: state.globalNote
    });
  }
  function applySnapshot(snap) {
    state.editOps = Array.isArray(snap.editOps) ? snap.editOps : [];
    state.planEdits = snap.planEdits || null;
    state.comments = Array.isArray(snap.comments) ? snap.comments : [];
    state.answers = snap.answers || {};
    state.selectedPrototype = snap.selectedPrototype || null;
    state.tags = Array.isArray(snap.tags) ? snap.tags : [];
    state.styleRef = snap.styleRef || '';
    state.globalNote = snap.globalNote || '';
  }
  function pushUndo() {
    undoStack.push(snapshotData());
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  function doUndo() {
    if (!undoStack.length) { showToast('没有可撤销的操作'); return; }
    redoStack.push(snapshotData());
    applySnapshot(undoStack.pop());
    persist();
    syncDiskEdits();
    replayAllEdits();
    syncPanelsDomInPlace({ frameAdded: false });
    syncFramesState();
    render();
    showToast('已撤销');
  }
  function doRedo() {
    if (!redoStack.length) { showToast('没有可重做的操作'); return; }
    undoStack.push(snapshotData());
    applySnapshot(redoStack.pop());
    persist();
    syncDiskEdits();
    replayAllEdits();
    syncPanelsDomInPlace({ frameAdded: false });
    syncFramesState();
    render();
    showToast('已重做');
  }

  let canvasMountedRev = -1;
  let canvasDirty = false;
  let lastDocKey = null;
  let routeRev = 0;
  const readyAfterFrames = new Set();
  let spotlightTimer = null;
  let diskSaveTimer = null;
  let moveIdleTimer = null;
  let zoomBroadcastRaf = false;
  const prefersReducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function persistComments() {
    try { localStorage.setItem(commentStorageKey(), JSON.stringify(state.comments)); } catch {}
  }

  function persist() {
    persistComments();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        mode: state.mode,
        compare: state.compare,
        interactSide: state.interactSide,
        diffOn: state.diffOn,
        dimOn: state.dimOn,
        showFn: state.showFn,
        showPanels: state.showPanels,
        leftCollapsed: state.leftCollapsed,
        rightCollapsed: state.rightCollapsed,
        docView: state.docView,
        onlyChanged: state.onlyChanged,
        editVersion: Number(PLAN.version) || 1,
        editOps: state.editOps,
        planEdits: state.planEdits,
        answers: state.answers,
        selectedPrototype: state.selectedPrototype,
        tags: state.tags,
        styleRef: state.styleRef,
        globalNote: state.globalNote
      }));
    } catch {}
  }

  function setRightCollapsed(collapsed) {
    const next = !!collapsed;
    if (next) state.zoomMenuOpen = false;
    if (state.rightCollapsed === next) return;
    state.rightCollapsed = next;
    persist();
  }

  function syncDiskEdits() {
    if (!LIVE_TOKEN) return;
    clearTimeout(diskSaveTimer);
    diskSaveTimer = setTimeout(() => {
      api('/edits', 'POST', { ops: state.editOps, planEdits: state.planEdits }).catch(() => {});
    }, 180);
  }

  function effectiveFlows() {
    return (state.planEdits && Array.isArray(state.planEdits.flows))
      ? state.planEdits.flows
      : (Array.isArray(PLAN.flows) ? PLAN.flows : []);
  }
  function effectiveBackend() {
    return (state.planEdits && Array.isArray(state.planEdits.backend))
      ? state.planEdits.backend
      : (Array.isArray(PLAN.backend) ? PLAN.backend : []);
  }
  function origFlowStepExists(flowId, stepId) {
    const fl = (PLAN.flows || []).find((x) => x.id === flowId);
    return !!(fl && Array.isArray(fl.steps) && fl.steps.some((s) => s.id === stepId));
  }
  function origBackendItemExists(modId, itemId) {
    const mod = (PLAN.backend || []).find((x) => x.id === modId);
    return !!(mod && Array.isArray(mod.items) && mod.items.some((it) => it.id === itemId));
  }

  // ---- Pure Character-Level Diff & Schema/API Parsers ----
  function diffMid(a = '', b = '') {
    const sa = String(a || ''), sb = String(b || '');
    let i = 0;
    while (i < sa.length && i < sb.length && sa[i] === sb[i]) i++;
    let j = 0;
    while (j < sa.length - i && j < sb.length - i && sa[sa.length - 1 - j] === sb[sb.length - 1 - j]) j++;
    const r = { pre: sb.slice(0, i), del: sa.slice(i, sa.length - j), ins: sb.slice(i, sb.length - j), suf: sb.slice(sb.length - j) };
    r.weak = (i + j) < Math.min(sa.length, sb.length) * 0.25;
    return r;
  }

  function renderDiffSpan(oldStr, newStr, mode) {
    const sa = String(oldStr || ''), sb = String(newStr || '');
    if (!sa || sa === sb) return [mode === 'old' ? sa : sb];
    const d = diffMid(sa, sb);
    if (d.weak) return [mode === 'old' ? sa : sb];
    if (mode === 'old') {
      const out = [];
      if (d.pre) out.push(d.pre);
      if (d.del) out.push(h('del', { class: 'hl' }, d.del));
      if (d.suf) out.push(d.suf);
      return out;
    }
    const out = [];
    if (d.pre) out.push(d.pre);
    if (d.ins) out.push(h('ins', { class: 'hl' }, d.ins));
    if (d.suf) out.push(d.suf);
    return out;
  }

  const RE_API = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s*(.*)$/i;
  function parseItem(it) {
    const s = String((it && it.name) || '').trim();
    const kind = (it && it.kind) || 'field';
    if (kind === 'api') {
      const m = s.match(RE_API);
      return m ? { method: m[1].toUpperCase(), path: m[2], extra: m[3] || '' } : { method: 'API', path: s, extra: '' };
    }
    if (kind === 'config') {
      const eq = s.indexOf('=');
      return eq >= 0
        ? { method: 'CFG', path: s.slice(0, eq).trim(), value: s.slice(eq + 1).trim() }
        : { method: 'CFG', path: s, value: '' };
    }
    if (kind === 'job' || kind === 'function') {
      return { method: kind === 'job' ? 'JOB' : 'ƒ', path: s, extra: '' };
    }
    if (kind === 'index') {
      const m = s.match(/^(\S+)\s*\((.+)\)\s*(.*)$/);
      const cons = ['INDEX'];
      if (m && /unique/i.test(m[3])) cons.push('UNIQUE');
      return { col: m ? m[1] : s, type: m ? `(${m[2]})` : '', cons };
    }
    const i = s.indexOf(':');
    if (i < 0) return { col: s, type: '', cons: [] };
    const rest = s.slice(i + 1).trim();
    const t = rest.match(/^([A-Za-z_]+(?:\([^)]*\))?(?:\[\])?)\s*(.*)$/);
    const rawCons = t && t[2] ? (t[2].match(/NOT NULL|PRIMARY KEY|DEFAULT\s+\S+|\S+/gi) || []) : [];
    const cons = rawCons.map((x) => x.toUpperCase() === 'PRIMARY KEY' ? 'PK' : x);
    return { col: s.slice(0, i).trim(), type: t ? t[1] : rest, cons };
  }
  function joinField(p) {
    const col = String(p.col || '').trim();
    const typ = String(p.type || '').trim();
    const cons = Array.isArray(p.cons) ? p.cons.filter(Boolean).join(' ') : String(p.cons || '').trim();
    if (!typ && !cons) return col;
    return `${col}: ${typ}${cons ? ' ' + cons : ''}`;
  }
  function splitModName(s) {
    const m = String(s || '').match(/^(.+?)[（(](.+)[)）]$/);
    return m ? { nm: m[1].trim(), zh: m[2].trim() } : { nm: String(s || '').trim(), zh: '' };
  }
  function renderPathNodes(pathStr) {
    const parts = String(pathStr || '').split(/(:[A-Za-z0-9_]+|\{[^}]+\})/g);
    return parts.filter(Boolean).map((seg) => (/^(:[A-Za-z0-9_]+|\{[^}]+\})$/.test(seg) ? h('span', { class: 'pv' }, seg) : seg));
  }
  function docSelKey(tgt) {
    if (!tgt) return '';
    if (tgt.kind === 'flow') return `flow:${tgt.flowId || ''}:${tgt.stepId || ''}`;
    if (tgt.kind === 'backend') return `be:${tgt.modId || ''}:${tgt.itemId || ''}`;
    return '';
  }
  function syncDocSelectionClass() {
    const key = docSelKey(state.pickedTarget);
    document.querySelectorAll('.doc-view [data-sk]').forEach((n) => n.classList.toggle('sel', !!key && n.dataset.sk === key));
  }
  function selectDocTarget(target) {
    openTargetDrawer(target, { skipDocRebuild: true });
    syncDocSelectionClass();
  }
  function ensureMutableFlows() {
    if (!state.planEdits) state.planEdits = {};
    if (!Array.isArray(state.planEdits.flows)) state.planEdits.flows = deepClone(PLAN.flows || []);
    return state.planEdits.flows;
  }
  function ensureMutableBackend() {
    if (!state.planEdits) state.planEdits = {};
    if (!Array.isArray(state.planEdits.backend)) state.planEdits.backend = deepClone(PLAN.backend || []);
    return state.planEdits.backend;
  }

  function activeEditOpsForPage(pageId) {
    return state.editOps.filter((o) => (!o.page || o.page === pageId) && !state.inflightEditIds.has(String(o.id)));
  }

  function effectivePanels(page) {
    const base = Array.isArray(page.panels)
      ? page.panels.map((pn) => Object.assign({}, pn, {
          _orig: {
            parent: pn.parent || '',
            fromSelector: pn.fromSelector || '',
            from: pn.from || '',
            afterAction: pn.afterAction || ''
          }
        }))
      : [];
    for (const op of state.editOps) {
      if (state.inflightEditIds.has(String(op.id))) continue;
      if (op.op === 'convert' && (!op.page || op.page === page.id)) {
        const parentPn = op.panel ? base.find((p) => p.id === op.panel) : null;
        const openStep = `open:#smyw-user-ov-${op.id}`;
        const afterAction = parentPn && parentPn.afterAction ? `${parentPn.afterAction};${openStep}` : openStep;
        base.push({
          id: 'user-panel-' + op.id,
          name: (op.label || '转换弹层'),
          kind: op.kind || 'modal',
          change: 'added',
          parent: parentPn ? parentPn.id : undefined,
          fromSelector: `[data-smyw-eid="${op.id}-btn"]`,
          triggerLabel: op.trigger || '点击打开',
          width: op.kind === 'drawer' ? 480 : 520,
          afterAction,
          extract: `#smyw-user-ov-${op.id} .smyw-user-ov-box`,
          _userConverted: true,
          _orig: {
            parent: parentPn ? parentPn.id : '',
            fromSelector: `[data-smyw-eid="${op.id}-btn"]`,
            from: '',
            afterAction
          }
        });
      }
    }
    for (const op of state.editOps) {
      if (state.inflightEditIds.has(String(op.id))) continue;
      if (op.op === 'relink' && (!op.page || op.page === page.id) && op.panel) {
        const hit = base.find((p) => p.id === op.panel);
        if (hit) {
          hit.fromSelector = op.fromSelector || hit.fromSelector;
          hit.triggerLabel = op.triggerLabel || hit.triggerLabel;
          hit.from = '';
          hit.parent = op.parent ? op.parent : undefined;
        }
      }
    }
    return base;
  }

  function parseActionChain(str) {
    if (!str) return [];
    return String(str).split(';').map((s) => s.trim()).filter(Boolean).map((step) => {
      if (step.startsWith('click:')) return { kind: 'click', sel: step.slice(6).trim() };
      if (step.startsWith('open:')) return { kind: 'open', sel: step.slice(5).trim() };
      return { kind: 'click', sel: step };
    }).filter((s) => s.sel);
  }

  function buildPanelMeta(page) {
    const meta = {};
    if (!page) return meta;
    effectivePanels(page).forEach((pn) => {
      meta[pn.id] = { extract: pn.extract || '' };
    });
    return meta;
  }

  function buildTriggerRoutes(page) {
    if (!page) return [];
    const panels = effectivePanels(page);
    const byId = new Map(panels.map((pn) => [pn.id, pn]));
    const activeRelinks = activeEditOpsForPage(page.id).filter((op) => op.op === 'relink');
    if (!activeRelinks.length) return [];

    // Track claimed selectors so we never mute a button now owned by another panel
    const claimedSelectors = new Map();
    panels.forEach((pn) => {
      const sel = String(pn.fromSelector || '').trim();
      if (!sel) return;
      if (!claimedSelectors.has(sel)) claimedSelectors.set(sel, new Set());
      claimedSelectors.get(sel).add(pn.id);
    });

    const routes = [];
    for (const op of activeRelinks) {
      const panelId = op.panel || '';
      const pn = byId.get(panelId);
      const triggerSel = String(op.fromSelector || (op.target && op.target.sel) || '').trim();
      if (!pn || !triggerSel) continue;

      const orig = pn._orig || { parent: '', fromSelector: '', afterAction: pn.afterAction || '' };
      let plan = parseActionChain(orig.afterAction || pn.afterAction || '');
      if (orig.parent && byId.has(orig.parent)) {
        const origParent = byId.get(orig.parent);
        const parentAction = (origParent._orig && origParent._orig.afterAction) || origParent.afterAction || '';
        const parentChain = parseActionChain(parentAction);
        if (parentChain.length && parentChain.length < plan.length) {
          const matchesPrefix = parentChain.every((st, i) => plan[i].kind === st.kind && plan[i].sel === st.sel);
          if (matchesPrefix) plan = plan.slice(parentChain.length);
        }
      }
      if (!plan.length && orig.fromSelector) {
        plan = [{ kind: 'click', sel: orig.fromSelector }];
      }
      if (plan.length === 1 && plan[0].kind === 'click' && plan[0].sel === triggerSel) continue;

      const origFromSel = String(orig.fromSelector || '').trim();
      const otherOwners = origFromSel && claimedSelectors.has(origFromSel)
        ? [...claimedSelectors.get(origFromSel)].filter((id) => id !== panelId)
        : [];
      const shouldMute = !!(origFromSel && origFromSel !== triggerSel && otherOwners.length === 0);

      routes.push({
        id: op.id,
        panelId,
        panelName: pn.name || panelId,
        kind: pn.kind || 'modal',
        trigger: Object.assign({ sel: triggerSel }, op.target || {}, { sel: triggerSel }),
        mute: shouldMute ? { sel: origFromSel } : null,
        plan,
        extract: pn.extract || '',
        conflict: op.conflict || 'replace'
      });
    }
    return routes;
  }

  function curPage() {
    return (PLAN.pages || []).find((p) => p.id === state.pageId) || (PLAN.pages || [])[0] || null;
  }

  function allChangeEntries() {
    const out = [];
    (PLAN.pages || []).forEach((p) => {
      (p.changes || []).forEach((c, idx) => out.push({ page: p, change: c, num: idx + 1 }));
    });
    return out;
  }

  function appendChildren(parent, children) {
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else if (c instanceof Node) parent.appendChild(c);
      else parent.appendChild(document.createTextNode(String(c)));
    };
    children.forEach(add);
  }
  function mount(parent, ...children) {
    parent.innerHTML = '';
    appendChildren(parent, children);
  }
  function h(tag, attrs, ...children) {
    const elNode = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') elNode.className = v;
        else if (k === 'style' && typeof v === 'string') elNode.style.cssText = v;
        else if (k.startsWith('on') && typeof v === 'function') elNode.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') elNode[k] = v;
        else elNode.setAttribute(k, String(v));
      }
    }
    appendChildren(elNode, children);
    return elNode;
  }

  let toastTimer = null;
  function showToast(msg, undoable = false) {
    state.toast = { msg, undoable };
    renderToast();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { state.toast = null; renderToast(); }, undoable ? 3600 : 2600);
  }

  function frameUrl(page, side, panel) {
    if (!page) return 'about:blank';
    const q = new URLSearchParams();
    q.set('__smyw_side', side);
    q.set('__smyw_page', page.id);
    q.set('__smyw_diff', state.diffOn ? '1' : '0');
    q.set('__smyw_v', String(REV));
    if (panel && panel.id) q.set('__smyw_panel', panel.id);
    if (panel && side === 'before' && panel.beforePath) return `${panel.beforePath}${panel.beforePath.includes('?') ? '&' : '?'}${q.toString()}`;
    if (panel && panel.path) return `${panel.path}${panel.path.includes('?') ? '&' : '?'}${q.toString()}`;
    if (page.html) {
      const qs = page.path && page.path.includes('?') ? page.path.slice(page.path.indexOf('?') + 1) : '';
      const merged = new URLSearchParams(qs);
      if (page.variant && !merged.has('variant')) merged.set('variant', page.variant);
      for (const [k, v] of Object.entries(protoControlsState)) {
        if (v !== undefined && v !== null && String(v) !== '') merged.set(k, String(v));
      }
      if (panel && panel.query) {
        const pqs = new URLSearchParams(String(panel.query).replace(/^\?/, ''));
        for (const [k, v] of pqs.entries()) merged.set(k, v);
      }
      for (const [k, v] of q.entries()) merged.set(k, v);
      const file = page.html.split('/').pop();
      return `/__smyw/local/${encodeURIComponent(page.id)}/${encodeURIComponent(file)}?${merged.toString()}`;
    }
    const rawPath = page.path || '/';
    return `${rawPath}${rawPath.includes('?') ? '&' : '?'}${q.toString()}`;
  }

  function allFrames(sideFilter, pageFilter, panelFilter) {
    const scope = (state.tab === 'canvas' && state.mode === 'interact')
      ? (document.getElementById('smyw-doc-layer') || document)
      : (document.getElementById('smyw-canvas-layer') || document);
    return [...scope.querySelectorAll('iframe[data-smyw-frame]')].filter((f) => {
      if (sideFilter && f.dataset.smywFrame !== sideFilter) return false;
      if (pageFilter && f.dataset.smywPage !== pageFilter) return false;
      if (panelFilter !== undefined && (f.dataset.smywPanel || '') !== panelFilter) return false;
      return true;
    });
  }
  function findFrameByWindow(win) {
    if (!win) return null;
    return [...document.querySelectorAll('iframe[data-smyw-frame]')].find((f) => f.contentWindow === win) || null;
  }
  function postToFrame(frame, msg) {
    if (!frame || !frame.contentWindow) return;
    try { frame.contentWindow.postMessage(msg, '*'); } catch {}
  }
  function postToFrames(msg, sideFilter, pageFilter, panelFilter) {
    allFrames(sideFilter, pageFilter, panelFilter).forEach((f) => postToFrame(f, msg));
  }

  function closeInteractPortal() {
    const old = document.getElementById('smyw-ia-portal');
    if (old) old.remove();
  }

  function openInteractPortal(pageId, panelId) {
    const stage = document.querySelector('#smyw-doc-layer .ia-stage');
    if (!stage) return;
    const pg = (PLAN.pages || []).find((x) => x.id === pageId) || curPage();
    if (!pg) return;
    const pn = effectivePanels(pg).find((x) => x.id === panelId);
    if (!pn) { showToast('未找到目标弹层配置'); return; }
    closeInteractPortal();

    const isDrawer = pn.kind === 'drawer';
    const boxW = Math.min(Math.max(360, Number(pn.width) || (isDrawer ? 480 : 520)), Math.max(320, window.innerWidth - 48));
    const boxH = isDrawer ? '100%' : `${Math.min(Math.max(320, state.panelHeights[`${pg.id}:${pn.id}`] || Number(pn.height) || 440) + 44, Math.max(320, window.innerHeight - 104))}px`;
    const baseUrl = frameUrl(pg, 'after', pn);
    const portalUrl = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}__smyw_present=1`;

    const mask = h('div', {
      id: 'smyw-ia-portal',
      class: 'ia-portal-mask' + (isDrawer ? ' is-drawer' : ''),
      onclick: (e) => { if (e.target === mask) closeInteractPortal(); }
    },
      h('div', {
        class: 'ia-portal-box',
        style: `width:${boxW}px;${isDrawer ? '' : `height:${boxH}`}`,
        onclick: (e) => e.stopPropagation()
      },
        h('div', { class: 'ia-portal-head' },
          ic(isDrawer ? 'drawer' : 'modal', 14),
          h('span', { class: 'ia-portal-title', title: pn.name || pn.id }, pn.name || pn.id),
          h('span', { class: 'ia-portal-badge' }, '隔离预览'),
          h('button', { class: 'ic-btn', title: '关闭 (Esc)', onclick: closeInteractPortal }, ic('x', 14))
        ),
        h('div', { class: 'ia-portal-body' },
          h('iframe', {
            class: 'ia-portal-frame',
            name: `smyw:after:${pg.id}:${pn.id}`,
            'data-smyw-frame': 'after',
            'data-smyw-page': pg.id,
            'data-smyw-panel': pn.id,
            'data-smyw-portal': '1',
            src: portalUrl
          })
        )
      )
    );
    stage.appendChild(mask);
  }

  function softReloadInteractFrame() {
    const docLayer = document.getElementById('smyw-doc-layer');
    const iaFrame = docLayer && docLayer.querySelector('iframe[data-smyw-interact="1"]:not([data-smyw-buf="1"])');
    const p = curPage();
    if (!iaFrame || !p) { lastDocKey = null; updateStageSlot(true); return; }
    const side = p.html ? 'after' : state.interactSide;
    closeInteractPortal();
    softReloadIframe(iaFrame, frameUrl(p, side) + (isPrototypeMode() ? '&__smyw_interact=1' : ''));
  }

  function syncInteractRuntime(pageFilter, onlyFrame) {
    const docLayer = document.getElementById('smyw-doc-layer');
    if (!docLayer) return;
    const frames = onlyFrame
      ? [onlyFrame]
      : [...docLayer.querySelectorAll('iframe[data-smyw-interact="1"]')].filter((f) => !pageFilter || f.dataset.smywPage === pageFilter);
    if (!frames.length) return;
    frames.forEach((f) => {
      const pid = f.dataset.smywPage || state.pageId;
      const side = f.dataset.smywFrame || 'after';
      postToFrame(f, { type: 'smyw:canvas-mode', on: false });
      postToFrame(f, { type: 'smyw:zoom', k: 1 });
      postToFrame(f, { type: 'smyw:set-picking', on: false });
      postToFrame(f, { type: 'smyw:set-editing', on: false });
      if (side === 'after') {
        const pg = (PLAN.pages || []).find((p) => p.id === pid);
        const ops = activeEditOpsForPage(pid);
        const panelMeta = buildPanelMeta(pg);
        const routes = buildTriggerRoutes(pg);
        postToFrame(f, { type: 'smyw:set-diff', on: false });
        postToFrame(f, { type: 'smyw:set-dim', on: false });
        postToFrame(f, { type: 'smyw:edits-replay', ops, interactMode: true, panelMeta });
        postToFrame(f, { type: 'smyw:trigger-routes', rev: ++routeRev, routes });
      } else {
        postToFrame(f, { type: 'smyw:trigger-routes', rev: ++routeRev, routes: [] });
      }
    });
  }

  function broadcastZoom() {
    if (zoomBroadcastRaf) return;
    zoomBroadcastRaf = true;
    requestAnimationFrame(() => {
      zoomBroadcastRaf = false;
      const k = (state.tab === 'canvas' && state.mode === 'canvas' && state.cam) ? state.cam.k : 1;
      postToFrames({ type: 'smyw:zoom', k });
    });
  }

  function replayAllEdits(pageFilter) {
    if (state.tab === 'canvas' && state.mode === 'interact') {
      syncInteractRuntime(pageFilter);
      return;
    }
    const pages = pageFilter ? (PLAN.pages || []).filter((p) => p.id === pageFilter) : (PLAN.pages || []);
    pages.forEach((p) => {
      const ops = activeEditOpsForPage(p.id);
      postToFrames({ type: 'smyw:edits-replay', ops }, 'after', p.id);
    });
  }

  function buildPageMaps(p) {
    const map = {};
    const metaMap = {};
    if (Array.isArray(p.changes)) {
      p.changes.forEach((c, i) => {
        map[c.id] = { num: i + 1, title: c.title || c.id, fn: c.fn, component: c.component, note: c.note };
        metaMap[c.id] = { fn: c.fn, component: c.component, note: c.note };
      });
    }
    effectiveFlows().forEach((fl) => {
      (fl.steps || []).forEach((st) => {
        if (st.target && st.fn) {
          if (!metaMap[st.target]) metaMap[st.target] = {};
          if (!metaMap[st.target].fn) metaMap[st.target].fn = st.fn;
        }
      });
    });
    return { map, metaMap };
  }

  function pickedTargetKey(t) {
    if (!t) return '';
    return `${t.kind || 'node'}|${t.side || 'after'}|${t.page || ''}|${t.panel || ''}|${t.selector || ''}|${t.flowId || ''}|${t.stepId || ''}|${t.modId || ''}|${t.itemId || ''}`;
  }
  function syncMultiSelectOverlays() {
    const active = state.pickedTargets.filter((t) => (t.kind || 'node') === 'node' && t.selector);
    const show = active.length > 1 || (state.picking && active.length === 1);
    allFrames(null, null).forEach((f) => {
      const fPage = f.dataset.smywPage || '';
      const fSide = f.dataset.smywFrame || 'after';
      const fPanel = f.dataset.smywPanel || '';
      if (!show) {
        postToFrame(f, { type: 'smyw:set-multi-select', items: [] });
        return;
      }
      const items = [];
      active.forEach((t, idx) => {
        if ((t.page || '') === fPage && (t.side || 'after') === fSide && (t.panel || '') === fPanel) {
          items.push({ selector: t.selector, index: idx + 1 });
        }
      });
      postToFrame(f, { type: 'smyw:set-multi-select', items });
    });
  }
  function setPickedTargets(list) {
    const seen = new Set();
    const next = [];
    for (const item of (list || [])) {
      if (!item) continue;
      const k = pickedTargetKey(item);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      next.push(item);
    }
    state.pickedTargets = next;
    state.pickedTarget = next.length ? next[next.length - 1] : null;
    syncMultiSelectOverlays();
  }
  function togglePickedTarget(target) {
    if (!target) return;
    const base = state.pickedTargets.length
      ? state.pickedTargets.filter((t) => (t.kind || 'node') === 'node')
      : (state.pickedTarget && (state.pickedTarget.kind || 'node') === 'node' ? [state.pickedTarget] : []);
    const key = pickedTargetKey(target);
    const exists = base.some((t) => pickedTargetKey(t) === key);
    const next = exists ? base.filter((t) => pickedTargetKey(t) !== key) : [...base, target];
    setPickedTargets(next);
  }
  function expandNodeComments(comments) {
    const out = [];
    for (const c of (comments || [])) {
      if (c.kind && c.kind !== 'node') continue;
      if (Array.isArray(c.targets) && c.targets.length) {
        for (const t of c.targets) {
          out.push(Object.assign({}, c, {
            side: t.side || c.side || 'after',
            page: t.page || c.page,
            panel: t.panel || '',
            changeId: t.changeId ?? c.changeId,
            selector: t.selector || c.selector,
            label: t.label || c.label
          }));
        }
      } else {
        out.push(c);
      }
    }
    return out;
  }
  function commentTouchesPage(c, pageId) {
    if (c.page === pageId) return true;
    return Array.isArray(c.targets) && c.targets.some((t) => t.page === pageId);
  }

  function syncSingleCanvasFrame(f, p, maps, panels, isCanvas, k, nodeCmts) {
    const side = f.dataset.smywFrame || 'after';
    const panelId = f.dataset.smywPanel || '';
    postToFrame(f, { type: 'smyw:zoom', k });
    postToFrame(f, { type: 'smyw:set-picking', on: state.picking });
    if (panelId) {
      const pn = panels.find((x) => x.id === panelId);
      postToFrame(f, { type: 'smyw:canvas-mode', on: true });
      if (side === 'after') {
        postToFrame(f, { type: 'smyw:set-editing', on: state.editing });
        postToFrame(f, { type: 'smyw:edits-replay', ops: activeEditOpsForPage(p.id) });
        if (pn) {
          postToFrame(f, { type: 'smyw:panel-config', action: pn.afterAction || '', extract: pn.extract || '' });
          const kids = panels.filter((c) => c.parent === pn.id).map((c) => ({ key: c.id, selector: c.fromSelector || '', changeId: c.from || '' }));
          postToFrame(f, { type: 'smyw:watch-anchors', anchors: kids });
        }
      } else if (pn) {
        postToFrame(f, { type: 'smyw:panel-config', action: pn.beforeAction || '', extract: pn.beforeExtract || pn.extract || '' });
      }
      return;
    }
    postToFrame(f, { type: 'smyw:canvas-mode', on: isCanvas });
    postToFrame(f, { type: 'smyw:comments', comments: nodeCmts });
    if (side === 'after') {
      postToFrame(f, { type: 'smyw:set-diff', on: state.diffOn });
      postToFrame(f, { type: 'smyw:set-dim', on: state.dimOn });
      postToFrame(f, { type: 'smyw:set-meta-badges', showFn: state.showFn, metaMap: maps.metaMap });
      postToFrame(f, { type: 'smyw:set-editing', on: state.editing });
      postToFrame(f, { type: 'smyw:set-pin-map', map: maps.map });
      postToFrame(f, { type: 'smyw:edits-replay', ops: activeEditOpsForPage(p.id) });
      if (panels.length) {
        const lvl1 = panels.filter((pn) => !pn.parent).map((pn) => ({ key: pn.id, selector: pn.fromSelector || '', changeId: pn.from || '' }));
        postToFrame(f, { type: 'smyw:watch-anchors', anchors: lvl1 });
      }
    }
  }

  function syncFramesState(pageFilter, onlyFrame) {
    if (onlyFrame) {
      if (onlyFrame.dataset.smywInteract === '1') {
        syncInteractRuntime(pageFilter, onlyFrame);
        return;
      }
      if (onlyFrame.dataset.smywPortal === '1') {
        const pid = onlyFrame.dataset.smywPage || pageFilter || state.pageId;
        const panelId = onlyFrame.dataset.smywPanel || '';
        const pg = (PLAN.pages || []).find((x) => x.id === pid);
        const pn = pg ? effectivePanels(pg).find((x) => x.id === panelId) : null;
        postToFrame(onlyFrame, { type: 'smyw:canvas-mode', on: false });
        postToFrame(onlyFrame, { type: 'smyw:zoom', k: 1 });
        postToFrame(onlyFrame, { type: 'smyw:set-picking', on: false });
        postToFrame(onlyFrame, { type: 'smyw:set-editing', on: false });
        if (pn) postToFrame(onlyFrame, { type: 'smyw:panel-config', action: pn.afterAction || '', extract: pn.extract || '' });
        if (pg) postToFrame(onlyFrame, { type: 'smyw:edits-replay', ops: activeEditOpsForPage(pg.id), interactMode: false, panelMeta: buildPanelMeta(pg) });
        return;
      }
      const pid = onlyFrame.dataset.smywPage || pageFilter || state.pageId;
      const p = (PLAN.pages || []).find((x) => x.id === pid);
      if (!p) return;
      const isCanvas = state.tab === 'canvas' && state.mode === 'canvas';
      const k = (isCanvas && state.cam) ? state.cam.k : 1;
      const nodeCmts = expandNodeComments(state.comments);
      syncSingleCanvasFrame(onlyFrame, p, buildPageMaps(p), effectivePanels(p), isCanvas, k, nodeCmts);
      syncMultiSelectOverlays();
      return;
    }

    if (state.tab === 'canvas' && state.mode === 'interact') {
      syncInteractRuntime(pageFilter);
      return;
    }

    const isCanvas = state.tab === 'canvas' && state.mode === 'canvas';
    const k = (isCanvas && state.cam) ? state.cam.k : 1;
    const nodeCmts = expandNodeComments(state.comments);
    const pages = pageFilter ? (PLAN.pages || []).filter((p) => p.id === pageFilter) : (PLAN.pages || []);
    pages.forEach((p) => {
      const maps = buildPageMaps(p);
      const panels = effectivePanels(p);
      allFrames(null, p.id).forEach((f) => syncSingleCanvasFrame(f, p, maps, panels, isCanvas, k, nodeCmts));
    });
    syncMultiSelectOverlays();
  }

  function triggerPinSpotlight(pageId, changeId, dur = 3000) {
    clearTimeout(spotlightTimer);
    state.spotlightChangeId = changeId || null;
    renderArtboardPins(pageId);
    if (changeId) {
      spotlightTimer = setTimeout(() => {
        if (state.spotlightChangeId === changeId) {
          state.spotlightChangeId = null;
          renderArtboardPins(pageId);
        }
      }, dur);
    }
  }

  function flushPendingFocus(pageId) {
    if (!state.pendingFocus) return;
    if (pageId && state.pendingFocus.pageId && state.pendingFocus.pageId !== pageId) return;
    const req = state.pendingFocus;
    if (!allFrames('after', req.pageId, '').length) return;
    if (!readyAfterFrames.has(req.pageId)) return;
    state.pendingFocus = null;
    const dur = req.duration || 3000;
    postToFrames({ type: 'smyw:focus', id: req.id, selector: req.selector, pan: !!req.pan, duration: dur, label: req.label || '' }, 'after', req.pageId, '');
    if (req.id) triggerPinSpotlight(req.pageId, req.id, dur);
  }

  // ---- Commit User DOM Edit Operation ----
  function commitEditOp(opData) {
    pushUndo();
    const id = 'u' + (state.editOps.length + 1) + '-' + Date.now().toString(36).slice(-4);
    const op = Object.assign({ id, page: state.pageId || (curPage() && curPage().id) || '', panel: '' }, opData);

    const last = state.editOps[state.editOps.length - 1];
    let restoredOrigRelink = false;
    if (op.op === 'text' && last && last.op === 'text' && last.page === op.page && (last.panel || '') === (op.panel || '') &&
        last.target && op.target && last.target.sel === op.target.sel) {
      last.to = op.to;
      last.desc = `改字「${String(last.from || '').slice(0, 14)}」→「${String(op.to || '').slice(0, 14)}」`;
    } else if (op.op === 'relink') {
      op.parent = op.parent || '';
      if (!op.conflict) op.conflict = 'replace';
      const pg = (PLAN.pages || []).find((x) => x.id === op.page);
      const curPn = pg ? effectivePanels(pg).find((x) => x.id === op.panel) : null;
      const origSel = (curPn && curPn._orig && curPn._orig.fromSelector) ? String(curPn._orig.fromSelector).trim() : '';
      const origParent = (curPn && curPn._orig && curPn._orig.parent) ? String(curPn._orig.parent) : '';
      const prevIdx = state.editOps.findIndex((x) => x.op === 'relink' && x.page === op.page && x.panel === op.panel);
      if (origSel && origSel === String(op.fromSelector || '').trim() && origParent === op.parent) {
        if (prevIdx >= 0) state.editOps.splice(prevIdx, 1);
        restoredOrigRelink = true;
      } else if (prevIdx >= 0) {
        state.editOps[prevIdx] = op;
      } else {
        state.editOps.push(op);
      }
    } else {
      state.editOps.push(op);
    }

    persist();
    syncDiskEdits();
    if (op.op !== 'relink') replayAllEdits(op.page);
    // Select the newly placed/cloned/inserted node so consecutive moves never duplicate
    if (op.op === 'move' || op.op === 'dup' || op.op === 'insert') {
      postToFrames({ type: 'smyw:edit-select', locator: { eid: op.id } }, 'after', op.page, op.panel || '');
    } else if (op.op === 'convert') {
      state.showPanels = true;
      syncPanelsVisibility();
      syncPanelsDomInPlace({ frameAdded: true });
      syncFramesState(op.page);
      postToFrames({ type: 'smyw:edit-select', locator: { eid: op.id + '-btn' } }, 'after', op.page, op.panel || '');
    } else if (op.op === 'relink') {
      Object.keys(state.anchors).forEach((k) => {
        if (k.startsWith(op.page + ':') && state.anchors[k]) delete state.anchors[k][op.panel];
      });
      if (op._anchor) {
        const ak = `${op.page}:${op.parent || ''}`;
        if (!state.anchors[ak]) state.anchors[ak] = {};
        state.anchors[ak][op.panel] = op._anchor;
      }
      syncPanelsDomInPlace({ frameAdded: false });
      const pg = (PLAN.pages || []).find((x) => x.id === op.page);
      if (pg) {
        const panels = effectivePanels(pg);
        const lvl1 = panels.filter((pn) => !pn.parent).map((pn) => ({ key: pn.id, selector: pn.fromSelector || '', changeId: pn.from || '' }));
        postToFrames({ type: 'smyw:watch-anchors', anchors: lvl1 }, 'after', pg.id, '');
        panels.forEach((pn) => {
          const kids = panels.filter((c) => c.parent === pn.id).map((c) => ({ key: c.id, selector: c.fromSelector || '', changeId: c.from || '' }));
          postToFrames({ type: 'smyw:watch-anchors', anchors: kids }, 'after', pg.id, pn.id);
        });
      }
      if (state.tab === 'canvas' && state.mode === 'interact') syncInteractRuntime(op.page);
      drawCanvasWires();
    }
    renderLeftPanel();
    renderRightPanel();
    renderProtoControlsBar();
    renderToolbar();
    showToast(restoredOrigRelink ? '已恢复为原触发按钮' : (op.desc || '已应用修改'), true);
  }

  // ---- Parent-drawn Figma Comment-Bubble Pins ----
  function renderArtboardPins(pageId) {
    const layers = document.querySelectorAll(`[data-ab-pins="${CSS.escape(pageId)}"]`);
    if (!layers.length) return;
    const items = state.hotspots[pageId] || [];
    const showPins = state.mode === 'canvas' && !state.picking && !state.editing;
    layers.forEach((layer) => {
      layer.innerHTML = '';
      if (!showPins) return;
      items.forEach((it) => {
        const isCmt = it.kind === 'comment';
        const isActive = !isCmt && state.selectedChangeId && state.selectedChangeId === it.id;
        const isSpot = !isCmt && state.spotlightChangeId && state.spotlightChangeId === it.id;
        const btn = h('button', {
          type: 'button',
          class: 'ab-pin-btn ' + (isCmt ? 'cmt' : (it.type || 'modified')) + (isActive ? ' active' : '') + (isSpot ? ' spotlight' : ''),
          style: `left:${it.x}px;top:${it.y}px`,
          title: it.title || (isCmt ? `${it.count} 条批注` : `#${it.num}`),
          onpointerdown: (e) => { e.stopPropagation(); },
          onclick: (e) => {
            e.preventDefault(); e.stopPropagation();
            if (isCmt) {
              const hit = state.comments.find((c) => c.id === it.id || (c.selector === it.selector && c.page === pageId));
              if (hit) { state.rightTab = 'comment'; openTargetDrawer({ kind: 'node', side: hit.side || 'after', page: hit.page, changeId: hit.changeId, selector: hit.selector, label: hit.label }); }
            } else {
              selectChangeFromPin(pageId, it.id);
            }
          }
        }, isCmt ? [ic('comment', 10), String(it.count)] : String(it.num));
        layer.appendChild(btn);
      });
    });
  }

  function renderAllArtboardPins() {
    (PLAN.pages || []).forEach((p) => renderArtboardPins(p.id));
  }

  function selectChangeFromPin(pageId, changeId) {
    state.pageId = pageId || state.pageId;
    state.selectedChangeId = changeId;
    setRightCollapsed(false);
    const p = (PLAN.pages || []).find((x) => x.id === state.pageId) || curPage();
    const chg = p && (p.changes || []).find((c) => c.id === changeId);
    openTargetDrawer({
      kind: 'node', side: 'after', page: p ? p.id : state.pageId, changeId,
      selector: `[data-smyw-id="${changeId}"]`,
      label: chg ? chg.title : `#${changeId}`,
      sublabel: chg && chg.note ? chg.note : undefined
    });
    postToFrames({ type: 'smyw:focus', id: changeId, pan: false }, 'after', state.pageId, '');
    renderAllArtboardPins();
  }

  function stepChange(delta) {
    const all = allChangeEntries();
    if (!all.length) return;
    let idx = all.findIndex((x) => x.change.id === state.selectedChangeId);
    idx = idx < 0 ? (delta > 0 ? 0 : all.length - 1) : (idx + delta + all.length) % all.length;
    const hit = all[idx];
    openTargetDrawer({
      kind: 'node', side: 'after', page: hit.page.id, changeId: hit.change.id,
      selector: `[data-smyw-id="${hit.change.id}"]`,
      label: hit.change.title || hit.change.id, sublabel: hit.change.note
    });
    focusChange(hit.change.id, hit.page.id);
  }

  // ---- Figma Canvas Camera (Smooth Ease-Out Transitions + Dynamic will-change + Zoom Broadcast) ----
  let camAnimRaf = null;
  let wireSyncRaf = null;
  function cancelCamAnim() {
    if (camAnimRaf) { cancelAnimationFrame(camAnimRaf); camAnimRaf = null; }
  }
  function animateWireSync(ms = 380, useLive = false) {
    if (wireSyncRaf) cancelAnimationFrame(wireSyncRaf);
    if (prefersReducedMotion() || ms <= 0) {
      drawCanvasWires(false);
      return;
    }
    const endAt = performance.now() + ms;
    const tick = (now) => {
      const running = now < endAt;
      drawCanvasWires(useLive && running);
      if (running) wireSyncRaf = requestAnimationFrame(tick);
      else wireSyncRaf = null;
    };
    wireSyncRaf = requestAnimationFrame(tick);
  }
  function animateCameraTo(target, dur = 380) {
    cancelCamAnim();
    if (!state.cam || dur <= 0 || prefersReducedMotion()) {
      state.cam = target;
      applyCamera();
      return;
    }
    const s = { x: state.cam.x, y: state.cam.y, k: state.cam.k };
    const dx = target.x - s.x, dy = target.y - s.y, dk = target.k - s.k;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(dk) < 0.002) {
      state.cam = target;
      applyCamera();
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      state.cam = { x: s.x + dx * e, y: s.y + dy * e, k: s.k + dk * e };
      applyCamera();
      if (p < 1) camAnimRaf = requestAnimationFrame(step);
      else camAnimRaf = null;
    };
    camAnimRaf = requestAnimationFrame(step);
  }
  function fitWorldBox(minX, minY, maxX, maxY, opts = {}) {
    const vp = document.getElementById('cv-vp');
    if (!vp) return;
    const vr = vp.getBoundingClientRect();
    const pad = canvasPadding();
    const margin = Number(opts.margin ?? 34);
    const availW = Math.max(200, vr.width - pad.left - pad.right - margin * 2);
    const availH = Math.max(200, vr.height - pad.top - pad.bottom - margin * 2);
    const bw = Math.max(120, maxX - minX);
    const bh = Math.max(120, maxY - minY);
    let k = Math.max(0.14, Math.min(opts.maxK || 1.0, availW / bw, availH / bh));
    if (opts.onlyZoomOut && state.cam) k = Math.min(state.cam.k, k);
    if (opts.minK) k = Math.max(k, opts.minK);
    const target = {
      k,
      x: Math.round(pad.left + margin + (availW - bw * k) / 2 - minX * k),
      y: Math.round(pad.top + margin + Math.max(0, (availH - bh * k) / 2) - minY * k)
    };
    state.userMovedCam = true;
    if (opts.animate === false) { cancelCamAnim(); state.cam = target; applyCamera(); }
    else animateCameraTo(target, opts.duration || 420);
  }
  function framePageAndPanel(pageId, panelId, opts = {}) {
    const world = document.getElementById('cv-world');
    if (!world) return;
    const pageEl = world.querySelector(`[data-ab-page="${CSS.escape(pageId)}"][data-ab-side="after"]`);
    const pnEl = world.querySelector(`[data-panel-id="${CSS.escape(panelId)}"]`);
    if (!pageEl || !pnEl) return;
    const po = worldOffsetOf(pageEl, world);
    const no = worldOffsetOf(pnEl, world);
    const minX = Math.min(po.x, no.x);
    const minY = Math.min(po.y, no.y) - 32;
    const maxX = Math.max(po.x + (pageEl.offsetWidth || 1400), no.x + (pnEl.offsetWidth || 520));
    const maxY = Math.max(po.y + (pageEl.offsetHeight || 960), no.y + (pnEl.offsetHeight || 320));
    fitWorldBox(minX, minY, maxX, maxY, Object.assign({ animate: true, onlyZoomOut: true, duration: 420 }, opts));
  }

  function applyCamera() {
    const world = document.getElementById('cv-world');
    const stage = document.getElementById('cv-vp');
    if (!world || !state.cam) return;
    const { x, y, k } = state.cam;
    world.classList.add('moving');
    clearTimeout(moveIdleTimer);
    moveIdleTimer = setTimeout(() => { world.classList.remove('moving'); }, 150);

    world.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${k})`;
    if (stage) {
      // Adaptive world-aligned Figma dot grid: always 18px–44px on screen, crisp 1px micro-dots
      let baseStep = 24;
      while (baseStep * k < 18) baseStep *= 2;
      while (baseStep * k > 44 && baseStep > 8) baseStep /= 2;
      const step = baseStep * k;
      stage.style.backgroundImage = 'radial-gradient(rgba(0, 0, 0, .14) 1px, transparent 1px)';
      stage.style.backgroundSize = `${step.toFixed(2)}px ${step.toFixed(2)}px`;
      stage.style.backgroundPosition = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
      stage.style.setProperty('--inv-k', (1 / Math.max(0.1, k)).toFixed(4));
      stage.classList.toggle('is-zoomed-out', k < 0.42);
    }
    const zl = document.getElementById('cv-zoom-val');
    if (zl) zl.textContent = Math.round(k * 100) + '%';
    broadcastZoom();
    requestAnimationFrame(drawCanvasWires);
  }

  function worldOffsetOf(elNode, world) {
    let ox = 0, oy = 0, cur = elNode;
    while (cur && cur !== world) { ox += cur.offsetLeft || 0; oy += cur.offsetTop || 0; cur = cur.offsetParent; }
    return { x: ox, y: oy };
  }
  function liveWorldRectOf(elNode, world) {
    const wr = world.getBoundingClientRect();
    const er = elNode.getBoundingClientRect();
    const k = state.cam ? Math.max(0.1, state.cam.k) : 1;
    return {
      x: (er.left - wr.left) / k,
      y: (er.top - wr.top) / k,
      w: er.width / k,
      h: er.height / k
    };
  }

  function canvasPadding() {
    const narrow = window.innerWidth <= 1020;
    return {
      left: (state.leftCollapsed || narrow) ? 28 : 272,
      right: (state.rightCollapsed || narrow) ? 28 : 292,
      top: 36,
      bottom: 76
    };
  }

  function fitCanvas(selector, minK, animate = false) {
    const vp = document.getElementById('cv-vp');
    const world = document.getElementById('cv-world');
    if (!vp || !world) return;
    const target = selector ? world.querySelector(selector) : world.querySelector('.cv-pages');
    if (!target) return;
    const vr = vp.getBoundingClientRect();
    const tw = target.offsetWidth || 1400;
    const th = target.offsetHeight || 900;
    const pad = canvasPadding();
    const availW = Math.max(200, vr.width - pad.left - pad.right);
    const availH = Math.max(200, vr.height - pad.top - pad.bottom);
    let k = Math.max(0.12, Math.min(1.0, availW / tw, availH / th));
    if (minK) k = Math.max(k, minK);
    const off = (selector && target !== world) ? worldOffsetOf(target, world) : { x: 0, y: 0 };
    const next = {
      k,
      x: Math.round(pad.left + (availW - tw * k) / 2 - off.x * k),
      y: Math.round(pad.top + Math.max(0, (availH - th * k) / 2) - off.y * k)
    };
    if (animate && state.cam) animateCameraTo(next, 360);
    else { cancelCamAnim(); state.cam = next; applyCamera(); }
  }

  function centerWorldPoint(wx, wy, minK, animate = true) {
    const vp = document.getElementById('cv-vp');
    if (!vp) return;
    const vr = vp.getBoundingClientRect();
    const pad = canvasPadding();
    const cx = pad.left + (vr.width - pad.left - pad.right) / 2;
    const cy = pad.top + (vr.height - pad.top - pad.bottom) / 2;
    const k = state.cam ? state.cam.k : (minK || 0.65);
    state.userMovedCam = true;
    const next = { k, x: Math.round(cx - wx * k), y: Math.round(cy - wy * k) };
    if (animate && state.cam) animateCameraTo(next, 340);
    else { cancelCamAnim(); state.cam = next; applyCamera(); }
  }

  function zoomAt(factor, clientX, clientY) {
    const vp = document.getElementById('cv-vp');
    if (!vp || !state.cam) return;
    cancelCamAnim();
    state.userMovedCam = true;
    const vr = vp.getBoundingClientRect();
    const pad = canvasPadding();
    const px = (clientX != null ? clientX : vr.left + pad.left + (vr.width - pad.left - pad.right) / 2) - vr.left;
    const py = (clientY != null ? clientY : vr.top + pad.top + (vr.height - pad.top - pad.bottom) / 2) - vr.top;
    const oldK = state.cam.k;
    const newK = Math.max(0.12, Math.min(2.4, oldK * factor));
    const ratio = newK / oldK;
    state.cam = { k: newK, x: px - (px - state.cam.x) * ratio, y: py - (py - state.cam.y) * ratio };
    applyCamera();
  }

  function setZoom(targetK) {
    if (!state.cam) return;
    zoomAt(targetK / state.cam.k);
  }

  function focusArtboard(pageId, side = 'after', minK) {
    fitCanvas(`[data-ab-page="${CSS.escape(pageId)}"][data-ab-side="${side}"]`, minK, true);
  }

  function setMode(nextMode) {
    const m = nextMode === 'interact' ? 'interact' : 'canvas';
    state.mode = m;
    state.tab = 'canvas';
    if (m === 'interact') { state.editing = false; state.picking = false; }
    else { state.picking = false; state.editing = true; }
    persist();
    render();
  }

  function setPicking(on) {
    state.picking = !!on;
    if (state.picking) {
      state.editing = false;
      state.tab = 'canvas';
      state.rightTab = 'comment';
    } else {
      state.editing = state.mode === 'canvas';
    }
    postToFrames({ type: 'smyw:set-editing', on: state.editing }, 'after');
    postToFrames({ type: 'smyw:set-picking', on: state.picking }, null);
    renderLeftPanel();
    renderRightPanel();
    renderProtoControlsBar();
    renderToolbar();
    if (state.tab === 'canvas') { updateStageSlot(false); syncCanvasUi(); }
  }

  function setEditing(on, opts = {}) {
    state.editing = on !== false;
    if (state.editing) {
      state.picking = false;
      state.tab = 'canvas';
      state.mode = 'canvas';
      if (opts.openAssets) state.leftTab = 'assets';
      state.userMovedCam = true; // never jump camera on height changes while editing
    } else {
      state.editSelected = null;
    }
    postToFrames({ type: 'smyw:set-picking', on: false }, null);
    postToFrames({ type: 'smyw:set-editing', on: state.editing }, 'after');
    renderLeftPanel();
    renderRightPanel();
    renderProtoControlsBar();
    renderToolbar();
    if (state.tab === 'canvas') {
      updateStageSlot(false);
      syncCanvasUi();
    }
  }

  function focusChange(id, pageId, selector, opts = {}) {
    const pid = pageId || state.pageId || (curPage() && curPage().id);
    const prevTab = state.tab;
    state.pageId = pid;
    state.tab = 'canvas';
    state.selectedChangeId = id || null;
    if (state.mode === 'interact') state.interactSide = 'after';
    const pg = (PLAN.pages || []).find((x) => x.id === pid) || curPage();
    const chg = id && pg && Array.isArray(pg.changes) ? pg.changes.find((c) => c.id === id) : null;
    if (prevTab !== 'canvas' && chg) {
      state.pickedTarget = {
        kind: 'node', side: 'after', page: pid, changeId: chg.id,
        selector: selector || `[data-smyw-id="${chg.id}"]`,
        label: chg.title || chg.id, sublabel: chg.note
      };
      state.rightTab = 'design';
      setRightCollapsed(false);
    }
    state.pendingFocus = {
      pageId: pid,
      id: id || null,
      selector: selector || null,
      pan: opts.pan !== false,
      duration: opts.duration || 3000,
      label: (chg && chg.title) || opts.label || ''
    };
    if (prevTab !== 'canvas' || state.mode === 'interact') render();
    else { renderLeftPanel(); renderAllArtboardPins(); }
    if (prevTab === 'canvas' && readyAfterFrames.has(pid) && allFrames('after', pid, '').length) {
      requestAnimationFrame(() => flushPendingFocus(pid));
    }
  }

  function openTargetDrawer(target, opts = {}) {
    const same = state.pickedTarget &&
      state.pickedTarget.kind === target.kind &&
      state.pickedTarget.selector === target.selector &&
      state.pickedTarget.flowId === target.flowId &&
      state.pickedTarget.stepId === target.stepId &&
      state.pickedTarget.modId === target.modId &&
      state.pickedTarget.itemId === target.itemId;
    if (opts.append) {
      togglePickedTarget(target);
    } else {
      setPickedTargets([target]);
    }
    setRightCollapsed(false);
    if (!same) {
      state.cmtDraft.category = target.kind === 'flow' ? '流程逻辑' : target.kind === 'backend' ? '数据/接口' : '位置/布局';
    }
    if (target.openComment) state.rightTab = 'comment';
    else if (target.kind !== 'node' && state.rightTab !== 'comment') state.rightTab = 'design';
    renderLeftPanel();
    renderRightPanel();
    if (!opts.skipDocRebuild && (state.tab === 'flows' || state.tab === 'backend')) syncDocSelectionClass();
  }

  // ---- Cross-iframe Drag from Left Assets List ----
  function startPaletteDrag(block, startEv) {
    if (state.tab !== 'canvas') return;
    startEv.preventDefault();
    const ghost = h('div', { class: 'pal-ghost', style: `left:${startEv.clientX}px;top:${startEv.clientY}px` }, ic(block.icon || 'placeholder', 14), block.label);
    document.body.appendChild(ghost);
    allFrames().forEach((f) => { f.style.pointerEvents = 'none'; });

    let hoveredFrame = null;
    const hitAfterFrame = (cx, cy) => {
      for (const f of allFrames('after')) {
        const r = f.getBoundingClientRect();
        if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          const k = (state.mode === 'canvas' && state.cam) ? state.cam.k : 1;
          return { frame: f, x: (cx - r.left) / k, y: (cy - r.top) / k };
        }
      }
      return null;
    };

    const onMove = (e) => {
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
      const hit = hitAfterFrame(e.clientX, e.clientY);
      if (hit) {
        hoveredFrame = hit.frame;
        try { hit.frame.contentWindow.postMessage({ type: 'smyw:palette-hover', x: hit.x, y: hit.y, block }, '*'); } catch {}
      } else if (hoveredFrame) {
        try { hoveredFrame.contentWindow.postMessage({ type: 'smyw:palette-cancel' }, '*'); } catch {}
        hoveredFrame = null;
      }
    };
    const onUp = (e) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      ghost.remove();
      allFrames().forEach((f) => { f.style.pointerEvents = ''; });
      const hit = hitAfterFrame(e.clientX, e.clientY);
      if (hit) {
        try { hit.frame.contentWindow.postMessage({ type: 'smyw:palette-drop', x: hit.x, y: hit.y, block }, '*'); } catch {}
      } else if (hoveredFrame) {
        try { hoveredFrame.contentWindow.postMessage({ type: 'smyw:palette-cancel' }, '*'); } catch {}
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ---- Interactive Prototype Wire Re-Linking (Drag Handle OR Click-to-Relink) ----
  let activeRelink = null;
  function startWireRelink(page, pn, x2, y2, startEv, clickMode = false) {
    if (state.tab !== 'canvas' || state.mode !== 'canvas') return;
    if (activeRelink && activeRelink.cleanup) activeRelink.cleanup();
    if (startEv) { startEv.preventDefault(); startEv.stopPropagation(); }

    const world = document.getElementById('cv-world');
    const svg = document.getElementById('cv-wires');
    if (!world || !svg) return;

    // Collect descendant panel IDs to prevent self/descendant cycles
    const allPn = effectivePanels(page);
    const forbiddenPanels = new Set([pn.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const x of allPn) {
        if (x.parent && forbiddenPanels.has(x.parent) && !forbiddenPanels.has(x.id)) {
          forbiddenPanels.add(x.id);
          changed = true;
        }
      }
    }

    const ghost = h('div', {
      class: 'pal-ghost',
      style: startEv ? `left:${startEv.clientX}px;top:${startEv.clientY}px` : 'left:-999px;top:-999px'
    }, ic(pn.kind === 'drawer' ? 'drawer' : 'modal', 13), `拖动到目标元素以连接「${pn.name || pn.id}」`);
    document.body.appendChild(ghost);
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    allFrames().forEach((f) => { f.style.pointerEvents = 'none'; });

    // Dim the existing wire for this panel while dragging so the new live curve is unambiguous
    const staticLayer = document.getElementById('cv-wire-static') || svg;
    const liveLayer = document.getElementById('cv-wire-live') || svg;
    staticLayer.querySelectorAll(`[data-wire-panel="${CSS.escape(pn.id)}"]`).forEach((el) => { el.style.opacity = '0.16'; });

    const mk = (tag, attrs) => {
      const elNode = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs || {})) elNode.setAttribute(k, String(v));
      return elNode;
    };
    const k = state.cam ? Math.max(0.15, state.cam.k) : 1;
    const ws = Math.min(2.2, Math.max(0.85, 1 / Math.sqrt(k)));
    const livePath = mk('path', {
      fill: 'none', stroke: '#0D99FF', 'stroke-width': (2.2 * ws).toFixed(2),
      'stroke-dasharray': `${(6 * ws).toFixed(1)} ${(4 * ws).toFixed(1)}`,
      'marker-end': 'url(#smyw-arr-flow)'
    });
    const liveDot = mk('circle', {
      r: (5 * ws).toFixed(2), fill: '#0D99FF', stroke: '#FFFFFF', 'stroke-width': (2 * ws).toFixed(2)
    });
    liveLayer.appendChild(livePath);
    liveLayer.appendChild(liveDot);

    let hoveredFrame = null;
    let disposed = false;
    const hitAfterTarget = (cx, cy) => {
      // Check secondary panel iframes first, then main page iframe; compute exact ratio from actual rendered rect
      const frames = allFrames('after', page.id).sort((a, b) => (b.dataset.smywPanel ? 1 : 0) - (a.dataset.smywPanel ? 1 : 0));
      for (const f of frames) {
        const fPanel = f.dataset.smywPanel || '';
        if (fPanel && forbiddenPanels.has(fPanel)) continue;
        const r = f.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          const sx = (f.offsetWidth || r.width) / r.width;
          const sy = (f.offsetHeight || r.height) / r.height;
          return { frame: f, x: (cx - r.left) * sx, y: (cy - r.top) * sy };
        }
      }
      return null;
    };

    const updateCurve = (cx, cy) => {
      ghost.style.left = (cx + 12) + 'px';
      ghost.style.top = (cy + 12) + 'px';
      const wr = world.getBoundingClientRect();
      const camK = state.cam ? Math.max(0.15, state.cam.k) : 1;
      const wx = (cx - wr.left) / camK;
      const wy = (cy - wr.top) / camK;
      const dx = Math.max(48, Math.abs(x2 - wx) * 0.48);
      livePath.setAttribute('d', `M ${wx} ${wy} C ${wx + dx} ${wy}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
      liveDot.setAttribute('cx', String(wx));
      liveDot.setAttribute('cy', String(wy));

      const hit = hitAfterTarget(cx, cy);
      if (hit) {
        if (hoveredFrame && hoveredFrame !== hit.frame) {
          try { hoveredFrame.contentWindow.postMessage({ type: 'smyw:relink-cancel' }, '*'); } catch {}
        }
        hoveredFrame = hit.frame;
        try { hit.frame.contentWindow.postMessage({ type: 'smyw:relink-hover', x: hit.x, y: hit.y, panelName: pn.name || pn.id }, '*'); } catch {}
      } else if (hoveredFrame) {
        try { hoveredFrame.contentWindow.postMessage({ type: 'smyw:relink-cancel' }, '*'); } catch {}
        hoveredFrame = null;
      }
    };

    const cleanup = (skipCancelFrame) => {
      disposed = true;
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onFinish, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('pointerdown', onClickPick, true);
      window.removeEventListener('keydown', onKey, true);
      document.body.style.userSelect = prevUserSelect;
      (document.getElementById('cv-wire-static') || svg)
        .querySelectorAll(`[data-wire-panel="${CSS.escape(pn.id)}"]`)
        .forEach((el) => { el.style.opacity = ''; });
      try { ghost.remove(); } catch {}
      try { livePath.remove(); } catch {}
      try { liveDot.remove(); } catch {}
      allFrames().forEach((f) => { f.style.pointerEvents = ''; });
      if (hoveredFrame && hoveredFrame !== skipCancelFrame) {
        try { hoveredFrame.contentWindow.postMessage({ type: 'smyw:relink-cancel' }, '*'); } catch {}
      }
      hoveredFrame = null;
      activeRelink = null;
    };

    const dropAt = (cx, cy) => {
      const hit = hitAfterTarget(cx, cy);
      if (hit) {
        // Send relink-drop BEFORE cleanup so inject.js keeps lastHover as fallback!
        try { hit.frame.contentWindow.postMessage({ type: 'smyw:relink-drop', x: hit.x, y: hit.y, panelId: pn.id, sourcePage: page.id }, '*'); } catch {}
        cleanup(hit.frame);
      } else {
        cleanup(null);
        showToast('请将连线放到同页「改动后」画板或上级弹窗内的元素上');
      }
    };

    const onMove = (e) => updateCurve(e.clientX, e.clientY);
    const onFinish = (e) => { if (!clickMode) { e.preventDefault(); e.stopPropagation(); dropAt(e.clientX, e.clientY); } };
    const onClickPick = (e) => {
      if (!clickMode) return;
      if (!e.target || !e.target.closest('#cv-vp')) { cleanup(null); return; }
      e.preventDefault(); e.stopPropagation();
      if (e.button === 0) dropAt(e.clientX, e.clientY);
      else cleanup(null);
    };
    const onCancel = () => cleanup(null);
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cleanup(null); } };

    activeRelink = { panelId: pn.id, pageId: page.id, cleanup: () => cleanup(null) };
    if (startEv) updateCurve(startEv.clientX, startEv.clientY);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onFinish, true);
    window.addEventListener('pointercancel', onCancel, true);
    if (clickMode) {
      setTimeout(() => { if (!disposed) window.addEventListener('pointerdown', onClickPick, true); }, 0);
      showToast('点击画板上的目标元素即可完成连线（Esc 取消）');
    }
    window.addEventListener('keydown', onKey, true);
  }

  // ---- Messages from Proxied Iframes ----
  window.addEventListener('message', (e) => {
    const srcFrame = findFrameByWindow(e.source);
    if (!srcFrame) return;
    const d = e.data || {};
    if (!d || typeof d.type !== 'string') return;
    const framePage = d.page || srcFrame.dataset.smywPage || state.pageId;
    const frameSide = d.side || srcFrame.dataset.smywFrame || 'after';
    const framePanel = d.panel || srcFrame.dataset.smywPanel || '';

    if (d.type === 'smyw:frame-loaded' || d.type === 'smyw:patch-ready') {
      syncFramesState(framePage, srcFrame);
      const pg = (PLAN.pages || []).find((x) => x.id === framePage);
      if (srcFrame.dataset.smywBuf === '1') {
        if (d.type === 'smyw:patch-ready' || !pg || !pg.patch || frameSide !== 'after') {
          if (typeof srcFrame._smywCompleteSwap === 'function') srcFrame._smywCompleteSwap();
        }
      }
      if (frameSide === 'after' && !framePanel && srcFrame.dataset.smywInteract !== '1' && srcFrame.dataset.smywPortal !== '1') {
        if (d.type === 'smyw:patch-ready' || !pg || !pg.patch) {
          readyAfterFrames.add(framePage);
          flushPendingFocus(framePage);
        }
      }
    } else if (d.type === 'smyw:route-portal' && d.panelId) {
      openInteractPortal(d.page || framePage, d.panelId);
    } else if (d.type === 'smyw:present-close') {
      closeInteractPortal();
    } else if (d.type === 'smyw:route-need-reload') {
      softReloadInteractFrame();
    } else if (d.type === 'smyw:palette' && Array.isArray(d.items) && !framePanel && srcFrame.dataset.smywPortal !== '1') {
      const byId = new Map((state.palette || []).map((x) => [x.id, x]));
      d.items.forEach((it) => {
        const prev = byId.get(it.id);
        if (!prev || (!prev.native && it.native) || framePage === state.pageId) byId.set(it.id, it);
      });
      state.palette = [...byId.values()];
      if (state.leftTab === 'assets') renderAssetsList();
    } else if (d.type === 'smyw:edit-selected') {
      if (d.target) {
        allFrames('after').forEach((f) => {
          if (f !== srcFrame) {
            try { f.contentWindow.postMessage({ type: 'smyw:edit-select', locator: null }, '*'); } catch {}
          }
        });
      } else if (state.editSelected && (state.editSelected.page !== framePage || (state.editSelected.panel || '') !== (framePanel || ''))) {
        return;
      }
      state.editSelected = d.target ? Object.assign({ page: framePage, panel: framePanel || '' }, d) : null;
      if (state.editSelected) {
        const nodeTarget = { kind: 'node', side: 'after', page: framePage, panel: framePanel || '', changeId: d.target.chg || null, selector: d.target.sel, label: d.label };
        if (d.shiftKey) {
          state.rightTab = 'comment';
          setRightCollapsed(false);
          togglePickedTarget(nodeTarget);
        } else {
          if (state.rightTab !== 'agent' && state.rightTab !== 'comment') state.rightTab = 'design';
          setRightCollapsed(false);
          setPickedTargets([nodeTarget]);
        }
      }
      syncFrameSelectionClasses();
      renderRightPanel();
    } else if (d.type === 'smyw:edit-focus-text') {
      const inp = document.getElementById('ed-text-input');
      if (inp && !inp.disabled) { inp.focus(); inp.select(); }
    } else if (d.type === 'smyw:edit-commit') {
      commitEditOp(Object.assign({ page: framePage, panel: framePanel || '' }, d, { type: undefined }));
    } else if (d.type === 'smyw:relink-commit' && d.panelId && d.selector) {
      const targetPageId = d.sourcePage || framePage;
      const pg = (PLAN.pages || []).find((x) => x.id === targetPageId);
      const panels = pg ? effectivePanels(pg) : [];
      const pn = panels.find((x) => x.id === d.panelId) || null;
      const pnName = (pn && pn.name) || d.panelId;
      const trigTxt = (d.text || d.label || '目标按钮').trim();
      const conflictOther = panels.find((x) => x.id !== d.panelId && String(x.fromSelector || '').trim() === String(d.selector).trim());
      const loc = Object.assign({ sel: d.selector, text: trigTxt }, d.locator || {}, { sel: d.selector });
      if (d.role && !loc.role) loc.role = d.role;
      if (d.aria && !loc.aria) loc.aria = d.aria;
      if (d.scopeExtract && !loc.scopeExtract) loc.scopeExtract = d.scopeExtract;
      commitEditOp({
        op: 'relink',
        page: targetPageId,
        panel: d.panelId,
        parent: framePanel || '',
        fromSelector: d.selector,
        triggerLabel: `点击「${trigTxt.slice(0, 14)}」`,
        target: loc,
        conflict: 'replace',
        _anchor: d.anchor || null,
        label: `${pnName} ← ${d.label || d.selector}`,
        desc: conflictOther
          ? `将「${pnName}」触发源改连到 ${d.label || d.selector}（覆盖原「${conflictOther.name || conflictOther.id}」触发）`
          : `将「${pnName}」触发源连线到 ${d.label || d.selector}`
      });
    } else if (d.type === 'smyw:edit-orphans' && Array.isArray(d.ids)) {
      state.orphanOpIds = d.ids;
      renderLeftPanel();
    } else if (d.type === 'smyw:space') {
      if (state.spacePan !== !!d.down) { state.spacePan = !!d.down; syncCanvasUi(); }
    } else if (d.type === 'smyw:wheel-pan') {
      // Smooth trackpad panning while pointer is over an active After iframe
      if (state.tab === 'canvas' && state.mode === 'canvas' && state.cam) {
        cancelCamAnim();
        state.userMovedCam = true;
        state.cam.x -= Number(d.dx) || 0;
        state.cam.y -= Number(d.dy) || 0;
        applyCamera();
      }
    } else if (d.type === 'smyw:edit-key') {
      handleEditShortcut(d.key);
    } else if (d.type === 'smyw:hotspots' && Array.isArray(d.hotspots) && frameSide === 'after' && !framePanel) {
      if (srcFrame.dataset.smywInteract === '1' || srcFrame.dataset.smywPortal === '1') return;
      const cl = document.getElementById('smyw-canvas-layer');
      if (cl && cl.style.display === 'none') return;
      state.hotspots[framePage] = d.hotspots;
      renderArtboardPins(framePage);
      flushPendingFocus(framePage);
      requestAnimationFrame(() => drawCanvasWires(false));
    } else if (d.type === 'smyw:anchors' && d.anchors && typeof d.anchors === 'object') {
      if (srcFrame.dataset.smywInteract === '1' || srcFrame.dataset.smywPortal === '1') return;
      const cl = document.getElementById('smyw-canvas-layer');
      if (cl && cl.style.display === 'none') return;
      state.anchors[`${framePage}:${framePanel}`] = d.anchors;
      requestAnimationFrame(() => drawCanvasWires(false));
    } else if (d.type === 'smyw:style-audit' && Array.isArray(d.issues)) {
      if (srcFrame.dataset.smywInteract === '1' || srcFrame.dataset.smywPortal === '1') return;
      const k = `${framePage}:${framePanel}`;
      if (d.issues.length) state.styleAudit[k] = d.issues.map((it) => Object.assign({ page: framePage, panel: framePanel }, it));
      else delete state.styleAudit[k];
      if (!state.pickedTarget && !state.editSelected && state.rightTab === 'design') renderRightPanel();
    } else if (d.type === 'smyw:size' && framePage && d.height) {
      if (srcFrame.dataset.smywInteract === '1' || srcFrame.dataset.smywPortal === '1') return;
      const cl = document.getElementById('smyw-canvas-layer');
      if (cl && cl.style.display === 'none') return;
      if (framePanel) {
        const key = `${framePage}:${framePanel}`;
        const prev = state.panelHeights[key] || 0;
        const next = Math.max(140, Math.min(1200, Math.ceil(Number(d.height))));
        if (Math.abs(next - prev) > 10) {
          state.panelHeights[key] = next;
          document.querySelectorAll(`[data-panel-body="${CSS.escape(framePanel)}"]`).forEach((b) => { b.style.height = next + 'px'; });
          animateWireSync(290);
          requestAnimationFrame(() => { if (state.tab === 'canvas' && state.mode === 'canvas' && !state.userMovedCam) fitCanvas(); });
        }
      } else {
        const prev = state.artboardHeights[framePage] || 0;
        const next = Math.max(720, Math.min(2400, Math.ceil(Number(d.height))));
        if (Math.abs(next - prev) > 16) {
          state.artboardHeights[framePage] = next;
          document.querySelectorAll(`[data-ab-body="${CSS.escape(framePage)}"]`).forEach((b) => { b.style.height = next + 'px'; });
          animateWireSync(290);
          requestAnimationFrame(() => { if (state.tab === 'canvas' && state.mode === 'canvas' && !state.userMovedCam) fitCanvas(); });
        }
      }
    } else if (d.type === 'smyw:focus-rect' && d.pan && state.tab === 'canvas' && state.mode === 'canvas') {
      const vp = document.getElementById('cv-vp');
      const world = document.getElementById('cv-world');
      const body = world && world.querySelector(`[data-ab-page="${CSS.escape(framePage)}"][data-ab-side="after"] [data-ab-body="${CSS.escape(framePage)}"]`);
      if (vp && world && body && state.cam) {
        const off = worldOffsetOf(body, world);
        const cx = off.x + (Number(d.x) || 0) + (Number(d.w) || 0) / 2;
        const cy = off.y + (Number(d.y) || 0) + (Number(d.h) || 0) / 2;
        const vr = vp.getBoundingClientRect();
        const pad = canvasPadding();
        const sx = state.cam.x + cx * state.cam.k;
        const sy = state.cam.y + cy * state.cam.k;
        const visible = sx >= pad.left + 24 && sx <= vr.width - pad.right - 24 && sy >= pad.top + 24 && sy <= vr.height - pad.bottom - 24;
        if (!visible) centerWorldPoint(cx, cy, state.cam.k);
      }
    } else if (d.type === 'smyw:wheel-zoom') {
      if (state.tab === 'canvas' && state.mode === 'canvas') {
        const fr = srcFrame.getBoundingClientRect();
        const k = state.cam ? state.cam.k : 1;
        zoomAt(Math.exp(-(Number(d.deltaY) || 0) * 0.0045), fr.left + (Number(d.fx) || 0) * k, fr.top + (Number(d.fy) || 0) * k);
      }
    } else if (d.type === 'smyw:escape') {
      handleEscape();
    } else if (d.type === 'smyw:fit-key') {
      if (state.tab === 'canvas' && state.mode === 'canvas') { state.userMovedCam = false; fitCanvas(); }
    } else if (d.type === 'smyw:patch-error') {
      showToast('补丁报错：' + d.message);
    } else if (d.type === 'smyw:select-change') {
      selectChangeFromPin(framePage, d.id);
    } else if (d.type === 'smyw:picked') {
      const nodeTarget = {
        kind: 'node', side: frameSide, page: framePage, panel: framePanel || '', changeId: d.changeId || null,
        selector: d.selector, label: (frameSide === 'before' ? '[改动前] ' : '') + d.label
      };
      state.rightTab = 'comment';
      if (d.shiftKey) {
        openTargetDrawer(nodeTarget, { append: true });
      } else {
        state.picking = false;
        postToFrames({ type: 'smyw:set-picking', on: false }, null);
        syncCanvasUi();
        renderToolbar();
        openTargetDrawer(nodeTarget);
      }
    } else if (d.type === 'smyw:open-comment') {
      const hit = state.comments.find((c) => c.id === d.id);
      if (hit) {
        state.rightTab = 'comment';
        if (Array.isArray(hit.targets) && hit.targets.length > 1) {
          setPickedTargets(hit.targets.map((t) => Object.assign({ kind: 'node' }, t)));
          setRightCollapsed(false);
          renderLeftPanel();
          renderRightPanel();
        } else {
          openTargetDrawer({ kind: 'node', side: hit.side || 'after', page: hit.page, changeId: hit.changeId, selector: hit.selector, label: hit.label });
        }
      }
    }
  });

  function handleEditShortcut(key) {
    if (key === 'Undo') doUndo();
    else if (key === 'Redo') doRedo();
    else if (key === 'Delete' && state.editSelected) {
      commitEditOp({ op: 'hide', page: state.editSelected.page, panel: state.editSelected.panel || '', target: state.editSelected.target, label: state.editSelected.label, desc: `隐藏/删除 ${state.editSelected.label}` });
    } else if (key === 'Duplicate' && state.editSelected) {
      commitEditOp({ op: 'dup', page: state.editSelected.page, panel: state.editSelected.panel || '', target: state.editSelected.target, label: state.editSelected.label, desc: `复制 ${state.editSelected.label}` });
    } else if ((key === 'MoveUp' || key === 'MoveDown') && state.editSelected) {
      postToFrames({ type: 'smyw:edit-move-sibling', dir: key === 'MoveUp' ? 'up' : 'down' }, 'after', state.editSelected.page, state.editSelected.panel || '');
    }
  }

  function handleEscape() {
    if (state.zoomMenuOpen) { state.zoomMenuOpen = false; renderRightPanel(); return; }
    if (document.getElementById('smyw-ia-portal')) { closeInteractPortal(); return; }
    if (state.picking) { setPicking(false); return; }
    if (state.mode === 'interact') { setMode('canvas'); return; }
    if (state.composer) {
      state.composer = null;
      updateStageSlot(true);
      return;
    }
    if (state.editSelected || state.pickedTarget || state.pickedTargets.length) {
      state.editSelected = null;
      setPickedTargets([]);
      state.selectedChangeId = null;
      postToFrames({ type: 'smyw:edit-select', locator: null }, 'after');
      syncFrameSelectionClasses();
      renderLeftPanel();
      renderRightPanel();
      renderAllArtboardPins();
      if (state.tab === 'flows' || state.tab === 'backend') syncDocSelectionClass();
    }
  }

  function stepDocSelection(delta) {
    const rows = [...document.querySelectorAll('.doc-view [data-sk]')];
    if (!rows.length) return;
    const curKey = docSelKey(state.pickedTarget);
    let idx = rows.findIndex((r) => r.dataset.sk === curKey);
    idx = idx < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, idx + delta));
    const el = rows[idx];
    if (!el) return;
    const parts = (el.dataset.sk || '').split(':');
    if (parts[0] === 'flow') {
      const fl = effectiveFlows().find((x) => x.id === parts[1]);
      const st = fl && parts[2] ? (fl.steps || []).find((x) => x.id === parts[2]) : null;
      if (fl) selectDocTarget({ kind: 'flow', flowId: fl.id, stepId: st ? st.id : '', label: st ? `${fl.name || fl.id} · 步骤` : (fl.name || fl.id), sublabel: st ? st.text : fl.note });
    } else if (parts[0] === 'be') {
      const mod = effectiveBackend().find((x) => x.id === parts[1]);
      const it = mod && parts[2] ? (mod.items || []).find((x) => x.id === parts[2]) : null;
      if (mod) selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it ? it.id : '', label: it ? `${mod.name || mod.id} · ${it.name || it.id}` : (mod.name || mod.id), sublabel: it ? it.note : mod.note });
    }
    el.scrollIntoView({ block: 'nearest' });
  }

  // ---- Global Keyboard Shortcuts ----
  window.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (e.code === 'Space' && state.tab === 'canvas' && state.mode === 'canvas' && (state.editing || state.picking)) {
      e.preventDefault();
      if (!state.spacePan) { state.spacePan = true; syncCanvasUi(); }
    } else if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
    } else if (mod && k === 'y') {
      e.preventDefault(); doRedo();
    } else if (mod && e.key === '0' && state.tab === 'canvas' && state.mode === 'canvas') {
      e.preventDefault(); state.userMovedCam = false; fitCanvas();
    } else if (e.key === 'Escape') {
      handleEscape();
    } else if (!mod && !e.altKey && isPrototypeMode() && state.tab === 'canvas' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      if (prototypePages().length > 1) {
        e.preventDefault();
        stepPrototypePage(e.key === 'ArrowRight' ? 1 : -1);
      }
    } else if (!mod && !e.altKey && state.tab === 'canvas' && state.mode === 'canvas') {
      if (k === 'v' || k === 'e') { if (state.picking) setPicking(false); else if (!state.editing) setEditing(true); }
      else if (k === 'c') setPicking(!state.picking);
    } else if ((state.tab === 'flows' || state.tab === 'backend') && !mod) {
      if (!e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        stepDocSelection(e.key === 'ArrowDown' ? 1 : -1);
      } else if (!e.altKey && e.key === 'Enter' && state.pickedTarget) {
        const mainIn = document.querySelector('#smyw-right-panel [data-fk-main]');
        if (mainIn) { e.preventDefault(); mainIn.focus(); }
      } else if (!e.altKey && k === 'c' && state.pickedTarget) {
        e.preventDefault();
        state.rightTab = 'comment';
        setRightCollapsed(false);
        renderRightPanel();
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && state.pickedTarget) {
        const dir = e.key === 'ArrowUp' ? -1 : 1;
        if (state.pickedTarget.kind === 'flow' && state.pickedTarget.stepId) {
          e.preventDefault();
          moveFlowStep(state.pickedTarget.flowId, state.pickedTarget.stepId, dir);
        } else if (state.pickedTarget.kind === 'backend' && state.pickedTarget.itemId) {
          e.preventDefault();
          moveBackendItem(state.pickedTarget.modId, state.pickedTarget.itemId, dir);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.pickedTarget) {
        if (state.pickedTarget.kind === 'flow' && state.pickedTarget.stepId) {
          e.preventDefault();
          deleteFlowStep(state.pickedTarget.flowId, state.pickedTarget.stepId);
        } else if (state.pickedTarget.kind === 'backend' && state.pickedTarget.itemId) {
          e.preventDefault();
          deleteBackendItem(state.pickedTarget.modId, state.pickedTarget.itemId);
        }
      }
    }
    if (state.editing && state.editSelected) {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); handleEditShortcut('Delete'); }
      else if (mod && k === 'd') { e.preventDefault(); handleEditShortcut('Duplicate'); }
      else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); handleEditShortcut('MoveUp'); }
      else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); handleEditShortcut('MoveDown'); }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state.spacePan) { state.spacePan = false; syncCanvasUi(); }
  });
  window.addEventListener('blur', () => {
    if (state.spacePan) { state.spacePan = false; syncCanvasUi(); }
  });
  document.addEventListener('click', (e) => {
    if (state.zoomMenuOpen && !e.target.closest('.zoom-wrap')) { state.zoomMenuOpen = false; renderRightPanel(); }
  });

  // ---- Structured Feedback Markdown & smyw-edit@1 ----
  function buildStructuredEditsPayload() {
    const cleanOps = state.editOps.map(({ id, page, panel, parent, conflict, op, target, to, from, fromSelector, triggerLabel, blockId, label, kind, trigger, set, text, desc }) => {
      const o = { id, page, op };
      if (panel) o.panel = panel;
      if (parent) o.parent = parent;
      if (conflict) o.conflict = conflict;
      if (target) o.target = target;
      if (from !== undefined) o.from = from;
      if (to !== undefined) o.to = to;
      if (fromSelector) o.fromSelector = fromSelector;
      if (triggerLabel) o.triggerLabel = triggerLabel;
      if (blockId) o.blockId = blockId;
      if (label) o.label = label;
      if (kind) o.kind = kind;
      if (trigger) o.trigger = trigger;
      if (set) o.set = set;
      if (text) o.text = text;
      if (desc) o.desc = desc;
      return o;
    });
    return { format: 'smyw-edit@1', plan: PLAN.id || boot.key || 'plan', base: { version: PLAN.version || 1, rev: REV }, ops: cleanOps, planEdits: state.planEdits || undefined };
  }

  function buildFeedbackMarkdown() {
    const lines = [`# 方案评审反馈：${PLAN.title || '未命名方案'} (v${PLAN.version || 1})`, ''];
    if (state.live.approved) lines.push('> 用户已确认方案，可以进入代码实现阶段。', '');
    if (state.selectedPrototype) {
      const sel = state.selectedPrototype;
      lines.push('## 选定原型方案');
      if (sel.mode === 'hybrid') {
        lines.push('- **最终选择**：组合方案（融合多套原型优点）');
      } else {
        const keyTxt = sel.variant ? `方案 ${sel.variant}` : sel.pageId;
        lines.push(`- **最终选择**：${keyTxt}${sel.label && sel.label !== keyTxt ? ` · ${sel.label}` : ''}（pageId: \`${sel.pageId}\`）`);
      }
      if (sel.note && sel.note.trim()) lines.push(`- **选择理由 / 组合说明**：${sel.note.trim()}`);
      lines.push('');
    }
    if (state.tags.length) lines.push('## 整体感受', state.tags.map((t) => `- ${t}`).join('\n'), '');
    if (state.styleRef.trim()) lines.push('## 风格参考', state.styleRef.trim(), '');
    if (state.globalNote.trim()) lines.push('## 整体补充意见', state.globalNote.trim(), '');

    const qs = Array.isArray(PLAN.questions) ? PLAN.questions : [];
    const answered = qs.filter((q) => state.answers[q.id] && String(state.answers[q.id]).trim());
    if (answered.length) {
      lines.push('## 待确认问题决策');
      answered.forEach((q) => lines.push(`- **${q.q}** → ${state.answers[q.id]}`));
      lines.push('');
    }
    if (state.editOps.length) {
      lines.push(`## 用户在画布上直接做的修改（${state.editOps.length} 处）`);
      state.editOps.forEach((op, i) => lines.push(`${i + 1}. [${op.op}] ${op.desc || op.label || op.id}（id: \`${op.id}\`）`));
      lines.push('');
    }
    if (state.planEdits && (state.planEdits.flows || state.planEdits.backend)) {
      lines.push('## 用户直接编辑了流程 / 后端方案');
      if (state.planEdits.flows) lines.push(`- 流程定义已修改（共 ${state.planEdits.flows.length} 条流程）`);
      if (state.planEdits.backend) lines.push(`- 后端/数据库定义已修改（共 ${state.planEdits.backend.length} 个模块/表）`);
      lines.push('');
    }
    if (state.comments.length) {
      const sevRank = { '必须改': 0, '疑问': 1, '建议': 2 };
      const sorted = [...state.comments].sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));
      const uiCmts = sorted.filter((c) => c.kind !== 'flow' && c.kind !== 'backend');
      const flowCmts = sorted.filter((c) => c.kind === 'flow');
      const beCmts = sorted.filter((c) => c.kind === 'backend');
      if (uiCmts.length) {
        lines.push(`## 界面元素批注（${uiCmts.length} 条）`);
        uiCmts.forEach((c, i) => {
          if (Array.isArray(c.targets) && c.targets.length > 1) {
            lines.push(`${i + 1}. [${c.severity} · ${c.category}] 联合批注（${c.targets.length} 个控件）`);
            c.targets.forEach((t, ti) => {
              const tp = (PLAN.pages || []).find((x) => x.id === t.page);
              const tLoc = t.selector ? ` (\`${t.selector}\`)` : '';
              lines.push(`   - 控件 ${ti + 1}：页面「${tp ? tp.name : t.page}」· ${t.label}${tLoc}`);
            });
            lines.push(`   意见：${c.text}`);
            return;
          }
          const p = (PLAN.pages || []).find((x) => x.id === c.page);
          const location = c.selector ? ` (\`${c.selector}\`)` : '';
          lines.push(`${i + 1}. [${c.severity} · ${c.category}] 页面「${p ? p.name : c.page}」(${c.side === 'before' ? '改动前' : '改动后'}) · ${c.label}${location}`);
          lines.push(`   ${c.text}`);
        });
        lines.push('');
      }
      if (flowCmts.length) {
        lines.push(`## 流程变化批注（${flowCmts.length} 条）`);
        flowCmts.forEach((c, i) => { lines.push(`${i + 1}. [${c.severity} · ${c.category}] ${c.label}`); lines.push(`   ${c.text}`); });
        lines.push('');
      }
      if (beCmts.length) {
        lines.push(`## 后端与数据库批注（${beCmts.length} 条）`);
        beCmts.forEach((c, i) => { lines.push(`${i + 1}. [${c.severity} · ${c.category}] ${c.label}`); lines.push(`   ${c.text}`); });
        lines.push('');
      }
    }
    if (state.editOps.length || state.planEdits) {
      lines.push('<details><summary>结构化编辑指令（smyw-edit@1）</summary>', '', '```json', JSON.stringify(buildStructuredEditsPayload(), null, 2), '```', '</details>', '');
    }
    if (state.comments.length || state.editOps.length || state.planEdits) {
      const reply = LIVE_CHAT ? '吸收后调用 `bridge.mjs reply --absorbed <ids>`。' : '更新后在当前会话告知新版本。';
      const applyByAdapter = {
        prototype: '请把「必须改」和画布直接修改落实到原型 HTML 文件（保存后 `smyw` 自动递增版本，也可通过 `<meta name="smyw-version" content="N">` 显式指定）。',
        statechart: '请把「必须改」和批注落实到状态图 / 判定表产物。',
        audit: '请按以上批注核查对应决策行与证据指针并回复处理结论。',
        plan: '请把「必须改」和画布直接修改落实到 `plan.json` 与 `patches/*.js`，并递增 `version`。'
      };
      const applyInstruction = applyByAdapter[PLAN.adapter] || applyByAdapter.plan;
      lines.push('---', applyInstruction + reply + '请说明未采纳的建议，并先回答疑问。');
    } else if (!state.tags.length && !state.globalNote.trim() && !answered.length && !state.selectedPrototype) {
      lines.push('（当前暂无直接编辑、批注或决策回答。）');
    }
    return lines.join('\n');
  }

  function copyFeedback() {
    const md = buildFeedbackMarkdown();
    const fallbackSelect = () => {
      const pre = document.getElementById('smyw-fb-out');
      if (pre) { pre.closest('details').open = true; pre.focus(); pre.select(); }
      showToast('剪贴板受限，已全选文本，请按 ⌘C / Ctrl+C');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).then(() => showToast('已复制反馈 Markdown')).catch(fallbackSelect);
    } else fallbackSelect();
  }

  function downloadMarkdown() {
    const blob = new Blob([buildFeedbackMarkdown()], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `feedback-${(PLAN.id || 'plan')}-v${PLAN.version || 1}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showToast('已下载 Markdown 文件');
  }

  // ---- Live Agent API + SSE ----
  async function api(path, method = 'GET', body) {
    const headers = { 'X-SMYW-Token': LIVE_TOKEN };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch('/__smyw/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return res.json();
  }
  function dotClass() {
    if (state.live.sse === 'closed') return 'off';
    if (state.live.busy) return 'busy';
    if (state.live.agentConnected) return 'on';
    return 'wait';
  }
  function statusText() {
    if (state.live.sse === 'closed') return '连接已断开';
    if (state.live.sse === 'connecting') return '正在连接本地服务…';
    if (state.live.busy) return state.live.busyStatus || 'Agent 处理中…';
    if (state.live.approved) return '方案已确认，等待代码实现';
    if (state.live.approvalState === 'legacy') return '旧格式确认已失效，请重新确认方案';
    if (state.live.approvalState === 'stale') return '方案内容已变化，请重新确认';
    if (state.live.agentConnected) return boot.driver === 'claude' ? 'Claude 直连已就绪' : 'Agent 已连接 · 自动热刷新';
    return '等待 Agent 接入（可先入队）';
  }

  function updateChatInPlace() {
    const dot = document.getElementById('r-agent-dot');
    if (dot) dot.className = 'live-dot ' + dotClass();
    const st = document.getElementById('live-status-text');
    if (st) st.textContent = statusText();
    const ab = document.getElementById('live-approve-btn');
    if (ab) { ab.disabled = state.live.approved; ab.textContent = state.live.approved ? '已确认' : '确认方案'; }
    const wrap = document.getElementById('live-msgs');
    if (wrap) {
      const atBot = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 48;
      wrap.innerHTML = '';
      if (!state.live.messages.length && !state.live.streamingMsg) {
        wrap.appendChild(h('div', { class: 'chat-m system' }, '输入修改意见，或把画布直接编辑发送给 Agent'));
      } else {
        state.live.messages.forEach((m) => {
          wrap.appendChild(h('div', { class: 'chat-m ' + (m.role || 'assistant') },
            m.text || '',
            (m.versionFrom && m.versionTo && m.versionTo !== m.versionFrom)
              ? h('div', { style: 'margin-top:4px;font-size:10px;opacity:.75' }, `已热更新 v${m.versionFrom} → v${m.versionTo}`)
              : null
          ));
        });
        if (state.live.streamingMsg) wrap.appendChild(h('div', { class: 'chat-m assistant' }, state.live.streamingMsg.text + ' ▌'));
      }
      if (atBot) requestAnimationFrame(() => { wrap.scrollTop = wrap.scrollHeight; });
    }
  }

  function connectLive() {
    if (!LIVE_TOKEN) return;
    api('/state').then((data) => {
      if (!data || !data.ok) return;
      state.live.agentConnected = !!data.agentConnected;
      state.live.busy = !!data.busy;
      state.live.busyStatus = data.busyStatus || '';
      state.live.approved = !!data.approved;
      state.live.approvalState = data.approvalState || '';
      state.live.messages = Array.isArray(data.messages) ? data.messages : [];
      state.live.sse = 'open';
      updateChatInPlace();
    }).catch(() => {});

    const es = new EventSource('/__smyw/api/events?token=' + encodeURIComponent(LIVE_TOKEN));
    es.onopen = () => { state.live.sse = 'open'; updateChatInPlace(); };
    es.onerror = () => { state.live.sse = 'closed'; updateChatInPlace(); };
    es.addEventListener('agent_status', (ev) => {
      const d = JSON.parse(ev.data);
      state.live.agentConnected = !!d.agentConnected;
      state.live.busy = !!d.busy;
      state.live.busyStatus = d.busyStatus || '';
      state.live.approved = !!d.approved;
      state.live.approvalState = d.approvalState || '';
      if (!state.live.busy && state.inflightEditIds.size) {
        state.inflightEditIds.clear();
        replayAllEdits();
      }
      updateChatInPlace();
    });
    es.addEventListener('chunk', (ev) => {
      const d = JSON.parse(ev.data);
      if (!d || !d.delta) return;
      if (!state.live.streamingMsg || state.live.streamingMsg.id !== d.id) state.live.streamingMsg = { id: d.id, text: d.delta };
      else state.live.streamingMsg.text += d.delta;
      updateChatInPlace();
    });
    es.addEventListener('chat_message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (state.live.streamingMsg && state.live.streamingMsg.id === msg.id) state.live.streamingMsg = null;
      if (!state.live.messages.some((m) => m.id === msg.id)) {
        state.live.messages.push(msg);
        if (state.rightTab !== 'agent' && msg.role === 'assistant') { state.live.unread++; renderRightPanel(); }
      }
      updateChatInPlace();
    });
    es.addEventListener('edits_absorbed', (ev) => {
      const d = JSON.parse(ev.data);
      const ids = new Set((d && Array.isArray(d.ids) ? d.ids : []).map(String));
      const clearPlan = !!(d && d.clearPlanEdits);
      if (ids.size || clearPlan) {
        if (ids.size) {
          state.editOps = state.editOps.filter((o) => !ids.has(String(o.id)));
          ids.forEach((id) => state.inflightEditIds.delete(id));
        }
        if (clearPlan) state.planEdits = null;
        // Scrub absorbed edits from Undo / Redo history so Cmd+Z never resurrects applied patches!
        const scrubStack = (stk) => {
          for (const snap of stk) {
            if (ids.size && Array.isArray(snap.editOps)) snap.editOps = snap.editOps.filter((o) => !ids.has(String(o.id)));
            if (clearPlan) snap.planEdits = null;
          }
        };
        scrubStack(undoStack);
        scrubStack(redoStack);
        state.editSelected = null;
        persist();
        replayAllEdits();
        syncPanelsDomInPlace({ frameAdded: false });
        syncFramesState();
        drawCanvasWires(false);
        renderLeftPanel();
        renderRightPanel();
        renderToolbar();
        if (ids.size) showToast(`Agent 已吸收 ${ids.size} 处画布编辑`);
      }
    });
    es.addEventListener('plan_updated', (ev) => {
      const d = JSON.parse(ev.data);
      const prevPageKey = (PLAN.pages || []).map((p) => `${p.id}:${p.path || ''}:${p.html || ''}`).join('|');
      const versionChanged = d.plan && (Number(d.plan.version) || 1) !== (Number(PLAN.version) || 1);
      if (versionChanged) persistComments();
      if (d.plan) PLAN = d.plan;
      if (d.spec) SPEC = d.spec;
      if (versionChanged) {
        state.comments = loadComments();
        state.cmtDraft.text = '';
        undoStack.length = 0;
        redoStack.length = 0;
      }
      state.live.approved = !!d.approved;
      state.live.approvalState = d.approvalState || '';
      REV = Number(d.rev) || (REV + 1);
      state.inflightEditIds = new Set(Array.isArray(d.inflightEditIds) ? d.inflightEditIds.map(String) : []);
      state.hotspots = {};
      if (!curPage() && PLAN.pages && PLAN.pages[0]) state.pageId = PLAN.pages[0].id;
      if (!hasUiPages() && state.tab === 'canvas') state.tab = defaultTab();
      showToast(`方案已热更新至 v${PLAN.version || 1}`);
      const nextPageKey = (PLAN.pages || []).map((p) => `${p.id}:${p.path || ''}:${p.html || ''}`).join('|');
      const cl = document.getElementById('smyw-canvas-layer');
      const canvasHidden = !cl || cl.style.display === 'none';
      if (prevPageKey === nextPageKey && document.getElementById('cv-world')) {
        if (canvasHidden) {
          canvasDirty = true;
          if (state.tab === 'canvas' && state.mode === 'interact') softReloadInteractFrame();
          else updateStageSlot(true);
        } else {
          canvasDirty = false;
          softReloadCanvasInPlace();
          canvasMountedRev = REV;
        }
        renderLeftPanel();
        renderRightPanel();
        renderToolbar();
      } else {
        canvasMountedRev = -1;
        canvasDirty = false;
        render();
      }
    });
    es.addEventListener('plan_error', (ev) => {
      const d = JSON.parse(ev.data);
      showToast('plan.json 格式错误：' + (d.error || (d.errors && d.errors[0]) || ''));
    });
  }

  async function sendLiveChat(overrideText, opts = {}) {
    const text = String(overrideText !== undefined ? overrideText : state.live.draft).trim();
    const sendEdits = opts.forceEdits !== undefined ? !!opts.forceEdits : (!!opts.includeFeedback || !!state.attachEdits);
    const hasEdits = sendEdits && (state.editOps.length > 0 || !!state.planEdits);
    if (!text && !hasEdits && !opts.includeFeedback) { showToast('请输入意见或先在画布做直接编辑'); return; }
    if (overrideText === undefined) {
      state.live.draft = '';
      const ta = document.getElementById('live-chat-input');
      if (ta) ta.value = '';
    }
    const ctx = state.pickedTarget ? {
      kind: state.pickedTarget.kind || 'node', page: state.pickedTarget.page, panel: state.pickedTarget.panel || '',
      selector: state.pickedTarget.selector, changeId: state.pickedTarget.changeId, label: state.pickedTarget.label
    } : null;
    try {
      const res = await api('/chat', 'POST', {
        text, context: ctx,
        edits: (sendEdits && state.editOps.length) ? buildStructuredEditsPayload().ops : [],
        planEdits: sendEdits ? (state.planEdits || undefined) : undefined,
        feedbackMarkdown: opts.includeFeedback ? buildFeedbackMarkdown() : undefined
      });
      if (!res.ok) showToast(res.error || '发送失败');
      else showToast('已提交到评审服务');
    } catch { showToast('发送失败：请确认服务正在运行'); }
    updateChatInPlace();
  }

  async function approvePlan() {
    if (isMultiPrototype() && !state.selectedPrototype) {
      showToast('请先选择要采用的原型方案');
      return;
    }
    const version = Number(PLAN.version) || 1;
    try {
      const res = await api('/approve', 'POST', {
        version,
        feedbackMarkdown: buildFeedbackMarkdown(),
        ...(state.selectedPrototype ? { selectedPrototype: state.selectedPrototype } : {})
      });
      if (!res.ok) { showToast(res.error || '确认失败'); return; }
      if (version === (Number(PLAN.version) || 1)) state.live.approved = true;
      const chosenTxt = selectedPrototypeSummary();
      showToast(chosenTxt ? `已确认采用 ${chosenTxt}` : '已确认方案');
      renderLeftPanel();
      if (state.tab === 'feedback') updateStageSlot(true);
      updateChatInPlace();
    } catch { showToast('确认失败'); }
  }

  function renderApproveButton(className) {
    return h('button', { id: 'live-approve-btn', class: className, disabled: state.live.approved, onclick: approvePlan },
      state.live.approved ? '已确认' : '确认方案');
  }

  // ---- Floating Left Panel (Pages + Changes/Assets + Edit History) ----
  function renderAssetsList() {
    const box = document.getElementById('smyw-assets-list');
    if (!box) return;
    const q = state.paletteQuery.trim().toLowerCase();
    const list = state.palette.filter((it) => !q || it.label.toLowerCase().includes(q) || (it.group || '').toLowerCase().includes(q));
    const groups = new Map();
    list.forEach((it) => {
      const g = it.group || '常用块';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(it);
    });
    const kids = [];
    if (!list.length) kids.push(h('div', { style: 'padding:8px;color:var(--text-3);font-size:11px' }, '暂无匹配组件'));
    for (const [grp, items] of groups.entries()) {
      kids.push(h('div', { class: 'p-sec-h', style: 'padding:4px 4px 0' }, h('span', null, grp), h('span', { style: 'color:var(--text-3)' }, String(items.length))));
      items.forEach((it) => {
        kids.push(h('div', {
          class: 'f-row',
          style: 'cursor:grab',
          title: `按住拖入右侧「改动后」画板`,
          onpointerdown: (e) => { if (!state.editing) setEditing(true); startPaletteDrag(it, e); }
        },
          ic(it.icon || 'placeholder', 14),
          h('span', { class: 'r-txt' }, it.label),
          it.native ? h('span', { class: 'r-tag' }, '原项目') : null
        ));
      });
    }
    mount(box, ...kids);
  }

  function renderLeftPanel() {
    const panel = document.getElementById('smyw-left-panel');
    const reopen = document.getElementById('smyw-left-reopen');
    if (!panel || !reopen) return;

    const hideAll = state.tab === 'canvas' && state.mode === 'interact';
    panel.className = 'f-panel f-left' + ((state.leftCollapsed || hideAll) ? ' collapsed' : '');
    reopen.style.display = (state.leftCollapsed && !hideAll) ? 'inline-flex' : 'none';
    const appRoot = document.querySelector('.app');
    if (appRoot) appRoot.classList.toggle('l-off', state.leftCollapsed || hideAll);

    const scrollPrev = panel.querySelector('.p-scroll')?.scrollTop || 0;
    const pages = PLAN.pages || [];
    const totalChg = pages.reduce((n, x) => n + (Array.isArray(x.changes) ? x.changes.length : 0), 0);
    const stage = STAGES[PLAN.stage] ? PLAN.stage : 'prototype';
    const flows = effectiveFlows();
    const backend = effectiveBackend();
    const qs = Array.isArray(PLAN.questions) ? PLAN.questions : [];
    const unanswered = qs.filter((q) => !state.answers[q.id]).length;

    const head = h('div', { class: 'p-head' },
      h('div', { class: 'brand-mark' }, 'S'),
      h('div', { class: 'p-title-wrap' },
        h('div', { class: 'p-title', title: PLAN.title || '' }, PLAN.title || '方案预览'),
        h('div', { class: 'p-meta' }, h('span', { class: 's-dot ' + stage }), `v${PLAN.version || 1} · ${STAGES[stage]}`)
      ),
      h('button', { class: 'ic-btn', title: '收起左侧面板', onclick: () => { state.leftCollapsed = true; persist(); renderLeftPanel(); } }, ic('panel-left', 15))
    );

    const switchTab = (t) => {
      if (state.tab === t) return;
      state.tab = t;
      state.composer = null;
      if (state.pickedTarget && ((t === 'flows' && state.pickedTarget.kind !== 'flow') || (t === 'backend' && state.pickedTarget.kind !== 'backend') || t === 'spec' || t === 'feedback')) {
        setPickedTargets([]);
      }
      render();
    };

    if (!hasUiPages() && state.tab === 'canvas') state.tab = defaultTab();

    const protoMode = isPrototypeMode();
    const pagesSec = h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' }, h('span', null, protoMode ? '原型审阅' : (hasUiPages() ? '页面' : '审阅视图'))),
      !protoMode ? h('button', { class: 'f-row' + (state.tab === 'spec' ? ' on' : ''), onclick: () => switchTab('spec') },
        ic('file-text', 14), h('span', { class: 'r-txt' }, 'Spec 合同'), h('span', { class: 'r-tag' }, '只读')
      ) : null,
      hasUiPages() ? h('button', { class: 'f-row' + (state.tab === 'canvas' ? ' on' : ''), onclick: () => switchTab('canvas') },
        ic('layout', 14), h('span', { class: 'r-txt' }, protoMode ? '原型方案' : '界面方案'), h('span', { class: 'r-num' }, String(protoMode ? pages.length : totalChg))
      ) : null,
      !protoMode ? h('button', { class: 'f-row' + (state.tab === 'flows' ? ' on' : ''), onclick: () => switchTab('flows') },
        ic('flow', 14), h('span', { class: 'r-txt' }, '流程变化'), h('span', { class: 'r-num' }, String(flows.length))
      ) : null,
      !protoMode ? h('button', { class: 'f-row' + (state.tab === 'backend' ? ' on' : ''), onclick: () => switchTab('backend') },
        ic('db', 14), h('span', { class: 'r-txt' }, '后端与数据'), h('span', { class: 'r-num' }, String(backend.length))
      ) : null,
      h('button', { class: 'f-row' + (state.tab === 'feedback' ? ' on' : ''), onclick: () => switchTab('feedback') },
        ic('inbox', 14), h('span', { class: 'r-txt' }, '反馈与决策'),
        h('span', { class: 'r-num' }, String(state.comments.length + state.editOps.length + (unanswered ? ` · ${unanswered}问` : '')))
      )
    );

    // Context-aware middle section: Outline for Flows / Backend; Changes | Assets for Canvas / Feedback
    const midKids = [];
    if (state.tab === 'flows') {
      midKids.push(h('div', { class: 'p-sec-h' }, h('span', null, `流程大纲 (${flows.length})`)));
      flows.forEach((fl, i) => {
        const isOn = state.pickedTarget && state.pickedTarget.kind === 'flow' && state.pickedTarget.flowId === fl.id;
        midKids.push(h('button', {
          class: 'f-row' + (isOn ? ' on' : ''),
          onclick: () => {
            selectDocTarget({ kind: 'flow', flowId: fl.id, stepId: '', label: fl.name || fl.id, sublabel: fl.note });
            const card = document.querySelector(`.doc-view [data-flow-card="${CSS.escape(fl.id)}"]`);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        },
          h('span', { class: 'chg-sq ' + (fl.change || 'modified') }, String(i + 1)),
          h('span', { class: 'r-txt' }, fl.name || fl.id),
          h('span', { class: 'r-num' }, `${(fl.steps || []).length}步`)
        ));
      });
    } else if (state.tab === 'backend') {
      const models = backend.filter((m) => m.kind === 'model');
      const svcs = backend.filter((m) => m.kind !== 'model');
      const pushMod = (m) => {
        const sp = splitModName(m.name || m.id);
        const isOn = state.pickedTarget && state.pickedTarget.kind === 'backend' && state.pickedTarget.modId === m.id;
        midKids.push(h('button', {
          class: 'f-row' + (isOn ? ' on' : ''),
          title: m.name || m.id,
          onclick: () => {
            selectDocTarget({ kind: 'backend', modId: m.id, itemId: '', label: m.name || m.id, sublabel: m.note });
            const card = document.querySelector(`.doc-view [data-be-card="${CSS.escape(m.id)}"]`);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        },
          h('span', { class: 'chg-sq ' + (m.change || 'modified') }, CHG_SYM[m.change] || '·'),
          h('span', { class: 'r-txt', style: 'font-family:var(--mono);font-size:11.5px' }, sp.nm),
          h('span', { class: 'r-num' }, String((m.items || []).length))
        ));
      };
      if (models.length) {
        midKids.push(h('div', { class: 'p-sec-h' }, h('span', null, `数据表 (${models.length})`)));
        models.forEach(pushMod);
      }
      if (svcs.length) {
        midKids.push(h('div', { class: 'p-sec-h', style: models.length ? 'margin-top:6px' : '' }, h('span', null, `服务与接口 (${svcs.length})`)));
        svcs.forEach(pushMod);
      }
    } else if (!hasUiPages()) {
      midKids.push(h('div', { class: 'p-sec-h' }, h('span', null, '变更范围')));
      midKids.push(h('div', { class: 'f-row', style: 'cursor:default;color:var(--text-3)' },
        ic('file-text', 13), h('span', { class: 'r-txt' }, '本方案无界面改动')
      ));
    } else if (protoMode) {
      const selProto = state.selectedPrototype;
      midKids.push(h('div', { class: 'p-sec-h' },
        h('span', null, `原型方案 (${pages.length})`),
        pages.length > 1 ? h('button', {
          class: 'proto-fit-btn',
          title: '缩放到同时查看全部方案 (⌘0)',
          onclick: () => { state.tab = 'canvas'; state.mode = 'canvas'; state.userMovedCam = false; render(); requestAnimationFrame(() => fitCanvas()); }
        }, ic('grid2', 11), '全览') : null
      ));
      pages.forEach((p, pi) => {
        const isOn = state.pageId === p.id;
        const isChosen = !!(selProto && selProto.mode === 'single' && selProto.pageId === p.id);
        const cmtCnt = state.comments.filter((x) => commentTouchesPage(x, p.id)).length;
        midKids.push(h('div', {
          class: 'f-row proto-nav-row' + (isOn ? ' on' : '') + (isChosen ? ' is-chosen' : ''),
          title: `${p.name || p.id} · 单击定位画板`,
          onclick: () => selectPrototypePage(p.id)
        },
          h('span', { class: 'proto-badge' }, prototypeBadge(p, pi)),
          h('span', { class: 'r-txt' }, p.name || p.id),
          h('span', { class: 'proto-row-end' },
            isChosen ? h('span', { class: 'proto-chosen-pill' }, '已选') : null,
            cmtCnt ? h('span', { class: 'proto-cmt-pill', title: `${cmtCnt} 条批注` }, ic('comment', 10), String(cmtCnt)) : null,
            h('button', {
              class: 'proto-play-btn',
              title: '1:1 交互预览此方案',
              onclick: (e) => { e.stopPropagation(); selectPrototypePage(p.id, { interact: true }); }
            }, ic('play', 10))
          )
        ));
      });
      if (pages.length > 1) {
        const chosenTxt = selectedPrototypeSummary();
        midKids.push(h('div', { class: 'proto-decide-box' },
          h('div', { class: 'proto-decide-h' },
            h('span', null, '选定最终方案'),
            chosenTxt ? h('span', { class: 'proto-decide-state on' }, chosenTxt) : h('span', { class: 'proto-decide-state' }, '待定')
          ),
          h('div', { class: 'proto-decide-grid' },
            ...pages.map((p, pi) => {
              const chosen = !!(selProto && selProto.mode === 'single' && selProto.pageId === p.id);
              const label = p.variant ? `方案 ${p.variant}` : `方案 ${pi + 1}`;
              return h('button', {
                class: 'proto-pick-btn' + (chosen ? ' on' : ''),
                title: p.name || label,
                onclick: () => choosePrototype(p.id)
              }, chosen ? ic('check', 11) : null, label);
            }),
            h('button', {
              class: 'proto-pick-btn' + (selProto && selProto.mode === 'hybrid' ? ' on' : ''),
              title: '融合多套方案的优点',
              onclick: () => choosePrototype('hybrid', { focus: false })
            }, selProto && selProto.mode === 'hybrid' ? ic('check', 11) : null, '组合')
          ),
          selProto ? h('input', {
            class: 'f-in proto-decide-note',
            placeholder: selProto.mode === 'hybrid' ? '说明组合方式（如 B 头部 + C 侧栏）…' : '可选：补充选择理由…',
            value: selProto.note || '',
            oninput: (e) => {
              state.selectedPrototype = Object.assign({}, state.selectedPrototype, { note: e.target.value });
              persist();
              if (state.tab === 'feedback') {
                const pre = document.getElementById('smyw-fb-out');
                if (pre) pre.value = buildFeedbackMarkdown();
              }
            }
          }) : null,
          LIVE_TOKEN ? h('button', {
            class: 'btn full' + (selProto ? ' pri' : ''),
            disabled: state.live.approved || !selProto,
            onclick: approvePlan
          }, state.live.approved ? `已确认 · ${chosenTxt || '方案'}` : (selProto ? `确认采用 · ${chosenTxt}` : '请先点选上方方案')) : h('button', {
            class: 'btn full' + (selProto ? ' pri' : ''),
            disabled: !selProto,
            onclick: copyFeedback
          }, selProto ? `复制选定结论 · ${chosenTxt}` : '请先点选上方方案')
        ));
      }
    } else {
      midKids.push(
        h('div', { class: 'f-seg' },
          h('button', { class: state.leftTab === 'changes' ? 'on' : '', onclick: () => { state.leftTab = 'changes'; renderLeftPanel(); } }, '改动'),
          h('button', { class: state.leftTab === 'assets' ? 'on' : '', onclick: () => { state.leftTab = 'assets'; renderLeftPanel(); } }, '资源')
        )
      );
      if (state.leftTab === 'assets') {
        // IME-safe search input — never rebuilds on oninput
        const searchIn = h('input', {
          class: 'f-in',
          placeholder: '搜索组件…',
          value: state.paletteQuery,
          oninput: (e) => { if (e.isComposing) return; state.paletteQuery = e.target.value; renderAssetsList(); },
          oncompositionend: (e) => { state.paletteQuery = e.target.value; renderAssetsList(); }
        });
        midKids.push(h('div', { class: 'search-wrap', style: 'margin-top:4px' }, ic('search', 13), searchIn));
        midKids.push(h('div', { id: 'smyw-assets-list', style: 'display:flex;flex-direction:column;gap:2px;margin-top:2px' }));
      } else {
        pages.forEach((p, pi) => {
          if (pages.length > 1) {
            midKids.push(h('button', {
              class: 'f-row',
              style: (pi > 0 ? 'margin-top:6px;' : '') + 'font-weight:600;color:var(--text-2)',
              title: '点击定位到此页面画板',
              onclick: () => {
                state.tab = 'canvas';
                state.pageId = p.id;
                render();
                requestAnimationFrame(() => focusArtboard(p.id, 'after', 0.45));
              }
            },
              ic('layout', 13),
              h('span', { class: 'r-txt' }, p.name || p.id),
              p.html ? h('span', { class: 'chg-tag added' }, '新页') : h('span', { class: 'r-num' }, String((p.changes || []).length))
            ));
          }
          (p.changes || []).forEach((c, idx) => {
            const ctype = c.type || 'modified';
            const cmtCnt = state.comments.filter((x) => (!x.kind || x.kind === 'node') && x.page === p.id && (x.changeId === c.id || x.selector === `[data-smyw-id="${c.id}"]`)).length;
            midKids.push(h('button', {
              class: 'f-row' + (state.selectedChangeId === c.id ? ' on' : ''),
              title: c.note ? `${c.title}\n${c.note}` : c.title,
              onclick: () => {
                state.tab = 'canvas';
                openTargetDrawer({ kind: 'node', side: 'after', page: p.id, changeId: c.id, selector: `[data-smyw-id="${c.id}"]`, label: c.title || c.id, sublabel: c.note });
                focusChange(c.id, p.id);
              }
            },
              h('span', { class: 'chg-sq ' + ctype }, String(idx + 1)),
              h('span', { class: 'r-txt' }, c.title || c.id),
              cmtCnt ? h('span', { class: 'r-num', style: 'display:inline-flex;align-items:center;gap:2px' }, ic('comment', 11), String(cmtCnt)) : null
            ));
          });
        });
      }
    }

    const histSec = state.editOps.length ? h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' },
        h('span', null, `画布修改 (${state.editOps.length})`),
        LIVE_CHAT ? h('button', {
          class: 'btn sm pri',
          onclick: () => { state.rightTab = 'agent'; setRightCollapsed(false); state.attachEdits = true; sendLiveChat('', { includeFeedback: false, forceEdits: true }); renderRightPanel(); }
        }, '发送') : null
      ),
      ...state.editOps.map((op) => {
        const orphan = state.orphanOpIds.includes(op.id);
        const opIc = op.op === 'text' ? 'type' : op.op === 'hide' ? 'eye-off' : op.op === 'insert' ? 'plus' : op.op === 'convert' ? 'modal' : 'pen';
        return h('div', { class: 'f-row', style: 'cursor:default', title: op.desc || op.id },
          orphan ? h('span', { style: 'color:var(--mod);display:grid;place-items:center' }, ic('alert', 13)) : ic(opIc, 13),
          h('span', { class: 'r-txt', style: orphan ? 'color:var(--text-2)' : '' }, op.desc || op.label || op.op),
          h('button', {
            class: 'r-del', title: '移除此条编辑',
            onclick: () => { pushUndo(); state.editOps = state.editOps.filter((x) => x.id !== op.id); persist(); syncDiskEdits(); replayAllEdits(); syncPanelsDomInPlace({ frameAdded: false }); syncFramesState(); render(); }
          }, ic('x', 12))
        );
      })
    ) : null;

    const scroll = h('div', { class: 'p-scroll' }, pagesSec, h('div', { class: 'p-sec' }, ...midKids), histSec);
    mount(panel, head, scroll);
    if (state.leftTab === 'assets') renderAssetsList();
    scroll.scrollTop = scrollPrev;
  }

  // ---- Floating Right Panel (Header + Design / Comment / Agent Tabs) ----
  function targetComments(tgt, multiList) {
    const list = Array.isArray(multiList) && multiList.length ? multiList : (tgt ? [tgt] : []);
    if (!list.length) return [];
    const k = (list[0].kind || 'node');
    return state.comments.filter((c) => {
      if ((c.kind || 'node') !== k) return false;
      if (k === 'node') {
        const cTargets = Array.isArray(c.targets) && c.targets.length ? c.targets : [c];
        return list.some((item) => cTargets.some((ct) => ct.page === item.page && ct.selector === item.selector && (ct.side || 'after') === (item.side || 'after')));
      }
      if (k === 'page') return c.page === tgt.page && (c.side || 'after') === (tgt.side || 'after');
      if (k === 'panel') return c.page === tgt.page && (c.panel || '') === (tgt.panel || '');
      if (k === 'flow') return c.flowId === tgt.flowId && c.stepId === tgt.stepId;
      if (k === 'backend') return c.modId === tgt.modId && (c.itemId || '') === (tgt.itemId || '');
      return false;
    });
  }

  function moveFlowStep(flowId, stepId, delta) {
    mutateFlows((fls) => {
      const fl = fls.find((x) => x.id === flowId);
      if (!fl || !Array.isArray(fl.steps)) return;
      const i = fl.steps.findIndex((s) => s.id === stepId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= fl.steps.length) return;
      const [it] = fl.steps.splice(i, 1);
      fl.steps.splice(j, 0, it);
    });
  }

  function deleteFlowStep(flowId, stepId) {
    const isOrig = origFlowStepExists(flowId, stepId);
    mutateFlows((fls) => {
      const fl = fls.find((x) => x.id === flowId);
      if (!fl || !Array.isArray(fl.steps)) return;
      const st = fl.steps.find((s) => s.id === stepId);
      if (!st) return;
      if (isOrig && st.change !== 'removed') {
        st.change = 'removed';
      } else if (!isOrig) {
        fl.steps = fl.steps.filter((s) => s.id !== stepId);
        if (state.pickedTarget && state.pickedTarget.stepId === stepId) state.pickedTarget = null;
      } else {
        // Restore if already marked removed and clicked again
        st.change = st.before ? 'modified' : 'unchanged';
      }
    });
  }

  function moveBackendItem(modId, itemId, delta) {
    mutateBackend((bs) => {
      const mod = bs.find((x) => x.id === modId);
      if (!mod || !Array.isArray(mod.items)) return;
      const i = mod.items.findIndex((it) => it.id === itemId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= mod.items.length) return;
      const [it] = mod.items.splice(i, 1);
      mod.items.splice(j, 0, it);
    });
  }

  function deleteBackendItem(modId, itemId) {
    const isOrig = origBackendItemExists(modId, itemId);
    mutateBackend((bs) => {
      const mod = bs.find((x) => x.id === modId);
      if (!mod || !Array.isArray(mod.items)) return;
      const it = mod.items.find((x) => x.id === itemId);
      if (!it) return;
      if (isOrig && it.change !== 'removed') {
        it.change = 'removed';
      } else if (!isOrig) {
        mod.items = mod.items.filter((x) => x.id !== itemId);
        if (state.pickedTarget && state.pickedTarget.itemId === itemId) state.pickedTarget = null;
      } else {
        it.change = it.before ? 'modified' : 'unchanged';
      }
    });
  }

  function renderFlowInspector(tgt) {
    const flows = effectiveFlows();
    const fl = flows.find((x) => x.id === tgt.flowId);
    if (!fl) return [h('div', { class: 'p-sec', style: 'color:var(--text-3)' }, '该流程已移除')];
    const secs = [];
    const steps = Array.isArray(fl.steps) ? fl.steps : [];

    // Flow-level header selected
    if (!tgt.stepId) {
      let nameVal = fl.name || '';
      let noteVal = fl.note || '';
      const commitFlow = (patchFn) => mutateFlows((fls) => {
        const f = fls.find((x) => x.id === fl.id);
        if (f) patchFn(f);
      });
      const delKey = 'flow:' + fl.id;
      const armed = state.deleteArmed === delKey;
      secs.push(h('div', { class: 'p-sec' },
        h('div', { style: 'display:flex;align-items:center;gap:6px' },
          ic('flow', 14),
          h('div', { style: 'flex:1;min-width:0;font:600 13px/18px var(--font)' }, '流程属性')
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '名称'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in', 'data-fk': 'flow-name', 'data-fk-main': '1', value: nameVal,
            oninput: (e) => { nameVal = e.target.value; },
            onblur: () => { if (nameVal.trim() && nameVal.trim() !== fl.name) commitFlow((f) => { f.name = nameVal.trim(); }); },
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '变更'),
          h('div', { class: 'prop-ctl f-seg' }, ['added', 'modified', 'removed', 'unchanged'].map((c) => h('button', {
            class: (fl.change || 'modified') === c ? 'on' : '',
            onclick: () => commitFlow((f) => { f.change = c; })
          }, CHG_LBL[c])))
        ),
        h('div', { class: 'prop-row', style: 'align-items:flex-start' },
          h('span', { class: 'prop-lbl', style: 'padding-top:6px' }, '说明'),
          h('div', { class: 'prop-ctl' }, h('textarea', {
            class: 'f-ta', 'data-fk': 'flow-note', placeholder: '流程改动背景说明…', value: noteVal,
            oninput: (e) => { noteVal = e.target.value; },
            onblur: () => { if (noteVal.trim() !== (fl.note || '')) commitFlow((f) => { f.note = noteVal.trim() || undefined; }); }
          }))
        )
      ));
      secs.push(h('div', { class: 'p-sec' },
        h('button', {
          class: 'btn full',
          onclick: () => {
            const lastActor = steps.length ? (steps[steps.length - 1].actor || 'backend') : 'user';
            state.composer = { scope: 'flow', id: fl.id, actor: lastActor, draft: '' };
            updateStageSlot(true);
            requestAnimationFrame(() => document.getElementById('fs-composer-in')?.focus());
          }
        }, ic('plus', 13), '添加步骤'),
        h('button', {
          class: 'btn full', style: armed ? 'color:#fff;background:var(--del)' : 'color:var(--del)',
          onclick: () => {
            if (!armed) { state.deleteArmed = delKey; renderRightPanel(); setTimeout(() => { if (state.deleteArmed === delKey) { state.deleteArmed = null; renderRightPanel(); } }, 3000); return; }
            state.deleteArmed = null;
            state.pickedTarget = null;
            mutateFlows((fls) => { const idx = fls.findIndex((x) => x.id === fl.id); if (idx >= 0) fls.splice(idx, 1); });
          }
        }, ic('trash', 13), armed ? '再次点击确认删除流程' : '删除此流程')
      ));
      return secs;
    }

    // Step-level inspector
    const idx = steps.findIndex((s) => s.id === tgt.stepId);
    const st = idx >= 0 ? steps[idx] : null;
    if (!st) return [h('div', { class: 'p-sec', style: 'color:var(--text-3)' }, '该步骤已移除')];
    const chg = st.change || 'unchanged';
    const cmtCnt = targetComments(tgt).length;
    const isOrig = origFlowStepExists(fl.id, st.id);

    const patchStep = (fn) => mutateFlows((fls) => {
      const f = fls.find((x) => x.id === fl.id);
      const s = f && (f.steps || []).find((x) => x.id === st.id);
      if (s) fn(s, f);
    });

    const jumpStep = (delta) => {
      const next = steps[(idx + delta + steps.length) % steps.length];
      if (!next) return;
      selectDocTarget({ kind: 'flow', flowId: fl.id, stepId: next.id, label: `${fl.name || fl.id} · 步骤`, sublabel: next.text });
      document.querySelector(`.doc-view [data-sk="flow:${CSS.escape(fl.id)}:${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    };

    secs.push(h('div', { class: 'p-sec' },
      steps.length > 1 ? h('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:4px' },
        h('button', { class: 'ic-btn', title: '上一步', onclick: () => jumpStep(-1) }, ic('chevron-left', 15)),
        h('span', { style: 'font:500 11px/16px var(--font);color:var(--text-2)' }, `步骤 ${idx + 1} / ${steps.length}`),
        h('button', { class: 'ic-btn', title: '下一步', onclick: () => jumpStep(1) }, ic('chevron-right', 15))
      ) : null,
      h('div', { style: 'font:600 12.5px/18px var(--font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: fl.name }, fl.name || fl.id),
      h('div', { class: 'prop-row', style: 'margin-top:4px' },
        h('span', { class: 'prop-lbl' }, '变更'),
        h('div', { class: 'prop-ctl f-seg' }, ['added', 'modified', 'removed', 'unchanged'].map((c) => h('button', {
          class: chg === c ? 'on' : '',
          onclick: () => patchStep((s) => {
            if (c === 'modified' && !s.before) s.before = { text: s.text || '' };
            s.change = c;
          })
        }, CHG_LBL[c])))
      ),
      h('div', { class: 'prop-row', style: 'align-items:flex-start' },
        h('span', { class: 'prop-lbl', style: 'padding-top:5px' }, '角色'),
        h('div', { class: 'prop-ctl a-pick' }, ['user', 'frontend', 'backend', 'db', 'system'].map((a) => h('button', {
          class: (st.actor || 'system') === a ? 'on' : '',
          style: `--ac:var(--a-${a})`,
          onclick: () => patchStep((s) => {
            if (isOrig && s.change === 'unchanged') { if (!s.before) s.before = { text: s.text || '', actor: s.actor }; s.change = 'modified'; }
            s.actor = a;
          })
        }, ACTORS[a])))
      )
    ));

    let txtVal = st.text || '';
    let beforeVal = (st.before && st.before.text) || '';
    let fnVal = st.fn || '';
    let noteVal = st.note || '';
    const apiSuggestions = effectiveBackend().flatMap((m) => (m.items || []).filter((x) => x.kind === 'api' || x.kind === 'function').map((x) => x.name)).filter(Boolean);
    const dlId = 'smyw-fn-list';

    const commitText = () => {
      const v = txtVal.trim();
      if (!v || v === (st.text || '')) return;
      patchStep((s) => {
        if (isOrig && s.change === 'unchanged') { if (!s.before) s.before = { text: s.text || '' }; s.change = 'modified'; }
        s.text = v;
      });
    };

    secs.push(h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' }, h('span', null, '步骤说明')),
      h('textarea', {
        class: 'f-ta', 'data-fk': 'st-text', 'data-fk-main': '1', placeholder: '描述此步骤发生的事情…', value: txtVal,
        oninput: (e) => { txtVal = e.target.value; },
        onblur: commitText,
        onkeydown: (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); commitText(); } }
      }),
      (chg === 'modified' || chg === 'removed') ? h('div', { style: 'display:flex;flex-direction:column;gap:4px;margin-top:4px' },
        h('div', { class: 'p-sec-h' }, h('span', null, '改动前说明')),
        h('textarea', {
          class: 'f-ta', 'data-fk': 'st-before', placeholder: '改动前的做法（留空则不对比）…', value: beforeVal,
          oninput: (e) => { beforeVal = e.target.value; },
          onblur: () => {
            const v = beforeVal.trim();
            if (v === ((st.before && st.before.text) || '')) return;
            patchStep((s) => {
              if (!v) { if (s.before) delete s.before.text; }
              else { if (!s.before) s.before = {}; s.before.text = v; }
            });
          }
        })
      ) : null,
      h('div', { class: 'prop-row', style: 'margin-top:4px' },
        h('span', { class: 'prop-lbl' }, '接口'),
        h('div', { class: 'prop-ctl' },
          h('input', {
            class: 'f-in ins-mono', 'data-fk': 'st-fn', list: dlId, placeholder: '函数名或 POST /api/...', value: fnVal,
            oninput: (e) => { fnVal = e.target.value; },
            onblur: () => { if (fnVal.trim() !== (st.fn || '')) patchStep((s) => { s.fn = fnVal.trim() || undefined; }); },
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }),
          h('datalist', { id: dlId }, ...apiSuggestions.map((nm) => h('option', { value: nm })))
        )
      ),
      h('div', { class: 'prop-row', style: 'align-items:flex-start' },
        h('span', { class: 'prop-lbl', style: 'padding-top:6px' }, '备注'),
        h('div', { class: 'prop-ctl' }, h('textarea', {
          class: 'f-ta', 'data-fk': 'st-note', style: 'min-height:48px', placeholder: '补充说明或替代原因…', value: noteVal,
          oninput: (e) => { noteVal = e.target.value; },
          onblur: () => { if (noteVal.trim() !== (st.note || '')) patchStep((s) => { s.note = noteVal.trim() || undefined; }); }
        }))
      )
    ));

    // Page & Change jump picker
    const pages = PLAN.pages || [];
    const curPg = pages.find((p) => p.id === (st.page || state.pageId)) || pages[0];
    const chgOpts = curPg && Array.isArray(curPg.changes) ? curPg.changes : [];
    secs.push(h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' }, h('span', null, '关联界面定位')),
      h('select', {
        class: 'f-sel',
        onchange: (e) => patchStep((s) => { s.target = e.target.value || undefined; if (e.target.value && curPg) s.page = curPg.id; })
      },
        h('option', { value: '', selected: !st.target }, '不关联界面改动'),
        ...chgOpts.map((c) => h('option', { value: c.id, selected: st.target === c.id }, c.title || c.id))
      ),
      (st.target || st.page) ? h('button', {
        class: 'btn full',
        onclick: () => focusChange(st.target, st.page || state.pageId)
      }, ic('arrow-up-right', 13), '在画布中定位') : null
    ));

    // Order & Actions
    secs.push(h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' }, h('span', null, '顺序与操作')),
      h('div', { style: 'display:flex;gap:4px' },
        h('button', { class: 'ic-btn', disabled: idx === 0, title: '上移 (⌥↑)', onclick: () => moveFlowStep(fl.id, st.id, -1) }, ic('arrow-up', 14)),
        h('button', { class: 'ic-btn', disabled: idx === steps.length - 1, title: '下移 (⌥↓)', onclick: () => moveFlowStep(fl.id, st.id, 1) }, ic('arrow-down', 14)),
        h('button', {
          class: 'ic-btn', title: '复制步骤',
          onclick: () => {
            const nid = 'st-' + Date.now().toString(36);
            mutateFlows((fls) => {
              const f = fls.find((x) => x.id === fl.id);
              if (!f) return;
              const copy = deepClone(st);
              copy.id = nid; copy.change = 'added'; delete copy.before;
              f.steps.splice(idx + 1, 0, copy);
            });
            selectDocTarget({ kind: 'flow', flowId: fl.id, stepId: nid, label: `${fl.name} · 步骤` });
          }
        }, ic('copy', 14)),
        h('div', { class: 'spacer' }),
        h('button', {
          class: 'ic-btn danger', title: isOrig ? (chg === 'removed' ? '恢复步骤' : '标记删除 (⌫)') : '删除步骤 (⌫)',
          onclick: () => deleteFlowStep(fl.id, st.id)
        }, ic(isOrig && chg === 'removed' ? 'rotate' : 'trash', 14))
      ),
      h('button', {
        class: 'btn full', style: 'margin-top:4px',
        onclick: () => { state.rightTab = 'comment'; renderRightPanel(); }
      }, ic('comment', 13), cmtCnt ? `查看 / 写批注 (${cmtCnt})` : '写批注 (C)')
    ));

    return secs;
  }

  function renderBackendInspector(tgt) {
    const backend = effectiveBackend();
    const mod = backend.find((x) => x.id === tgt.modId);
    if (!mod) return [h('div', { class: 'p-sec', style: 'color:var(--text-3)' }, '该模块已移除')];
    const secs = [];
    const items = Array.isArray(mod.items) ? mod.items : [];
    const isModel = mod.kind === 'model';

    // Module-level inspector
    if (!tgt.itemId) {
      const sp = splitModName(mod.name || '');
      let nmVal = sp.nm, zhVal = sp.zh, noteVal = mod.note || '';
      const commitMod = (fn) => mutateBackend((bs) => { const m = bs.find((x) => x.id === mod.id); if (m) fn(m); });
      const saveName = () => {
        const joined = zhVal.trim() ? `${nmVal.trim()}（${zhVal.trim()}）` : nmVal.trim();
        if (joined && joined !== mod.name) commitMod((m) => { m.name = joined; });
      };
      const delKey = 'be:' + mod.id;
      const armed = state.deleteArmed === delKey;
      secs.push(h('div', { class: 'p-sec' },
        h('div', { style: 'display:flex;align-items:center;gap:6px' },
          ic(isModel ? 'table' : 'server', 14),
          h('div', { style: 'font:600 13px/18px var(--font)' }, isModel ? '数据表属性' : '服务属性')
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '标识'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'mod-nm', 'data-fk-main': '1', value: nmVal,
            oninput: (e) => { nmVal = e.target.value; }, onblur: saveName,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '中文名'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in', 'data-fk': 'mod-zh', placeholder: '可选中文名称…', value: zhVal,
            oninput: (e) => { zhVal = e.target.value; }, onblur: saveName,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '类型'),
          h('div', { class: 'prop-ctl f-seg' }, [['model', '数据表'], ['service', '服务'], ['job', '任务']].map(([k, l]) => h('button', {
            class: (mod.kind || 'service') === k ? 'on' : '',
            onclick: () => commitMod((m) => { m.kind = k; })
          }, l)))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '变更'),
          h('div', { class: 'prop-ctl f-seg' }, ['added', 'modified', 'removed', 'unchanged'].map((c) => h('button', {
            class: (mod.change || 'modified') === c ? 'on' : '',
            onclick: () => commitMod((m) => { m.change = c; })
          }, CHG_LBL[c])))
        ),
        h('div', { class: 'prop-row', style: 'align-items:flex-start' },
          h('span', { class: 'prop-lbl', style: 'padding-top:6px' }, '说明'),
          h('div', { class: 'prop-ctl' }, h('textarea', {
            class: 'f-ta', 'data-fk': 'mod-note', placeholder: '模块职责与变更目的…', value: noteVal,
            oninput: (e) => { noteVal = e.target.value; },
            onblur: () => { if (noteVal.trim() !== (mod.note || '')) commitMod((m) => { m.note = noteVal.trim() || undefined; }); }
          }))
        )
      ));
      secs.push(h('div', { class: 'p-sec' },
        h('button', {
          class: 'btn full',
          onclick: () => {
            state.composer = isModel
              ? { scope: 'mod', id: mod.id, kind: 'field', col: '', type: 'VARCHAR(64)', cons: '' }
              : { scope: 'mod', id: mod.id, kind: 'api', method: 'POST', path: '/api/' };
            updateStageSlot(true);
            requestAnimationFrame(() => document.getElementById('tb-composer-in')?.focus());
          }
        }, ic('plus', 13), isModel ? '添加字段' : '添加接口'),
        h('button', {
          class: 'btn full', style: armed ? 'color:#fff;background:var(--del)' : 'color:var(--del)',
          onclick: () => {
            if (!armed) { state.deleteArmed = delKey; renderRightPanel(); setTimeout(() => { if (state.deleteArmed === delKey) { state.deleteArmed = null; renderRightPanel(); } }, 3000); return; }
            state.deleteArmed = null;
            state.pickedTarget = null;
            mutateBackend((bs) => { const idx = bs.findIndex((x) => x.id === mod.id); if (idx >= 0) bs.splice(idx, 1); });
          }
        }, ic('trash', 13), armed ? '再次点击确认删除' : (isModel ? '删除此数据表' : '删除此服务'))
      ));
      return secs;
    }

    // Item-level inspector
    const idx = items.findIndex((x) => x.id === tgt.itemId);
    const it = idx >= 0 ? items[idx] : null;
    if (!it) return [h('div', { class: 'p-sec', style: 'color:var(--text-3)' }, '该条目已移除')];
    const chg = it.change || 'unchanged';
    const isOrig = origBackendItemExists(mod.id, it.id);
    const cmtCnt = targetComments(tgt).length;
    const parsed = parseItem(it);

    const patchItem = (fn) => mutateBackend((bs) => {
      const m = bs.find((x) => x.id === mod.id);
      const item = m && (m.items || []).find((x) => x.id === it.id);
      if (item) fn(item, m);
    });

    const jumpItem = (delta) => {
      const next = items[(idx + delta + items.length) % items.length];
      if (!next) return;
      selectDocTarget({ kind: 'backend', modId: mod.id, itemId: next.id, label: `${mod.name} · ${next.name}`, sublabel: next.note });
      document.querySelector(`.doc-view [data-sk="be:${CSS.escape(mod.id)}:${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    };

    const commitName = (nextName) => {
      const v = String(nextName || '').trim();
      if (!v || v === (it.name || '')) return;
      patchItem((item) => {
        if (isOrig && item.change === 'unchanged') { if (!item.before) item.before = { name: item.name || '' }; item.change = 'modified'; }
        else if (isOrig && item.change === 'modified' && (!item.before || !item.before.name)) { if (!item.before) item.before = {}; item.before.name = item.name || ''; }
        item.name = v;
      });
    };

    secs.push(h('div', { class: 'p-sec' },
      items.length > 1 ? h('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:4px' },
        h('button', { class: 'ic-btn', title: '上一项', onclick: () => jumpItem(-1) }, ic('chevron-left', 15)),
        h('span', { style: 'font:500 11px/16px var(--font);color:var(--text-2)' }, `${isModel ? '字段' : '接口'} ${idx + 1} / ${items.length}`),
        h('button', { class: 'ic-btn', title: '下一项', onclick: () => jumpItem(1) }, ic('chevron-right', 15))
      ) : null,
      h('div', { style: 'font:600 12.5px/18px var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: mod.name }, splitModName(mod.name || mod.id).nm),
      h('div', { class: 'prop-row', style: 'margin-top:4px' },
        h('span', { class: 'prop-lbl' }, '变更'),
        h('div', { class: 'prop-ctl f-seg' }, ['added', 'modified', 'removed', 'unchanged'].map((c) => h('button', {
          class: chg === c ? 'on' : '',
          onclick: () => patchItem((item) => {
            if (c === 'modified' && !item.before) item.before = { name: item.name || '' };
            item.change = c;
          })
        }, CHG_LBL[c])))
      )
    ));

    // Structured definition editor by kind
    const defSec = [h('div', { class: 'p-sec-h' }, h('span', null, '定义'))];
    if (it.kind === 'api') {
      let mthVal = parsed.method || 'GET';
      let pathVal = parsed.path || '';
      const saveApi = () => commitName(`${mthVal} ${pathVal.trim()}`);
      defSec.push(
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '方法'),
          h('div', { class: 'prop-ctl' }, h('select', {
            class: 'f-sel ins-mono',
            onchange: (e) => { mthVal = e.target.value; saveApi(); }
          }, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => h('option', { value: m, selected: m === mthVal }, m))))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '路径'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-path', 'data-fk-main': '1', value: pathVal,
            oninput: (e) => { pathVal = e.target.value; }, onblur: saveApi,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        )
      );
    } else if (it.kind === 'config') {
      let kVal = parsed.path || '', vVal = parsed.value || '';
      const saveCfg = () => commitName(vVal.trim() ? `${kVal.trim()} = ${vVal.trim()}` : kVal.trim());
      defSec.push(
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '配置键'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-k', 'data-fk-main': '1', value: kVal,
            oninput: (e) => { kVal = e.target.value; }, onblur: saveCfg,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '值'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-v', value: vVal,
            oninput: (e) => { vVal = e.target.value; }, onblur: saveCfg,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        )
      );
    } else if (isModel && it.kind !== 'index') {
      let colVal = parsed.col || '', typVal = parsed.type || '', consVal = (parsed.cons || []).join(' ');
      const saveField = () => commitName(joinField({ col: colVal, type: typVal, cons: consVal }));
      defSec.push(
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '字段名'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-col', 'data-fk-main': '1', value: colVal,
            oninput: (e) => { colVal = e.target.value; }, onblur: saveField,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '类型'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-typ', value: typVal,
            oninput: (e) => { typVal = e.target.value; }, onblur: saveField,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '约束'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-cons', placeholder: 'PK / NOT NULL / UNIQUE', value: consVal,
            oninput: (e) => { consVal = e.target.value; }, onblur: saveField,
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
          }))
        )
      );
    } else {
      let rawVal = it.name || '';
      defSec.push(
        h('input', {
          class: 'f-in ins-mono', 'data-fk': 'be-raw', 'data-fk-main': '1', value: rawVal,
          oninput: (e) => { rawVal = e.target.value; }, onblur: () => commitName(rawVal),
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }
        })
      );
    }

    let beforeNameVal = (it.before && it.before.name) || '';
    let noteVal = it.note || '';
    let beforeNoteVal = (it.before && it.before.note) || '';
    if (chg === 'modified') {
      defSec.push(
        h('div', { class: 'prop-row', style: 'margin-top:2px' },
          h('span', { class: 'prop-lbl' }, '改动前'),
          h('div', { class: 'prop-ctl' }, h('input', {
            class: 'f-in ins-mono', 'data-fk': 'be-bname', placeholder: '旧定义（可选）…', value: beforeNameVal,
            oninput: (e) => { beforeNameVal = e.target.value; },
            onblur: () => {
              const v = beforeNameVal.trim();
              if (v === ((it.before && it.before.name) || '')) return;
              patchItem((item) => { if (!item.before) item.before = {}; if (v) item.before.name = v; else delete item.before.name; });
            }
          }))
        )
      );
    }
    defSec.push(
      h('div', { class: 'prop-row', style: 'align-items:flex-start;margin-top:2px' },
        h('span', { class: 'prop-lbl', style: 'padding-top:6px' }, '说明'),
        h('div', { class: 'prop-ctl' }, h('textarea', {
          class: 'f-ta', 'data-fk': 'be-note', style: 'min-height:48px', placeholder: '字段或接口用途说明…', value: noteVal,
          oninput: (e) => { noteVal = e.target.value; },
          onblur: () => { if (noteVal.trim() !== (it.note || '')) patchItem((item) => { item.note = noteVal.trim() || undefined; }); }
        }))
      )
    );
    if (chg === 'modified') {
      defSec.push(
        h('div', { class: 'prop-row', style: 'align-items:flex-start' },
          h('span', { class: 'prop-lbl', style: 'padding-top:6px' }, '旧说明'),
          h('div', { class: 'prop-ctl' }, h('textarea', {
            class: 'f-ta', 'data-fk': 'be-bnote', style: 'min-height:42px', placeholder: '改动前说明（可选）…', value: beforeNoteVal,
            oninput: (e) => { beforeNoteVal = e.target.value; },
            onblur: () => {
              const v = beforeNoteVal.trim();
              if (v === ((it.before && it.before.note) || '')) return;
              patchItem((item) => { if (!item.before) item.before = {}; if (v) item.before.note = v; else delete item.before.note; });
            }
          }))
        )
      );
    }
    secs.push(h('div', { class: 'p-sec' }, ...defSec));

    secs.push(h('div', { class: 'p-sec' },
      h('div', { class: 'p-sec-h' }, h('span', null, '顺序与操作')),
      h('div', { style: 'display:flex;gap:4px' },
        h('button', { class: 'ic-btn', disabled: idx === 0, title: '上移 (⌥↑)', onclick: () => moveBackendItem(mod.id, it.id, -1) }, ic('arrow-up', 14)),
        h('button', { class: 'ic-btn', disabled: idx === items.length - 1, title: '下移 (⌥↓)', onclick: () => moveBackendItem(mod.id, it.id, 1) }, ic('arrow-down', 14)),
        h('button', {
          class: 'ic-btn', title: '复制条目',
          onclick: () => {
            const nid = 'bi-' + Date.now().toString(36);
            mutateBackend((bs) => {
              const m = bs.find((x) => x.id === mod.id);
              if (!m) return;
              const copy = deepClone(it);
              copy.id = nid; copy.change = 'added'; delete copy.before;
              m.items.splice(idx + 1, 0, copy);
            });
            selectDocTarget({ kind: 'backend', modId: mod.id, itemId: nid, label: `${mod.name} · ${it.name}` });
          }
        }, ic('copy', 14)),
        h('div', { class: 'spacer' }),
        h('button', {
          class: 'ic-btn danger', title: isOrig ? (chg === 'removed' ? '恢复条目' : '标记删除 (⌫)') : '删除条目 (⌫)',
          onclick: () => deleteBackendItem(mod.id, it.id)
        }, ic(isOrig && chg === 'removed' ? 'rotate' : 'trash', 14))
      ),
      h('button', {
        class: 'btn full', style: 'margin-top:4px',
        onclick: () => { state.rightTab = 'comment'; renderRightPanel(); }
      }, ic('comment', 13), cmtCnt ? `查看 / 写批注 (${cmtCnt})` : '写批注 (C)')
    ));

    return secs;
  }

  function renderDesignTab() {
    const ed = state.editSelected;
    const tgt = state.pickedTarget;
    const allChg = allChangeEntries();
    const curChgIdx = (tgt && tgt.changeId) ? allChg.findIndex((x) => x.change.id === tgt.changeId) : -1;
    const secs = [];

    // Context-specific inspectors for Flows & Backend!
    if (!ed && tgt && tgt.kind === 'flow') return renderFlowInspector(tgt);
    if (!ed && tgt && tgt.kind === 'backend') return renderBackendInspector(tgt);

    // Tab-aware Empty States
    if (!ed && !tgt) {
      if (state.tab === 'flows') {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, '角色轨道图例')),
          h('div', { class: 'legend-list' }, ['user', 'frontend', 'backend', 'db', 'system'].map((a) => h('span', { class: 'legend-pill' },
            h('span', { class: 'actor-dot', style: `--ac:var(--a-${a})` }), ACTORS[a]
          )))
        ));
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, '差异标记')),
          h('div', { class: 'legend-list' },
            h('span', { class: 'chg-tag added' }, '+ 新增'),
            h('span', { class: 'chg-tag modified' }, '~ 修改'),
            h('span', { class: 'chg-tag removed' }, '− 删除')
          )
        ));
        secs.push(h('div', { class: 'p-sec', style: 'color:var(--text-3);font-size:11px;line-height:1.6' },
          '点击任意流程步骤可在此直接修改文案、角色、关联接口或排序；键盘 ↑↓ 切换步骤，Enter 聚焦编辑，C 写批注。'
        ));
        return secs;
      }
      if (state.tab === 'backend') {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, 'HTTP 方法与约束')),
          h('div', { class: 'legend-list' },
            ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => h('span', { class: 'mth ' + m.toLowerCase(), style: 'padding:0 6px' }, m)),
            h('span', { class: 'cn pk' }, 'PK'),
            h('span', { class: 'cn idx' }, 'INDEX')
          )
        ));
        secs.push(h('div', { class: 'p-sec', style: 'color:var(--text-3);font-size:11px;line-height:1.6' },
          '点击任意数据表字段或接口行可在此直接编辑定义与说明；首次修改原有条目会自动保留改动前对比。'
        ));
        return secs;
      }
      if (state.tab === 'spec') {
        const picked = specPickDetail();
        if (picked) secs.push(picked);
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, 'Spec 合同状态')),
          h('div', { class: 'f-row', style: 'cursor:default' },
            h('span', { class: 's-dot ' + (SPEC.available ? 'done' : 'prototype') }),
            h('span', { class: 'r-txt' }, SPEC.available ? '已载入 Spec 原文' : '未找到 Spec 原文')
          ),
          SPEC.available ? h('div', { class: 'f-row', style: 'cursor:default' },
            h('span', { class: 'r-txt' }, [
              ...(SPEC.businessFlow?.status !== 'omitted' ? [`${(SPEC.transitions || []).length} 转移`, `${(SPEC.rules || []).length} 规则`] : (SPEC.rules?.length ? [`${SPEC.rules.length} 规则`] : [])),
              `${(SPEC.scenarios || []).length} 场景`,
            ].join(' · '))
          ) : null
        ));
        secs.push(h('div', { class: 'p-sec', style: 'color:var(--text-3);font-size:11px;line-height:1.6' },
          '此视图只读。请在「反馈与决策」中提交意见或确认方案。'
        ));
        return secs;
      }
      if (state.tab === 'feedback') {
        const qs = Array.isArray(PLAN.questions) ? PLAN.questions : [];
        const unanswered = qs.filter((q) => !state.answers[q.id]);
        const mustCnt = state.comments.filter((c) => c.severity === '必须改').length;
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, '导出检查清单')),
          h('div', { class: 'f-row', style: 'cursor:default' },
            h('span', { class: 's-dot ' + (unanswered.length ? 'prototype' : 'done') }),
            h('span', { class: 'r-txt' }, unanswered.length ? `还有 ${unanswered.length} 个待确认问题` : '全部待确认问题已决定')
          ),
          h('div', { class: 'f-row', style: 'cursor:default' },
            h('span', { class: 'sev-dot must' }),
            h('span', { class: 'r-txt' }, `${mustCnt} 条「必须改」批注 · ${state.editOps.length} 处画布修改`)
          ),
          unanswered.length ? h('button', {
            class: 'btn full', style: 'margin-top:4px',
            onclick: () => document.querySelector(`[data-dq="${CSS.escape(unanswered[0].id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }, '跳到第一个未答问题') : null
        ));
        return secs;
      }

      if (PLAN.summary) {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, '方案概要')),
          h('div', { style: 'color:var(--text-2);line-height:1.6' }, PLAN.summary)
        ));
      }
      const qs = Array.isArray(PLAN.questions) ? PLAN.questions : [];
      if (qs.length) {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, `待确认问题 (${qs.length})`)),
          ...qs.map((q) => h('div', { class: 'q-item' },
            h('div', { class: 'q-q' }, q.q),
            h('div', { class: 'q-opts' }, (q.options || []).map((opt) => h('button', {
              class: 'q-opt' + (state.answers[q.id] === opt ? ' on' : ''),
              onclick: () => { pushUndo(); state.answers[q.id] = state.answers[q.id] === opt ? '' : opt; persist(); renderLeftPanel(); renderRightPanel(); }
            }, opt)))
          ))
        ));
      }
      const auditIssues = isPrototypeMode() ? [] : Object.values(state.styleAudit).flat();
      if (auditIssues.length) {
        const dedup = [];
        const seenCls = new Set();
        auditIssues.forEach((it) => { if (!seenCls.has(it.cls)) { seenCls.add(it.cls); dedup.push(it); } });
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' },
            h('span', { style: 'color:#A66000;display:inline-flex;align-items:center;gap:4px' }, ic('alert', 12), `样式自检 (${dedup.length})`),
            LIVE_CHAT ? h('button', {
              class: 'btn sm',
              onclick: () => {
                const lines = dedup.map((x) => `.${x.cls}` + (x.suggestions && x.suggestions.length ? `（建议改为 ${x.suggestions.map((s) => '.' + s).join(' 或 ')}）` : ''));
                state.rightTab = 'agent';
                sendLiveChat('样式自检发现以下未命中任何样式表的类名，请修复为项目真实类名：\n' + lines.join('\n'), { includeFeedback: false });
                renderRightPanel();
              }
            }, '让 Agent 修复') : null
          ),
          ...dedup.map((it) => h('div', { class: 'cmt-item', style: 'border-left:2.5px solid var(--mod)' },
            h('div', { style: 'font:600 11.5px/16px var(--mono);color:#A66000' }, '.' + it.cls),
            h('div', { style: 'font:400 11px/15px var(--font);color:var(--text-2)' },
              it.suggestions && it.suggestions.length
                ? `相近真实类名：${it.suggestions.map((s) => '.' + s).join(' / ')}`
                : '当前页面样式表中无此定义'
            )
          ))
        ));
      }
      secs.push(h('div', { class: 'p-sec', style: 'color:var(--text-3);font-size:11px;line-height:1.6' },
        '点击画板或弹窗顶部的标题可选中整个页面/面板；点击画板内任意元素可直接编辑或定位给 Agent；双指滑动、拖拽空白处或按住空格可平移画布。'
      ));
      return secs;
    }

    // Whole Page Frame Inspector
    if (!ed && tgt && tgt.kind === 'page') {
      const pg = (PLAN.pages || []).find((x) => x.id === tgt.page);
      const w = pg ? Math.max(960, Number(pg.viewport) || 1400) : 1400;
      const ht = (pg && state.artboardHeights[pg.id]) || (pg && Number(pg.height)) || 960;
      const chgs = pg && Array.isArray(pg.changes) ? pg.changes : [];
      const panels = pg ? effectivePanels(pg) : [];
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, '页面画板'), h('span', { style: 'font-weight:400;color:var(--text-3)' }, `${w} × ${ht}`)),
        h('div', { style: 'display:flex;align-items:center;gap:6px' },
          ic('layout', 14),
          h('div', { style: 'flex:1;min-width:0;font:600 13px/18px var(--font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: tgt.label }, tgt.label)
        ),
        tgt.sublabel ? h('div', { style: 'font:400 11px/15px var(--mono);color:var(--text-3)' }, tgt.sublabel) : null,
        h('div', { style: 'display:flex;flex-direction:column;gap:6px;margin-top:6px' },
          LIVE_CHAT ? h('button', { class: 'btn pri full', onclick: () => { state.rightTab = 'agent'; renderRightPanel(); } }, ic('bot', 14), '让 Agent 调整整页') : null,
          h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px' },
            h('button', { class: 'btn', onclick: () => { state.rightTab = 'comment'; renderRightPanel(); } }, ic('comment', 13), '批注页面'),
            h('button', { class: 'btn', onclick: () => focusArtboard(tgt.page, tgt.side || 'after') }, ic('search', 13), '居中聚焦')
          ),
          h('button', { class: 'btn full', onclick: () => { state.pageId = tgt.page; state.interactSide = tgt.side === 'before' ? 'before' : 'after'; setMode('interact'); } }, ic('play', 13), '1:1 交互预览此页面')
        )
      ));
      if (chgs.length) {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, `页面改动 (${chgs.length})`)),
          ...chgs.map((c, idx) => h('button', {
            class: 'f-row',
            onclick: () => focusChange(c.id, pg.id, null, { pan: true, duration: 3000, label: c.title || c.id })
          }, h('span', { class: 'r-badge ' + (c.type || 'modified') }, String(idx + 1)), h('span', { class: 'r-txt' }, c.title || c.id)))
        ));
      }
      if (panels.length) {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, `关联弹窗 / 抽屉 (${panels.length})`)),
          ...panels.map((pn) => h('button', {
            class: 'f-row',
            onclick: () => {
              const kindLbl = PANEL_KIND_LBL[pn.kind] || '面板';
              selectCanvasFrame({ kind: 'panel', side: 'after', page: pg.id, panel: pn.id, changeId: pn.from || null, selector: pn.extract || `[data-smyw-panel="${pn.id}"]`, label: `${kindLbl} · ${pn.name || pn.id}`, sublabel: pn.note || pn.triggerLabel || '' });
              const world = document.getElementById('cv-world');
              const node = world && world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
              if (world && node) { const off = worldOffsetOf(node, world); centerWorldPoint(off.x + node.offsetWidth / 2, off.y + node.offsetHeight / 2); }
            }
          }, ic(pn.kind === 'drawer' ? 'drawer' : 'modal', 13), h('span', { class: 'r-txt' }, pn.name || pn.id)))
        ));
      }
      return secs;
    }

    // Whole Secondary Panel Frame Inspector (Modal / Drawer)
    if (!ed && tgt && tgt.kind === 'panel') {
      const pg = (PLAN.pages || []).find((x) => x.id === tgt.page);
      const pn = pg ? effectivePanels(pg).find((x) => x.id === tgt.panel) : null;
      const kindLbl = (pn && PANEL_KIND_LBL[pn.kind]) || '面板';
      const w = pn ? Math.max(300, Math.min(780, Number(pn.width) || 440)) : 440;
      const ht = (pn && state.panelHeights[`${tgt.page}:${pn.id}`]) || (pn && Number(pn.height)) || 240;
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, `${kindLbl}画板`), h('span', { style: 'font-weight:400;color:var(--text-3)' }, `${w} × ${ht}`)),
        h('div', { style: 'display:flex;align-items:center;gap:6px' },
          ic(pn && pn.kind === 'drawer' ? 'drawer' : 'modal', 14),
          h('div', { style: 'flex:1;min-width:0;font:600 13px/18px var(--font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: tgt.label }, tgt.label)
        ),
        pn && pn.triggerLabel ? h('div', { style: 'font-size:11.5px;color:var(--accent);margin-top:2px' }, `触发方式：${pn.triggerLabel}`) : null,
        pn && pn.note ? h('div', { style: 'font-size:11.5px;color:var(--text-2);line-height:1.5;margin-top:2px' }, pn.note) : null,
        h('div', { style: 'display:flex;flex-direction:column;gap:6px;margin-top:8px' },
          LIVE_CHAT ? h('button', { class: 'btn pri full', onclick: () => { state.rightTab = 'agent'; renderRightPanel(); } }, ic('bot', 14), `让 Agent 调整此${kindLbl}`) : null,
          pn ? h('button', {
            class: 'btn full',
            onclick: () => {
              const world = document.getElementById('cv-world');
              const dstNode = world && world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
              if (!world || !dstNode) return;
              const dstOff = worldOffsetOf(dstNode, world);
              const inv = state.cam ? (1 / Math.max(0.15, state.cam.k)) : 1;
              startWireRelink(pg, pn, dstOff.x - 4 * inv, dstOff.y + Math.min(56, Math.round(dstNode.offsetHeight / 2)), null, true);
            }
          }, ic('arrow-up-right', 13), '重新指定触发按钮') : null,
          h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px' },
            h('button', { class: 'btn', onclick: () => { state.rightTab = 'comment'; renderRightPanel(); } }, ic('comment', 13), `批注${kindLbl}`),
            h('button', {
              class: 'btn',
              onclick: () => {
                const world = document.getElementById('cv-world');
                const node = world && world.querySelector(`[data-panel-id="${CSS.escape(tgt.panel)}"]`);
                if (world && node) { const off = worldOffsetOf(node, world); centerWorldPoint(off.x + node.offsetWidth / 2, off.y + node.offsetHeight / 2); }
              }
            }, ic('search', 13), '居中聚焦')
          )
        )
      ));
      return secs;
    }

    // Selected Object Header + Prev/Next Change Navigation
    const objLabel = ed ? ed.label : tgt.label;
    const objSub = (!ed && tgt && tgt.sublabel) ? tgt.sublabel : null;
    secs.push(h('div', { class: 'p-sec' },
      (curChgIdx >= 0 && allChg.length > 1) ? h('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:4px' },
        h('button', { class: 'ic-btn', title: '上一处改动', onclick: () => stepChange(-1) }, ic('chevron-left', 15)),
        h('span', { style: 'font:500 11px/16px var(--font);color:var(--text-2)' }, `改动 ${curChgIdx + 1} / ${allChg.length}`),
        h('button', { class: 'ic-btn', title: '下一处改动', onclick: () => stepChange(1) }, ic('chevron-right', 15))
      ) : null,
      h('div', { style: 'display:flex;align-items:center;gap:6px' },
        ic(ed && ed.tag === 'button' ? 'btn' : 'card', 14),
        h('div', { style: 'flex:1;min-width:0;font:600 13px/18px var(--font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: objLabel }, objLabel),
        (ed && ed.hasParent) ? h('button', { class: 'ic-btn', title: '选中父容器', onclick: () => postToFrames({ type: 'smyw:edit-select-parent' }, 'after', ed.page, ed.panel || '') }, ic('parent', 14)) : null
      ),
      objSub ? h('div', { style: 'font-size:11.5px;color:var(--text-2);line-height:1.5' }, objSub) : null
    ));

    // Direct Edit Property Sections (when an element is selected in Edit Mode)
    if (ed) {
      let txtVal = ed.text || '';
      const commitTxt = () => {
        if (!ed.textEditable || txtVal === (ed.text || '')) return;
        commitEditOp({ op: 'text', page: ed.page, panel: ed.panel || '', target: ed.target, from: ed.text || '', to: txtVal, label: ed.label, desc: `改字「${(ed.text || '').slice(0, 14)}」→「${txtVal.slice(0, 14)}」` });
      };
      const applyStyle = (setObj, desc) => commitEditOp({ op: 'style', page: ed.page, panel: ed.panel || '', target: ed.target, set: setObj, label: ed.label, desc });
      const convertTo = (kind, kindLbl) => {
        const cleanName = (ed.text || (ed.target && ed.target.text) || String(ed.label || '').replace(/^[a-z0-9-]+\s*·\s*/i, '') || '详情').trim().slice(0, 12);
        commitEditOp({
          op: 'convert', page: ed.page, panel: ed.panel || '', target: ed.target, kind, label: cleanName,
          trigger: `打开「${cleanName}」`,
          desc: `将「${cleanName}」转为${kindLbl}`
        });
      };

      // Content section (disabled on multi-child containers)
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, '内容')),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '文字'),
          h('div', { class: 'prop-ctl' }, h('input', {
            id: 'ed-text-input',
            class: 'f-in',
            disabled: !ed.textEditable,
            value: ed.textEditable ? txtVal : '',
            placeholder: ed.textEditable ? '回车提交修改…' : '包含子元素，请双击具体文字',
            oninput: (e) => { txtVal = e.target.value; },
            onchange: (e) => { txtVal = e.target.value; commitTxt(); },
            onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); commitTxt(); } },
            onblur: commitTxt
          }))
        )
      ));

      // Layout & Width section
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, '布局')),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '排列'),
          h('div', { class: 'prop-ctl f-seg' },
            h('button', { title: '横向排列', onclick: () => applyStyle({ layout: 'row' }, `横向排列：${ed.label}`) }, ic('row', 13)),
            h('button', { title: '纵向排列', onclick: () => applyStyle({ layout: 'col' }, `纵向排列：${ed.label}`) }, ic('col', 13)),
            h('button', { title: '2 列网格', onclick: () => applyStyle({ layout: 'grid2' }, `2 列网格：${ed.label}`) }, ic('grid2', 13)),
            h('button', { title: '3 列网格', onclick: () => applyStyle({ layout: 'grid3' }, `3 列网格：${ed.label}`) }, ic('grid3', 13))
          )
        ),
        h('div', { class: 'prop-row' },
          h('span', { class: 'prop-lbl' }, '宽度'),
          h('div', { class: 'prop-ctl f-seg' },
            h('button', { class: !ed.width ? 'on' : '', onclick: () => applyStyle({ width: '' }, `自动宽度：${ed.label}`) }, '自动'),
            h('button', { class: ed.width === '50%' ? 'on' : '', onclick: () => applyStyle({ width: '50%' }, `50% 宽度：${ed.label}`) }, '50%'),
            h('button', { class: ed.width === '100%' ? 'on' : '', onclick: () => applyStyle({ width: '100%' }, `100% 宽度：${ed.label}`) }, '100%')
          )
        )
      ));

      // Order & Actions section
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, '顺序与操作')),
        h('div', { style: 'display:flex;gap:4px' },
          h('button', { class: 'ic-btn', disabled: !ed.canMoveUp, title: '前移 (⌥↑)', onclick: () => postToFrames({ type: 'smyw:edit-move-sibling', dir: 'up' }, 'after', ed.page, ed.panel || '') }, ic('arrow-up', 15)),
          h('button', { class: 'ic-btn', disabled: !ed.canMoveDown, title: '后移 (⌥↓)', onclick: () => postToFrames({ type: 'smyw:edit-move-sibling', dir: 'down' }, 'after', ed.page, ed.panel || '') }, ic('arrow-down', 15)),
          h('button', { class: 'ic-btn', title: '复制 (⌘D)', onclick: () => handleEditShortcut('Duplicate') }, ic('copy', 15)),
          h('button', { class: 'ic-btn danger', title: '隐藏/删除 (Del)', onclick: () => handleEditShortcut('Delete') }, ic('trash', 15))
        )
      ));

      // Button Variant section (only when target button supports harvested style variants)
      if (ed.tag === 'button') {
        secs.push(h('div', { class: 'p-sec', style: ed.supportsVariant ? '' : 'opacity:.45' },
          h('div', { class: 'p-sec-h' }, h('span', null, '按钮样式'), !ed.supportsVariant ? h('span', { style: 'font-weight:400' }, '仅原项目样式') : null),
          h('div', { class: 'f-seg' },
            h('button', { disabled: !ed.supportsVariant, onclick: () => applyStyle({ variant: 'default' }, `默认按钮：${ed.label}`) }, '默认'),
            h('button', { disabled: !ed.supportsVariant, onclick: () => applyStyle({ variant: 'primary' }, `主按钮：${ed.label}`) }, '主要'),
            h('button', { disabled: !ed.supportsVariant, onclick: () => applyStyle({ variant: 'danger' }, `危险按钮：${ed.label}`) }, '危险')
          )
        ));
      }

      // Convert to Overlay section
      secs.push(h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, '转换为弹层')),
        h('div', { class: 'conv-grid' },
          h('button', { class: 'conv-btn', onclick: () => convertTo('modal', '弹窗') }, ic('modal', 14), '弹窗'),
          h('button', { class: 'conv-btn', onclick: () => convertTo('drawer', '抽屉') }, ic('drawer', 14), '抽屉'),
          h('button', { class: 'conv-btn', onclick: () => commitEditOp({ op: 'intent', page: ed.page, panel: ed.panel || '', target: ed.target, text: '改为菜单', label: ed.label, desc: `标记 ${ed.label} 改为下拉菜单` }) }, ic('menu', 14), '标记菜单'),
          h('button', { class: 'conv-btn', onclick: () => commitEditOp({ op: 'intent', page: ed.page, panel: ed.panel || '', target: ed.target, text: '改为气泡', label: ed.label, desc: `标记 ${ed.label} 改为气泡` }) }, ic('popover', 14), '标记气泡')
        )
      ));
    } else if (tgt && tgt.kind === 'node' && LIVE_CHAT) {
      secs.push(h('div', { class: 'p-sec' },
        h('button', { class: 'btn full', onclick: () => { state.rightTab = 'agent'; renderRightPanel(); } }, ic('bot', 14), '让 Agent 调整此处')
      ));
    }

    // Related Secondary Panels & Flow Steps
    if (tgt && tgt.kind === 'node' && tgt.changeId) {
      const p = (PLAN.pages || []).find((x) => x.id === tgt.page);
      const relPanels = p ? effectivePanels(p).filter((pn) => pn.from === tgt.changeId) : [];
      const relSteps = [];
      effectiveFlows().forEach((fl) => (fl.steps || []).forEach((st, i) => { if (st.target === tgt.changeId) relSteps.push({ flow: fl, step: st, num: i + 1 }); }));
      if (relPanels.length || relSteps.length) {
        secs.push(h('div', { class: 'p-sec' },
          h('div', { class: 'p-sec-h' }, h('span', null, '关联交互与流程')),
          ...relPanels.map((pn) => h('button', {
            class: 'f-row',
            onclick: () => {
              state.showPanels = true;
              if (pn.parent) delete state.collapsedBranches[pn.parent];
              syncPanelsVisibility();
              renderToolbar();
              const world = document.getElementById('cv-world');
              const node = world && world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
              if (world && node) { const off = worldOffsetOf(node, world); centerWorldPoint(off.x + node.offsetWidth / 2, off.y + node.offsetHeight / 2); }
            }
          }, ic(pn.kind === 'drawer' ? 'drawer' : 'modal', 13), h('span', { class: 'r-txt' }, pn.name))),
          ...relSteps.map(({ flow, step, num }) => h('button', {
            class: 'f-row',
            onclick: () => { state.tab = 'flows'; openTargetDrawer({ kind: 'flow', flowId: flow.id, stepId: step.id, label: `${flow.name} · 步骤 ${num}`, sublabel: step.text }); render(); }
          }, ic('flow', 13), h('span', { class: 'r-txt' }, `${flow.name} · 第 ${num} 步`)))
        ));
      }
    }

    return secs;
  }

  function renderCommentTab() {
    const activeNodes = state.pickedTargets.filter((t) => (t.kind || 'node') === 'node');
    const tgt = state.pickedTarget;
    if (!tgt) {
      return [
        h('div', { class: 'p-sec' },
          h('div', { style: 'color:var(--text-2);line-height:1.6' }, '点击画布控件、按 C 点选元素，或按住 Shift 复选多个控件（支持跨方案）同时批注。'),
          h('button', { class: 'btn full', style: 'margin-top:6px', onclick: () => setPicking(true) }, ic('comment', 14), '点选页面元素')
        )
      ];
    }
    const kind = tgt.kind || 'node';
    const isMulti = kind === 'node' && activeNodes.length > 1;
    const related = targetComments(tgt, isMulti ? activeNodes : null);
    const cats = kind === 'flow' ? ['流程逻辑', '顺序/角色', '缺少步骤', '冗余可删']
      : kind === 'backend' ? ['数据/接口', '字段命名', '性能/索引', '权限/安全'] : NODE_CATS;
    if (!cats.includes(state.cmtDraft.category)) state.cmtDraft.category = cats[0];

    const ta = h('textarea', {
      class: 'f-ta', placeholder: isMulti ? `写下针对这 ${activeNodes.length} 个控件的统一修改意见…` : '写下具体修改意见…', value: state.cmtDraft.text,
      oninput: (e) => { state.cmtDraft.text = e.target.value; }
    });

    const addComment = () => {
      const txt = state.cmtDraft.text.trim();
      if (!txt) return;
      pushUndo();
      const targetsPayload = isMulti
        ? activeNodes.map((t) => ({
            side: t.side || 'after', page: t.page, panel: t.panel || '',
            changeId: t.changeId || null, selector: t.selector || '', label: t.label || ''
          }))
        : undefined;
      const summaryLabel = isMulti
        ? `${activeNodes[0].label} 等 ${activeNodes.length} 个控件`
        : tgt.label;
      state.comments.push({
        id: 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
        kind, side: tgt.side || 'after', page: tgt.page, panel: tgt.panel || '', changeId: tgt.changeId, selector: tgt.selector,
        ...(targetsPayload ? { targets: targetsPayload } : {}),
        flowId: tgt.flowId, stepId: tgt.stepId, modId: tgt.modId, itemId: tgt.itemId,
        label: summaryLabel, category: state.cmtDraft.category, severity: state.cmtDraft.severity, text: txt
      });
      state.cmtDraft.text = '';
      if (state.picking) {
        state.picking = false;
        postToFrames({ type: 'smyw:set-picking', on: false }, null);
      }
      persist();
      syncFramesState();
      renderLeftPanel();
      renderRightPanel();
      renderToolbar();
      if (state.tab === 'flows' || state.tab === 'backend' || state.tab === 'feedback') updateStageSlot(true);
      showToast(isMulti ? `已为 ${activeNodes.length} 个控件添加联合批注` : '已添加批注', true);
    };

    const sevs = [
      { v: '必须改', cls: 'must' },
      { v: '疑问', cls: 'ask' },
      { v: '建议', cls: 'tip' }
    ];

    const pageTagFor = (pid) => {
      const pg = (PLAN.pages || []).find((x) => x.id === pid);
      if (!pg) return '';
      return pg.variant ? `方案 ${pg.variant}` : (pg.name || pg.id);
    };

    return [
      h('div', { class: 'p-sec' },
        isMulti ? h('div', { class: 'multi-head' },
          h('span', { class: 'multi-head-t' }, `已复选 ${activeNodes.length} 个控件`),
          h('button', {
            class: 'proto-fit-btn',
            onclick: () => { setPickedTargets([]); renderRightPanel(); }
          }, '清空')
        ) : h('div', { style: 'font:600 12px/17px var(--font)' }, tgt.label),
        isMulti ? h('div', { class: 'multi-chips' }, activeNodes.map((item, idx) => h('div', { class: 'multi-chip', title: item.selector || '' },
          h('span', { class: 'multi-chip-n' }, String(idx + 1)),
          h('span', { class: 'multi-chip-txt' },
            (PLAN.pages || []).length > 1 && item.page ? h('em', { class: 'multi-chip-pg' }, pageTagFor(item.page)) : null,
            item.label || item.selector
          ),
          h('button', {
            class: 'multi-chip-x',
            title: '移出此控件',
            onclick: () => {
              const key = pickedTargetKey(item);
              setPickedTargets(activeNodes.filter((x) => pickedTargetKey(x) !== key));
              renderRightPanel();
            }
          }, ic('x', 10))
        ))) : (tgt.selector ? h('div', { style: 'font:400 10.5px/14px var(--mono);color:var(--text-3);word-break:break-all' }, tgt.selector) : null),
        kind === 'node' ? h('div', { class: 'multi-hint' }, '按住 Shift 点击画布可复选 / 取消多个控件（支持跨方案）') : null,
        h('div', { class: 'f-seg', style: 'margin-top:4px' }, sevs.map((s) => h('button', {
          class: state.cmtDraft.severity === s.v ? 'on' : '',
          onclick: () => { state.cmtDraft.severity = s.v; renderRightPanel(); }
        }, h('span', { class: 'sev-dot ' + s.cls }), s.v))),
        h('select', { class: 'f-sel', onchange: (e) => { state.cmtDraft.category = e.target.value; } },
          cats.map((x) => h('option', { value: x, selected: x === state.cmtDraft.category }, x))
        ),
        ta,
        h('button', { class: 'btn pri full', onclick: addComment }, isMulti ? `添加联合批注 (${activeNodes.length} 个控件)` : '添加批注'),
        LIVE_CHAT ? h('button', {
          class: 'btn full',
          onclick: () => {
            const txt = state.cmtDraft.text.trim();
            state.rightTab = 'agent';
            if (txt || state.editOps.length) { sendLiveChat(txt, { includeFeedback: false }); state.cmtDraft.text = ''; }
            renderRightPanel();
          }
        }, '直接发给 Agent') : null
      ),
      related.length ? h('div', { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, h('span', null, `已有批注 (${related.length})`)),
        ...related.map((c) => h('div', { class: 'cmt-item' },
          h('div', { class: 'cmt-item-h' },
            h('span', null, `${c.severity} · ${c.category}${Array.isArray(c.targets) && c.targets.length > 1 ? ` · ${c.targets.length} 控件` : ''}`),
            h('button', {
              class: 'ic-btn danger', style: 'width:20px;height:20px',
              onclick: () => {
                pushUndo();
                state.comments = state.comments.filter((x) => x.id !== c.id);
                persist(); syncFramesState(); renderLeftPanel(); renderRightPanel();
                if (state.tab === 'flows' || state.tab === 'backend' || state.tab === 'feedback') updateStageSlot(true);
              }
            }, ic('trash', 12))
          ),
          h('div', { class: 'cmt-item-txt' }, c.text)
        ))
      ) : null
    ];
  }

  function renderAgentTab() {
    const hasEdits = state.editOps.length > 0 || !!state.planEdits;
    const tgtTxt = state.pickedTarget
      ? `定位：${state.pickedTarget.label}${state.pickedTarget.panel ? ` [${state.pickedTarget.panel}]` : ''}`
      : '';
    const showCtx = !!tgtTxt || hasEdits;
    const editCntLbl = state.editOps.length ? `${state.editOps.length} 处编辑` : '流程/后端编辑';
    const input = h('textarea', {
      id: 'live-chat-input', class: 'f-ta', style: 'min-height:32px;padding:6px 8px',
      placeholder: '点击画板元素可精确定位，Enter 发送…', value: state.live.draft,
      oninput: (e) => { state.live.draft = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendLiveChat(); } }
    });
    const wrap = h('div', { class: 'chat-wrap' },
      h('div', { class: 'chat-st' },
        h('span', { id: 'live-status-text' }, statusText()),
        renderApproveButton('btn sm pri')
      ),
      h('div', { class: 'chat-msgs', id: 'live-msgs' }),
      h('div', { id: 'live-chat-ctx', class: 'chat-ctx', style: showCtx ? '' : 'display:none' },
        tgtTxt ? h('span', { id: 'live-chat-ctx-txt', style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, tgtTxt) : null,
        hasEdits ? h('button', {
          type: 'button',
          class: 'chat-ctx-pill' + (state.attachEdits ? '' : ' off'),
          title: state.attachEdits ? '点击切换为纯问答（不附带草稿编辑）' : '点击重新附带画布草稿编辑',
          onclick: () => { state.attachEdits = !state.attachEdits; renderRightPanel(); }
        }, state.attachEdits ? `附带 ${editCntLbl} ✓` : `不附带编辑 (${state.editOps.length || 1})`) : null,
        state.pickedTarget ? h('button', {
          class: 'ic-btn', style: 'width:18px;height:18px;flex-shrink:0', title: '清除选中目标',
          onclick: () => { state.editSelected = null; setPickedTargets([]); postToFrames({ type: 'smyw:edit-select', locator: null }, 'after'); syncFrameSelectionClasses(); renderRightPanel(); }
        }, ic('x', 11)) : null
      ),
      h('div', { class: 'chat-foot' }, input, h('button', { class: 'chat-send', title: '发送', onclick: () => sendLiveChat() }, ic('arrow-up', 14)))
    );
    requestAnimationFrame(updateChatInPlace);
    return wrap;
  }

  function renderRightPanel() {
    const panel = document.getElementById('smyw-right-panel');
    const reopen = document.getElementById('smyw-right-reopen');
    if (!panel || !reopen) return;

    const hideAll = state.tab === 'canvas' && state.mode === 'interact';
    panel.className = 'f-panel f-right' + ((state.rightCollapsed || hideAll) ? ' collapsed' : '');
    reopen.style.display = (state.rightCollapsed && !hideAll) ? 'inline-flex' : 'none';
    const appRoot = document.querySelector('.app');
    if (appRoot) appRoot.classList.toggle('r-off', state.rightCollapsed || hideAll);

    const fbCount = state.comments.length + state.editOps.length + Object.keys(state.answers).filter((k) => state.answers[k]).length + state.tags.length;
    const zoomPct = state.cam ? Math.round(state.cam.k * 100) + '%' : '100%';

    // Keep Agent tab mounted if user is actively typing in #live-chat-input
    const activeEl = document.activeElement;
    const typingInChat = activeEl && activeEl.id === 'live-chat-input';
    if (typingInChat && state.rightTab === 'agent') {
      updateChatInPlace();
      const ctxBox = document.getElementById('live-chat-ctx');
      const ctxTxt = document.getElementById('live-chat-ctx-txt');
      const hasEdits = state.editOps.length > 0 || !!state.planEdits;
      const tgtTxt = state.pickedTarget
        ? `定位：${state.pickedTarget.label}${state.pickedTarget.panel ? ` [${state.pickedTarget.panel}]` : ''}`
        : '';
      if (ctxBox) ctxBox.style.display = (tgtTxt || hasEdits) ? '' : 'none';
      if (ctxTxt) ctxTxt.textContent = tgtTxt;
      return;
    }

    // Preserve Inspector field focus & caret across re-renders (data-fk)
    const prevFk = activeEl && panel.contains(activeEl) ? activeEl.dataset?.fk : null;
    const prevSelStart = prevFk && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
    const prevSelEnd = prevFk && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;
    const prevScroll = panel.querySelector('.p-scroll')?.scrollTop || 0;

    const head = h('div', { class: 'p-head', style: 'gap:4px;padding:0 8px' },
      LIVE_CHAT ? h('button', {
        class: 'agent-av', title: statusText(),
        onclick: () => { state.rightTab = 'agent'; state.live.unread = 0; renderRightPanel(); }
      }, ic('bot', 13), h('span', { id: 'r-agent-dot', class: 'live-dot ' + dotClass() })) : null,
      h('button', { class: 'ic-btn', disabled: !undoStack.length, title: '撤销 (⌘Z)', onclick: doUndo }, ic('undo', 14)),
      h('button', { class: 'ic-btn', disabled: !redoStack.length, title: '重做 (⌘⇧Z)', onclick: doRedo }, ic('redo', 14)),
      state.tab === 'canvas' ? h('button', { class: 'ic-btn', title: '1:1 交互预览', onclick: () => setMode('interact') }, ic('play', 14)) : null,
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn pri', onclick: () => { state.tab = 'feedback'; render(); } },
        '反馈', fbCount ? h('span', { class: 'pill-cnt' }, String(fbCount)) : null
      ),
      h('button', {
        class: 'ic-btn', title: '收起右侧检查器',
        onclick: () => { setRightCollapsed(true); renderRightPanel(); }
      }, ic('panel-right', 15))
    );

    const zoomWrap = state.tab === 'canvas' ? h('div', { class: 'zoom-wrap' },
      h('button', {
        class: 'zoom-btn', title: '画布缩放',
        onclick: (e) => { e.stopPropagation(); state.zoomMenuOpen = !state.zoomMenuOpen; renderRightPanel(); }
      }, h('span', { id: 'cv-zoom-val' }, zoomPct), ic('chevron-down', 12)),
      state.zoomMenuOpen ? h('div', { class: 'zoom-menu' },
        h('button', { onclick: () => { state.zoomMenuOpen = false; zoomAt(1.25); renderRightPanel(); } }, h('span', null, '放大'), h('span', { class: 'k' }, '⌘+')),
        h('button', { onclick: () => { state.zoomMenuOpen = false; zoomAt(1 / 1.25); renderRightPanel(); } }, h('span', null, '缩小'), h('span', { class: 'k' }, '⌘−')),
        h('button', { onclick: () => { state.zoomMenuOpen = false; state.userMovedCam = false; fitCanvas(); renderRightPanel(); } }, h('span', null, '适应屏幕'), h('span', { class: 'k' }, '⌘0')),
        h('button', { onclick: () => { state.zoomMenuOpen = false; setZoom(0.5); renderRightPanel(); } }, h('span', null, '50%'), h('span', { class: 'k' }, '')),
        h('button', { onclick: () => { state.zoomMenuOpen = false; setZoom(1); renderRightPanel(); } }, h('span', null, '100%'), h('span', { class: 'k' }, ''))
      ) : null
    ) : null;

    const tabBar = h('div', { style: 'padding:8px 10px;border-bottom:1px solid var(--border);flex-shrink:0;display:flex;align-items:center;gap:6px' },
      h('div', { class: 'f-seg', style: 'flex:1;min-width:0' },
        h('button', { class: state.rightTab === 'design' ? 'on' : '', onclick: () => { state.rightTab = 'design'; renderRightPanel(); } }, '设计'),
        h('button', { class: state.rightTab === 'comment' ? 'on' : '', onclick: () => { state.rightTab = 'comment'; renderRightPanel(); } }, '批注'),
        LIVE_CHAT ? h('button', { class: state.rightTab === 'agent' ? 'on' : '', onclick: () => { state.rightTab = 'agent'; state.live.unread = 0; renderRightPanel(); } },
          'Agent', state.live.unread ? ` (${state.live.unread})` : ''
        ) : null
      ),
      zoomWrap
    );

    const body = state.rightTab === 'agent'
      ? renderAgentTab()
      : h('div', { class: 'p-scroll' }, ...(state.rightTab === 'comment' ? renderCommentTab() : renderDesignTab()));

    mount(panel, head, tabBar, body);
    const sc = panel.querySelector('.p-scroll');
    if (sc) sc.scrollTop = prevScroll;
    if (prevFk) {
      const nextIn = panel.querySelector(`[data-fk="${CSS.escape(prevFk)}"]`);
      if (nextIn) {
        nextIn.focus();
        if (prevSelStart !== null && typeof nextIn.setSelectionRange === 'function') {
          try { nextIn.setSelectionRange(prevSelStart, prevSelEnd); } catch {}
        }
      }
    }
  }

  function reloadProtoControlFrames() {
    if (state.mode === 'interact') {
      softReloadInteractFrame();
    } else {
      softReloadCanvasInPlace();
    }
  }

  function setProtoControl(param, val) {
    protoControlsState[param] = String(val);
    renderProtoControlsBar();
    reloadProtoControlFrames();
  }

  function runProtoControlAction(ctrl) {
    if (ctrl.query) {
      const pqs = new URLSearchParams(String(ctrl.query).replace(/^\?/, ''));
      for (const [k, v] of pqs.entries()) protoControlsState[k] = v;
      renderProtoControlsBar();
      reloadProtoControlFrames();
      return;
    }
    if (ctrl.action) {
      postToFrames({ type: 'smyw:run-action', action: ctrl.action }, 'after');
      showToast(`已执行：${ctrl.label}`);
    }
  }

  function resetProtoControls() {
    for (const k of Object.keys(protoControlsState)) delete protoControlsState[k];
    initProtoControlsState();
    renderProtoControlsBar();
    reloadProtoControlFrames();
  }

  const PC_UI_KEY = `${STORAGE_KEY}:pc-ui`;
  const protoControlsUi = (() => {
    try {
      const s = JSON.parse(localStorage.getItem(PC_UI_KEY) || '{}');
      return {
        open: typeof s.open === 'boolean' ? s.open : false,
        x: Number.isFinite(s.x) ? s.x : null,
        y: Number.isFinite(s.y) ? s.y : null
      };
    } catch {
      return { open: false, x: null, y: null };
    }
  })();
  function saveProtoControlsUi() {
    try { localStorage.setItem(PC_UI_KEY, JSON.stringify(protoControlsUi)); } catch {}
  }
  function applyProtoControlsPos(slot) {
    if (!slot) return;
    if (protoControlsUi.x !== null && protoControlsUi.y !== null) {
      const maxX = Math.max(8, window.innerWidth - (slot.offsetWidth || 220) - 8);
      const maxY = Math.max(8, window.innerHeight - (slot.offsetHeight || 44) - 8);
      const x = Math.min(maxX, Math.max(8, protoControlsUi.x));
      const y = Math.min(maxY, Math.max(8, protoControlsUi.y));
      slot.style.left = `${x}px`;
      slot.style.top = `${y}px`;
      slot.style.bottom = 'auto';
    } else {
      slot.style.left = '16px';
      slot.style.top = 'auto';
      slot.style.bottom = '16px';
    }
  }
  function startProtoControlsDrag(ev, slot) {
    if (ev.button !== 0 || ev.target.closest('button')) return;
    ev.preventDefault();
    const rect = slot.getBoundingClientRect();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;
    let moved = false;
    slot.classList.add('is-dragging');
    const onMove = (e) => {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const maxX = Math.max(8, window.innerWidth - rect.width - 8);
      const maxY = Math.max(8, window.innerHeight - rect.height - 8);
      protoControlsUi.x = Math.min(maxX, Math.max(8, Math.round(origLeft + dx)));
      protoControlsUi.y = Math.min(maxY, Math.max(8, Math.round(origTop + dy)));
      applyProtoControlsPos(slot);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      slot.classList.remove('is-dragging');
      if (moved) saveProtoControlsUi();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function renderProtoControlsBar() {
    const slot = document.getElementById('smyw-proto-controls');
    if (!slot) return;
    const ctrls = prototypeControls();
    if (!ctrls.length || state.tab !== 'canvas') {
      slot.style.display = 'none';
      return;
    }
    initProtoControlsState();
    slot.style.display = 'flex';
    slot.classList.toggle('is-open', protoControlsUi.open);
    const isDirty = ctrls.some((c) => c.param && String(protoControlsState[c.param] ?? '') !== String(c.default ?? ''));

    const head = h('div', {
      class: 'pc-head',
      title: '按住拖动可移动位置',
      onpointerdown: (e) => startProtoControlsDrag(e, slot)
    },
      h('span', { class: 'pc-grip', 'aria-hidden': 'true' }, '⋮⋮'),
      h('span', { class: 'pc-title' }, `原型控制 (${ctrls.length})`),
      isDirty ? h('button', { class: 'pc-btn pc-reset', title: '重置全部控制项', onclick: resetProtoControls }, ic('rotate', 11), '重置') : null,
      h('button', {
        class: 'pc-btn pc-toggle-open',
        title: protoControlsUi.open ? '收起控制面板' : '展开控制面板',
        onclick: () => { protoControlsUi.open = !protoControlsUi.open; saveProtoControlsUi(); renderProtoControlsBar(); }
      }, protoControlsUi.open ? '收起' : '展开')
    );

    if (!protoControlsUi.open) {
      mount(slot, head);
      applyProtoControlsPos(slot);
      return;
    }

    const rows = [];
    const actions = [];
    ctrls.forEach((c) => {
      if (c.kind === 'select') {
        const cur = String(protoControlsState[c.param] ?? c.default ?? '');
        rows.push(h('div', { class: 'pc-row' },
          h('span', { class: 'pc-lbl' }, c.label),
          h('div', { class: 'pc-seg' },
            ...(c.options || []).map((opt) => h('button', {
              class: 'pc-btn' + (cur === String(opt.value) ? ' on' : ''),
              onclick: () => setProtoControl(c.param, opt.value)
            }, opt.label))
          )
        ));
      } else if (c.kind === 'toggle') {
        const onVal = String(c.onValue ?? '1');
        const offVal = String(c.offValue ?? '0');
        const isOn = String(protoControlsState[c.param] ?? c.default ?? offVal) === onVal;
        rows.push(h('div', { class: 'pc-row' },
          h('span', { class: 'pc-lbl' }, c.label),
          h('button', {
            class: 'pc-btn pc-tog' + (isOn ? ' on' : ''),
            onclick: () => setProtoControl(c.param, isOn ? offVal : onVal)
          }, isOn ? '已开启' : '已关闭')
        ));
      } else if (c.kind === 'action') {
        actions.push(h('button', {
          class: 'pc-btn pc-act',
          onclick: () => runProtoControlAction(c)
        }, ic('play', 11), c.label));
      }
    });

    const body = h('div', { class: 'pc-body' },
      ...rows,
      actions.length ? h('div', { class: 'pc-actions' }, ...actions) : null
    );
    mount(slot, head, body);
    applyProtoControlsPos(slot);
  }

  // ---- Signature Figma UI3 Bottom-Center Floating Toolbar ----
  function renderToolbar() {
    const slot = document.getElementById('smyw-toolbar');
    if (!slot) return;
    if (state.tab !== 'canvas' || state.mode !== 'canvas') {
      slot.style.display = 'none';
      return;
    }
    slot.style.display = 'flex';
    const pages = PLAN.pages || [];
    const protoMode = isPrototypeMode();
    const anyHasBefore = pages.some((pg) => !pg.html);
    const totalPanels = pages.reduce((n, p) => n + effectivePanels(p).length, 0);

    if (protoMode) {
      mount(slot,
        h('button', { class: 'tb-btn' + (state.editing ? ' tool-on' : ''), title: '选择与编辑 (V) · 拖拽空白/双指/空格平移', onclick: () => { if (state.picking) setPicking(false); else setEditing(true); } }, ic('pointer', 16), state.editOps.length ? h('span', { class: 'tb-dot' }) : null),
        h('button', { class: 'tb-btn' + (state.picking ? ' tool-on' : ''), title: '点选批注 (C)', onclick: () => setPicking(!state.picking) }, ic('comment', 16)),
        pages.length > 1 ? h('div', { class: 'tb-sep' }) : null,
        pages.length > 1 ? h('button', { class: 'tb-btn', title: '上一套方案 (←)', onclick: () => stepPrototypePage(-1) }, ic('chevron-left', 15)) : null,
        ...(pages.length > 1 ? pages.map((pg, idx) => h('button', {
          class: 'tb-proto-btn' + (state.pageId === pg.id ? ' on' : ''),
          title: pg.name || pg.id,
          onclick: () => selectPrototypePage(pg.id)
        }, pg.variant ? `方案 ${pg.variant}` : (pg.name || `方案 ${idx + 1}`))) : []),
        pages.length > 1 ? h('button', { class: 'tb-btn', title: '下一套方案 (→)', onclick: () => stepPrototypePage(1) }, ic('chevron-right', 15)) : null,
        pages.length > 1 ? h('button', {
          class: 'tb-proto-btn',
          title: '全览并排对比 (⌘0)',
          onclick: () => { state.userMovedCam = false; fitCanvas(); }
        }, ic('grid2', 13), '全览') : null,
        h('div', { class: 'tb-sep' }),
        h('button', {
          class: 'tb-proto-btn pri',
          title: '进入 1:1 交互预览',
          onclick: () => selectPrototypePage(state.pageId || (pages[0] && pages[0].id), { interact: true })
        }, ic('play', 12), '交互预览')
      );
      return;
    }

    mount(slot,
      h('button', { class: 'tb-btn' + (state.editing ? ' tool-on' : ''), title: '选择与编辑 (V) · 拖拽空白/双指/空格平移', onclick: () => { if (state.picking) setPicking(false); else setEditing(true); } }, ic('pointer', 16), state.editOps.length ? h('span', { class: 'tb-dot' }) : null),
      h('button', { class: 'tb-btn' + (state.picking ? ' tool-on' : ''), title: '点选批注 (C)', onclick: () => setPicking(!state.picking) }, ic('comment', 16)),
      anyHasBefore ? h('div', { class: 'tb-sep' }) : null,
      anyHasBefore ? h('button', {
        class: 'tb-btn' + (state.compare === 'split' ? ' toggle-on' : ''), title: '左右对比',
        onclick: () => setCompare('split')
      }, ic('columns', 16)) : null,
      anyHasBefore ? h('button', {
        class: 'tb-btn' + (state.compare === 'wipe' ? ' toggle-on' : ''), title: '滑块对比',
        onclick: () => setCompare('wipe')
      }, ic('split', 16)) : null,
      h('div', { class: 'tb-sep' }),
      h('button', {
        class: 'tb-btn' + (state.diffOn ? ' toggle-on' : ''), title: state.diffOn ? '关闭改动高亮' : '开启改动高亮',
        onclick: () => { state.diffOn = !state.diffOn; persist(); postToFrames({ type: 'smyw:set-diff', on: state.diffOn }, 'after'); renderToolbar(); }
      }, ic(state.diffOn ? 'eye' : 'eye-off', 16)),
      h('button', {
        class: 'tb-btn' + (state.dimOn ? ' toggle-on' : ''), title: '淡化未改动区域',
        onclick: () => { state.dimOn = !state.dimOn; persist(); postToFrames({ type: 'smyw:set-dim', on: state.dimOn }, 'after'); renderToolbar(); }
      }, ic('contrast', 16)),
      h('button', {
        class: 'tb-btn' + (state.showFn ? ' toggle-on' : ''), title: '显示函数 / 接口标注',
        onclick: () => { state.showFn = !state.showFn; persist(); syncFramesState(); renderToolbar(); }
      }, ic('fn', 16)),
      totalPanels ? h('button', {
        class: 'tb-btn' + (state.showPanels ? ' toggle-on' : ''), title: `展开/收起次级面板 (${totalPanels})`,
        onclick: toggleShowPanels
      }, ic('layers', 16)) : null
    );
  }

  // ---- Canvas Mode Pan / Wheel / Wipe Drag ----
  function bindCanvasInteractions() {
    const vp = document.getElementById('cv-vp');
    if (!vp) return;
    let pan = null;

    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.wipe-bar, .ab-pin-btn, .ab-head, .pn-head')) return;
      if (e.button !== 0 && e.button !== 1) return;
      if (!state.cam) return;
      cancelCamAnim();
      e.preventDefault();
      const shield = e.target.closest('.ab-shield');
      const frame = shield ? shield.closest('[data-ab-page]') : null;
      pan = {
        id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: state.cam.x, cy: state.cam.y, moved: false,
        tapPage: frame ? frame.dataset.abPage : null, tapSide: frame ? frame.dataset.abSide : null
      };
      vp.setPointerCapture(e.pointerId);
      vp.classList.add('panning');
    });

    vp.addEventListener('pointermove', (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
      if (Math.hypot(dx, dy) > 4) pan.moved = true;
      if (pan.moved) {
        state.userMovedCam = true;
        state.cam.x = pan.cx + dx;
        state.cam.y = pan.cy + dy;
        applyCamera();
      }
    });

    const endPan = (e) => {
      if (!pan || (e && e.pointerId !== pan.id)) return;
      const p = pan;
      pan = null;
      vp.classList.remove('panning');
      if (e && e.type === 'pointerup' && !p.moved) {
        if (p.tapPage) {
          const pg = (PLAN.pages || []).find((x) => x.id === p.tapPage);
          if (pg) {
            const side = p.tapSide === 'before' ? 'before' : 'after';
            selectCanvasFrame({
              kind: 'page', side, page: pg.id, panel: '', selector: '',
              label: `${side === 'before' ? '[改动前] ' : ''}页面 · ${pg.name || pg.id}`,
              sublabel: pg.path || pg.html || ''
            });
          }
        } else if (state.editSelected || state.pickedTarget || state.pickedTargets.length) {
          state.editSelected = null;
          setPickedTargets([]);
          state.selectedChangeId = null;
          postToFrames({ type: 'smyw:edit-select', locator: null }, 'after');
          syncFrameSelectionClasses();
          renderLeftPanel();
          renderRightPanel();
          renderAllArtboardPins();
        }
      }
    };
    vp.addEventListener('pointerup', endPan);
    vp.addEventListener('pointercancel', endPan);

    vp.addEventListener('wheel', (e) => {
      if (!state.cam) return;
      cancelCamAnim();
      e.preventDefault();
      state.userMovedCam = true;
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0045), e.clientX, e.clientY);
      else { state.cam.x -= e.deltaX; state.cam.y -= e.deltaY; applyCamera(); }
    }, { passive: false });

    vp.querySelectorAll('.wipe-bar').forEach((bar) => {
      const row = bar.parentElement;
      const afterBody = row.querySelector('.ab-frame.after .ab-body');
      let wiping = false;
      bar.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); wiping = true; bar.setPointerCapture(e.pointerId);
        allFrames().forEach((f) => { f.style.pointerEvents = 'none'; });
      });
      bar.addEventListener('pointermove', (e) => {
        if (!wiping) return;
        const r = row.getBoundingClientRect();
        state.wipePct = Math.max(4, Math.min(96, ((e.clientX - r.left) / r.width) * 100));
        const clip = `inset(0 0 0 ${state.wipePct}%)`;
        bar.style.left = state.wipePct + '%';
        if (afterBody) afterBody.style.clipPath = clip;
      });
      const endWipe = () => { if (!wiping) return; wiping = false; allFrames().forEach((f) => { f.style.pointerEvents = ''; }); };
      bar.addEventListener('pointerup', endWipe);
      bar.addEventListener('pointercancel', endWipe);
    });
  }

  function syncFrameSelectionClasses() {
    const vp = document.getElementById('cv-vp');
    if (vp) vp.classList.toggle('has-el-sel', !!state.editSelected);
    const tgt = state.pickedTarget;
    document.querySelectorAll('.ab-frame').forEach((el) => {
      const on = !!(tgt && tgt.kind === 'page' && el.dataset.abPage === tgt.page && el.dataset.abSide === (tgt.side || 'after'))
        || (isPrototypeMode() && el.dataset.abPage === state.pageId && el.dataset.abSide === 'after');
      el.classList.toggle('is-selected', on);
    });
    document.querySelectorAll('.pn-node').forEach((el) => {
      const on = !!(tgt && tgt.kind === 'panel' && el.dataset.panelPage === tgt.page && el.dataset.panelId === tgt.panel);
      el.classList.toggle('is-selected', on);
    });
  }

  function selectCanvasFrame(target) {
    state.editSelected = null;
    state.selectedChangeId = null;
    state.pickedTarget = target;
    if (target && target.page) state.pageId = target.page;
    if (state.rightTab !== 'agent' && state.rightTab !== 'comment') state.rightTab = 'design';
    setRightCollapsed(false);
    postToFrames({ type: 'smyw:edit-select', locator: null }, 'after');
    syncFrameSelectionClasses();
    renderRightPanel();
    renderAllArtboardPins();
    requestAnimationFrame(drawCanvasWires);
  }

  function syncCanvasUi() {
    const vp = document.getElementById('cv-vp');
    if (vp) {
      vp.classList.toggle('pan-mode', !state.picking && !state.editing);
      vp.classList.toggle('is-picking', state.picking);
      vp.classList.toggle('is-editing', state.editing);
      vp.classList.toggle('space-pan', state.spacePan);
    }
    syncFrameSelectionClasses();
    renderAllArtboardPins();
  }

  function syncCompareMode(preserveAnchor = true) {
    const world = document.getElementById('cv-world');
    const vp = document.getElementById('cv-vp');
    if (!world) return;
    const isWipe = state.compare === 'wipe';
    if (vp) vp.classList.toggle('is-wipe-mode', isWipe);
    const firstAfter = world.querySelector('.ab-row[data-has-before="1"] .ab-frame.after');
    const oldX = (preserveAnchor && firstAfter) ? worldOffsetOf(firstAfter, world).x : null;

    world.querySelectorAll('.ab-row[data-has-before="1"]').forEach((row) => {
      row.classList.toggle('is-wipe', isWipe);
      const afterBody = row.querySelector('.ab-frame.after .ab-body');
      const bar = row.querySelector('.wipe-bar');
      const headTxt = row.querySelector('.ab-frame.after .ab-head-txt');
      if (afterBody) afterBody.style.clipPath = isWipe ? `inset(0 0 0 ${state.wipePct}%)` : '';
      if (bar) bar.style.left = state.wipePct + '%';
      if (headTxt) {
        const splitLbl = headTxt.dataset.splitLabel || '';
        const wipeLbl = headTxt.dataset.wipeLabel || splitLbl;
        headTxt.textContent = isWipe ? wipeLbl : splitLbl;
      }
    });

    if (preserveAnchor && firstAfter && oldX !== null && state.cam) {
      const newX = worldOffsetOf(firstAfter, world).x;
      if (newX !== oldX) {
        state.userMovedCam = true;
        state.cam.x = Math.round(state.cam.x + (oldX - newX) * state.cam.k);
        applyCamera();
        return;
      }
    }
    requestAnimationFrame(drawCanvasWires);
  }

  function syncPanelsVisibility() {
    const world = document.getElementById('cv-world');
    if (!world) return;
    (PLAN.pages || []).forEach((p) => {
      const all = effectivePanels(p);
      const byId = new Map(all.map((pn) => [pn.id, pn]));
      const isHidden = (pn, seen = new Set()) => {
        if (!state.showPanels) return true;
        if (!pn.parent || !byId.has(pn.parent) || seen.has(pn.id)) return false;
        seen.add(pn.id);
        return state.collapsedBranches[pn.parent] ? true : isHidden(byId.get(pn.parent), seen);
      };
      all.forEach((pn) => {
        const node = world.querySelector(`[data-panel-page="${CSS.escape(p.id)}"][data-panel-id="${CSS.escape(pn.id)}"]`);
        if (!node) return;
        node.classList.toggle('is-hidden', isHidden(pn));
        const btn = node.querySelector('[data-branch-toggle]');
        if (btn) {
          const kids = all.filter((c) => c.parent === pn.id);
          btn.textContent = state.collapsedBranches[pn.id] ? `展开 (${kids.length})` : `收起 (${kids.length})`;
        }
      });
      world.querySelectorAll(`[data-group-page="${CSS.escape(p.id)}"] .ab-col-depth`).forEach((col) => {
        const anyVis = [...col.querySelectorAll('.pn-node')].some((n) => !n.classList.contains('is-hidden'));
        col.classList.toggle('is-hidden', !anyVis);
      });
    });
    requestAnimationFrame(drawCanvasWires);
  }

  function setCompare(next) {
    const c = next === 'wipe' ? 'wipe' : 'split';
    if (state.compare === c) return;
    state.compare = c;
    persist();
    syncCompareMode(true);
    renderToolbar();
  }

  function toggleShowPanels() {
    state.showPanels = !state.showPanels;
    persist();
    syncPanelsVisibility();
    renderToolbar();
  }

  function togglePanelBranch(panelId) {
    if (state.collapsedBranches[panelId]) delete state.collapsedBranches[panelId];
    else state.collapsedBranches[panelId] = true;
    syncPanelsVisibility();
  }

  // ---- Borderless Figma Artboards, Hierarchical Secondary Panels & Single-Color #0D99FF Wires ----
  function renderArtboard(p, side) {
    const w = Math.max(960, Number(p.viewport) || 1400);
    const ht = state.artboardHeights[p.id] || Number(p.height) || 960;
    const chgCnt = Array.isArray(p.changes) ? p.changes.length : 0;
    const protoMode = isPrototypeMode();
    const splitLabel = artboardSplitLabel(p, side);
    const wipeLabel = `滑块对比 — ${p.name || p.id}${chgCnt ? ` · ${chgCnt} 处改动` : ''}`;
    const isSel = !!(state.pickedTarget && state.pickedTarget.kind === 'page' && state.pickedTarget.page === p.id && (state.pickedTarget.side || 'after') === side) || (protoMode && state.pageId === p.id);
    const isChosen = !!(protoMode && side === 'after' && state.selectedPrototype && state.selectedPrototype.mode === 'single' && state.selectedPrototype.pageId === p.id);
    return h('div', { class: 'ab-frame ' + side + (isSel ? ' is-selected' : '') + (isChosen ? ' is-chosen' : ''), 'data-ab-page': p.id, 'data-ab-side': side, style: `width:${w}px` },
      h('div', {
        class: 'ab-head',
        title: `单击选中整个页面 · 双击居中缩放 (${p.path || p.html || p.id})`,
        onpointerdown: (e) => e.stopPropagation(),
        onclick: (e) => {
          e.stopPropagation();
          state.pageId = p.id;
          selectCanvasFrame({
            kind: 'page', side, page: p.id, panel: '', selector: '',
            label: protoMode ? `原型 · ${p.name || p.id}` : `${side === 'before' ? '[改动前] ' : ''}页面 · ${p.name || p.id}`,
            sublabel: p.path || p.html || ''
          });
        },
        ondblclick: (e) => { e.stopPropagation(); focusArtboard(p.id, side); }
      },
        side === 'after' ? h('span', { class: 'ab-dot' }) : null,
        h('span', { class: 'ab-head-txt', 'data-split-label': splitLabel, 'data-wipe-label': wipeLabel }, splitLabel),
        protoMode ? h('span', { class: 'ab-chosen-tag', style: isChosen ? '' : 'display:none' }, ic('check', 10), '已选方案') : null,
        protoMode ? h('button', {
          class: 'ab-head-act',
          title: '1:1 交互预览此方案',
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); selectPrototypePage(p.id, { interact: true }); }
        }, ic('play', 10), '1:1 预览') : null
      ),
      h('div', { class: 'ab-body', 'data-ab-body': p.id, style: `width:${w}px;height:${ht}px` },
        h('div', { class: 'ab-shield', title: '拖动平移 · 双击进入交互预览' }),
        side === 'after' ? h('div', { class: 'ab-pins', 'data-ab-pins': p.id }) : null,
        h('iframe', { name: `smyw:${side}:${p.id}`, 'data-smyw-frame': side, 'data-smyw-page': p.id, src: frameUrl(p, side) })
      )
    );
  }

  function allPanelsByDepth(page) {
    const all = effectivePanels(page);
    if (!all.length) return [];
    const byId = new Map(all.map((pn) => [pn.id, pn]));
    const depthOf = (pn, seen = new Set()) => (!pn.parent || !byId.has(pn.parent) || seen.has(pn.id)) ? 1 : (seen.add(pn.id), 1 + depthOf(byId.get(pn.parent), seen));
    const cols = new Map();
    for (const pn of all) {
      const d = depthOf(pn);
      if (!cols.has(d)) cols.set(d, []);
      cols.get(d).push(pn);
    }
    return [...cols.entries()].sort((a, b) => a[0] - b[0]);
  }

  function visiblePanelsByDepth(page) {
    const all = effectivePanels(page);
    if (!state.showPanels || !all.length) return [];
    const byId = new Map(all.map((pn) => [pn.id, pn]));
    const depthOf = (pn, seen = new Set()) => (!pn.parent || !byId.has(pn.parent) || seen.has(pn.id)) ? 1 : (seen.add(pn.id), 1 + depthOf(byId.get(pn.parent), seen));
    const isHidden = (pn, seen = new Set()) => (!pn.parent || !byId.has(pn.parent) || seen.has(pn.id)) ? false : (seen.add(pn.id), state.collapsedBranches[pn.parent] ? true : isHidden(byId.get(pn.parent), seen));
    const cols = new Map();
    for (const pn of all) {
      if (isHidden(pn)) continue;
      const d = depthOf(pn);
      if (!cols.has(d)) cols.set(d, []);
      cols.get(d).push(pn);
    }
    return [...cols.entries()].sort((a, b) => a[0] - b[0]);
  }

  function renderPanelNode(page, pn) {
    const all = effectivePanels(page);
    const kids = all.filter((c) => c.parent === pn.id);
    const collapsed = !!state.collapsedBranches[pn.id];
    const chg = pn.change || 'added';
    const kindLbl = PANEL_KIND_LBL[pn.kind] || '面板';
    const w = Math.max(300, Math.min(1200, Number(pn.width) || 440));
    const ht = state.panelHeights[`${page.id}:${pn.id}`] || Number(pn.height) || 240;
    const hasBefore = !!(pn.beforeAction || pn.beforePath || (pn.path && chg === 'modified'));
    const showBefore = hasBefore || !page.html;

    const beforeSide = hasBefore
      ? h('div', { class: 'pn-mini before', style: `width:${w}px` },
          h('div', { class: 'pn-mini-body', 'data-panel-body': pn.id, 'data-panel-side': 'before', style: `width:${w}px;height:${ht}px` },
            h('div', { class: 'ab-shield' }),
            h('iframe', { name: `smyw:before:${page.id}:${pn.id}`, 'data-smyw-frame': 'before', 'data-smyw-page': page.id, 'data-smyw-panel': pn.id, src: frameUrl(page, 'before', pn) })
          )
        )
      : h('div', { class: 'pn-before-void' }, h('span', null, 'Before'), h('span', null, `无此${kindLbl}`));

    const afterSide = h('div', { class: 'pn-mini after', style: `width:${w}px` },
      h('div', { class: 'pn-mini-body', 'data-panel-body': pn.id, 'data-panel-side': 'after', style: `width:${w}px;height:${ht}px` },
        h('div', { class: 'ab-shield' }),
        h('iframe', { name: `smyw:after:${page.id}:${pn.id}`, 'data-smyw-frame': 'after', 'data-smyw-page': page.id, 'data-smyw-panel': pn.id, src: frameUrl(page, 'after', pn) })
      )
    );

    const isPnSel = !!(state.pickedTarget && state.pickedTarget.kind === 'panel' && state.pickedTarget.page === page.id && state.pickedTarget.panel === pn.id);
    const selectThisPanel = () => selectCanvasFrame({
      kind: 'panel', side: 'after', page: page.id, panel: pn.id, changeId: pn.from || null,
      selector: pn.extract || `[data-smyw-panel="${pn.id}"]`,
      label: `${kindLbl} · ${pn.name || pn.id}`,
      sublabel: pn.note || pn.triggerLabel || ''
    });

    return h('div', { class: 'pn-node' + (isPnSel ? ' is-selected' : ''), 'data-panel-id': pn.id, 'data-panel-page': page.id },
      h('div', {
        class: 'pn-head',
        title: `单击选中整个${kindLbl} · 双击居中缩放`,
        onpointerdown: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); selectThisPanel(); },
        ondblclick: (e) => {
          e.stopPropagation();
          selectThisPanel();
          const world = document.getElementById('cv-world');
          const node = world && world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
          if (world && node) { const off = worldOffsetOf(node, world); centerWorldPoint(off.x + node.offsetWidth / 2, off.y + node.offsetHeight / 2); }
        }
      },
        h('span', { class: 'ab-dot', style: chg === 'modified' ? 'background:var(--mod)' : '' }),
        h('span', { class: 'pn-head-title', title: `${kindLbl} — ${pn.name || pn.id}` }, `${kindLbl} — ${pn.name || pn.id}`),
        kids.length ? h('button', {
          'data-branch-toggle': pn.id,
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); togglePanelBranch(pn.id); }
        }, collapsed ? `展开 (${kids.length})` : `收起 (${kids.length})`) : null,
        h('button', {
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => {
            e.stopPropagation();
            state.rightTab = 'comment';
            selectThisPanel();
          }
        }, '批注')
      ),
      h('div', { class: 'pn-compare' }, showBefore ? beforeSide : null, afterSide)
    );
  }

  function ensureWireSvgLayers(svg) {
    const mk = (tag, attrs) => {
      const elNode = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs || {})) elNode.setAttribute(k, String(v));
      return elNode;
    };
    if (!svg.querySelector('defs #smyw-arr-flow')) {
      const defs = mk('defs');
      const m = mk('marker', { id: 'smyw-arr-flow', viewBox: '0 0 10 10', refX: '8.5', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto' });
      m.appendChild(mk('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill: '#0D99FF' }));
      defs.appendChild(m);
      svg.prepend(defs);
    }
    let staticG = svg.querySelector('#cv-wire-static');
    if (!staticG) {
      staticG = mk('g', { id: 'cv-wire-static' });
      svg.appendChild(staticG);
    }
    let liveG = svg.querySelector('#cv-wire-live');
    if (!liveG) {
      liveG = mk('g', { id: 'cv-wire-live' });
      svg.appendChild(liveG);
    }
    return { staticG, liveG, mk };
  }

  function drawCanvasWires(useLiveRects = false) {
    const useLive = useLiveRects === true;
    const svg = document.getElementById('cv-wires');
    const world = document.getElementById('cv-world');
    if (!svg || !world) return;
    const { staticG, mk } = ensureWireSvgLayers(svg);
    staticG.innerHTML = '';
    if (!state.showPanels) return;

    const k = state.cam ? Math.max(0.15, state.cam.k) : 1;
    const inv = 1 / k;
    const ws = Math.min(2.2, Math.max(0.85, 1 / Math.sqrt(k)));
    const col = '#0D99FF';

    (PLAN.pages || []).forEach((p) => {
      const cols = visiblePanelsByDepth(p);
      if (!useLive) {
        cols.forEach(([depth, list]) => {
          if (depth < 2) return;
          const colEl = world.querySelector(`[data-group-page="${CSS.escape(p.id)}"] .ab-col-depth[data-depth="${depth}"]`);
          if (!colEl) return;
          let cursorY = worldOffsetOf(colEl, world).y;
          list.forEach((pn) => {
            const dstNode = world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
            const parentNode = pn.parent ? world.querySelector(`[data-panel-id="${CSS.escape(pn.parent)}"]`) : null;
            if (!dstNode || !parentNode) return;
            const desiredY = worldOffsetOf(parentNode, world).y;
            const extra = Math.max(0, Math.round(desiredY - cursorY));
            dstNode.style.marginTop = extra ? `${extra}px` : '';
            cursorY = Math.max(cursorY, desiredY) + dstNode.offsetHeight + 132;
          });
        });
      }

      cols.flatMap(([, list]) => list).forEach((pn, idx) => {
        const dstNode = world.querySelector(`[data-panel-id="${CSS.escape(pn.id)}"]`);
        if (!dstNode) return;
        const srcBody = pn.parent
          ? world.querySelector(`[data-panel-body="${CSS.escape(pn.parent)}"][data-panel-side="after"]`)
          : world.querySelector(`[data-ab-page="${CSS.escape(p.id)}"][data-ab-side="after"] [data-ab-body="${CSS.escape(p.id)}"]`);
        if (!srcBody) return;

        const srcRect = useLive ? liveWorldRectOf(srcBody, world) : Object.assign(worldOffsetOf(srcBody, world), { w: srcBody.offsetWidth, h: srcBody.offsetHeight });
        const dstRect = useLive ? liveWorldRectOf(dstNode, world) : Object.assign(worldOffsetOf(dstNode, world), { w: dstNode.offsetWidth, h: dstNode.offsetHeight });
        const anc = (state.anchors[`${p.id}:${pn.parent || ''}`] || {})[pn.id];

        const srcRight = srcRect.x + srcRect.w;
        const x1 = anc ? (srcRect.x + anc.x) : srcRight;
        const y1 = anc ? (srcRect.y + anc.y) : (srcRect.y + 90 + idx * 140);
        const x2 = dstRect.x - 4 * ws;
        const y2 = dstRect.y + Math.min(56, Math.round(dstRect.h / 2));

        const dx = Math.max(48, (x2 - x1) * 0.48);
        const isDimmed = !!(activeRelink && activeRelink.panelId === pn.id);
        const isPnActive = (state.selectedChangeId && pn.from === state.selectedChangeId) ||
          (state.pickedTarget && ((state.pickedTarget.kind === 'panel' && state.pickedTarget.panel === pn.id) || state.pickedTarget.changeId === pn.from));
        const wireAttrs = {
          'data-wire-panel': pn.id,
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          fill: 'none', stroke: col, 'stroke-width': ((isPnActive ? 2.2 : 1.6) * ws).toFixed(2),
          'marker-end': 'url(#smyw-arr-flow)'
        };
        if (!anc) wireAttrs['stroke-dasharray'] = `${(5 * ws).toFixed(1)} ${(4 * ws).toFixed(1)}`;
        if (isDimmed) wireAttrs.style = 'opacity:0.16';
        staticG.appendChild(mk('path', wireAttrs));

        // Interactive draggable wire start handle (○) + panel entry handle (●): grab either to re-link trigger!
        const mkHandle = (hx, hy, tip) => {
          const hg = mk('g', { class: 'cv-wire-handle', 'data-wire-panel': pn.id, style: isDimmed ? 'opacity:0.16' : '' });
          const tt = mk('title');
          tt.textContent = tip;
          hg.appendChild(tt);
          hg.appendChild(mk('circle', { cx: hx, cy: hy, r: (12 * inv).toFixed(2), fill: 'transparent' }));
          hg.appendChild(mk('circle', {
            class: 'cv-wire-dot', cx: hx, cy: hy, r: ((isPnActive ? 5 : 4.2) * ws).toFixed(2),
            fill: '#FFFFFF', stroke: col, 'stroke-width': (1.7 * ws).toFixed(2)
          }));
          hg.addEventListener('pointerdown', (ev) => startWireRelink(p, pn, x2, y2, ev, false));
          staticG.appendChild(hg);
        };
        mkHandle(x1, y1, anc ? '拖动此端点到任意按钮，重新指定触发源' : '原触发元素不可见 · 拖动此端点到任意按钮重新连线');
        mkHandle(x2, y2, '拖动此端点到任意按钮，重新指定触发源');

        if (pn.triggerLabel) {
          const lx = Math.round((Math.max(x1, srcRight) + x2) / 2);
          const ly = Math.round((y1 + y2) / 2);
          const txt = String(pn.triggerLabel);
          const estW = Math.max(56, Math.ceil([...txt].reduce((w, ch) => w + (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 12 : 6.8), 20)));
          const g = mk('g', { class: 'cv-wire-lbl-g' + (isPnActive ? ' active' : ''), 'data-wire-panel': pn.id, transform: `translate(${lx},${ly})`, style: isDimmed ? 'opacity:0.16' : '' });
          g.appendChild(mk('rect', { class: 'cv-wire-lbl-bg', x: -estW / 2, y: -11, width: estW, height: 22, rx: 5, 'stroke-width': '1' }));
          const t = mk('text', { class: 'cv-wire-lbl-txt', x: 0, y: 4, 'text-anchor': 'middle' });
          t.textContent = txt;
          g.appendChild(t);
          g.addEventListener('pointerdown', (ev) => ev.stopPropagation());
          g.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const kindLbl = PANEL_KIND_LBL[pn.kind] || '面板';
            selectCanvasFrame({
              kind: 'panel', side: 'after', page: p.id, panel: pn.id, changeId: pn.from || null,
              selector: pn.extract || `[data-smyw-panel="${pn.id}"]`,
              label: `${kindLbl} · ${pn.name || pn.id}`,
              sublabel: pn.note || pn.triggerLabel || ''
            });
          });
          staticG.appendChild(g);
        }
      });
    });
  }

  // ---- Zero-Flash In-Place Panel DOM Diff + FLIP Reflow + Double-Buffer Crossfade ----
  function syncPanelsDomInPlace(opts = {}) {
    const world = document.getElementById('cv-world');
    if (!world || state.tab !== 'canvas' || state.mode !== 'canvas') return [];

    // FIRST: record current world positions of all page groups & existing panels for FLIP reflow
    const firstPos = new Map();
    world.querySelectorAll('.ab-group, .pn-node').forEach((el) => {
      firstPos.set(el, worldOffsetOf(el, world));
    });

    const inserted = [];
    let mutated = false;

    (PLAN.pages || []).forEach((p) => {
      const tree = world.querySelector(`[data-group-page="${CSS.escape(p.id)}"] .ab-tree`);
      if (!tree) return;
      const depthCols = allPanelsByDepth(p);
      const wantedIds = new Set();
      depthCols.forEach(([, list]) => list.forEach((pn) => wantedIds.add(pn.id)));

      const existingNodes = new Map();
      tree.querySelectorAll('.pn-node').forEach((el) => {
        const pid = el.dataset.panelId || '';
        if (wantedIds.has(pid)) existingNodes.set(pid, el);
        else { el.remove(); mutated = true; }
      });

      const wantedDepths = new Set(depthCols.map(([d]) => String(d)));
      tree.querySelectorAll(':scope > .ab-col-depth').forEach((col) => {
        if (!wantedDepths.has(col.dataset.depth || '')) { col.remove(); mutated = true; }
      });

      depthCols.forEach(([depth, list]) => {
        const dKey = String(depth);
        let col = tree.querySelector(`:scope > .ab-col-depth[data-depth="${dKey}"]`);
        if (!col) {
          col = h('div', { class: 'ab-col-depth', 'data-depth': dKey });
          const nextCol = [...tree.querySelectorAll(':scope > .ab-col-depth')].find((c) => Number(c.dataset.depth) > depth);
          if (nextCol) tree.insertBefore(col, nextCol);
          else tree.appendChild(col);
          mutated = true;
        }
        list.forEach((pn) => {
          const prevEl = existingNodes.get(pn.id);
          if (prevEl) {
            // Only move if depth column actually changed (re-appending in same parent reloads iframes!)
            if (prevEl.parentElement !== col) {
              col.appendChild(prevEl);
              mutated = true;
            }
          } else {
            const node = renderPanelNode(p, pn);
            node.classList.add('pn-enter');
            setTimeout(() => node.classList.remove('pn-enter'), 380);
            col.appendChild(node);
            inserted.push({ pageId: p.id, panelId: pn.id, node });
            mutated = true;
          }
        });
      });
    });

    if (!mutated) return inserted;
    syncPanelsVisibility();

    // LAST + INVERT + PLAY: smoothly glide shifted pages below & sibling panels into new positions
    const animated = [];
    firstPos.forEach((old, el) => {
      if (!el.isConnected) return;
      const cur = worldOffsetOf(el, world);
      const dx = old.x - cur.x, dy = old.y - cur.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        animated.push(el);
      }
    });
    if (animated.length && !prefersReducedMotion()) {
      void world.offsetHeight;
      animated.forEach((el) => {
        el.style.transition = 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = '';
      });
      setTimeout(() => {
        animated.forEach((el) => { if (el.isConnected) el.style.transition = ''; });
      }, 390);
    } else if (animated.length) {
      animated.forEach((el) => { el.style.transition = ''; el.style.transform = ''; });
    }

    animateWireSync(420, animated.length > 0);

    // Smoothly zoom/pan camera so BOTH original page AND newly added modal/drawer fit in view!
    if (opts.frameAdded !== false && inserted.length) {
      const first = inserted[0];
      requestAnimationFrame(() => framePageAndPanel(first.pageId, first.panelId, { onlyZoomOut: true, duration: 420 }));
    }
    return inserted;
  }

  function softReloadIframe(oldFrame, nextUrl) {
    if (!oldFrame || !oldFrame.parentElement) return;
    const parent = oldFrame.parentElement;
    // Cancel any previous unfinished buffer swap in this slot
    parent.querySelectorAll('iframe[data-smyw-buf="1"]').forEach((b) => { try { b.remove(); } catch {} });

    const buf = document.createElement('iframe');
    buf.name = oldFrame.name;
    buf.className = 'smyw-swap-buf';
    buf.dataset.smywFrame = oldFrame.dataset.smywFrame || 'after';
    buf.dataset.smywPage = oldFrame.dataset.smywPage || '';
    if (oldFrame.dataset.smywPanel) buf.dataset.smywPanel = oldFrame.dataset.smywPanel;
    if (oldFrame.dataset.smywInteract) buf.dataset.smywInteract = oldFrame.dataset.smywInteract;
    buf.dataset.smywBuf = '1';

    let swapped = false;
    let fallbackTimer = null;
    const completeSwap = () => {
      if (swapped || !buf.isConnected) return;
      swapped = true;
      clearTimeout(fallbackTimer);
      requestAnimationFrame(() => {
        buf.classList.add('ready');
        setTimeout(() => {
          if (!buf.isConnected) return;
          delete buf.dataset.smywBuf;
          buf.classList.remove('smyw-swap-buf', 'ready');
          delete buf._smywCompleteSwap;
          if (oldFrame.isConnected) oldFrame.remove();
          requestAnimationFrame(drawCanvasWires);
        }, 235);
      });
    };
    buf._smywCompleteSwap = completeSwap;
    buf.addEventListener('load', () => {
      clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(completeSwap, 160);
    });
    fallbackTimer = setTimeout(completeSwap, 2600);
    buf.src = nextUrl;
    parent.appendChild(buf);
  }

  function softReloadCanvasInPlace() {
    const world = document.getElementById('cv-world');
    if (!world) return;
    readyAfterFrames.clear();
    state.styleAudit = {};
    state.anchors = {};

    // Update page header change counts without touching Before iframes
    (PLAN.pages || []).forEach((p) => {
      const chgCnt = Array.isArray(p.changes) ? p.changes.length : 0;
      const headTxt = world.querySelector(`[data-ab-page="${CSS.escape(p.id)}"][data-ab-side="after"] .ab-head-txt`);
      if (headTxt) {
        const splitLbl = artboardSplitLabel(p, 'after');
        const wipeLbl = `滑块对比 — ${p.name || p.id}${chgCnt ? ` · ${chgCnt} 处改动` : ''}`;
        headTxt.dataset.splitLabel = splitLbl;
        headTxt.dataset.wipeLabel = wipeLbl;
        headTxt.textContent = (!isPrototypeMode() && state.compare === 'wipe') ? wipeLbl : splitLbl;
      }
    });

    // Diff panels in place (new panels glide in + FLIP reflow; absorbed panels fade/remove)
    const inserted = syncPanelsDomInPlace({ frameAdded: true });
    const insertedSet = new Set(inserted.map((x) => `${x.pageId}:${x.panelId}`));

    // Double-buffer crossfade existing After iframes (Before iframes stay 100% untouched!)
    (PLAN.pages || []).forEach((p) => {
      const mainAfter = world.querySelector(`iframe[data-smyw-frame="after"][data-smyw-page="${CSS.escape(p.id)}"]:not([data-smyw-panel]):not([data-smyw-buf="1"])`);
      if (mainAfter) softReloadIframe(mainAfter, frameUrl(p, 'after'));
      effectivePanels(p).forEach((pn) => {
        if (insertedSet.has(`${p.id}:${pn.id}`)) return;
        const pnAfter = world.querySelector(`iframe[data-smyw-frame="after"][data-smyw-page="${CSS.escape(p.id)}"][data-smyw-panel="${CSS.escape(pn.id)}"]:not([data-smyw-buf="1"])`);
        if (pnAfter) softReloadIframe(pnAfter, frameUrl(p, 'after', pn));
      });
    });

    renderAllArtboardPins();
    animateWireSync(420);
  }

  function renderCanvasMode() {
    const pages = PLAN.pages || [];
    const anyHasBefore = pages.some((pg) => !pg.html);
    const groups = pages.map((p) => {
      const hasBefore = !p.html;
      const w = Math.max(960, Number(p.viewport) || 1400);
      // Always mount Before + After + wipe-bar in ONE persistent DOM tree so toggling split↔wipe NEVER reloads iframes!
      const row = hasBefore
        ? h('div', { class: 'ab-row', 'data-has-before': '1' },
            renderArtboard(p, 'before'),
            renderArtboard(p, 'after'),
            h('div', { class: 'wipe-bar', style: `left:${state.wipePct}%` }, h('div', { class: 'wipe-knob' }, ic('chevrons-lr', 14)))
          )
        : h('div', { class: 'ab-row' },
            anyHasBefore ? h('div', { class: 'ab-before-void', style: `width:${w}px` }, h('span', null, 'Before · 新增页面'), h('small', null, '原项目无此页面')) : null,
            renderArtboard(p, 'after')
          );

      // Always mount ALL secondary panels ONCE so expand/collapse toggles CSS only (zero iframe reload / flash!)
      const depthCols = allPanelsByDepth(p).map(([depth, list]) => h('div', { class: 'ab-col-depth', 'data-depth': String(depth) }, ...list.map((pn) => renderPanelNode(p, pn))));
      return h('section', { class: 'ab-group', 'data-group-page': p.id }, h('div', { class: 'ab-tree' }, row, ...depthCols));
    });

    const wireSvg = document.createElementNS(SVG_NS, 'svg');
    wireSvg.setAttribute('class', 'cv-wires');
    wireSvg.setAttribute('id', 'cv-wires');
    ensureWireSvgLayers(wireSvg);
    const cls = 'stage' + (!state.picking && !state.editing ? ' pan-mode' : '') + (state.picking ? ' is-picking' : '') + (state.editing ? ' is-editing' : '') + (state.spacePan ? ' space-pan' : '');

    const useVariantRow = isMultiPrototype() && !pages.some((p) => effectivePanels(p).length > 0);
    const pagesClass = 'cv-pages' + (useVariantRow ? ' is-prototype-row' : '');
    return h('main', { class: cls, id: 'cv-vp' },
      h('div', { class: 'cv-world', id: 'cv-world' }, wireSvg, h('div', { class: pagesClass }, ...groups))
    );
  }

  function renderInteractMode() {
    const p = curPage();
    if (!p) return h('main', { class: 'ia-stage' }, '没有可交互的页面');
    const side = p.html ? 'after' : state.interactSide;
    const pages = PLAN.pages || [];
    const protoMode = isPrototypeMode();
    return h('main', { class: 'ia-stage' },
      h('div', { class: 'ia-pill' },
        h('span', null, protoMode ? '原型交互' : '交互预览'),
        protoMode && pages.length > 1 ? h('button', { title: '上一套方案 (←)', onclick: () => stepPrototypePage(-1) }, ic('chevron-left', 12)) : null,
        ...(protoMode && pages.length > 1 ? pages.map((pg, idx) => h('button', {
          class: pg.id === p.id ? 'on' : '',
          title: pg.name || pg.id,
          onclick: () => selectPrototypePage(pg.id)
        }, pg.variant ? `方案 ${pg.variant}` : (pg.name || `方案 ${idx + 1}`))) : []),
        protoMode && pages.length > 1 ? h('button', { title: '下一套方案 (→)', onclick: () => stepPrototypePage(1) }, ic('chevron-right', 12)) : null,
        !protoMode && pages.length > 1 ? h('select', { onchange: (e) => { state.pageId = e.target.value; render(); } },
          pages.map((pg) => h('option', { value: pg.id, selected: pg.id === state.pageId }, pg.name || pg.id))
        ) : null,
        !p.html ? h('button', { class: side === 'after' ? 'on' : '', onclick: () => { state.interactSide = 'after'; persist(); render(); } }, '改动后') : null,
        !p.html ? h('button', { class: side === 'before' ? 'on' : '', onclick: () => { state.interactSide = 'before'; persist(); render(); } }, '改动前') : null,
        h('button', { title: '重置页面', onclick: () => softReloadInteractFrame() }, ic('rotate', 13)),
        h('button', { title: '返回画布 (Esc)', onclick: () => setMode('canvas') }, ic('x', 13), protoMode ? '并排画布' : '退出')
      ),
      h('div', { class: 'ia-body' },
        h('iframe', {
          name: `smyw:${side}:${p.id}`,
          'data-smyw-frame': side,
          'data-smyw-page': p.id,
          'data-smyw-interact': '1',
          src: frameUrl(p, side) + (protoMode ? '&__smyw_interact=1' : '')
        })
      )
    );
  }

  // ---- Shared Document Toolbar & Change Counters ----
  function renderStatCounts(items) {
    let a = 0, m = 0, d = 0;
    (items || []).forEach((x) => {
      if (x.change === 'added') a++;
      else if (x.change === 'modified') m++;
      else if (x.change === 'removed') d++;
    });
    if (!a && !m && !d) return null;
    return h('span', { class: 'stat' },
      a ? h('span', { class: 'a' }, `+${a}`) : null,
      m ? h('span', { class: 'm' }, `~${m}`) : null,
      d ? h('span', { class: 'd' }, `−${d}`) : null
    );
  }

  function renderDocBar(rightBtns) {
    return h('div', { class: 'doc-bar' },
      h('div', { class: 'f-seg' }, [
        ['diff', '差异视图'],
        ['before', '改动前'],
        ['after', '改动后']
      ].map(([v, lbl]) => h('button', {
        class: state.docView === v ? 'on' : '',
        onclick: () => { if (state.docView === v) return; state.docView = v; persist(); updateStageSlot(true); }
      }, lbl))),
      state.docView === 'diff' ? h('label', { class: 'chk' },
        h('input', {
          type: 'checkbox', checked: state.onlyChanged,
          onchange: (e) => { state.onlyChanged = !!e.target.checked; persist(); updateStageSlot(true); }
        }),
        '仅看改动'
      ) : null,
      h('div', { class: 'spacer' }),
      ...(rightBtns || [])
    );
  }

  // ---- Flows Tab: Compressed Metro-Rail Unified Diff Timeline ----
  function mutateFlows(fn) {
    pushUndo();
    fn(ensureMutableFlows());
    persist(); syncDiskEdits(); renderLeftPanel(); renderRightPanel(); updateStageSlot(true);
  }

  function findChangeTitle(pageId, changeId) {
    const pages = PLAN.pages || [];
    const pg = pages.find((p) => p.id === pageId) || pages[0];
    const chg = pg && (pg.changes || []).find((c) => c.id === changeId);
    if (pg && chg) return `${pg.name || pg.id} · ${chg.title || chg.id}`;
    if (pg) return pg.name || pg.id;
    return '在界面定位';
  }

  function renderFnCapsule(fnName) {
    const s = String(fnName || '').trim();
    const m = s.match(RE_API);
    if (m) {
      return h('span', { class: 'cap', title: s },
        h('span', { class: 'cmth ' + m[1].toLowerCase() }, m[1].toUpperCase()),
        m[2] + (m[3] ? ' ' + m[3] : '')
      );
    }
    return h('span', { class: 'cap', title: s }, 'ƒ ' + s);
  }

  function renderFlowCard(flow) {
    const allSteps = Array.isArray(flow.steps) ? flow.steps : [];
    const view = state.docView;
    const isDiff = view === 'diff';
    const visibleSteps = view === 'before'
      ? (flow.change === 'added' ? [] : allSteps.filter((s) => s.change !== 'added'))
      : view === 'after'
        ? (flow.change === 'removed' ? [] : allSteps.filter((s) => s.change !== 'removed'))
        : allSteps;

    // Collect active actor lanes (union of before/after in diff view)
    const lanes = [];
    const seenA = new Set();
    const addActor = (a) => { if (a && !seenA.has(a)) { seenA.add(a); lanes.push(a); } };
    visibleSteps.forEach((s) => {
      if (view === 'before') addActor((s.before && s.before.actor) || s.actor || 'system');
      else {
        addActor(s.actor || 'system');
        if (isDiff && s.before && s.before.actor) addActor(s.before.actor);
      }
    });
    if (!lanes.length) lanes.push('user', 'frontend', 'backend');
    lanes.sort((a, b) => (ACTOR_ORDER.indexOf(a) === -1 ? 99 : ACTOR_ORDER.indexOf(a)) - (ACTOR_ORDER.indexOf(b) === -1 ? 99 : ACTOR_ORDER.indexOf(b)));
    const n = lanes.length;
    const pct = (i) => `${((i + 0.5) * 100 / n).toFixed(3)}%`;

    const isHeadSel = docSelKey(state.pickedTarget) === `flow:${flow.id}:`;
    const headCmts = state.comments.filter((c) => c.kind === 'flow' && c.flowId === flow.id && !c.stepId).length;
    const isComposing = state.composer && state.composer.scope === 'flow' && state.composer.id === flow.id;

    const openStepComposer = () => {
      const lastActor = allSteps.length ? (allSteps[allSteps.length - 1].actor || 'backend') : 'user';
      state.composer = { scope: 'flow', id: flow.id, actor: lastActor, draft: '' };
      updateStageSlot(true);
      requestAnimationFrame(() => document.getElementById('fs-composer-in')?.focus());
    };

    const cardHeader = h('div', {
      class: 'card-h' + (isHeadSel ? ' sel' : ''),
      'data-sk': `flow:${flow.id}:`,
      onpointerdown: (e) => {
        if (e.target.closest('button')) return;
        selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: '', label: flow.name || flow.id, sublabel: flow.note });
      }
    },
      h('span', { class: 'card-h-ic' }, ic('flow', 14)),
      h('span', { class: 't' }, flow.name || flow.id),
      (isDiff && flow.change && flow.change !== 'unchanged') ? h('span', { class: 'chg-tag ' + flow.change }, CHG_LBL[flow.change] || flow.change) : null,
      flow.note ? h('span', { class: 'n', title: flow.note }, flow.note) : h('span', { class: 'spacer' }),
      h('span', { class: 'stat' }, `${visibleSteps.length} 步 · ${n} 角色`),
      isDiff ? renderStatCounts(allSteps) : null,
      headCmts ? h('span', {
        class: 'inline-cmt-badge',
        onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: '', label: flow.name || flow.id, openComment: true }); }
      }, ic('comment', 10), String(headCmts)) : null,
      h('button', {
        class: 'btn sm',
        onclick: (e) => { e.stopPropagation(); openStepComposer(); }
      }, ic('plus', 11), '步骤')
    );

    const bodyKids = [];
    if (!visibleSteps.length) {
      bodyKids.push(h('div', { class: 'card-empty' }, view === 'before' ? '改动前无此流程' : view === 'after' ? '此流程已下线' : '暂无步骤，点击下方添加'));
    } else {
      // Sticky compact metro-rail header
      bodyKids.push(h('div', { class: 'lane-hdr', style: `--n:${n};--rail-w:calc(${n} * 22px)` },
        h('div', { class: 'lh' }, lanes.map((a) => h('span', { style: `color:var(--a-${a})`, title: ACTORS[a] || a }, ACTOR_SHORT[a] || a.slice(0, 1)))),
        h('div', null, '流程步骤与变更详情')
      ));

      // Group unchanged steps when onlyChanged is ON (and not unfolded)
      const foldKey = 'flow:' + flow.id;
      const shouldFold = isDiff && state.onlyChanged && !state.unfolded[foldKey];
      const chunks = [];
      visibleSteps.forEach((s, i) => {
        const chg = s.change || 'unchanged';
        if (shouldFold && chg === 'unchanged') {
          const prevC = chunks[chunks.length - 1];
          if (prevC && prevC.kind === 'fold') prevC.items.push({ s, i });
          else chunks.push({ kind: 'fold', items: [{ s, i }] });
        } else {
          chunks.push({ kind: 'step', s, i });
        }
      });

      let prevCol = null;
      let prevRemoved = false;
      chunks.forEach((chunk, ci) => {
        if (chunk.kind === 'fold') {
          bodyKids.push(h('div', {
            class: 'fold',
            onclick: () => { state.unfolded[foldKey] = true; updateStageSlot(true); }
          }, ic('more', 14), `展开 ${chunk.items.length} 个未改动步骤`));
          const lastF = chunk.items[chunk.items.length - 1].s;
          prevCol = lanes.indexOf(lastF.actor || 'system');
          prevRemoved = false;
          return;
        }
        const { s, i } = chunk;
        const isLast = ci === chunks.length - 1;
        const actor = view === 'before' ? ((s.before && s.before.actor) || s.actor || 'system') : (s.actor || 'system');
        const curCol = Math.max(0, lanes.indexOf(actor));
        const rawChg = s.change || 'unchanged';
        const dispChg = isDiff ? rawChg : 'unchanged';
        const isRemoved = dispChg === 'removed';
        const text = view === 'before' ? ((s.before && s.before.text) || s.text || '') : (s.text || '');
        const beforeText = (isDiff && rawChg === 'modified' && s.before && s.before.text && s.before.text !== s.text) ? s.before.text : '';
        const beforeActor = (isDiff && rawChg === 'modified' && s.before && s.before.actor && s.before.actor !== s.actor) ? s.before.actor : '';
        const fnName = view === 'before' ? ((s.before && s.before.fn) || (rawChg === 'unchanged' ? s.fn : '')) : (s.fn || '');
        const beforeFn = (isDiff && rawChg === 'modified' && s.before && s.before.fn && s.before.fn !== s.fn) ? s.before.fn : '';
        const cmts = state.comments.filter((c) => c.kind === 'flow' && c.flowId === flow.id && c.stepId === s.id);
        const sk = `flow:${flow.id}:${s.id}`;
        const isSel = docSelKey(state.pickedTarget) === sk;

        const nextChunk = chunks[ci + 1];
        const nextRemoved = isDiff && nextChunk && nextChunk.kind === 'step' && nextChunk.s.change === 'removed';

        const rail = h('div', { class: 'rail' },
          prevCol !== null ? h('i', { class: 'r-v in' + ((isRemoved || prevRemoved) ? ' dash' : ''), style: `left:${pct(curCol)}` }) : null,
          (prevCol !== null && prevCol !== curCol) ? h('i', {
            class: 'r-h',
            style: `left:${pct(Math.min(prevCol, curCol))};width:${(Math.abs(prevCol - curCol) * 100 / n).toFixed(3)}%`
          }) : null,
          !isLast ? h('i', { class: 'r-v out' + ((isRemoved || nextRemoved) ? ' dash' : ''), style: `left:${pct(curCol)}` }) : null,
          h('b', { class: `r-dot ${dispChg}`, style: `left:${pct(curCol)};--ac:var(--a-${actor})` }, String(i + 1))
        );

        const metaKids = [];
        if (beforeActor) {
          metaKids.push(h('span', { class: 'cap actor-diff' }, `${ACTORS[beforeActor] || beforeActor} → ${ACTORS[actor] || actor}`));
        }
        if (beforeFn) {
          metaKids.push(h('span', { class: 'cap', style: 'text-decoration:line-through;opacity:.65' }, beforeFn));
        }
        if (fnName) metaKids.push(renderFnCapsule(fnName));
        if (view !== 'before' && (s.target || s.page)) {
          metaKids.push(h('button', {
            class: 'cap link',
            onclick: (e) => { e.stopPropagation(); focusChange(s.target, s.page || state.pageId); }
          }, ic('arrow-up-right', 11), findChangeTitle(s.page || state.pageId, s.target)));
        }
        if (cmts.length) {
          metaKids.push(h('span', {
            class: 'inline-cmt-badge',
            onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: s.id, label: `${flow.name} · 步骤 ${i + 1}`, openComment: true }); }
          }, ic('comment', 10), String(cmts.length)));
        }

        const stepRow = h('div', {
          class: `fstep ${dispChg}` + (isSel ? ' sel' : ''),
          style: `--n:${n};--ac:var(--a-${actor})`,
          'data-sk': sk,
          onpointerdown: (e) => {
            if (e.target.closest('button')) return;
            selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: s.id, label: `${flow.name || flow.id} · 步骤 ${i + 1}`, sublabel: `${ACTORS[actor] || actor}：${text}` });
          }
        },
          rail,
          h('div', { class: 'fs-body' },
            h('div', { class: 'fs-line' },
              isDiff ? h('span', { class: `fs-mk ${dispChg}` }, CHG_SYM[dispChg] || '') : null,
              h('span', { class: 'fs-actor' }, ACTORS[actor] || actor),
              h('span', { class: 'fs-txt' }, ...(beforeText ? renderDiffSpan(beforeText, text, 'new') : [text]))
            ),
            beforeText ? h('div', { class: 'fs-was' },
              h('span', { class: 'k' }, '原'),
              h('span', null, ...renderDiffSpan(beforeText, text, 'old'))
            ) : null,
            (view !== 'before' && s.note) ? h('div', { class: 'fs-note' }, s.note) : null,
            metaKids.length ? h('div', { class: 'fs-meta' }, ...metaKids) : null
          ),
          h('div', { class: 'fs-act' },
            h('button', {
              class: 'ic-btn', style: 'width:24px;height:24px', title: '写批注 (C)',
              onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: s.id, label: `${flow.name || flow.id} · 步骤 ${i + 1}`, sublabel: `${ACTORS[actor] || actor}：${text}`, openComment: true }); }
            }, ic('comment', 13)),
            h('button', {
              class: 'ic-btn', style: 'width:24px;height:24px', title: '在右侧编辑',
              onclick: (e) => {
                e.stopPropagation();
                selectDocTarget({ kind: 'flow', flowId: flow.id, stepId: s.id, label: `${flow.name || flow.id} · 步骤 ${i + 1}`, sublabel: `${ACTORS[actor] || actor}：${text}` });
                state.rightTab = 'design';
                renderRightPanel();
                requestAnimationFrame(() => document.querySelector('#smyw-right-panel [data-fk-main]')?.focus());
              }
            }, ic('pen', 13))
          )
        );
        bodyKids.push(stepRow);
        prevCol = curCol;
        prevRemoved = isRemoved;
      });
    }

    // Inline step composer (Zero window.prompt!)
    if (isComposing) {
      const comp = state.composer;
      const submitStep = () => {
        const txt = String(comp.draft || '').trim();
        if (!txt) return;
        const nid = 'st-' + Date.now().toString(36);
        comp.draft = '';
        mutateFlows((fls) => {
          const fl = fls.find((x) => x.id === flow.id);
          if (fl) fl.steps.push({ id: nid, actor: comp.actor || 'backend', text: txt, change: 'added' });
        });
        requestAnimationFrame(() => document.getElementById('fs-composer-in')?.focus());
      };
      bodyKids.push(h('div', { class: 'fs-composer' },
        h('div', { class: 'a-pick' }, ['user', 'frontend', 'backend', 'db', 'system'].map((a) => h('button', {
          class: (comp.actor || 'backend') === a ? 'on' : '',
          style: `--ac:var(--a-${a})`,
          onclick: () => { comp.actor = a; updateStageSlot(true); requestAnimationFrame(() => document.getElementById('fs-composer-in')?.focus()); }
        }, ACTORS[a]))),
        h('input', {
          id: 'fs-composer-in', class: 'f-in', placeholder: '输入新步骤说明，Enter 连续添加，Esc 取消…',
          value: comp.draft || '',
          oninput: (e) => { comp.draft = e.target.value; },
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submitStep(); }
            else if (e.key === 'Escape') { e.preventDefault(); state.composer = null; updateStageSlot(true); }
          }
        }),
        h('button', { class: 'btn sm pri', onclick: submitStep }, '添加'),
        h('button', { class: 'btn sm', onclick: () => { state.composer = null; updateStageSlot(true); } }, '取消')
      ));
    } else if (view !== 'before') {
      bodyKids.push(h('div', {
        class: 'fs-add', style: `--rail-w:calc(${n} * 22px)`,
        onclick: openStepComposer
      }, ic('plus', 13), '添加步骤'));
    }

    return h('div', { class: 'card', 'data-flow-card': flow.id }, cardHeader, ...bodyKids);
  }

  function renderFlowsTab() {
    const flows = effectiveFlows();
    const allSteps = flows.flatMap((f) => Array.isArray(f.steps) ? f.steps : []);
    const addFlow = () => {
      const fid = 'flow-' + Date.now().toString(36);
      mutateFlows((fls) => fls.push({ id: fid, name: '未命名流程', change: 'added', steps: [] }));
      selectDocTarget({ kind: 'flow', flowId: fid, stepId: '', label: '未命名流程' });
      requestAnimationFrame(() => {
        const inp = document.querySelector('#smyw-right-panel [data-fk="flow-name"]');
        if (inp) { inp.focus(); inp.select(); }
      });
    };

    return h('div', { class: 'doc-view', id: 'smyw-doc-scroll' },
      h('div', { class: 'doc-inner' },
        h('div', { class: 'doc-hero' },
          h('div', null,
            h('h2', null, '流程变化'),
            h('p', null, `${flows.length} 条业务流程 · 共 ${allSteps.length} 个步骤（点击任意步骤在右侧直接编辑或写批注）`)
          ),
          renderStatCounts(allSteps)
        ),
        renderDocBar([
          h('button', { class: 'btn pri', onclick: addFlow }, ic('plus', 13), '新增流程')
        ]),
        ...(flows.length ? flows.map(renderFlowCard) : [h('div', { class: 'card' }, h('div', { class: 'card-empty' }, '当前方案暂无流程变化记录'))])
      )
    );
  }

  // ---- Backend & Database Tab: GitHub Diff Full-Width Schema & API Table ----
  function mutateBackend(fn) {
    pushUndo();
    fn(ensureMutableBackend());
    persist(); syncDiskEdits(); renderLeftPanel(); renderRightPanel(); updateStageSlot(true);
  }

  function renderBackendCard(mod) {
    const isModel = mod.kind === 'model';
    const rawItems = Array.isArray(mod.items) ? mod.items : [];
    const view = state.docView;
    const isDiff = view === 'diff';
    const isNewMod = mod.change === 'added';

    const visibleItems = view === 'before'
      ? (mod.change === 'added' ? [] : rawItems.filter((it) => it.change !== 'added'))
      : view === 'after'
        ? (mod.change === 'removed' ? [] : rawItems.filter((it) => it.change !== 'removed'))
        : rawItems;

    const sp = splitModName(mod.name || mod.id);
    const isHeadSel = docSelKey(state.pickedTarget) === `be:${mod.id}:`;
    const modCmts = state.comments.filter((c) => c.kind === 'backend' && c.modId === mod.id && !c.itemId).length;
    const isComposing = state.composer && state.composer.scope === 'mod' && state.composer.id === mod.id;

    const openComposer = () => {
      state.composer = isModel
        ? { scope: 'mod', id: mod.id, kind: 'field', col: '', type: 'VARCHAR(64)', cons: '' }
        : { scope: 'mod', id: mod.id, kind: 'api', method: 'POST', path: '/api/' };
      updateStageSlot(true);
      requestAnimationFrame(() => document.getElementById('tb-composer-in')?.focus());
    };

    const cardHeader = h('div', {
      class: 'card-h' + (isHeadSel ? ' sel' : ''),
      'data-sk': `be:${mod.id}:`,
      onpointerdown: (e) => {
        if (e.target.closest('button')) return;
        selectDocTarget({ kind: 'backend', modId: mod.id, itemId: '', label: `${KIND_LBL[mod.kind] || '模块'} · ${mod.name || mod.id}`, sublabel: mod.note });
      }
    },
      h('span', { class: 'card-h-ic' }, ic(isModel ? 'table' : 'server', 14)),
      h('span', { class: 'nm' }, sp.nm),
      sp.zh ? h('span', { class: 'zh' }, sp.zh) : null,
      (isDiff && mod.change && mod.change !== 'unchanged') ? h('span', { class: 'chg-tag ' + mod.change }, CHG_LBL[mod.change] || mod.change) : null,
      mod.note ? h('span', { class: 'n', title: mod.note }, mod.note) : h('span', { class: 'spacer' }),
      isDiff ? renderStatCounts(rawItems) : null,
      modCmts ? h('span', {
        class: 'inline-cmt-badge',
        onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'backend', modId: mod.id, itemId: '', label: mod.name || mod.id, openComment: true }); }
      }, ic('comment', 10), String(modCmts)) : null,
      h('button', {
        class: 'btn sm',
        onclick: (e) => { e.stopPropagation(); openComposer(); }
      }, ic('plus', 11), isModel ? '字段' : '接口')
    );

    const bodyKids = [];
    if (!visibleItems.length) {
      bodyKids.push(h('div', { class: 'card-empty' }, view === 'before' ? (isModel ? '改动前无此数据表' : '改动前无此服务') : '暂无条目'));
    } else {
      if (isModel) {
        bodyKids.push(h('div', { class: 'tb-cols' },
          h('span', null, ''), h('span', null, '字段'), h('span', null, '类型 / 变更详情'), h('span', { style: 'text-align:right' }, '约束'), h('span', null, '')
        ));
      } else {
        bodyKids.push(h('div', { class: 'tb-cols ep-cols' },
          h('span', null, ''), h('span', null, '方法'), h('span', null, '路径 / 定义'), h('span', null, '')
        ));
      }

      const foldKey = 'be:' + mod.id;
      const shouldFold = isDiff && state.onlyChanged && !state.unfolded[foldKey];
      const chunks = [];
      visibleItems.forEach((it) => {
        const chg = it.change || 'unchanged';
        if (shouldFold && chg === 'unchanged') {
          const prevC = chunks[chunks.length - 1];
          if (prevC && prevC.kind === 'fold') prevC.items.push(it);
          else chunks.push({ kind: 'fold', items: [it] });
        } else {
          chunks.push({ kind: 'item', it });
        }
      });

      chunks.forEach((chunk) => {
        if (chunk.kind === 'fold') {
          bodyKids.push(h('div', {
            class: 'fold',
            onclick: () => { state.unfolded[foldKey] = true; updateStageSlot(true); }
          }, ic('more', 14), `展开 ${chunk.items.length} 个未改动${isModel ? '字段' : '条目'}`));
          return;
        }
        const it = chunk.it;
        const rawChg = it.change || 'unchanged';
        const dispChg = isDiff ? rawChg : 'unchanged';
        const quietAdd = isDiff && isNewMod && dispChg === 'added';
        const sk = `be:${mod.id}:${it.id}`;
        const isSel = docSelKey(state.pickedTarget) === sk;
        const itCmts = state.comments.filter((c) => c.kind === 'backend' && c.modId === mod.id && c.itemId === it.id);

        const activeObj = view === 'before'
          ? Object.assign({}, it, { name: (it.before && it.before.name) || it.name, note: (it.before && it.before.note) || (rawChg === 'unchanged' ? it.note : '') })
          : it;
        const curP = parseItem(activeObj);
        const oldP = (isDiff && rawChg === 'modified' && it.before && it.before.name) ? parseItem({ kind: it.kind, name: it.before.name }) : null;
        const noteTxt = activeObj.note || '';
        const oldNote = (isDiff && rawChg === 'modified' && it.before && it.before.note && it.before.note !== it.note) ? it.before.note : '';

        const actSlot = h('div', { class: 'act' },
          itCmts.length ? h('span', {
            class: 'inline-cmt-badge',
            onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it.id, label: `${mod.name} · ${it.name}`, openComment: true }); }
          }, String(itCmts.length)) : null,
          h('button', {
            class: 'ic-btn', style: 'width:22px;height:22px', title: '写批注 (C)',
            onclick: (e) => { e.stopPropagation(); selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it.id, label: `${mod.name} · ${it.name}`, sublabel: it.note, openComment: true }); }
          }, ic('comment', 12)),
          h('button', {
            class: 'ic-btn', style: 'width:22px;height:22px', title: '在右侧编辑',
            onclick: (e) => {
              e.stopPropagation();
              selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it.id, label: `${mod.name} · ${it.name}`, sublabel: it.note });
              state.rightTab = 'design';
              renderRightPanel();
              requestAnimationFrame(() => document.querySelector('#smyw-right-panel [data-fk-main]')?.focus());
            }
          }, ic('pen', 12))
        );

        if (isModel) {
          const colChanged = oldP && oldP.col !== curP.col;
          const typChanged = oldP && oldP.type !== curP.type;
          const consList = curP.cons || [];
          bodyKids.push(h('div', {
            class: `tb-tr ${dispChg}` + (quietAdd ? ' quiet-add' : '') + (isSel ? ' sel' : ''),
            'data-sk': sk,
            onpointerdown: (e) => {
              if (e.target.closest('button')) return;
              selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it.id, label: `${mod.name} · ${it.name}`, sublabel: it.note });
            }
          },
            h('span', { class: 'g' }, CHG_SYM[dispChg] || ''),
            h('div', { style: 'min-width:0' },
              h('div', { class: 'col', title: curP.col }, curP.col),
              colChanged ? h('span', { class: 'old' }, oldP.col) : null
            ),
            h('div', { style: 'min-width:0' },
              h('div', { class: 'typ' }, ...(typChanged ? renderDiffSpan(oldP.type, curP.type, 'new') : [curP.type])),
              typChanged ? h('span', { class: 'old' }, ...renderDiffSpan(oldP.type, curP.type, 'old')) : null
            ),
            h('div', { class: 'cons' }, consList.map((c) => {
              const up = c.toUpperCase();
              const cls = up === 'PK' ? 'cn pk' : up === 'INDEX' ? 'cn idx' : up === 'UNIQUE' ? 'cn uniq' : 'cn';
              return h('span', { class: cls }, c);
            })),
            actSlot,
            (noteTxt || oldNote) ? h('div', { class: 'desc' }, noteTxt, oldNote ? h('span', { class: 'was' }, `原：${oldNote}`) : null) : null
          ));
        } else {
          const mth = curP.method || 'API';
          const mthCls = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(mth) ? mth.toLowerCase() : (mth === 'CFG' ? 'cfg' : mth === 'JOB' ? 'job' : 'fn');
          const pathChanged = oldP && oldP.path !== curP.path;
          bodyKids.push(h('div', {
            class: `tb-tr ep-tr ${dispChg}` + (quietAdd ? ' quiet-add' : '') + (isSel ? ' sel' : ''),
            'data-sk': sk,
            onpointerdown: (e) => {
              if (e.target.closest('button')) return;
              selectDocTarget({ kind: 'backend', modId: mod.id, itemId: it.id, label: `${mod.name} · ${it.name}`, sublabel: it.note });
            }
          },
            h('span', { class: 'g' }, CHG_SYM[dispChg] || ''),
            h('span', { class: `mth ${mthCls}` }, mth === 'DELETE' ? 'DEL' : mth),
            h('div', { style: 'min-width:0' },
              h('div', { class: 'path' },
                ...(pathChanged ? renderDiffSpan(oldP.path, curP.path, 'new') : renderPathNodes(curP.path)),
                curP.value ? h('span', { class: 'val' }, `= ${curP.value}`) : null
              ),
              pathChanged ? h('span', { class: 'old' }, oldP.path) : null
            ),
            actSlot,
            (noteTxt || oldNote) ? h('div', { class: 'desc' }, noteTxt, oldNote ? h('span', { class: 'was' }, `原：${oldNote}`) : null) : null
          ));
        }
      });
    }

    // Inline table/endpoint composer (Zero window.prompt!)
    if (isComposing) {
      const comp = state.composer;
      const submitItem = () => {
        if (isModel) {
          const col = String(comp.col || '').trim();
          if (!col) return;
          const nm = joinField({ col, type: comp.type, cons: comp.cons });
          comp.col = ''; comp.cons = '';
          mutateBackend((bs) => {
            const m = bs.find((x) => x.id === mod.id);
            if (m) m.items.push({ id: 'bi-' + Date.now().toString(36), kind: 'field', name: nm, change: 'added' });
          });
        } else {
          const p = String(comp.path || '').trim();
          if (!p) return;
          const nm = comp.method === 'CFG' ? p : `${comp.method || 'POST'} ${p}`;
          comp.path = '/api/';
          mutateBackend((bs) => {
            const m = bs.find((x) => x.id === mod.id);
            if (m) m.items.push({ id: 'bi-' + Date.now().toString(36), kind: comp.method === 'CFG' ? 'config' : 'api', name: nm, change: 'added' });
          });
        }
        requestAnimationFrame(() => document.getElementById('tb-composer-in')?.focus());
      };
      const onCompKey = (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submitItem(); }
        else if (e.key === 'Escape') { e.preventDefault(); state.composer = null; updateStageSlot(true); }
      };
      if (isModel) {
        bodyKids.push(h('div', { class: 'tb-composer' },
          h('input', { id: 'tb-composer-in', class: 'f-in', style: 'width:150px', placeholder: '字段名 column_name', value: comp.col || '', oninput: (e) => { comp.col = e.target.value; }, onkeydown: onCompKey }),
          h('input', { class: 'f-in', style: 'flex:1;min-width:130px', placeholder: '类型 VARCHAR(64)', value: comp.type || '', oninput: (e) => { comp.type = e.target.value; }, onkeydown: onCompKey }),
          h('input', { class: 'f-in', style: 'width:110px', placeholder: '约束 NOT NULL', value: comp.cons || '', oninput: (e) => { comp.cons = e.target.value; }, onkeydown: onCompKey }),
          h('button', { class: 'btn sm pri', onclick: submitItem }, '添加'),
          h('button', { class: 'btn sm', onclick: () => { state.composer = null; updateStageSlot(true); } }, '取消')
        ));
      } else {
        bodyKids.push(h('div', { class: 'tb-composer' },
          h('select', { class: 'f-sel', style: 'width:84px', onchange: (e) => { comp.method = e.target.value; } },
            ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'CFG'].map((m) => h('option', { value: m, selected: (comp.method || 'POST') === m }, m))
          ),
          h('input', { id: 'tb-composer-in', class: 'f-in', style: 'flex:1;min-width:200px', placeholder: '/api/resource/:id', value: comp.path || '', oninput: (e) => { comp.path = e.target.value; }, onkeydown: onCompKey }),
          h('button', { class: 'btn sm pri', onclick: submitItem }, '添加'),
          h('button', { class: 'btn sm', onclick: () => { state.composer = null; updateStageSlot(true); } }, '取消')
        ));
      }
    } else if (view !== 'before') {
      bodyKids.push(h('div', { class: 'fs-add', style: '--rail-w:22px', onclick: openComposer }, ic('plus', 13), isModel ? '添加字段' : '添加接口'));
    }

    return h('div', { class: 'card', 'data-be-card': mod.id }, cardHeader, ...bodyKids);
  }

  function renderBackendTab() {
    const backend = effectiveBackend();
    const models = backend.filter((m) => m.kind === 'model');
    const services = backend.filter((m) => m.kind !== 'model');
    const allItems = backend.flatMap((m) => Array.isArray(m.items) ? m.items : []);

    const addModule = (kind) => {
      const mid = 'be-' + Date.now().toString(36);
      const defName = kind === 'model' ? 'new_table（新数据表）' : 'NewService';
      mutateBackend((bs) => bs.push({ id: mid, name: defName, kind, change: 'added', items: [] }));
      selectDocTarget({ kind: 'backend', modId: mid, itemId: '', label: defName });
      requestAnimationFrame(() => {
        const inp = document.querySelector('#smyw-right-panel [data-fk="mod-nm"]');
        if (inp) { inp.focus(); inp.select(); }
      });
    };

    const viewFilter = (m) => state.docView === 'before' ? m.change !== 'added' : state.docView === 'after' ? m.change !== 'removed' : true;
    const visModels = models.filter(viewFilter);
    const visServices = services.filter(viewFilter);

    return h('div', { class: 'doc-view', id: 'smyw-doc-scroll' },
      h('div', { class: 'doc-inner' },
        h('div', { class: 'doc-hero' },
          h('div', null,
            h('h2', null, '后端与数据'),
            h('p', null, `${models.length} 张数据表 · ${services.length} 个后端服务（点击任意字段或接口在右侧直接编辑）`)
          ),
          renderStatCounts(allItems)
        ),
        renderDocBar([
          h('button', { class: 'btn', onclick: () => addModule('model') }, ic('plus', 12), '新增数据表'),
          h('button', { class: 'btn pri', onclick: () => addModule('service') }, ic('plus', 12), '新增服务')
        ]),
        h('div', { class: 'grp-h' }, ic('table', 13), `数据库表结构 · ${visModels.length} 张表`),
        ...(visModels.length ? visModels.map(renderBackendCard) : [h('div', { class: 'card' }, h('div', { class: 'card-empty' }, '该视图下无数据表'))]),
        h('div', { class: 'grp-h', style: 'margin-top:4px' }, ic('server', 13), `后端服务与接口 · ${visServices.length} 个服务`),
        ...(visServices.length ? visServices.map(renderBackendCard) : [h('div', { class: 'card' }, h('div', { class: 'card-empty' }, '该视图下无后端服务'))])
      )
    );
  }

  // ---- Feedback & Decisions Tab: Linear / Figma Review Summary ----
  function jumpToComment(c) {
    const kind = c.kind || 'node';
    if (kind === 'flow') {
      state.tab = 'flows';
      render();
      selectDocTarget({ kind: 'flow', flowId: c.flowId, stepId: c.stepId, label: c.label, openComment: true });
      requestAnimationFrame(() => document.querySelector(`.doc-view [data-sk="flow:${CSS.escape(c.flowId || '')}:${CSS.escape(c.stepId || '')}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } else if (kind === 'backend') {
      state.tab = 'backend';
      render();
      selectDocTarget({ kind: 'backend', modId: c.modId, itemId: c.itemId || '', label: c.label, openComment: true });
      requestAnimationFrame(() => document.querySelector(`.doc-view [data-sk="be:${CSS.escape(c.modId || '')}:${CSS.escape(c.itemId || '')}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } else if (Array.isArray(c.targets) && c.targets.length > 1) {
      state.tab = 'canvas';
      state.rightTab = 'comment';
      setPickedTargets(c.targets.map((t) => Object.assign({ kind: 'node' }, t)));
      setRightCollapsed(false);
      render();
      focusChange(c.changeId, c.page, c.selector);
    } else {
      openTargetDrawer({ kind: 'node', side: c.side || 'after', page: c.page, changeId: c.changeId, selector: c.selector, label: c.label, openComment: true });
      focusChange(c.changeId, c.page, c.selector);
    }
  }

  function renderInlineCode(text) {
    const frag = document.createDocumentFragment();
    const parts = String(text || '').split(/(`[^`\n]+`)/g);
    for (const part of parts) {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        frag.appendChild(h('code', { class: 'spec-code' }, part.slice(1, -1)));
      } else if (part) {
        frag.appendChild(document.createTextNode(part));
      }
    }
    return frag;
  }

  function specPickDetail() {
    const flow = SPEC.businessFlow;
    const pick = state.specPick;
    const dts = SPEC.decisionTables || [];
    if (!pick || !resolveTarget(flow, pick, dts)) return null;
    const label = (id) => id === null ? '开始' : (flow.states.find((st) => st.id === id) || { label: id }).label;
    const row = (k, v, attrs) => h('div', { class: 'spec-pick-row', ...attrs }, h('div', { class: 'spec-pick-k' }, k), h('div', { class: 'spec-pick-v' }, v));
    const body = [];
    let title = '';
    if (pick.kind === 'decision-row') {
      const dt = dts.find((t) => t.rows.some((r) => r.key === pick.key && r.line === pick.line));
      const item = dt.rows.find((r) => r.key === pick.key && r.line === pick.line);
      title = `${dt.title} · ${item.key}`;
      dt.headers.forEach((hdr, i) => body.push(row(hdr || `列 ${i + 1}`, item.cells[i] || '—')));
      if (item.severity) body.push(row('违反级别', item.severity, { 'data-pick': 'severity' }));
      if (item.isUnknown) body.push(row('待裁决', '该行含 Unknown，终审须明确预期输出并拍板', { 'data-pick': 'unknown' }));
      body.push(row(`原文 · 第 ${item.line} 行`, h('code', null, item.raw), { 'data-pick': 'raw' }));
    } else if (pick.kind === 'transition') {
      const edge = flow.transitions.find((t) => t.key === pick.key && t.line === pick.line);
      title = `${edge.id || edge.key}　${edge.event}`;
      body.push(
        row('起止状态', `${label(edge.from)}　→　${edge.to === null ? '结束' : label(edge.to)}`, { 'data-pick': 'trace' }),
        row('触发事件', edge.event, { 'data-pick': 'event' }),
        row('转移条件', edge.condition || '原文未写条件', { 'data-pick': 'condition' }),
        row(`完整原文 · 第 ${edge.line} 行`, h('code', null, edge.raw), { 'data-pick': 'raw' })
      );
      if (edge.display && edge.display.source === 'plan') body.push(row('图上短句 · plan.json specDisplay', [edge.display.title, edge.display.note].filter(Boolean).join(' · ')));
    } else if (pick.kind === 'state') {
      const st = flow.states.find((x) => x.id === pick.key);
      const outcome = flow.outcomes.find((o) => o.state === pick.key);
      title = `${st.label}　${st.id}`;
      body.push(
        row('状态 ID', h('code', null, st.id), { 'data-pick': 'id' }),
        row(`原文 · 第 ${st.line} 行`, h('code', null, st.raw), { 'data-pick': 'raw' })
      );
      if (st.violation) {
        const vRules = st.violation.rules || [];
        body.push(row('语义违约叠层', `${st.violation.kind}${vRules.length ? ` · ${vRules.join(', ')}` : ''}（第 ${st.violation.line} 行）`, { 'data-pick': 'violation' }));
        const traces = (flow.counterexamples || []).filter((tr) =>
          tr.state === st.id || tr.state === st.label || vRules.includes(tr.rule)
        );
        for (const tr of traces) {
          body.push(row(`反例轨迹 · ${tr.rule}（第 ${tr.line} 行）`, tr.steps.join(' → '), { 'data-pick': 'counterexample' }));
        }
      }
      if (outcome) body.push(row(`退出码 · ${outcome.rule}`, `退出 ${outcome.exitCode}：${outcome.raw}`));
    } else {
      title = pick.kind === 'flow' ? '整张业务流程图' : pick.kind === 'entry' ? '入口' : '结束';
      body.push(row('原文行', `第 ${pick.line} 行`, { 'data-pick': 'raw' }));
      if (pick.kind === 'flow' && flow.status === 'raw-only') body.push(row('本节原文', h('code', null, flow.source), { 'data-pick': 'source' }));
    }
    return h('div', { class: 'p-sec', 'data-spec-pick': pick.kind },
      h('div', { class: 'p-sec-h' }, h('span', null, '选中目标')),
      h('div', { class: 'spec-pick-title' }, title),
      ...body
    );
  }

  function renderSpecFlow() {
    const flow = SPEC.businessFlow;
    if (!flow || flow.status === 'omitted') return null;
    return renderVerticalFlow(flow, {
      source: flow.status === 'raw-only' ? flow.source : SPEC.businessFlowMermaid || '',
      selected: state.specPick,
      onSelect: (picked) => { state.specPick = picked; renderRightPanel(); },
      onReject: (picked) => showToast(`已拒绝选择：${picked.key} 与第 ${picked.line} 行原文对不上`),
    });
  }

  function renderSpecTab() {
    const inner = h('div', { class: 'doc-inner' });
    const flowView = SPEC.available ? renderSpecFlow() : null;
    const flow = SPEC.businessFlow;
    const unparsed = flow ? flow.issues.filter((issue) => issue.kind === 'unparsed').length : 0;
    const sourceCount = flow ? flow.transitions.length + unparsed : 0;
    const gaps = flowView ? flowView.flowCoverage.missing.length + unparsed : 0;
    const hero = h('div', { class: 'doc-hero' },
      h('div', null, h('h2', null, 'Spec 合同')),
      SPEC.available ? h('div', { class: 'stat' },
        ...(flow && flow.status !== 'omitted' ? [
          h('span', { class: gaps ? 'gap' : null, 'data-spec-count': 'transitions' }, gaps ? `${sourceCount - gaps}/${sourceCount} 转移 · 缺 ${gaps}` : `${sourceCount} 转移`), '·',
          h('span', null, `${(SPEC.rules || []).length} 规则`), '·',
        ] : (SPEC.rules?.length ? [h('span', null, `${SPEC.rules.length} 规则`), '·'] : [])),
        h('span', null, `${(SPEC.scenarios || []).length} 场景`)
      ) : null
    );
    inner.appendChild(hero);

    if (SPEC.confirmedQuestions?.length) {
      inner.appendChild(h('section', { class: 'card' },
        h('div', { class: 'card-h' }, h('span', { class: 't' }, '确认版问题'), h('span', { class: 'chip' }, '只读')),
        ...SPEC.confirmedQuestions.map(q => h('div', { class: 'spec-prose' },
          h('strong', null, q.q), (q.options || []).map(option => h('div', null, option))
        ))
      ));
    }
    if (!SPEC.available) {
      inner.appendChild(h('section', { class: 'card' },
        h('div', { class: 'card-h' }, h('span', { class: 't' }, '未找到 Spec 文本源'), h('span', { class: 'chg-tag removed' }, 'MissingEvidence')),
        h('div', { class: 'card-empty' }, PLAN.stage === 'done'
          ? '这份对比未附 Spec 原文。请回到对应的 Spec 查看正文。'
          : '请将草稿保存为 spec-draft.md，执行 spec-preview build 后刷新。')
      ));
      return h('div', { class: 'doc-view', id: 'smyw-doc-scroll' }, inner);
    }

    const source = h('section', { class: 'card', 'data-spec-card': 'source' },
      h('div', { class: 'card-h' }, h('span', { class: 't' }, 'Spec 原文')),
      h('pre', { class: 'spec-pre' }, SPEC.rawMarkdown)
    );
    hero.appendChild(h('button', {
      class: 'btn sm', onclick: () => source.scrollIntoView({ block: 'start' })
    }, '查看完整原文'));

    if (flowView || (SPEC.rules && SPEC.rules.length)) {
      const flowCard = h('section', { class: 'card', 'data-spec-card': 'flow' },
        h('div', { class: 'card-h' }, h('span', { class: 't' }, '业务流程'))
      );
      if (flowView) {
        flowCard.firstChild.appendChild(flowView.querySelector('.vf-head'));
        flowCard.appendChild(flowView);
        flowCard.appendChild(h('div', { class: 'spec-foot' }, '只读投影自 spec-draft.md（单一真相源）。点选入口、状态或转移，在右栏核对原文；在「反馈与决策」点一次「确认方案」签发双锁。'))
      }
      for (const rule of SPEC.rules || []) {
        const m = /^(R\d+)\s*[:：]?\s*(.*)$/.exec(rule);
        const rid = m ? m[1] : null;
        flowCard.appendChild(h('div', {
          class: 'spec-rule-row' + (rid && state.traceRule === rid ? ' trace-hit' : ''),
          'data-spec-rule': rid,
          onclick: rid ? () => {
            state.traceRule = state.traceRule === rid ? null : rid;
            inner.querySelectorAll('[data-spec-rules]').forEach((el) => {
              const list = (el.getAttribute('data-spec-rules') || '').split(',').map((s) => s.trim());
              el.classList.toggle('trace-hit', !!state.traceRule && list.includes(state.traceRule));
            });
            inner.querySelectorAll('[data-spec-rule]').forEach((el) => {
              el.classList.toggle('trace-hit', !!state.traceRule && el.getAttribute('data-spec-rule') === state.traceRule);
            });
          } : null,
        },
          h('span', { class: 'spec-rule-id' }, rid || 'R'),
          h('div', { class: 'spec-rule-txt' }, renderInlineCode(m ? m[2] : rule))
        ));
      }
      inner.insertBefore(flowCard, hero.nextSibling);
    }

    for (const [title, text] of [['Problem Statement', SPEC.problem], ['Solution', SPEC.solution]]) {
      if (!text) continue;
      inner.appendChild(h('section', { class: 'card' },
        h('div', { class: 'card-h' }, h('span', { class: 't' }, title)),
        h('div', { class: 'spec-prose' }, renderInlineCode(text))
      ));
    }

    const scCard = h('section', { class: 'card', 'data-spec-card': 'scenarios' },
      h('div', { class: 'card-h' },
        h('span', { class: 't' }, 'Testing Decisions'),
        h('span', { class: 'chip' }, `${(SPEC.scenarios || []).length} 场景`)
      )
    );
    if (SPEC.scenarios && SPEC.scenarios.length) {
      scCard.appendChild(h('div', { class: 'spec-sc-cols' },
        h('span', null, 'id'), h('span', null, 'covers'), h('span', null, '可观察结果（then）'), h('span', null, '公开 Seam')
      ));
      for (const sc of SPEC.scenarios) {
        const scRules = [...new Set([...String(sc.covers || '').matchAll(/\bR\d+\b/g)].map((m) => m[0]))];
        scCard.appendChild(h('div', { class: 'spec-sc-tr', 'data-spec-rules': scRules.length ? scRules.join(',') : null },
          h('span', { class: 'col' }, sc.id),
          h('span', { class: 'typ' }, sc.covers),
          h('span', null, renderInlineCode(sc.then)),
          h('span', { class: 'ins-mono', style: 'color:var(--text-2)' }, sc.seam)
        ));
      }
    } else {
      scCard.appendChild(h('div', { class: 'card-empty' }, '暂无场景表记录。'));
    }
    inner.appendChild(scCard);

    if (SPEC.decisionTables && SPEC.decisionTables.length) {
      const dtCard = h('section', { class: 'card', 'data-spec-card': 'decision-tables' },
        h('div', { class: 'card-h' },
          h('span', { class: 't' }, '判定表'),
          h('span', { class: 'chip' }, `${SPEC.decisionTables.length} 张`)
        )
      );
      for (const dt of SPEC.decisionTables) {
        const sub = h('div', { class: 'dt-block', 'data-dt-id': dt.id },
          h('div', { class: 'dt-head' },
            h('strong', null, dt.title),
            dt.rule ? h('span', { class: 'spec-rule-id' }, dt.rule) : null,
            h('span', { class: 'chip' }, `${dt.rows.length} 行`),
            dt.unknownCount ? h('span', { class: 'chg-tag modified' }, `${dt.unknownCount} Unknown 待拍板`) : null,
            !dt.hasFallback ? h('span', { class: 'chg-tag removed' }, '缺兜底行') : null
          ),
          h('div', { class: 'dt-grid', style: `--dt-cols:${dt.headers.length}` },
            h('div', { class: 'dt-hdr' }, dt.headers.map((col) => h('span', null, col))),
            dt.rows.map((r) => {
              const on = state.specPick?.kind === 'decision-row' && state.specPick.key === r.key && state.specPick.line === r.line;
              return h('button', {
                type: 'button',
                class: 'dt-row' + (r.isUnknown ? ' dt-unknown' : '') + (r.severity === 'P0' || r.severity === 'P1' ? ' dt-p1' : '') + (r.isFallback ? ' dt-fallback' : ''),
                'data-spec-target': 'decision-row',
                'data-spec-key': r.key,
                'data-spec-line': r.line,
                'data-spec-rules': r.rules.length ? r.rules.join(',') : null,
                'aria-pressed': String(!!on),
                onclick: () => {
                  const picked = { kind: 'decision-row', key: r.key, line: r.line };
                  if (!resolveTarget(SPEC.businessFlow, picked, SPEC.decisionTables)) {
                    showToast(`已拒绝选择：${picked.key} 与第 ${picked.line} 行原文对不上`);
                    return;
                  }
                  state.specPick = picked;
                  dtCard.querySelectorAll('.dt-row').forEach((el) => el.setAttribute('aria-pressed', String(el.getAttribute('data-spec-key') === r.key)));
                  renderRightPanel();
                },
              }, r.cells.map((cell) => h('span', null, renderInlineCode(cell))));
            })
          )
        );
        dtCard.appendChild(sub);
      }
      inner.appendChild(dtCard);
    }

    if (SPEC.dependencies && SPEC.dependencies.length) {
      const depCard = h('section', { class: 'card', 'data-spec-card': 'deps' },
        h('div', { class: 'card-h' }, h('span', { class: 't' }, 'Dependencies'))
      );
      for (const line of SPEC.dependencies) {
        const idx = line.search(/[:：]/);
        const k = idx > 0 ? line.slice(0, idx).trim() : '项';
        const v = idx > 0 ? line.slice(idx + 1).trim() : line;
        depCard.appendChild(h('div', { class: 'spec-meta-row' },
          h('span', { class: 'spec-meta-k' }, k),
          h('span', { class: 'spec-meta-v' }, v)
        ));
      }
      inner.appendChild(depCard);
    }

    inner.appendChild(source);
    return h('div', { class: 'doc-view', id: 'smyw-doc-scroll' }, inner);
  }

  function renderFeedbackTab() {
    const qs = Array.isArray(PLAN.questions) ? PLAN.questions : [];
    const answeredCnt = qs.filter((q) => state.answers[q.id] && String(state.answers[q.id]).trim()).length;
    const md = buildFeedbackMarkdown();
    const refreshPre = () => { const pre = document.getElementById('smyw-fb-out'); if (pre) pre.value = buildFeedbackMarkdown(); };

    // Unified Action List (comments + canvas direct edits)
    const unified = [
      ...state.comments.map((c) => ({ type: 'comment', data: c })),
      ...state.editOps.map((op) => ({ type: 'edit', data: op }))
    ];
    const filteredList = state.fbFilter === 'comments'
      ? unified.filter((x) => x.type === 'comment')
      : state.fbFilter === 'edits'
        ? unified.filter((x) => x.type === 'edit')
        : unified;

    const sevColor = (sev) => sev === '必须改' ? 'var(--del)' : sev === '疑问' ? 'var(--mod)' : 'var(--accent)';

    return h('div', { class: 'doc-view', id: 'smyw-doc-scroll' },
      h('div', { class: 'doc-inner narrow' },
        h('div', { class: 'doc-hero' },
          h('div', null,
            h('h2', null, '反馈与决策'),
            h('div', { class: 'fb-kpis' },
              qs.length ? h('span', null, '决策 ', h('b', null, `${answeredCnt}/${qs.length}`), ' 已定') : null,
              h('span', null, h('b', null, String(state.comments.length)), ' 条批注'),
              h('span', null, h('b', null, String(state.editOps.length)), ' 处画布修改'),
              state.tags.length ? h('span', null, h('b', null, String(state.tags.length)), ' 个风格标签') : null
            )
          )
        ),

        // Sticky Export Action Bar
        h('div', { class: 'doc-bar' },
          h('button', { class: 'btn', onclick: copyFeedback }, ic('copy', 13), '复制 Markdown'),
          h('button', { class: 'btn', onclick: downloadMarkdown }, ic('download', 13), '下载 .md'),
          h('div', { class: 'spacer' }),
          LIVE_CHAT ? h('button', {
            class: 'btn pri',
            onclick: () => { state.rightTab = 'agent'; setRightCollapsed(false); sendLiveChat('请根据附带的评审反馈与画布修改更新方案。', { includeFeedback: true }); renderRightPanel(); }
          }, ic('bot', 13), '发给 Agent 执行') : LIVE_TOKEN ? renderApproveButton('btn pri') : null
        ),

        // 0. Multi-Prototype Choice Card
        isMultiPrototype() ? (() => {
          const protoList = prototypePages();
          const sel = state.selectedPrototype;
          const chosenTxt = selectedPrototypeSummary();
          return h('div', { class: 'card' },
            h('div', { class: 'card-h', style: 'cursor:default' },
              h('span', { class: 't' }, '选定原型方案'),
              h('span', { class: 'stat' }, `${protoList.length} 套可选`),
              h('div', { class: 'spacer' }),
              chosenTxt ? h('span', { class: 'chg-tag added' }, `已选：${chosenTxt}`) : h('span', { class: 'chg-tag modified' }, '待选择')
            ),
            h('div', { class: 'dq', 'data-dq': '__prototype_choice__' },
              h('span', { class: 'dq-n' + (sel ? ' done' : '') }, sel ? ic('check', 11) : '★'),
              h('div', { class: 'dq-q' }, '确认最终采用哪套原型方案进入实现？（支持单选或组合多套优点）'),
              h('div', { class: 'dq-opts' },
                ...protoList.map((pg, pi) => {
                  const on = !!(sel && sel.mode === 'single' && sel.pageId === pg.id);
                  const cmtCnt = state.comments.filter((x) => x.page === pg.id).length;
                  const lbl = pg.variant && pg.name && pg.name.startsWith(pg.variant)
                    ? `方案 ${pg.name}`
                    : (pg.variant ? `方案 ${pg.variant} · ${pg.name || pg.id}` : (pg.name || `方案 ${pi + 1}`));
                  return h('button', {
                    class: 'opt' + (on ? ' on' : ''),
                    onclick: () => choosePrototype(pg.id, { focus: false })
                  }, h('span', { class: 'rd' }), h('span', null, lbl), cmtCnt ? h('span', { class: 'rec' }, `${cmtCnt} 批注`) : null);
                }),
                h('button', {
                  class: 'opt' + (sel && sel.mode === 'hybrid' ? ' on' : ''),
                  onclick: () => choosePrototype('hybrid', { focus: false })
                }, h('span', { class: 'rd' }), h('span', null, '组合方案（融合多套方案优点）'))
              ),
              h('div', { class: 'dq-custom' },
                h('input', {
                  class: 'f-in',
                  placeholder: sel && sel.mode === 'hybrid' ? '请说明组合方式（例如：采用 B 的顶部摘要 + C 的双栏队列）…' : '可选：补充选择理由或需微调的细节…',
                  value: (sel && sel.note) || '',
                  oninput: (e) => {
                    if (!state.selectedPrototype) {
                      state.selectedPrototype = { mode: 'hybrid', pageId: '', variant: '', label: '组合方案', note: e.target.value };
                    } else {
                      state.selectedPrototype = Object.assign({}, state.selectedPrototype, { note: e.target.value });
                    }
                    persist();
                    refreshPre();
                    renderLeftPanel();
                  }
                })
              )
            )
          );
        })() : null,

        // 1. Decision Cards
        qs.length ? h('div', { class: 'card' },
          h('div', { class: 'card-h', style: 'cursor:default' },
            h('span', { class: 't' }, '待确认决策'),
            h('span', { class: 'stat' }, `${answeredCnt} / ${qs.length}`),
            h('div', { class: 'spacer' }),
            answeredCnt === qs.length ? h('span', { class: 'chg-tag added' }, '已全部确认') : h('span', { class: 'chg-tag modified' }, `待定 ${qs.length - answeredCnt}`)
          ),
          ...qs.map((q, qi) => {
            const ans = String(state.answers[q.id] || '').trim();
            const isPreset = (q.options || []).includes(ans);
            const hasCustom = !!ans && !isPreset;
            const customOpen = hasCustom || !!state.customQOpen[q.id];
            return h('div', { class: 'dq', 'data-dq': q.id },
              h('span', { class: 'dq-n' + (ans ? ' done' : '') }, ans ? ic('check', 11) : String(qi + 1)),
              h('div', { class: 'dq-q' }, q.q),
              h('div', { class: 'dq-opts' }, (q.options || []).map((rawOpt) => {
                const isRec = /[（(]推荐[)）]/.test(rawOpt);
                const cleanLbl = rawOpt.replace(/[（(]推荐[)）]/g, '').trim();
                const on = ans === rawOpt;
                return h('button', {
                  class: 'opt' + (on ? ' on' : ''),
                  onclick: () => {
                    pushUndo();
                    state.answers[q.id] = on ? '' : rawOpt;
                    persist(); renderLeftPanel(); renderRightPanel(); updateStageSlot(true);
                  }
                }, h('span', { class: 'rd' }), h('span', null, cleanLbl), isRec ? h('span', { class: 'rec' }, '推荐') : null);
              })),
              customOpen ? h('div', { class: 'dq-custom' },
                h('input', {
                  class: 'f-in', placeholder: '输入自定义决定…', value: hasCustom ? ans : '',
                  oninput: (e) => { state.answers[q.id] = e.target.value; persist(); refreshPre(); renderLeftPanel(); }
                })
              ) : h('button', {
                class: 'dq-more',
                onclick: () => { state.customQOpen[q.id] = true; updateStageSlot(true); }
              }, '+ 其他决定…')
            );
          })
        ) : null,

        // 2. Unified Action List (Comments + Canvas Direct Edits)
        h('div', { class: 'card' },
          h('div', { class: 'card-h', style: 'cursor:default' },
            h('span', { class: 't' }, '待处理清单'),
            h('span', { class: 'stat' }, String(unified.length)),
            h('div', { class: 'spacer' }),
            h('div', { class: 'f-seg', style: 'width:auto' }, [
              ['all', `全部 ${unified.length}`],
              ['comments', `批注 ${state.comments.length}`],
              ['edits', `画布修改 ${state.editOps.length}`]
            ].map(([k, l]) => h('button', {
              class: state.fbFilter === k ? 'on' : '', style: 'flex:none;padding:0 8px',
              onclick: () => { state.fbFilter = k; updateStageSlot(true); }
            }, l)))
          ),
          ...(filteredList.length ? filteredList.map((entry) => {
            if (entry.type === 'comment') {
              const c = entry.data;
              const srcIc = c.kind === 'flow' ? 'flow' : c.kind === 'backend' ? 'db' : 'layout';
              return h('div', { class: 'fi', onclick: () => jumpToComment(c) },
                h('span', { class: 'fi-dot', style: `background:${sevColor(c.severity)}` }),
                h('span', { class: 'fi-ic' }, ic(srcIc, 13)),
                h('div', { class: 'fi-head' },
                  h('span', { class: 'fi-t' }, c.label || '批注'),
                  h('span', { class: 'fi-m' }, `${c.severity} · ${c.category}${Array.isArray(c.targets) && c.targets.length > 1 ? ` · ${c.targets.length} 个控件` : ''}`)
                ),
                h('div', { class: 'fi-act' },
                  h('button', { class: 'ic-btn', style: 'width:22px;height:22px', title: '定位', onclick: (e) => { e.stopPropagation(); jumpToComment(c); } }, ic('arrow-up-right', 13)),
                  h('button', {
                    class: 'ic-btn danger', style: 'width:22px;height:22px', title: '删除',
                    onclick: (e) => { e.stopPropagation(); pushUndo(); state.comments = state.comments.filter((x) => x.id !== c.id); persist(); syncFramesState(); renderLeftPanel(); renderRightPanel(); updateStageSlot(true); }
                  }, ic('trash', 12))
                ),
                h('div', { class: 'fi-x' }, c.text)
              );
            }
            const op = entry.data;
            return h('div', {
              class: 'fi',
              onclick: () => { state.tab = 'canvas'; render(); }
            },
              h('span', { class: 'fi-dot', style: 'background:var(--user)' }),
              h('span', { class: 'fi-ic' }, ic('pen', 13)),
              h('div', { class: 'fi-head' },
                h('span', { class: 'fi-t' }, op.desc || op.label || op.op),
                h('span', { class: 'fi-m' }, `画布修改 · ${op.op}`)
              ),
              h('div', { class: 'fi-act' },
                h('button', {
                  class: 'ic-btn danger', style: 'width:22px;height:22px', title: '移除此条编辑',
                  onclick: (e) => { e.stopPropagation(); pushUndo(); state.editOps = state.editOps.filter((x) => x.id !== op.id); persist(); syncDiskEdits(); replayAllEdits(); syncPanelsDomInPlace({ frameAdded: false }); syncFramesState(); render(); }
                }, ic('trash', 12))
              )
            );
          }) : [h('div', { class: 'fb-empty' }, '还没有待处理项 — 在界面画布、流程变化或后端数据页点选对象即可添加批注或直接修改')])
        ),

        // 3. Overall Impressions & Notes
        h('div', { class: 'card' },
          h('div', { class: 'card-h', style: 'cursor:default' }, h('span', { class: 't' }, '整体感受与补充意见')),
          h('div', { style: 'padding:12px 16px;display:flex;flex-direction:column;gap:10px' },
            h('div', { class: 'tag-chips' }, QUICK_TAGS.map((tag) => {
              const on = state.tags.includes(tag);
              return h('button', {
                class: 'tag-chip' + (on ? ' on' : ''),
                onclick: () => { pushUndo(); state.tags = on ? state.tags.filter((x) => x !== tag) : [...state.tags, tag]; persist(); renderRightPanel(); updateStageSlot(true); }
              }, tag);
            })),
            h('div', { class: 'prop-row' },
              h('span', { class: 'prop-lbl', style: 'width:auto;white-space:nowrap' }, '风格参考'),
              h('div', { class: 'prop-ctl' }, h('input', {
                class: 'f-in bare', placeholder: '例如：参考 Linear / 保持 Ant Design 原风格…',
                value: state.styleRef, oninput: (e) => { state.styleRef = e.target.value; persist(); refreshPre(); }
              }))
            ),
            h('textarea', {
              class: 'f-ta bare', placeholder: '还有什么整体意见需要补充…',
              value: state.globalNote, oninput: (e) => { state.globalNote = e.target.value; persist(); refreshPre(); }
            })
          )
        ),

        // 4. Collapsible Markdown Export Preview
        h('details', { class: 'fb-md' },
          h('summary', null,
            ic('chevron-right', 13),
            h('span', null, '导出预览'),
            h('span', { class: 'chip', style: 'font-family:var(--mono)' }, 'smyw-edit@1'),
            h('div', { class: 'spacer' }),
            h('button', { class: 'btn sm', onclick: (e) => { e.preventDefault(); e.stopPropagation(); copyFeedback(); } }, ic('copy', 11), '复制')
          ),
          h('div', { class: 'fb-md-body' },
            h('textarea', { class: 'fb-pre', id: 'smyw-fb-out', value: md, readOnly: true })
          )
        ),

        // 5. Two-step Reset Link
        h('button', {
          class: 'danger-link' + (state.resetArmed ? ' armed' : ''),
          onclick: () => {
            if (!state.resetArmed) { state.resetArmed = true; updateStageSlot(true); setTimeout(() => { if (state.resetArmed) { state.resetArmed = false; updateStageSlot(true); } }, 3500); return; }
            pushUndo(); state.resetArmed = false; state.editOps = []; state.planEdits = null; state.comments = []; state.answers = {}; state.selectedPrototype = null; state.tags = []; state.styleRef = ''; state.globalNote = '';
            persist(); syncDiskEdits(); replayAllEdits(); render();
            showToast('已重置全部修改与批注', true);
          }
        }, state.resetArmed ? '再次点击确认重置全部修改与批注' : '重置全部修改与批注…')
      )
    );
  }

  function renderToast() {
    const old = document.getElementById('smyw-toast');
    if (old) old.remove();
    if (!state.toast) return;
    document.body.appendChild(h('div', { class: 'toast', id: 'smyw-toast' },
      h('span', null, state.toast.msg),
      state.toast.undoable ? h('button', { onclick: doUndo }, '撤销') : null
    ));
  }

  // ---- Persistent Full-Bleed Figma UI3 Layout (Keep-Alive Canvas Layer + Doc Layer) ----
  function initLayout() {
    injectIconSprite();
    const app = document.getElementById('app');
    app.innerHTML = '';
    app.appendChild(h('div', { class: 'app' },
      h('div', { class: 'stage-slot', id: 'smyw-stage-slot' },
        h('div', { class: 'stage-layer', id: 'smyw-canvas-layer' }),
        h('div', { class: 'stage-layer', id: 'smyw-doc-layer', style: 'display:none' })
      ),
      h('aside', { class: 'f-panel f-left', id: 'smyw-left-panel' }),
      h('button', { class: 'f-reopen left', id: 'smyw-left-reopen', style: 'display:none', onclick: () => { state.leftCollapsed = false; persist(); renderLeftPanel(); } }, ic('panel-left', 15), '页面与改动'),
      h('aside', { class: 'f-panel f-right', id: 'smyw-right-panel' }),
      h('button', { class: 'f-reopen right', id: 'smyw-right-reopen', style: 'display:none', onclick: () => { setRightCollapsed(false); renderRightPanel(); } }, ic('panel-right', 15), '检查器'),
      h('div', { class: 'proto-controls', id: 'smyw-proto-controls', style: 'display:none' }),
      h('div', { class: 'toolbar', id: 'smyw-toolbar' })
    ));
  }

  function currentStageKey() {
    if (state.tab !== 'canvas') return `tab:${state.tab}:${REV}`;
    return `canvas|${state.mode}|${state.mode === 'interact' ? state.interactSide : ''}|${state.mode === 'interact' ? state.pageId : '*'}|${REV}`;
  }

  function triggerLayerFade(el) {
    if (!el) return;
    el.classList.remove('fade-in');
    void el.offsetWidth;
    el.classList.add('fade-in');
  }

  function updateStageSlot(forceDocRedraw) {
    const canvasLayer = document.getElementById('smyw-canvas-layer');
    const docLayer = document.getElementById('smyw-doc-layer');
    if (!canvasLayer || !docLayer) return;

    if (!hasUiPages() && state.tab === 'canvas') state.tab = defaultTab();
    const showCanvas = hasUiPages() && state.tab === 'canvas' && state.mode === 'canvas';
    const wasCanvasVisible = canvasLayer.style.display !== 'none' && !!canvasLayer.firstElementChild;

    if (showCanvas) {
      // Unmount any 1:1 interact iframe / portal so it never lingers or steals frame lookups
      closeInteractPortal();
      if (docLayer.querySelector('iframe[data-smyw-interact="1"]')) {
        docLayer.innerHTML = '';
        lastDocKey = null;
      }
      docLayer.style.display = 'none';
      canvasLayer.style.display = '';

      if (!canvasLayer.firstElementChild || (canvasMountedRev !== REV && !canvasDirty)) {
        readyAfterFrames.clear();
        state.styleAudit = {};
        canvasDirty = false;
        canvasLayer.innerHTML = '';
        canvasLayer.appendChild(renderCanvasMode());
        canvasMountedRev = REV;
        bindCanvasInteractions();
        syncCompareMode(false);
        syncPanelsVisibility();
        if (!state.cam) requestAnimationFrame(() => fitCanvas());
        else applyCamera();
        renderAllArtboardPins();
        requestAnimationFrame(() => drawCanvasWires(false));
      } else {
        // Keep-alive canvas return: 0ms switch, ZERO iframe reload / flash!
        if (!wasCanvasVisible) {
          triggerLayerFade(canvasLayer);
          if (canvasDirty) {
            canvasDirty = false;
            softReloadCanvasInPlace();
            canvasMountedRev = REV;
          } else {
            syncFramesState();
            postToFrames({ type: 'smyw:resync' });
          }
        }
        syncCanvasUi();
        syncCompareMode(false);
        syncPanelsDomInPlace({ frameAdded: false });
        syncPanelsVisibility();
        if (state.cam) applyCamera();
        renderAllArtboardPins();
        requestAnimationFrame(() => drawCanvasWires(false));
        if (state.pendingFocus) flushPendingFocus(state.pendingFocus.pageId);
      }
      return;
    }

    // Flows / Backend / Feedback / 1:1 Interact: keep canvas layer alive in background (display:none)!
    canvasLayer.style.display = 'none';
    const wasDocVisible = docLayer.style.display !== 'none';
    docLayer.style.display = '';

    const docKey = currentStageKey();
    if (docKey === lastDocKey && !forceDocRedraw && docLayer.firstElementChild) {
      if (!wasDocVisible) triggerLayerFade(docLayer);
      return;
    }

    const prevScrollEl = document.getElementById('smyw-doc-scroll');
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
    lastDocKey = docKey;
    docLayer.innerHTML = '';

    if (state.tab === 'canvas' && state.mode === 'interact') docLayer.appendChild(renderInteractMode());
    else if (state.tab === 'flows') docLayer.appendChild(renderFlowsTab());
    else if (state.tab === 'backend') docLayer.appendChild(renderBackendTab());
    else if (state.tab === 'spec') docLayer.appendChild(renderSpecTab());
    else docLayer.appendChild(renderFeedbackTab());

    if (!wasDocVisible || !forceDocRedraw) triggerLayerFade(docLayer);
    const nextScrollEl = document.getElementById('smyw-doc-scroll');
    if (nextScrollEl && forceDocRedraw) nextScrollEl.scrollTop = prevScrollTop;
  }

  function render() {
    updateStageSlot(false);
    renderLeftPanel();
    renderRightPanel();
    renderProtoControlsBar();
    renderToolbar();
    renderToast();
  }

  window.smyw = {
    get state() { return state; },
    get plan() { return PLAN; },
    fitCanvas, zoomAt, setZoom, setMode, setEditing, setPicking, doUndo, doRedo, stepChange,
    focusArtboard, focusChange, setCompare, toggleShowPanels, selectPrototypePage, stepPrototypePage, choosePrototype,
    setTab(t) { state.tab = (t === 'canvas' && !hasUiPages()) ? defaultTab() : t; render(); },
    setDiff(on) { state.diffOn = !!on; persist(); postToFrames({ type: 'smyw:set-diff', on: state.diffOn }, 'after'); renderToolbar(); },
    setDim(on) { state.dimOn = !!on; persist(); postToFrames({ type: 'smyw:set-dim', on: state.dimOn }, 'after'); renderToolbar(); },
    render
  };

  initLayout();
  render();
  connectLive();
})();
