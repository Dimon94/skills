#!/usr/bin/env node
'use strict';

// ============================================================================
// L3-L6 Contract: t3code-autopilot 账本 CLI
// - COORD: skills/t3code-autopilot/scripts/autopilot.js
// - Owns: 账本读写与加锁、T3 线程快照读取（t3 thread show）、15s 代码哨兵注册与自动注销、
//   Issue 状态同步触发、工作树回收触发。
// - 不调用 MCP：t3_thread_launch、delegate_task、t3_thread_group、t3_thread_update、t3_thread_send、t3_thread_organize、
//   schedule_task 由总控 agent 调用；本 CLI 给参数（plan，含调度者 owner_title 与顶层 callback_prompt）、事后核验
//   （register 回读总控与目标线程分组、深度、标题前缀及顶层首条消息回报合同，并为顶层 lane 自动拉起哨兵），
//   哨兵仅在活跃 lane 状态变化时经 `t3 thread send` 唤醒父总控。
// - 命令：model | plan | register | poll | watch | sentinel | record-reply | set-stage | escalate | resolve | adopt |
//   heartbeat | frontier | dispatch | sync-issue | list。
// - dispatch --spec <Spec> --waves <二维 JSON> 由 MMF 自身登记；派发及收口均核对 tracker 原生子票。
// - 账本：~/.config/t3code-autopilot/ledger.json（--ledger 覆盖），lockf/flock 串行。
// - Review register 返回 result_file，完成后从该文件读本 lane 的 ReviewRecord。
// - MMF set-stage awaiting_merge --mmf-plan <implement 输入> --compare <compare/plan.json> 绑定送审。
//   merge_confirmed 重算证据并读 smyw 确认。done 只读落地。外写前记 pending，回读后才提交阶段。
//   证据位置随 dispatch 保存，判定从不复用历史裁决。Fix 保持先收树后关票。
// - Stdout: 严格 JSON；错误：stderr 结构化 JSON + 非零退出码；熔断退出码 2。
// - Depends on: herdr-autopilot/scripts/{ledger,closeout,issue-sync,layout,watch}.js、t3 CLI、launchctl、git。
// - TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { ownedTree, retireTree } = require('../../herdr-autopilot/scripts/closeout.js');
const { syncIssueState, readMapFrontier, readChildIssues, parseIssueRef } = require('../../herdr-autopilot/scripts/issue-sync.js');
const { ensureSentinel, sentinelRegistered, retireSentinel, runSentinel, lockedPoll, logSentinelSignals, t3WakeEnv } = require('../../herdr-autopilot/scripts/watch.js');
const { assertFeedbackConfirmed } = require('../../spec-preview/feedback.mjs');
const { standardsExemption } = require('../../implement/scripts/implement.js');
const { extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');
const lanes = require('./lanes.js');
const dispatch = require('./dev-dispatch.js');
const { resolveConfiguredRole, configKey, dispatchModel } = require('./model-routing.js');

const SESSION = 't3code';
const NAMESPACE = 't3code-autopilot';
const WAKE_HINT = '按 t3code-autopilot 主循环第 3 步分诊处理。';
const TAIL_CHARS = 600;
const UNLOCKED = new Set(['--help', '-h', 'list', 'frontier', 'sentinel', 'model']);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i];
    if (!key.startsWith('--')) throw new Error(`unexpected argument "${key}"`);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) flags[key.slice(2)] = true;
    else { flags[key.slice(2)] = next; i += 1; }
  }
  return { command, flags };
}

function defaultLedgerPath() {
  return path.join(os.homedir(), '.config', 't3code-autopilot', 'ledger.json');
}

