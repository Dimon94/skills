'use strict';

// ============================================================================
// L3-L6 Contract: Herdr TUI (herdr CLI) 运行时 Adapter
// - COORD: skills/herdr-autopilot/scripts/adapters/tui.js
// - Owns: TUI 侧的 herdr CLI 封装，与 adapters/core.js 对齐统一运行期接口
//   （findEpicWorkspace / place / listAgents / listPaneIds / getPane /
//     verifyForRegister / renameLabels / readTail / send / closePane）。
// - TEST: node --test skills/herdr-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { findEpicWorkspace, placePane } = require('../layout.js');
const { canonicalPath } = require('../closeout.js');

const DEFAULT_SESSION = 'default';

function defaultHerdrRunner(session, args) {
  const cliArgs = session === DEFAULT_SESSION ? args : ['--session', session, ...args];
  return execFileSync('herdr', cliArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function extractAgentList(rawOutput) {
  const parsed = JSON.parse(rawOutput);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && parsed.result && Array.isArray(parsed.result.agents)) return parsed.result.agents;
  if (parsed && Array.isArray(parsed.agents)) return parsed.agents;
  throw new Error('unexpected herdr agent list JSON shape');
}

function extractReadText(rawOutput) {
  const trimmed = String(rawOutput || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === 'string') return parsed;
    if (parsed && parsed.result && typeof parsed.result.text === 'string') return parsed.result.text;
    if (parsed && typeof parsed.text === 'string') return parsed.text;
  } catch { /* Plain text output from herdr agent read */ }
  return trimmed;
}

function createTuiAdapter({ session = DEFAULT_SESSION, runner = defaultHerdrRunner } = {}) {
  function getPane(paneId) {
    try {
      const parsed = JSON.parse(runner(session, ['pane', 'get', paneId]));
      return parsed?.result?.pane || parsed?.pane || null;
    } catch {
      return null;
    }
  }

  function verifyForRegister(lane) {
    const pane = JSON.parse(runner(session, ['pane', 'get', lane.pane])).result?.pane;
    if (pane?.pane_id !== lane.pane || !pane.tab_id || (lane.workspace && pane.workspace_id !== lane.workspace)) {
      throw new Error('cannot identify tab for the registered pane and workspace');
    }
    if (lane.cleanup && !pane.terminal_id) throw new Error('缺少 pane 身份');
    if (lane.cleanup?.tree && fs.realpathSync(pane.cwd) !== lane.cleanup.tree.path) {
      throw new Error('pane 启动目录与任务工作树不符');
    }
    return {
      pane_id: pane.pane_id,
      tab_id: pane.tab_id,
      workspace_id: pane.workspace_id || null,
      terminal_id: pane.terminal_id,
      cwd: canonicalPath(pane.cwd || pane.foreground_cwd),
    };
  }

  function renameLabels({ paneId, tabId, paneLabel, tabLabel }) {
    if (tabId && tabLabel) runner(session, ['tab', 'rename', tabId, tabLabel]);
    if (paneId && paneLabel) runner(session, ['pane', 'rename', paneId, paneLabel]);
  }

  return {
    backend: 'tui',
    findEpicWorkspace: (epic) => findEpicWorkspace(session, epic, runner),
    place: (opts) => placePane({ session, ...opts, runner }),
    listAgents: () => extractAgentList(runner(session, ['agent', 'list'])),
    listPaneIds: () => new Set(JSON.parse(runner(session, ['pane', 'list'])).result.panes.map((p) => p.pane_id)),
    getPane,
    verifyForRegister,
    renameLabels,
    readTail: (lane, lines) => extractReadText(runner(session, [
      'agent', 'read', lane.agent, '--source', 'recent-unwrapped', '--lines', String(lines),
    ])),
    send: (lane, text) => runner(session, ['agent', 'prompt', lane.agent, text]),
    closePane: (paneId) => runner(session, ['pane', 'close', paneId]),
  };
}

module.exports = {
  DEFAULT_SESSION,
  defaultHerdrRunner,
  extractAgentList,
  extractReadText,
  createTuiAdapter,
};
