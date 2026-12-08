'use strict';

// ============================================================================
// L3-L6 Contract: herdr-core (hc) + herdr-app 运行时 Adapter
// - COORD: skills/herdr-autopilot/scripts/adapters/core.js
// - Owns: Core 终端的落位（herdr.space / herdr.tab 标签）、启动（hc run）、
//   状态归一化（OSC 7501 + turn/status_ms 签名）、读尾（hc read）、投递（hc send）
//   与回收（hc kill / hc rm）。
// - App 窗口关闭时仍可纯靠 hc 调度与巡检；App 打开时 best-effort 同步可视化命名，
//   不抢焦点，不把 App 窗口离线当成硬失败。
// - hc ls 的 status 是字符串，hc get 的 status 是 {state} 且带 status_ms。
//   两者都归一成 agent_status；序号优先用 turn:status_ms，否则用 turn。
//   两者都没有时 agent_status="unknown"、state_change_seq=null，上层记为 pending。
// - TEST: node --test skills/herdr-autopilot/tests/autopilot.test.js
// ============================================================================

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  extractIssueKey,
  formatVisualLabel,
  formatWorkspaceLabel,
  MAX_TAB_COLS,
  MAX_PANE_COLS,
} = require('../layout.js');
const { canonicalPath } = require('../closeout.js');