// thread show 只返回最近消息和当前模型；延迟登记需要从首轮引用的用户消息回读启动合同。
function readLaunch(threadId, env) {
  const { DatabaseSync } = require('node:sqlite');
  const home = env.REFRESH_HOME || env.T3CODE_HOME || path.join(os.homedir(), '.t3');
  const db = new DatabaseSync(path.join(home, 'userdata', 'statev2.sqlite'), { readOnly: true });
  try {
    const launch = db.prepare(`
      SELECT r.provider_instance_id AS providerInstanceId,
             json_extract(r.payload_json, '$.modelSelection.model') AS model,
             json_extract(m.payload_json, '$.text') AS firstUserText
      FROM orchestration_v2_projection_runs r
      JOIN orchestration_v2_projection_messages m
        ON m.message_id = json_extract(r.payload_json, '$.userMessageId')
       AND m.thread_id = r.thread_id AND m.run_id = r.run_id AND m.role = 'user'
      WHERE r.thread_id = ? AND r.ordinal = 1
    `).get(threadId);
    if (!launch) throw new Error(`读不到目标线程 ${threadId} 的首轮启动记录`);
    return launch;
  } finally {
    db.close();
  }
}

function defaultShowThread(threadId, env = process.env, messageLimit = 1, forRegistration = false) {
  const cli = env.T3CODE_CLI_PATH || 't3';
  let raw;
  try {
    raw = execFileSync(cli, ['thread', 'show', '--json', '--messages', String(messageLimit), threadId], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
  const { thread, messages } = JSON.parse(raw);
  const last = (messages || []).at(-1)?.text || null;
  const firstUserText = (messages || []).find((m) => m.role === 'user')?.text ?? null;
  const launch = forRegistration && (!thread.parentThreadId || thread.runCount > 1)
    ? readLaunch(threadId, env)
    : null;
  return { ...thread, tail: last && last.slice(-TAIL_CHARS), firstUserText, ...launch };
}

function defaultDeps() {
  return {
    showThread: defaultShowThread, syncIssue: syncIssueState, mapFrontier: readMapFrontier, childIssues: readChildIssues,
    resolveRole: resolveConfiguredRole, ownedTree, retireTree,
    verdict: collectVerdict, specChain: dispatch.collectSpecChain, gitHead, landed,
    readIssue: dispatch.readIssue, parentOf: issue => dispatch.readIssue(issue).parent,
    issueState: dispatch.issueState, waiver: dispatch.waiver,
    ensureSentinel, sentinelRegistered, retireSentinel,
  };
}

function owned(ledger, flags, env) {
  const thread = herdrLedger.callerThread(flags, env);
  return { thread, lane: flags.id ? herdrLedger.requireOwnedLane(ledger, flags.id, thread) : null };
}

function startSentinel(ledgerPath, owner, env, deps) {
  if (deps.ensureSentinel === ensureSentinel) t3WakeEnv(env);
  return deps.ensureSentinel({ ledgerPath, session: SESSION, threadId: owner, scriptPath: __filename, env, launchctl: deps.launchctl, namespace: NAMESPACE });
}

function reviewResultFile(ledgerPath, laneId) {
  return path.resolve(`${ledgerPath}.${laneId}.json`);
}

function planLane(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const plan = lanes.planLane(ledger, key => deps.resolveRole(key, env), flags, herdrLedger.callerThread(flags, env));
  if (plan.stage !== 'review') return plan;
  const file = reviewResultFile(ledgerPath, '<lane_id>');
  const example = { lane: '<lane_id>', axis: flags.axis, head: '<head>', outcome: 'pass', openFindings: 0 };
  const review_prompt = [
    `独立核对固定基线到 <head> 的 ${flags.axis} 轴。收尾前把结论写成 JSON 到 result_file ${file}，字段示例：`,
    JSON.stringify(example),
    '按实际结论填 pass 或 block 和未处理发现数。仅 Standards 有据免查时可填 skipped，reason 按 delivery-contract.md 的 code-review 免查格式给出独立依据。回报结果路径及 head。',
  ].join('\n');
  return { ...plan, review_prompt };
}

function register(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const ownerSnap = deps.showThread(owner, env, 1);
  const threadId = String(flags.child || '').trim();
  const snap = threadId && deps.showThread(threadId, env, 5, true);
  if (!snap) throw new Error(`读不到目标线程 "${threadId}"；--child 填 t3_thread_launch 或 delegate_task 返回的 threadId`);
  const readOnly = flags['read-only'] === true;
  const tree = readOnly ? null : deps.ownedTree(flags.repo, snap.worktreePath, flags.base);
  const lane = lanes.registerLane(ledger, { ...flags, tree }, { owner, ownerSnap, childSnap: { ...snap, threadId } });
  if (lane.tag === 'Review') lane.result_file = reviewResultFile(ledgerPath, lane.id);
  lane.issue_sync = deps.syncIssue(lane.issue, 'started');
  if (lane.launch === 'top' && (process.platform === 'darwin' || deps.ensureSentinel !== ensureSentinel)) {
    return { ...lane, sentinel: startSentinel(ledgerPath, owner, env, deps) };
  }
  return lane;
}

function gitHead(tree) {
  const git = (...args) => execFileSync('git', ['-C', tree.path, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return { head: git('rev-parse', '--verify', 'HEAD'), branch: git('symbolic-ref', '--short', 'HEAD') };
}

function landed(tree, head) {
  return /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head) && tree.target.startsWith('refs/heads/') &&
    spawnSync('git', ['-C', tree.repo, 'merge-base', '--is-ancestor', head, tree.target]).status === 0;
}

function readJson(file) {
  if (typeof file !== 'string') return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error instanceof SyntaxError || error.code) return null;
    throw error;
  }
}

// --mmf-plan 是 implement 的 {input, record}，只把同一次读到的计划送入集成树。
// implement 在 return 时退出 1，保留原 gaps。传输失败或非裁决输出一律缺证据。
function collectVerdict(tree, planFile, payload = readJson(planFile)) {
  if (!tree?.path || !payload?.input?.mmf) return null;
  const result = spawnSync(process.execPath, [require.resolve('../../implement/scripts/implement.js')], {
    cwd: tree.path, input: JSON.stringify(payload), encoding: 'utf8',
  });
  if (result.error || ![0, 1].includes(result.status)) return null;
  try {
    const value = JSON.parse(result.stdout);
    if (value?.mmf !== payload.input.mmf || value.verdict !== (result.status ? 'return' : 'pass')) return null;
    return value;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function collectReviews(ledger, lane) {
  const reviews = [], invalidReviews = [], openLeaves = [], owners = {};
  const threads = new Set(Object.values(ledger.lanes).filter(l => l.tag === 'Dev').map(l => l.thread_id));
  for (const leaf of Object.values(ledger.lanes)) {
    if (leaf.owner_thread !== lane.thread_id || !['Test', 'Repair', 'Review'].includes(leaf.tag)) continue;
    if (leaf.status !== 'done') {
      openLeaves.push(leaf.id);
      owners[leaf.id] = { Test: 'mmf', Repair: 'repair', Review: 'review' }[leaf.tag];
      continue;
    }
    if (leaf.tag !== 'Review') continue;
    const record = readJson(leaf.result_file);
    const axis = leaf.model_route?.key?.match(/^review\.(?:implementation|whole-change)\.(standards|spec)$/)?.[1];
    if (!axis || record?.lane !== leaf.id || record.axis !== axis || !record.head ||
        threads.has(leaf.thread_id) || record.changes?.length === 0) {
      invalidReviews.push({ id: leaf.id, axis, file: leaf.result_file });
      continue;
    }
    threads.add(leaf.thread_id);
    const { head, outcome, reason, openFindings } = record;
    reviews.push({ axis, lane: leaf.id, head, outcome, reason, openFindings });
  }
  return { reviews, invalidReviews, openLeaves, owners };
}

function readComparison(file, binding) {
  if (typeof file !== 'string' || path.basename(file) !== 'plan.json' || path.basename(path.dirname(file)) !== 'compare') return null;
  file = path.resolve(file);
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const original = fs.readFileSync(file);
    const plan = JSON.parse(original);
    if (!Number.isSafeInteger(plan?.version) || plan.version < 1) return null;
    const { head, planDigest, specLock } = binding || plan;
    const bytes = binding ? Buffer.from(JSON.stringify({ ...plan, head, planDigest, specLock }, null, 2) + '\n') : original;
    return { file, version: plan.version, sha256: lanes.digest(bytes), head, planDigest, specLock,
      ...(binding && !bytes.equals(original) && { bytes }) };
  } catch (error) {
    if (error instanceof SyntaxError || error.code) return null;
    throw error;
  }
}

function readApproval(compare) {
  if (!compare) return null;
  const file = path.join(path.dirname(compare.file), '.live-inbox', `approved-v${compare.version}.md`);
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return null;
    assertFeedbackConfirmed(file, compare.version);
    return { file, sha256: lanes.digest(fs.readFileSync(file)), at: stat.mtime.toISOString() };
  } catch (error) {
    if (error.code) return null;
    throw error;
  }
}

function collectCloseFacts(lane, flags, deps, facts) {
  const delivery = lane.delivery;
  if (delivery?.closedAt) return facts;
  const head = delivery?.key?.head;
  const contained = head && lane.tree && deps.landed(lane.tree, head);
  facts.landedIn = value => value === head && contained === true;
  const pending = delivery?.pending?.target === 'done' ? delivery.pending : null;
  facts.keepFlags = ['keep-tree', 'keep-issue-open'].filter(key => Object.hasOwn(flags, key));
  facts.keepReason = typeof flags.reason === 'string' ? flags.reason.trim() : '';
  try {
    const invalid = facts.keepFlags.find(key => flags[key] !== true);
    if (invalid) throw new Error(`--${invalid} 不接受值`);
    if (facts.keepFlags.length && !facts.keepReason) throw new Error('保留选项需要 --reason "<原因>"');
    const requested = { tree: keepReason(flags, 'keep-tree'), issue: keepReason(flags, 'keep-issue-open') };
    const kept = requested.tree || requested.issue ? requested : null;
    if (pending && kept && (kept.tree !== pending.kept?.tree || kept.issue !== pending.kept?.issue)) {
      facts.keepFlags = [];
      throw new Error('关闭已开始，请用原保留选项或省略保留选项重试');
    }
    facts.kept = pending ? pending.kept : kept;
    if (contained && delivery.approval && lane.stage === 'merge_confirmed' && !facts.kept?.tree &&
        (!pending || fs.existsSync(lane.tree.path))) {
      const local = deps.gitHead(lane.tree);
      if (local.head !== head) throw new Error('任务分支已变化，请恢复送审提交再回收');
      if (`refs/heads/${local.branch}` !== lane.tree.ref) throw new Error('任务工作树或分支归属已变化');
    }
  } catch (error) {
    facts.closeError = error.message;
  }
  return facts;
}

function collectFacts(ledger, lane, target, flags, env, deps) {
  const facts = { now: new Date().toISOString() };
  if (target === 'done') return collectCloseFacts(lane, flags, deps, facts);
  if (lane.delivery?.closedAt) return facts;
  let binding = lane.dispatch;
  if (target === 'dispatch') {
    try { binding = dispatch.parseDispatch(ledger, lane, flags, deps.childIssues); }
    catch (error) { facts.dispatchError = error.message; binding = null; }
    facts.recover = 'ap dispatch --spec "$SPEC" --waves "$WAVES"';
  }
  const spec = binding?.spec;
  facts.binding = binding;
  facts.waves = binding?.waves || [];
  facts.branchSuffix = /^[A-Z][A-Z0-9]*-\d+$/.test(spec) ? spec.toLowerCase() : lane.id;
  if (!binding) facts.dispatchError ||= '尚未交接开发，先执行 ap dispatch';
  if (binding && lane.tree) {
    try {
      const { head, branch } = deps.gitHead(lane.tree);
      facts.treeHead = head;
      facts.branch = branch;
      const parent = deps.parentOf(spec);
      facts.epicKey = parent === null ? null : extractIssueKey(parent);
      if (parent !== null && !facts.epicKey) throw new Error(`GraphQL 未读到 ${spec} 原生父项`);
      const groupKey = ledger.groups[lane.group_key]?.key;
      const ownGroup = spec === dispatch.issueKey(lane.issue) && groupKey === extractIssueKey(spec);
      const wrongParent = ownGroup
        ? parent !== null
        : parent === null || facts.epicKey !== groupKey || dispatch.issueKey(parent) === spec;
      if (wrongParent) facts.dispatchError = '原生父 Epic 与登记分组不符';
      facts.spec = deps.specChain(spec, lane.tree, env, deps);
    } catch (error) {
      if (error.evidenceRejected) facts.specError = error;
      else facts.specReadError = error;
    }
  }
  if (target === 'dispatch' || facts.specReadError) return facts;
  facts.dispatchPending = binding ? dispatch.progress(ledger, lane).pending : [];
  Object.assign(facts, collectReviews(ledger, lane));
  const file = target === 'merge_confirmed' ? binding?.planFile : flags['mmf-plan'] || binding?.planFile;
  facts.planFile = typeof file === 'string' && path.resolve(file);
  const payload = readJson(facts.planFile);
  const manifest = payload?.input?.dispatch;
  facts.manifest = { mode: manifest?.mode === 'split' ? 'sliced' : manifest?.mode, tickets: [] };
  if (manifest?.mode === 'waived' && typeof manifest.decision === 'string' && manifest.decision.trim()) {
    facts.manifest.tickets = [spec];
  } else if (manifest?.mode === 'split' && Array.isArray(manifest.briefs)) {
    facts.manifest.tickets = [...new Set(manifest.briefs.map(b => b?.ticket))];
  }
  const mmf = payload?.input?.mmf;
  const matches = mmf && (mmf === spec || mmf === facts.spec?.planId);
  facts.verdict = matches ? deps.verdict(lane.tree, facts.planFile, payload) : null;
  const gates = payload?.record?.gates;
  if (Array.isArray(gates)) {
    const receipt = gates.find(g => g?.name === 'Standards' && g.base === facts.treeHead && g.status === 'n/a');
    facts.standardsReceipt = standardsExemption(receipt?.detail);
  }
  const compareFile = flags.compare || lane.delivery?.compare?.file;
  const bind = target === 'awaiting_merge' && !lane.delivery?.reviewedAt;
  facts.compare = readComparison(compareFile, bind ? lanes.evidenceKey(facts) : null);
  if (target === 'merge_confirmed') facts.approval = readApproval(facts.compare);
  facts.now = new Date().toISOString();
  return facts;
}

function reject(blocks) {
  throw Object.assign(new Error(blocks.map(b => `${b.gate} ${b.missing}，${b.recover}`).join('；')), { blocks, ...blocks[0] });
}

function directMmf(ledger, issue) {
  const key = dispatch.issueKey(issue);
  return Object.values(ledger.lanes).find(lane => {
    if (!lanes.isMmf(lane)) return false;
    if (lane.dispatch) return lane.dispatch.spec === key;
    return ledger.groups?.[lane.group_key]?.key !== extractIssueKey(lane.issue) && dispatch.issueKey(lane.issue) === key;
  });
}

function syncIssueGuard(issue, target, ledger) {
  if (!['review', 'done'].includes(target)) return;
  const mmf = directMmf(ledger, issue);
  if (mmf) reject([{ gate: 'dispatch', missing: `${issue} 仅允许 MMF 写入`, owner: 'mmf',
    recover: `ap set-stage --id ${mmf.id} --stage ${target === 'review' ? 'awaiting_merge' : 'done'}` }]);
}

function applyStage(ledger, lane, target, decision, deps, checkpoint) {
  const { facts } = decision;
  if (decision.kind === 'blocked') {
    if (facts.specReadError) reject(decision.blocks);
    // T7/T10 是撤销过期证据。单纯缺确认（T9）或未落地（T12）保留原阶段。
    const recheck = target === 'awaiting_merge' || target === 'merge_confirmed';
    const pending = lane.delivery?.pending;
    if (target === 'awaiting_merge' && pending?.target === target && !lanes.sameKey(pending.key, lanes.evidenceKey(facts))) {
      delete lane.delivery;
      checkpoint();
    }
    const invalid = lane.delivery?.approval || decision.blocks.some(b => b.gate !== 'merge-confirmed');
    if (recheck && invalid && lane.delivery?.reviewedAt && !lane.delivery.closedAt && !lane.delivery.pending) {
      delete lane.delivery;
      lanes.setLaneStage(ledger, lane.id, 'mmf');
      checkpoint();
    }
    reject(decision.blocks);
  }
  if (decision.kind === 'noop') return { ...lane, noop: true };
  if (target === 'dispatch') {
    lane.dispatch = facts.binding;
    return { ...lane.dispatch, missing_dev: dispatch.progress(ledger, lane).missing };
  }
  const { delivery } = decision;
  if (target !== 'merge_confirmed') {
    const closing = target === 'done';
    const state = closing ? 'done' : 'review';
    const issue = lane.dispatch.spec;
    const pending = lane.delivery?.pending;
    const resume = pending?.target === target && lanes.sameKey(pending.key, delivery.key);
    const kept = closing && facts.kept;
    const synced = !kept?.issue && resume && deps.issueState(issue) === state;
    if (!closing) lane.dispatch.planFile = facts.planFile;
    lane.delivery = { ...lane.delivery, pending: {
      target, key: delivery.key, startedAt: resume ? pending.startedAt : facts.now, ...(kept && { kept }),
    } };
    checkpoint();
    if (facts.compare?.bytes) {
      const { file, bytes } = facts.compare;
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, bytes, { flag: 'wx' });
      fs.renameSync(tmp, file);
    }
    if (!kept?.issue && !synced) {
      lane.issue_sync = deps.syncIssue(issue, state);
      if (deps.issueState(issue) !== state) throw new Error(`${issue} 回读未到 ${state}，重跑 set-stage`);
    }
    if (closing) {
      if (!kept?.tree && (!resume || fs.existsSync(lane.tree.path))) {
        deps.retireTree({ ...lane.tree, tip: delivery.key.head }, checkpoint);
      }
      if (kept) lane.kept = delivery.kept = kept;
      delivery.closedAt = new Date().toISOString();
    } else delivery.reviewedAt = new Date().toISOString();
  }
  delete delivery.pending;
  lane.delivery = delivery;
  return lanes.setLaneStage(ledger, lane.id, target);
}

