'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

function canonicalPath(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  try {
    return fs.realpathSync(trimmed);
  } catch {
    return path.resolve(trimmed);
  }
}

function laneExpectedCwd(lane) {
  return canonicalPath(lane?.cleanup?.tree?.path || lane?.worktree || lane?.cwd);
}

// ============================================================================
// 仅在 pane_id、agent 名与 cwd 三项全部与账本一致时，把漂移的 terminal_id 刷新为当前值。
// 任一项缺失或不匹配时返回 null（不修改账本），保持 fail-close。
// ============================================================================
function refreshTerminalId(lane, livePane, liveAgent) {
  const current = livePane?.terminal_id;
  if (!lane?.terminal_id || !current || current === lane.terminal_id) return null;
  if (!lane.pane || livePane.pane_id !== lane.pane) return null;
  if (!liveAgent || liveAgent.name !== lane.agent || liveAgent.pane_id !== lane.pane) return null;
  if (liveAgent.terminal_id && liveAgent.terminal_id !== current) return null;
  const expectedCwd = laneExpectedCwd(lane);
  const liveCwd = canonicalPath(livePane.cwd || livePane.foreground_cwd);
  if (!expectedCwd || !liveCwd || liveCwd !== expectedCwd) return null;
  const previous = lane.terminal_id;
  lane.terminal_id = current;
  lane.updated_at = new Date().toISOString();
  return { lane_id: lane.id, pane: lane.pane, previous_terminal_id: previous, terminal_id: current };
}

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
}

// 远端 PR 合入后本地目标分支常落后；本地不含时抓一次上游再判定，避免人工快进 main 才能收口。
function inTarget(repo, sha, target) {
  const contains = ref => spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', sha, ref]).status === 0;
  if (contains(target)) return true;
  const upstream = spawnSync('git', ['-C', repo, 'for-each-ref', '--format=%(upstream:remotename) %(upstream)', target], { encoding: 'utf8' })
    .stdout.trim().split(' ');
  if (upstream.length !== 2 || !upstream[1]) return false;
  spawnSync('git', ['-C', repo, 'fetch', '--quiet', upstream[0]], { timeout: 60_000 });
  return contains(upstream[1]);
}

function trees(repo) {
  return git(repo, 'worktree', 'list', '--porcelain', '-z').split('\0\0').filter(Boolean).map(row => {
    const fields = row.split('\0');
    return { path: fields[0].slice('worktree '.length), ref: fields.find(s => s.startsWith('branch '))?.slice(7) };
  });
}

function ownedTree(repo, worktree, base) {
  if (![repo, worktree, base].every(value => typeof value === 'string' && value.length)) {
    throw new Error('工作树登记需要 --repo、--worktree 和 --base');
  }
  const listing = trees(repo);
  const root = fs.realpathSync(worktree);
  const entry = listing.slice(1).find(item => item.path === root);
  git(repo, 'check-ref-format', 'refs/heads/' + base);
  const target = 'refs/heads/' + base;
  git(repo, 'show-ref', '--verify', target);
  if (!entry?.ref || entry.ref === target || listing[0].ref === entry.ref) {
    throw new Error('需要独立任务工作树及不同的合入分支');
  }
  return { repo: listing[0].path, path: root, ref: entry.ref, target };
}

function isDependency(repo, rel, artifact) {
  if (!['node_modules', '.venv'].includes(path.basename(rel))) return false;
  const stat = fs.lstatSync(artifact);
  if (stat.isDirectory()) return true;
  return stat.isSymbolicLink() &&
    path.resolve(path.dirname(artifact), fs.readlinkSync(artifact)) === path.join(repo, rel);
}

// 被 .gitignore 覆盖且位于这些目录下的条目是可重建的构建产物；其余忽略文件（如 .env）仍阻塞回收。
const REBUILT_DIRS = new Set(['dist', 'build', '.gen', '.next', '.turbo', '.cache', 'coverage']);