function defaultCoreRunner(args) {
  return execFileSync('hc', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function defaultAppRunner(args) {
  try {
    return execFileSync('herdr-app', args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

function slugToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'lane';
}

// herdr-core 常驻进程的 PATH 可能不含 nvm / bun / antigravity 目录，提前解析为绝对路径。
function resolveExecutable(bin, envPath = process.env.PATH || '') {
  if (!bin || bin.includes(path.sep)) return bin;
  for (const dir of String(envPath).split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, bin);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch { /* 继续查下一路径 */ }
  }
  return bin;
}

// 从 model_config.py start 的 "herdr agent start <name> --kind <kind> --pane <p> -- <args...>" 提取直接 CLI argv。
function extractAgentArgv(planArgv, { resolveBin = resolveExecutable } = {}) {
  if (!Array.isArray(planArgv) || planArgv.slice(0, 3).join(' ') !== 'herdr agent start') {
    throw new Error('启动计划不是 herdr agent start 请求');
  }
  const kindIdx = planArgv.indexOf('--kind');
  const sepIdx = planArgv.indexOf('--');
  const kind = kindIdx >= 0 ? String(planArgv[kindIdx + 1] || '').trim() : '';
  if (!kind || sepIdx < 0) {
    throw new Error('启动计划缺少 --kind 或 -- 参数分隔符');
  }
  return [resolveBin(kind), ...planArgv.slice(sepIdx + 1)];
}

function statusState(status) {
  const text = typeof status === 'string'
    ? status
    : (status && typeof status === 'object' ? status.state : null);
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  return trimmed || null;
}

function normalizeTerminal(t) {
  if (!t || typeof t !== 'object' || !t.address) return null;
  const labels = t.labels && typeof t.labels === 'object' ? t.labels : {};
  const finished = t.state === 'finished';
  const reportedState = statusState(t.status);
  const agentStatus = finished ? 'done' : (reportedState || 'unknown');
  let seq = null;
  if (finished) {
    seq = `finished:${t.finished_ms ?? 0}`;
  } else if (t.status_ms !== null && t.status_ms !== undefined) {
    seq = `${t.turn ?? 0}:${t.status_ms}`;
  } else if (reportedState && t.turn !== null && t.turn !== undefined) {
    seq = String(t.turn);
  }
  return {
    name: t.name || null,
    pane_id: t.address,
    terminal_id: t.address,
    workspace_id: labels['herdr.space'] || null,
    tab_id: labels['herdr.tab'] || null,
    cwd: t.foreground?.cwd || t.cwd || null,
    agent_status: agentStatus,
    state_change_seq: seq,
    reported: Boolean(t.reported),
    state: t.state || 'live',
    labels,
  };
}

function parseJson(raw, label) {
  try {
    return JSON.parse(String(raw || '').trim());
  } catch (err) {
    throw new Error(`${label} returned invalid JSON: ${err.message}`);
  }
}

function createCoreAdapter({
  coreRunner = defaultCoreRunner,
  appRunner = defaultAppRunner,
  resolveBin = resolveExecutable,
  inheritPath = coreRunner === defaultCoreRunner,
} = {}) {
  function listAgents() {
    const parsed = parseJson(coreRunner(['ls', '--all', '--json']), 'hc ls');
    const items = Array.isArray(parsed) ? parsed : (parsed.terminals || []);
    return items.map(normalizeTerminal).filter(Boolean);
  }

  function findEpicWorkspace(epic) {
    const key = extractIssueKey(epic);
    if (!key) return null;
    const appRaw = appRunner(['ls']);
    if (appRaw) {
      try {
        const spaces = JSON.parse(appRaw).spaces || [];
        const hit = spaces.find((s) => String(s.name || '').startsWith(`${key} `));
        if (hit?.id) return hit.id;
      } catch { /* App 输出不可解析时退回 Core 标签 */ }
    }
    const term = listAgents().find((t) => t.labels['herdr.epic'] === key && t.workspace_id);
    return term ? term.workspace_id : null;
  }

  function place({ epic, workspace, cwd, issue, tabPrefix, paneLabel, workspaceLabel }) {
    if (!cwd) throw new Error('place requires --cwd');
    const epicKey = extractIssueKey(epic);
    const issueKey = extractIssueKey(issue) || epicKey;
    const tabLabel = formatVisualLabel({ issue, label: tabPrefix, maxCols: MAX_TAB_COLS - 2, kind: 'tab' });
    const paneTitle = formatVisualLabel({ issue, label: paneLabel, maxCols: MAX_PANE_COLS, kind: 'pane' });
    let spaceId = workspace;
    let wsTitle = null;
    if (!spaceId) {
      if (!workspaceLabel) {
        throw new Error(`Epic ${epicKey} 还没有 workspace：place 需要 --workspace-label 来新建`);
      }
      wsTitle = formatWorkspaceLabel(epic, workspaceLabel);
      spaceId = `epic-${slugToken(epicKey)}`;
    } else if (workspaceLabel) {
      wsTitle = formatWorkspaceLabel(epic, workspaceLabel);
    }
    const suffix = crypto.randomBytes(3).toString('hex');
    const tabId = `tab-${slugToken(issueKey)}-${suffix}`;
    const slotId = `core-slot:${spaceId}:${tabId}`;
    return {
      backend: 'core',
      workspace_id: spaceId,
      workspace_label: wsTitle,
      tab_id: tabId,
      tab_label: tabLabel,
      pane_id: slotId,
      pane_label: paneTitle,
      pane_count: 1,
      cwd,
      epic_key: epicKey,
    };
  }

  function waitForAppAdoption(spaceId, tabId) {
    const first = appRunner(['ls']);
    if (!first) return false;
    for (let i = 0; i < 8; i += 1) {
      const raw = i === 0 ? first : appRunner(['ls']);
      if (!raw) return false;
      try {
        const spaces = JSON.parse(raw).spaces || [];
        const sp = spaces.find((s) => s.id === spaceId);
        if (sp && (!tabId || (sp.tabs || []).some((t) => t.id === tabId))) return true;
      } catch { return false; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    return true;
  }

  function syncAppLabels({ workspaceId, workspaceLabel, tabId, tabLabel, paneId, paneLabel }) {
    if (!workspaceId && !tabId && !paneId) return;
    if (workspaceId && !waitForAppAdoption(workspaceId, tabId)) return;
    if (workspaceId && workspaceLabel) {
      appRunner(['do', 'space.rename', '--id', workspaceId, '--name', workspaceLabel]);
    }
    if (tabId && tabLabel) {
      appRunner(['do', 'tab.rename', '--id', tabId, '--name', tabLabel]);
    }
    if (paneId && paneLabel) {
      appRunner(['do', 'pane.rename', '--pane', paneId, '--name', paneLabel]);
    }
  }

  function launch({ placement, agent, cwd, plan }) {
    const cliArgv = extractAgentArgv(plan.argv, { resolveBin });
    const spawnArgv = inheritPath && process.env.PATH ? ['env', `PATH=${process.env.PATH}`, ...cliArgv] : cliArgv;
    const resolvedCwd = cwd || placement?.cwd;
    if (!resolvedCwd) throw new Error('core launch 需要有效的 cwd（请先运行 place 或传 --cwd）');
    const args = ['run', '--bg', '--keep', '--json', '--name', agent, '--cwd', resolvedCwd];
    if (placement?.workspace_id) args.push('--label', `herdr.space=${placement.workspace_id}`);
    if (placement?.tab_id) args.push('--label', `herdr.tab=${placement.tab_id}`);
    if (placement?.epic_key) args.push('--label', `herdr.epic=${placement.epic_key}`);
    if (placement?.pane_label) args.push('--label', `herdr.lane_label=${placement.pane_label}`);
    args.push('--', ...spawnArgv);
    const created = parseJson(coreRunner(args), 'hc run');
    const address = created.address || created.terminal?.address;
    if (!address) throw new Error('hc run response missing terminal address');
    syncAppLabels({
      workspaceId: placement?.workspace_id,
      workspaceLabel: placement?.workspace_label,
      tabId: placement?.tab_id,
      tabLabel: placement?.tab_label,
      paneId: address,
      paneLabel: placement?.pane_label,
    });
    return {
      pane_id: address,
      terminal_id: address,
      workspace_id: placement?.workspace_id || null,
      tab_id: placement?.tab_id || null,
      cwd: resolvedCwd,
    };
  }

  function getPane(address) {
    try {
      const parsed = parseJson(coreRunner(['get', '--json', address]), 'hc get');
      return normalizeTerminal(parsed.terminal || parsed);
    } catch {
      return null;
    }
  }

  function listPaneIds() {
    return new Set(listAgents().filter((t) => t.state === 'live').map((t) => t.pane_id));
  }

  function readTail(target, lines) {
    const address = typeof target === 'string' ? target : target.pane;
    const parsed = parseJson(coreRunner(['read', '--json', '--lines', String(lines), address]), 'hc read');
    return typeof parsed.text === 'string' ? parsed.text : '';
  }

  function send(target, text) {
    const address = typeof target === 'string' ? target : target.pane;
    if (typeof target === 'object' && target !== null) {
      if (!address) throw new Error(`core lane "${target.id}" 缺少终端地址`);
      const live = getPane(address);
      if (!live || live.state !== 'live') {
        throw new Error(`core lane "${target.id}" 的终端 ${address} 不在线，拒绝投递`);
      }
      if ((target.terminal_id && live.terminal_id !== target.terminal_id) || live.name !== target.agent) {
        throw new Error(`core lane "${target.id}" 终端身份不符，拒绝投递`);
      }
    }
    const raw = coreRunner(['send', '--json', address, text]);
    const trimmed = String(raw || '').trim();
    return trimmed ? parseJson(trimmed, 'hc send') : { ok: true };
  }

  function verifyForRegister(lane) {
    const pane = getPane(lane.pane);
    if (!pane || pane.pane_id !== lane.pane || pane.name !== lane.agent) {
      throw new Error('cannot verify live core terminal for the registered pane and agent');
    }
    if (lane.workspace && pane.workspace_id && pane.workspace_id !== lane.workspace) {
      throw new Error('core terminal workspace mismatch');
    }
    if (lane.cleanup && !pane.terminal_id) throw new Error('缺少 pane 身份');
    if (lane.cleanup?.tree && canonicalPath(pane.cwd) !== lane.cleanup.tree.path) {
      throw new Error('pane 启动目录与任务工作树不符');
    }
    return {
      pane_id: pane.pane_id,
      tab_id: pane.tab_id || null,
      workspace_id: pane.workspace_id || null,
      terminal_id: pane.terminal_id,
      cwd: canonicalPath(pane.cwd),
    };
  }

  function closePane(address) {
    const current = getPane(address);
    if (!current) return { already_gone: true };
    if (current.state === 'live') {
      coreRunner(['kill', '--json', address]);
    }
    try {
      coreRunner(['rm', '--json', address]);
    } catch { /* 已被 --rm 或外部移除时忽略 */ }
    return { closed: true, address };
  }

  return {
    backend: 'core',
    findEpicWorkspace,
    place,
    launch,
    listAgents,
    listPaneIds,
    getPane,
    verifyForRegister,
    renameLabels: syncAppLabels,
    readTail,
    send,
    closePane,
    syncAppLabels,
  };
}

module.exports = {
  defaultCoreRunner,
  defaultAppRunner,
  extractAgentArgv,
  normalizeTerminal,
  createCoreAdapter,
};