function mmfStage(ledger, lane, target, flags, env, deps, checkpoint) {
  const facts = collectFacts(ledger, lane, target, flags, env, deps);
  return applyStage(ledger, lane, target, { ...lanes.decide(lane, target, facts), facts }, deps, checkpoint);
}

function setStage(ledger, flags, env, deps, checkpoint) {
  const { lane } = owned(ledger, flags, env);
  const stage = String(flags.stage || '').trim();
  if (lanes.isMmf(lane)) {
    if (!['awaiting_merge', 'merge_confirmed', 'done'].includes(stage)) {
      reject([{ gate: 'dispatch', missing: `MMF 不能直接切换到 ${stage}`, owner: 'mmf', recover: 'ap list' }]);
    }
    return mmfStage(ledger, lane, stage, flags, env, deps, checkpoint);
  }
  if (!['awaiting_merge', 'done'].includes(stage)) return lanes.setLaneStage(ledger, lane.id, stage);
  if (stage === 'done' && lane.launch === 'subagent' && lane.status === 'done') return { ...lane, noop: true };
  const borrowed = directMmf(ledger, lane.issue);
  const groupIssue = ledger.groups?.[lane.group_key]?.key;
  const ownIssue = !borrowed && (lane.launch !== 'subagent' || !lane.group_key.startsWith('epic:') || extractIssueKey(lane.issue) !== groupIssue);
  try {
    if (stage === 'done') {
      const tree = keepReason(flags, 'keep-tree');
      const issue = keepReason(flags, 'keep-issue-open');
      if (lane.tree && !tree && lane.status !== 'done') {
        deps.retireTree(lane.tree, checkpoint);
        lane.tree.retired = true;
        checkpoint();
      }
      lane.kept = { tree, issue: issue || !ownIssue };
      if (ownIssue) lane.issue_sync = deps.syncIssue(lane.issue, issue ? 'review' : 'done');
    } else if (ownIssue) lane.issue_sync = deps.syncIssue(lane.issue, 'review');
  } catch (err) {
    lanes.escalateLanePolicy(ledger, lane.id, { kind: 'irreversible', reason: `set-stage ${stage} 失败：${err.message}` });
    checkpoint();
    throw err;
  }
  return lanes.setLaneStage(ledger, lane.id, stage);
}