// L4/L6：先判定整棵树，再清理 Git 报出的工作树产物。保留已跟踪文件与主工作树链接目标。
function removableArtifacts(repo, tree) {
  const status = git(tree, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching');
  return status.split('\0').filter(Boolean).map(entry => {
    if (entry.startsWith('?? ') || entry.startsWith('!! ')) {
      const rel = entry.slice(3).replace(/\/$/, '');
      const artifact = path.join(tree, rel);
      const segments = rel.split('/');
      const rebuilt = entry.startsWith('!! ') && segments.some(name => REBUILT_DIRS.has(name));
      if (segments.includes('__pycache__') || rebuilt || isDependency(repo, rel, artifact)) {
        return artifact;
      }
    }
    throw new Error('工作树有未清理文件');
  });
}

function retireTree(tree, checkpoint) {
  const { repo, path, ref, target } = tree;
  const listing = trees(repo);
  const entry = listing.find(item => item.path === path);
  if (listing[0].path === path || (entry && entry.ref !== ref) ||
      listing.some(item => item.ref === ref && item.path !== path)) {
    throw new Error('任务工作树或分支归属已变化');
  }
  if (!entry && (fs.existsSync(path) || !tree.tip)) throw new Error('无法确认任务工作树归属');
  const tip = git(repo, 'for-each-ref', '--format=%(objectname) %(refname)', ref)
    .split('\n').find(line => line.endsWith(' ' + ref))?.split(' ')[0];
  if (!tip && tree.tip && !entry) return;
  if (!tip || (tree.tip && tree.tip !== tip)) throw new Error('任务分支已变化');
  if (!inTarget(repo, tip, target)) throw new Error(`merge-base：${tip.slice(0, 12)} 未进入 ${target} 或其上游`);
  if (entry) {
    const artifacts = removableArtifacts(repo, path);
    if (!tree.tip) {
      tree.tip = tip;
      checkpoint();
    }
    for (const artifact of artifacts) fs.rmSync(artifact, { recursive: true });
    git(repo, 'worktree', 'remove', '--', path);
  }
  git(repo, 'update-ref', '-d', ref, tip);
}

function closableCorePane(lane, core) {
  const pane = core.getPane(lane.pane);
  if (!pane && lane.closing_pane) return { closable: false, refreshed: null };
  if (!lane.terminal_id || !pane || !['idle', 'done'].includes(pane.agent_status)) {
    throw new Error('pane 身份或结束状态尚未确认');
  }
  if (pane.terminal_id !== lane.terminal_id || pane.name !== lane.agent) {
    throw new Error('pane 已更换 agent');
  }
  return { closable: true, refreshed: null };
}

function closablePane(lane, session, runner, checkpoint, core) {
  if (lane.backend === 'core') return closableCorePane(lane, core);
  const panes = JSON.parse(runner(session, ['pane', 'list'])).result.panes;
  const pane = panes.find(item => item.pane_id === lane.pane);
  if (!pane && lane.closing_pane) return { closable: false, refreshed: null };
  if (!lane.terminal_id || !pane || !['idle', 'done'].includes(pane.agent_status)) {
    throw new Error('pane 身份或结束状态尚未确认');
  }
  const agents = JSON.parse(runner(session, ['agent', 'list'])).result.agents;
  const matchedAgent = agents.find(agent => agent.pane_id === lane.pane && agent.name === lane.agent);
  let refreshed = null;
  if (pane.terminal_id !== lane.terminal_id) {
    refreshed = refreshTerminalId(lane, pane, matchedAgent);
    if (refreshed && checkpoint) checkpoint();
  }
  if (pane.terminal_id !== lane.terminal_id) {
    throw new Error('pane 身份或结束状态尚未确认');
  }
  if (!matchedAgent) {
    throw new Error('pane 已更换 agent');
  }
  return { closable: true, refreshed };
}

// keepTree：树要留作证据或无法证明已合入时，只释放 pane，原因记进账本；pane 永远在 done 前关闭。
function closeout(lane, session, runner, checkpoint, keepTree = null, core = null) {
  if (lane.closed_at) return { refreshed: null };
  if (!lane.cleanup) throw new Error('缺少登记时的资源归属，保留现场');
  const first = closablePane(lane, session, runner, checkpoint, core);
  if (keepTree) lane.tree_kept_reason = keepTree;
  else if (lane.cleanup.tree) retireTree(lane.cleanup.tree, checkpoint);
  const second = closablePane(lane, session, runner, checkpoint, core);
  if (second.closable) {
    lane.closing_pane = true;
    checkpoint();
    if (lane.backend === 'core') core.closePane(lane.pane);
    else runner(session, ['pane', 'close', lane.pane]);
  }
  lane.closed_at = new Date().toISOString();
  return { refreshed: second.refreshed || first.refreshed };
}

module.exports = { inTarget, ownedTree, retireTree, closeout, canonicalPath, refreshTerminalId };
