'use strict';

// ============================================================================
// L3-L6 Contract: 层级收尾归档（Epic / MMF / Fix 根票及全部后代）
// - COORD: skills/herdr-autopilot/scripts/issue-archive.js
// - INPUT: 根票 Linear key/URL；可注入 callLinear / archive / syncIssue。
// - OUTPUT: { root, tracker, closed, pending, archived, skipped }。
// - INVARIANT: 任一后代未终态 → closed:false、零写入；后代全终态而根票未终态 →
//   先 sync done；叶子先归档、根最后；每张写后回读 archivedAt 非空且状态不变，
//   否则抛错。重跑同一命令续做，已归档的跳过。
// - WHY: DD-974 两次人工批量归档 Done 票（2026-12-21 04:49、10:37）；
//   SKILL.md 的 Epic Closeout 手工步骤没人执行。
// - TEST: node --test skills/herdr-autopilot/tests/issue-archive.test.js
// ============================================================================

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { TERMINAL_TYPES, parseIssueRef, defaultLinearCaller, listChildren, syncIssueState } = require('./issue-sync.js');

const FIELDS = ['id', 'uuid', 'statusType', 'archivedAt'];
const MAX_DEPTH = 4;
const ARCHIVER = path.join(__dirname, '..', '..', 'linear-archive-issues', 'scripts', 'archive_issue.py');

function defaultArchive(uuid) {
  const run = spawnSync('python3', [ARCHIVER, uuid], { encoding: 'utf8', timeout: 60000 });
  let out;
  try { out = JSON.parse(run.stdout); } catch { out = { code: 'response_unverified' }; }
  if (!out.accepted) throw new Error(`归档 ${uuid} 未被接受：${out.code}（${out.next_action || String(run.stderr).trim()}）`);
}

function collect(callLinear, root) {
  const nodes = [];
  let level = [root];
  for (let depth = 0; level.length && depth <= MAX_DEPTH; depth += 1) {
    nodes.push(...level);
    level = level.flatMap(node => listChildren(callLinear, node.id, { includeArchived: true }));
  }
  if (level.length) throw new Error(`${root.id} 的子票层级超过 ${MAX_DEPTH}，拒绝自动归档`);
  return nodes;
}

function closeoutTree(rawRoot, opts = {}) {
  const ref = parseIssueRef(rawRoot);
  if (ref.tracker !== 'linear') return { root: rawRoot, tracker: ref.tracker, closed: false, unsupported: true };
  const callLinear = opts.callLinear || defaultLinearCaller;
  const archive = opts.archive || defaultArchive;
  const sync = opts.syncIssue || ((id, target) => syncIssueState(id, target, { callLinear }));
  const nodes = collect(callLinear, callLinear('get_issue', { id: ref.id, fields: FIELDS }));
  const pending = nodes.slice(1).filter(n => !TERMINAL_TYPES.has(n.statusType)).map(n => n.id);
  const out = { root: nodes[0].id, tracker: 'linear', pending, archived: [], skipped: [] };
  if (pending.length) return { ...out, closed: false };
  if (!TERMINAL_TYPES.has(nodes[0].statusType)) {
    sync(nodes[0].id, 'done');
    nodes[0] = callLinear('get_issue', { id: nodes[0].id, fields: FIELDS });
    if (!TERMINAL_TYPES.has(nodes[0].statusType)) throw new Error(`${nodes[0].id} 回读未到终态：${nodes[0].statusType}`);
  }
  for (const node of [...nodes].reverse()) {
    if (node.archivedAt) { out.skipped.push(node.id); continue; }
    archive(node.uuid);
    const back = callLinear('get_issue', { id: node.id, fields: FIELDS });
    if (!back.archivedAt || back.statusType !== node.statusType) {
      throw new Error(`${node.id} 归档回读失败：archivedAt=${back.archivedAt}，状态 ${node.statusType}→${back.statusType}；重跑同一命令续做`);
    }
    out.archived.push(node.id);
  }
  return { ...out, closed: true };
}

module.exports = { closeoutTree };