function keepReason(flags, key) {
  if (flags[key] !== true) return null;
  const reason = String(flags.reason || '').trim();
  if (!reason) throw new Error(`--${key} 需要 --reason "<原因>"`);
  return reason;
}

function poll(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const snapshots = {};
  const activeLanes = lanes.activeOwned(ledger, owner);
  for (const lane of activeLanes) snapshots[lane.thread_id] = deps.showThread(lane.thread_id, env, 1);
  const stallMinutes = flags['stall-minutes'] ? Number(flags['stall-minutes']) : undefined;
  const result = lanes.pollLanes(ledger, owner, snapshots, { full: flags.full === true, stallMinutes });
  const self = activeMmf(ledger, owner);
  if (self?.dispatch && self.status !== 'escalated') {
    const missing = dispatch.progress(ledger, self).missing;
    if (missing.length) {
      result.needs_attention.push({ lane_id: self.id, issue: self.dispatch.spec, missing_dev: missing });
      result.status = 'attention';
    }
  }
  const heartbeat = ledger.heartbeats?.[owner] || null;
  const watching = activeLanes.length;
  const sentinelAlive = deps.sentinelRegistered(SESSION, owner, deps.launchctl, NAMESPACE);
  if (flags.managed === true && watching === 0 && sentinelAlive) {
    deps.retireSentinel({ ledgerPath, session: SESSION, threadId: owner, launchctl: deps.launchctl, namespace: NAMESPACE });
  }
  return {
    ...result, watching, sentinel_needed: watching > 0 && !sentinelAlive,
    heartbeat, heartbeat_needed: watching > 0 && !heartbeat, heartbeat_idle: watching === 0 && !!heartbeat,
  };
}

function watch(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const watching = lanes.activeOwned(ledger, owner).length;
  if (watching === 0) throw new Error('当前线程没有活跃 lane，无需启动哨兵');
  return { thread: owner, watching, sentinel: startSentinel(ledgerPath, owner, env, deps) };
}

function heartbeat(ledger, flags, env) {
  const owner = herdrLedger.callerThread(flags, env);
  ledger.heartbeats = ledger.heartbeats || {};
  if (flags.clear === true) delete ledger.heartbeats[owner];
  else if (typeof flags.set === 'string') ledger.heartbeats[owner] = flags.set;
  return { thread: owner, heartbeat: ledger.heartbeats[owner] || null };
}

function frontier(ledger, flags, deps) {
  const result = deps.mapFrontier(String(flags.map || '').trim());
  const running = new Map(Object.values(ledger.lanes).filter(l => l.status !== 'done').map(l => [parseIssueRef(l.issue).id, l.id]));
  const dispatched = result.frontier.filter(t => running.has(t.issue)).map(t => ({ ...t, lane_id: running.get(t.issue) }));
  return { ...result, frontier: result.frontier.filter(t => !running.has(t.issue)), dispatched };
}

function activeMmf(ledger, thread) {
  return Object.values(ledger.lanes).find(lane => lanes.isMmf(lane) && lane.thread_id === thread && lane.status !== 'done');
}

const COMMANDS = {
  plan: planLane,
  register,
  dispatch: (ledger, flags, env, deps, checkpoint) => {
    const caller = herdrLedger.callerThread(flags, env);
    const mmf = activeMmf(ledger, caller);
    if (!mmf) throw new Error('dispatch 需要已登记的活跃 MMF 线程');
    return mmfStage(ledger, mmf, 'dispatch', flags, env, deps, checkpoint);
  },
  poll,
  watch,
  'set-stage': setStage,
  heartbeat,
  'record-reply': (ledger, flags, env) => lanes.recordLaneReply(ledger, owned(ledger, flags, env).lane.id, flags),
  escalate: (ledger, flags, env) => lanes.escalateLanePolicy(ledger, owned(ledger, flags, env).lane.id, flags),
  resolve: (ledger, flags, env) => lanes.resolveLanePolicy(ledger, owned(ledger, flags, env).lane.id),
  adopt: (ledger, flags, env) => lanes.adoptLaneWithGroup(ledger, flags.id, flags.from, herdrLedger.callerThread(flags, env)),
};

function runCli(argv, env = process.env, deps = defaultDeps()) {
  const { command, flags } = parseArgs(argv);
  if (!command || command === '--help' || command === '-h') return { exitCode: 0, output: { commands: [...Object.keys(COMMANDS), 'model', 'sentinel', 'frontier', 'sync-issue', 'list'] } };
  if (command === 'model') {
    const launch = flags.launch;
    if (!['top', 'subagent'].includes(launch)) throw new Error('model 需要 --launch <top|subagent>');
    const key = configKey(flags);
    return { exitCode: 0, output: dispatchModel(key, deps.resolveRole(key, env), launch) };
  }
  const ledgerPath = flags.ledger || defaultLedgerPath();
  if (command === 'sentinel') {
    const threadId = herdrLedger.callerThread(flags, env);
    return runSentinel({
      threadId,
      tag: NAMESPACE,
      hint: WAKE_HINT,
      stallMinutes: lanes.DEFAULT_STALL_MINUTES,
      poll: () => lockedPoll({ ledgerPath, session: SESSION, threadId, scriptPath: __filename, managed: flags.managed === true }),
    }).then((output) => ({ exitCode: output.exit, output }));
  }
  const ledger = herdrLedger.loadLedger(ledgerPath, SESSION);
  if (command === 'sync-issue') {
    const issue = String(flags.issue || '').trim();
    const target = String(flags.target || '').trim();
    syncIssueGuard(issue, target, ledger);
    return { exitCode: 0, output: deps.syncIssue(issue, target) };
  }
  if (command === 'list') return { exitCode: 0, output: { ledger: ledgerPath, groups: ledger.groups || {}, lanes: Object.values(ledger.lanes) } };
  if (command === 'frontier') return { exitCode: 0, output: frontier(ledger, flags, deps) };
  const handler = COMMANDS[command];
  if (!handler) throw new Error(`unknown command "${command}"`);
  const checkpoint = () => herdrLedger.saveLedger(ledgerPath, ledger);
  const output = handler(ledger, flags, env, deps, checkpoint, ledgerPath);
  if (!output.noop) checkpoint();
  const tripped = command === 'record-reply' && output.allowed === false;
  return { exitCode: tripped ? 2 : 0, output };
}

// 进程锁覆盖账本读取、外部动作和落盘；内核在进程退出时释放锁。
function lockedCli(argv) {
  const { command, flags } = parseArgs(argv);
  if (!command || UNLOCKED.has(command)) return runCli(argv);
  const ledger = flags.ledger || defaultLedgerPath();
  fs.mkdirSync(path.dirname(ledger), { recursive: true });
  const mac = process.platform === 'darwin';
  const args = [...(mac ? ['-k'] : []), `${ledger}.lock`, process.execPath, __filename, '--locked', ...argv];
  const child = spawnSync(mac ? 'lockf' : 'flock', args, { stdio: 'inherit' });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}

async function main(argv) {
  try {
    if (argv[0] === 'sentinel') logSentinelSignals();
    const { exitCode, output } = await (argv[0] === '--locked' ? runCli(argv.slice(1)) : lockedCli(argv));
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exit(exitCode);
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ error: err.message, ...(err.blocks && { ...err.blocks[0], blocks: err.blocks }) })}\n`);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { runCli, parseArgs, defaultDeps };
