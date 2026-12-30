#!/usr/bin/env node
'use strict';

// ============================================================================
// L3-L6 Contract: autopilot 账本 CLI
// - COORD: skills/autopilot/scripts/autopilot.js
// - Owns: 账本读写与加锁、T3 线程快照读取（t3 thread show）、15s 代码哨兵注册与自动注销、
//   Issue 状态同步触发、工作树回收触发。
// - T3 调度 MCP：t3_thread_launch、delegate_task、t3_thread_group、t3_thread_update、t3_thread_send、t3_thread_organize、
//   schedule_task 由总控 agent 调用；本 CLI 给参数（plan，含调度者 owner_title 与顶层 callback_prompt）、事后核验
//   （register 回读分组、拓扑、命名及顶层首轮交接合同，并为顶层 lane 自动拉起哨兵）。
// - 命令：catalog | model | plan | register | handoff | bot-notify | poll | watch | sentinel | record-reply | set-stage | escalate | resolve | adopt |
//   heartbeat | frontier | dispatch | sync-issue | list。
// - dispatch 由 MMF 自身登记波次及核验历史交付，参数合同见本 Skill「Enqueue」。
// - 账本：~/.config/autopilot/ledger.json（--ledger 覆盖），lockf/flock 串行。
// - handoff 用 T3CODE_THREAD_ID 验证调用线程，分诊和生命周期变更提交水位，升级先落盘再通知。
// - Bot 签核验证宿主的原始消息。merge_signoff 绑定登记 GitHub PR 的身份与 head，resolve 重读同一 PR。
// - Review register 返回 result_file，完成后从该文件读本 lane 的 ReviewRecord。
// - MMF set-stage awaiting_merge --mmf-plan <implement 输入> --compare <compare/plan.json> 绑定送审。
//   merge_confirmed 重算证据并读 smyw 确认。done 只读落地。外写前记 pending，回读后才提交阶段。
//   证据位置随 dispatch 保存，判定从不复用历史裁决。Fix 保持先收树后关票。
// - Stdout: 严格 JSON；错误：stderr 结构化 JSON + 非零退出码；熔断退出码 2。
// - Depends on: herdr-autopilot/scripts/{ledger,closeout,issue-sync,layout,watch}.js、t3 CLI、launchctl、git。
// - TEST: node --test skills/autopilot/tests/autopilot.test.js
// ============================================================================

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const herdrLedger = require('../../herdr-autopilot/scripts/ledger.js');
const { inTarget, ownedTree, retireTree } = require('../../herdr-autopilot/scripts/closeout.js');
const { syncIssueState, readMapFrontier, readChildIssues, parseIssueRef } = require('../../herdr-autopilot/scripts/issue-sync.js');
const { closeoutTree } = require('../../herdr-autopilot/scripts/issue-archive.js');
const { ensureSentinel, sentinelRegistered, retireSentinel, runSentinel, lockedPoll, logSentinelSignals, t3WakeEnv, notifyHuman } = require('../../herdr-autopilot/scripts/watch.js');
const { assertFeedbackConfirmed } = require('../../spec-preview/feedback.mjs');
const { approvalState } = require('../../smyw/scripts/approval.mjs');
const requiredChecks = require('./required-checks.js');
const { standardsExemption } = require('../../implement/scripts/implement.js');
const { extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');
const lanes = require('./lanes.js');
const { normalizeLegacyLedger } = require('./legacy-ledger-acl.js');
const dispatch = require('./dev-dispatch.js');
const { resolveConfiguredRole, readConfiguredCatalog, configKey, dispatchModel } = require('./model-routing.js');
const decisionsMod = require('./decisions.js');
const topologyMod = require('./topology.js');
const botDispatch = require('./bot-dispatch.js');

const SESSION = 't3code';
const NAMESPACE = 'autopilot';
const WAKE_HINT = '按 autopilot 主循环第 3 步分诊处理。';
const TAIL_CHARS = 600;
const UNLOCKED = new Set(['--help', '-h', 'list', 'frontier', 'sentinel', 'model', 'catalog', 'decisions', 'topology']);
const runFile = promisify(execFile);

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
  return path.join(os.homedir(), '.config', 'autopilot', 'ledger.json');
}

function shimHome(cliPath) {
  if (!cliPath || !fs.existsSync(cliPath)) return undefined;
  return fs.readFileSync(cliPath, 'utf8').match(/^home='([^']*)'$/m)?.[1];
}

function t3Home(env) {
  return env.REFRESH_HOME || env.T3CODE_HOME || shimHome(env.T3CODE_CLI_PATH) || path.join(os.homedir(), '.t3');
}

function openT3State(env) {
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(path.join(t3Home(env), 'userdata', 'statev2.sqlite'), { readOnly: true });
}

function readBotLaunch(thread, env) {
  const db = openT3State(env);
  try { return botDispatch.launch(db, t3Home(env), thread); } finally { db.close(); }
}

// thread show 只返回最近消息和当前模型；延迟登记需要从首轮引用的用户消息回读启动合同。
function readLaunch(threadId, env) {
  const db = openT3State(env);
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

// thread show returns pendingRequestCount. Read the IDs from the same runtime-request projection.
function readPendingRequestIds(threadId, env) {
  const db = openT3State(env);
  try {
    return db.prepare(`
      SELECT runtime_request_id FROM orchestration_v2_projection_runtime_requests
      WHERE thread_id = ? AND status = 'pending'
    `).all(threadId).map(row => row.runtime_request_id);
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
  const pendingRequestIds = !forRegistration && messageLimit > 0 && thread.pendingRequestCount > 0
    ? readPendingRequestIds(threadId, env)
    : undefined;
  return { ...thread, tail: last && last.slice(-TAIL_CHARS), firstUserText, pendingRequestIds, ...launch };
}

function defaultIsThreadBusy(threadId, env) {
  return !lanes.isThreadIdle(defaultShowThread(threadId, env, 0));
}

// t3 thread list 不含所有委派线程。用登记已有的只读投影补足尚未登记的活跃下级。
function defaultActiveChildOwners(parentIds, env) {
  if (!parentIds.length) return new Set();
  const db = openT3State(env);
  try {
    const rows = db.prepare(`
      SELECT DISTINCT json_extract(child.payload_json, '$.lineage.parentThreadId') AS parent
      FROM orchestration_v2_projection_runs run
      JOIN orchestration_v2_projection_threads child ON child.thread_id = run.thread_id
      WHERE run.status IN ('preparing', 'queued', 'starting', 'running', 'waiting')
        AND child.archived_at IS NULL AND child.deleted_at IS NULL
        AND json_extract(child.payload_json, '$.lineage.relationshipToParent') = 'subagent'
        AND json_extract(child.payload_json, '$.lineage.parentThreadId') IN (SELECT value FROM json_each(?))
    `).all(JSON.stringify(parentIds));
    return new Set(rows.map(row => row.parent));
  } finally {
    db.close();
  }
}

// T3 CLI 不能 settle 会话；收口靠调用方执行 settle，这里只读回哪些已完成会话仍未搞定。
function defaultUnsettledThreads(threadIds, env) {
  if (!threadIds.length) return new Set();
  const db = openT3State(env);
  try {
    const rows = db.prepare(`
      SELECT thread_id FROM orchestration_v2_projection_threads
      WHERE thread_id IN (SELECT value FROM json_each(?))
        AND archived_at IS NULL AND deleted_at IS NULL
        AND json_extract(payload_json, '$.settledAt') IS NULL
    `).all(JSON.stringify(threadIds));
    return new Set(rows.map(row => row.thread_id));
  } finally {
    db.close();
  }
}

const settleAction = lane => ({ tool: 't3_thread_organize', action: 'settle', threadId: lane.thread_id });

function defaultDeps() {
  return {
    showThread: defaultShowThread, syncIssue: syncIssueState, mapFrontier: readMapFrontier, childIssues: readChildIssues, closeoutTree,
    resolveRole: resolveConfiguredRole, readCatalog: readConfiguredCatalog, ownedTree, retireTree,
    verdict: collectVerdict, specChain: dispatch.collectSpecChain, aelCloseout: collectAelCloseout, gitHead, pullRequest, landed, merged, specDigest, requiredChecks: collectRequiredChecks,
    readIssue: dispatch.readIssue, parentOf: (issue, transport) => dispatch.readIssue(issue, transport).parent,
    issueState: dispatch.issueState,
    ensureSentinel, sentinelRegistered, retireSentinel, runSentinel,
    isThreadBusy: defaultIsThreadBusy, activeChildOwners: defaultActiveChildOwners, unsettledThreads: defaultUnsettledThreads,
    threadCreator: defaultThreadCreator, readBotLaunch, notifyHuman,
  };
}

function owned(ledger, flags, env) {
  const thread = herdrLedger.callerThread(flags, env);
  const lane = flags.id ? herdrLedger.requireOwnedLane(ledger, flags.id, thread) : null;
  if (lane?.status === 'superseded') throw new Error(`lane ${lane.id} 已由 ${lane.superseded_by} 接替；执行 ap list 查当前负责会话`);
  return { thread, lane };
}

function startSentinel(ledgerPath, owner, env, deps) {
  if (deps.ensureSentinel === ensureSentinel) t3WakeEnv(env);
  return deps.ensureSentinel({ ledgerPath, session: SESSION, threadId: owner, scriptPath: __filename, env, launchctl: deps.launchctl, namespace: NAMESPACE });
}

function reviewResultFile(ledgerPath, laneId) {
  return path.resolve(`${ledgerPath}.${laneId}.json`);
}

const FROZEN_STAGES = new Set(['merge_confirmed', 'done']);

// 已合入的 MMF 分支冻结：不再派 Repair；送审只限已进目标分支的 head，合入后发现的问题另开 Fix。
// 合入证据：当前分支提交已被合并提交并入目标，或某轮审过的 head 已进目标（分支之后重置到主线也算）。
// 首次看到就把 merged_head 记进账本。
function assertNotFrozen(mmf, stage, reviews, deps, checkpoint) {
  const head = mmf.tree && deps.gitHead(mmf.tree).head;
  if (mmf.tree && !mmf.merged_head) {
    const evidence = deps.merged(mmf.tree, [head, ...reviews.map(r => r.head)].filter(Boolean));
    if (evidence) {
      mmf.merged_head = evidence;
      checkpoint();
    }
  }
  const confirmed = FROZEN_STAGES.has(mmf.status);
  if (!confirmed && !mmf.merged_head) return;
  if (stage === 'repair') {
    throw new Error(`${mmf.id} 已合入（${confirmed ? mmf.status : `${mmf.merged_head.slice(0, 8)} 已进 ${mmf.tree.target}`}），分支冻结：不再派 Repair；合入后发现的问题另开 Fix 票和新分支`);
  }
  if (head && !deps.landed(mmf.tree, head)) {
    throw new Error(`${mmf.id} 合入后又有新提交 ${head.slice(0, 8)}：分支冻结，不送审；把修改搬到新 Fix 票和新分支`);
  }
}

// 同一份 Spec 下尾部连续 block 的轮数；Spec 改过（摘要变了）就重新计数，缺摘要的旧轮不计入。
function blocksUnderSpec(ledger, rounds, specDigest) {
  let n = 0;
  for (const round of rounds.toReversed()) {
    if (round.outcome !== 'block' || ledger.lanes[round.lane]?.review_scope?.spec_digest !== specDigest) break;
    n += 1;
  }
  return n;
}

function assertConverging(axis, plan) {
  if (!axis) return plan;
  throw new Error(`${axis} 轴在同一份 Spec 下已连续 2 轮 block，前提不收敛，停止派${plan.stage === 'review' ? '第 3 轮复审' : ' Repair'}：` +
    '回 to-mmf 核对前提，收窄输入边界、补判定表维度/TLA+ 模型或定清威胁边界并写进 Spec，Spec 改过即自动放行；否则 ap escalate 交人工。');
}

// 限制无意义重复 Review 与 Repair：同轴已审过当前 head 就不再派审；之后每轮只审上轮 head 到新 head 的增量；
// 上一轮已断链时不能再接增量，改派整段审查重起一条链；
// 同一份 Spec 下连续 2 轮 block 说明前提不收敛，复审和 Repair 都停，改 Spec 才放行。
// 执行方式只读配置：work.<task>.executor 存在即强制转发，缺省为自己执行。
function executionFor(task, env, deps) {
  const entry = deps.readCatalog(env).find(item => item.id === task);
  if (!entry) throw new Error(`模型配置 catalog 没有 work.${task}；请运行 delivery-pipeline-setup 核对`);
  return entry.executor ? { mode: 'delegate', task: entry.executor } : { mode: 'direct' };
}

// DD-952/953/954/976: a launch prompt does not grant ownership before registration.
function botOriginForPlan(ledger, owner, env, deps, stage) {
  if (Object.values(ledger.lanes).some(lane => lane.thread_id === owner)) return null;
  if (deps.threadCreator(owner, env) !== 'agent') return null;
  const bot = deps.readBotLaunch?.(owner, env);
  if (bot && ['epic', 'mmf', 'fix'].includes(stage)) return bot;
  if (bot) throw new Error('Bot 派工的负责会话先对自己的票运行 ap plan --stage epic|mmf|fix，再派下级');
  throw new Error('本线程由其他 agent 派出且未登记为 lane；不要再 plan 顶层会话或另起同票会话，直接在本线程完成工作并把结果交回派发方。' +
    '派发方应先 ap plan，再用 plan.callback_prompt 启动并 ap register。');
}

function defaultThreadCreator(threadId, env) {
  const db = openT3State(env);
  try {
    return db.prepare(`SELECT json_extract(payload_json, '$.createdBy') AS createdBy
      FROM orchestration_v2_projection_threads WHERE thread_id = ?`).get(threadId)?.createdBy ?? null;
  } finally {
    db.close();
  }
}

function topLanesForIssue(ledger, issue) {
  const ref = parseIssueRef(issue);
  if (ref.tracker === 'unsupported') return [];
  const key = dispatch.issueKey(issue);
  return Object.values(ledger.lanes).filter(lane => lane.launch === 'top' &&
    parseIssueRef(lane.issue).tracker !== 'unsupported' && dispatch.issueKey(lane.issue) === key);
}

function duplicateOwner(lane) {
  throw Object.assign(new Error(`${lane.issue} 已有负责会话 ${lane.thread_id}（lane ${lane.id}，${lane.status}，总控 ${lane.owner_thread}）；由派发 Bot 读取该会话或请用户在 Refresh 交给该 Bot，沿原 lane 继续`), {
    existing: { issue: lane.issue, lane_id: lane.id, thread_id: lane.thread_id, owner_thread: lane.owner_thread, status: lane.status },
  });
}

function botClaimResult(lane, group, snap) {
  const { id, name } = group;
  const title = lane.bot_dispatch.title;
  const groupAction = { tool: 't3_thread_group', threadId: lane.thread_id };
  return { launch: 'self', lane, group, thread_actions: [
    ...(snap.group && snap.group.id !== id ? [{ ...groupAction, action: 'ungroup' }] : []),
    ...(snap.group?.id !== id ? [{ ...groupAction, action: 'group', group: { id, name } }] : []),
    ...(snap.title !== title ? [{ tool: 't3_thread_update', threadId: lane.thread_id, action: 'rename', title }] : []),
  ] };
}

function replaceBotLane(ledger, old, flags, owner, env, deps, id, tree) {
  const stage = lanes.isMmf(old) ? 'mmf' : old.tag === 'Epic' ? 'epic' : old.tag === 'Fix' ? 'fix' : null;
  if (flags.replace !== old.id || flags.stage !== stage || lanes.isClosed(old) ||
      old.status === 'merge_confirmed' || old.merged_head || old.delivery?.approval ||
      (tree && tree.path === old.tree?.path)) duplicateOwner(old);
  const db = openT3State(env);
  try {
    const stopped = db.prepare(`
      SELECT 1 FROM orchestration_v2_projection_threads
      WHERE thread_id = ? AND (archived_at IS NOT NULL OR deleted_at IS NOT NULL OR json_extract(payload_json, '$.settledAt') IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runs WHERE thread_id = ?
        AND status IN ('preparing', 'queued', 'starting', 'running', 'waiting'))
    `).get(old.thread_id, old.thread_id);
    const open = Object.values(ledger.lanes).some(lane => lane.id !== old.id && !lanes.isClosed(lane) &&
      (lane.owner_thread === old.thread_id || lane.group_key === old.group_key));
    if (!stopped || open || deps.activeChildOwners([old.thread_id], env).size) {
      throw new Error(`先由原总控核对并收口 ${old.id} 的活动下级和同组 lane，确认旧执行会话 ${old.thread_id} 已停止并 settle，再由新负责会话重试 --replace ${old.id}`);
    }
    const expected = `批准替换 ${old.id}`;
    if (botDispatch.readHumanApproval(db, owner, flags['approval-message'], old.updated_at)?.text !== expected) {
      throw new Error(`请董事长在新负责会话发送“${expected}”，再由新负责会话重跑 ap plan --replace ${old.id} --approval-message <messageId>（保留原 plan 参数）`);
    }
  } finally {
    db.close();
  }
  lanes.ackHandoff(ledger, old.id);
  Object.assign(old, { status: 'superseded', superseded_by: id, superseded_at: new Date().toISOString() });
  const group = ledger.groups[old.group_key];
  if (group?.owner_thread === old.owner_thread) group.owner_thread = null;
}

function claimBotLane(ledger, flags, owner, origin, env, deps, checkpoint) {
  if (env.T3CODE_THREAD_ID !== owner) throw new Error('在 Bot 派出的负责会话内执行 ap plan（需要宿主注入 T3CODE_THREAD_ID）');
  const issue = dispatch.issueKey(flags.issue);
  const existing = topLanesForIssue(ledger, issue).find(lane =>
    !lanes.isClosed(lane) || (lane.status === 'done' && lane.bot_dispatch));
  const resuming = existing?.bot_dispatch && existing.thread_id === owner && existing.owner_thread === owner;
  if (existing && !resuming && flags.replace !== existing.id) duplicateOwner(existing);
  if (!existing && flags.replace !== undefined) throw new Error(`找不到 ${issue} 的待替换 lane；先执行 ap list 核对归属`);
  const snap = deps.showThread(owner, env, 0);
  if (!snap || snap.parentThreadId) throw new Error('读不到本顶层负责会话；由派发 Bot 用 t3_thread_launch 启动目标项目后在该会话重跑 ap plan');
  if (resuming) {
    if (!existing.issue_sync && existing.status === 'active') {
      existing.issue_sync = deps.syncIssue(existing.issue, 'started');
    }
    return botClaimResult(existing, ledger.groups[existing.group_key], snap);
  }
  const { stage } = flags;
  const needsTree = ['mmf', 'fix'].includes(stage);
  if (needsTree && (typeof flags.base !== 'string' || flags['read-only'] || !snap.worktreePath)) {
    throw new Error(`本负责会话用独立工作树执行 ap plan --stage ${stage} --issue ${issue} --task <profile> --base <目标分支>；若没有工作树，由本会话用 t3_worktree_handoff 进入目标项目的任务工作树后重跑`);
  }
  let epic = flags.epic;
  if (stage === 'mmf' && epic === undefined) {
    try {
      const parent = deps.parentOf(issue, 'mcp');
      epic = parent === null ? issue : dispatch.issueKey(parent);
    } catch (err) {
      throw new Error(`读不到 ${issue} 的原生父项（${err.message}）；由本负责会话核对票面后重跑 ap plan --stage mmf --issue ${issue} --epic <父 Epic 或独立 MMF 本身> --task <profile> --base <目标分支>`);
    }
  }
  let tree = null;
  if (needsTree) {
    try {
      tree = deps.ownedTree(flags.repo ?? snap.worktreePath, snap.worktreePath, flags.base);
    } catch (err) {
      throw new Error(`${err.message}；本负责会话核对 ap plan 的 --base <目标分支> 与可选 --repo <登记仓库>，如工作树不对则先执行 t3_worktree_handoff 再重跑 ap plan`);
    }
  }
  const id = `bot-${stage}-${crypto.createHash('sha256').update(JSON.stringify([issue, owner])).digest('hex').slice(0, 24)}`;
  if (existing) replaceBotLane(ledger, existing, flags, owner, env, deps, id, tree);
  const label = flags.label ?? '任务交付';
  const claim = { ...flags, issue, epic };
  const plan = lanes.planLane(ledger, key => deps.resolveRole(key, env),
    { ...claim, label, 'group-label': flags['group-label'] ?? label }, owner, task => executionFor(task, env, deps), origin);
  const lane = lanes.registerLane(ledger, { ...claim, id, tree, 'task-id': owner, 'plan-id': plan.plan_id }, {
    owner, childSnap: { threadId: owner, ...origin },
    botDispatch: { bot_id: origin.bot_id, origin_thread: origin.origin_thread, title: plan.title, notices: [] },
  });
  // Reserve the issue before the tracker write; a failed read-back is recoverable only in this thread.
  checkpoint();
  lane.issue_sync = deps.syncIssue(issue, 'started');
  return botClaimResult(lane, plan.group, snap);
}

function planLane(ledger, flags, env, deps, checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  assertNotReconciled(ledger, flags, owner);
  if (lanes.STAGE_SPEC[flags.stage]?.launch === 'top' || flags.stage === 'epic') {
    const same = topLanesForIssue(ledger, flags.issue).find(lane => lane.bot_dispatch && lane.thread_id === owner && lane.status !== 'superseded');
    const origin = same ? same.bot_dispatch : botOriginForPlan(ledger, owner, env, deps, flags.stage);
    if (origin) return claimBotLane(ledger, flags, owner, origin, env, deps, checkpoint);
    const claimed = topLanesForIssue(ledger, flags.issue).find(lane => lane.bot_dispatch && lane.status !== 'superseded');
    if (claimed) duplicateOwner(claimed);
  }
  const mmfExec = ['dev', 'repair'].includes(flags.stage) && activeMmf(ledger, owner)?.execution;
  if (mmfExec?.mode === 'delegate' && flags.task !== mmfExec.task) {
    throw new Error(`MMF 配置了执行转发 work.${mmfExec.task}；开发与修复切片必须用 --task ${mmfExec.task}`);
  }
  const plan = lanes.planLane(ledger, key => deps.resolveRole(key, env), flags, owner, task => executionFor(task, env, deps));
  if (plan.stage !== 'review' && plan.stage !== 'repair') return plan;
  const mine = Object.values(ledger.lanes).filter(l => lanes.isMmf(l) && l.thread_id === owner);
  const mmf = mine.find(l => !lanes.isClosed(l)) ?? mine.findLast(l => l.status === 'done');
  const { reviews, invalidReviews } = mmf ? collectReviews(ledger, mmf) : { reviews: [], invalidReviews: [] };
  if (mmf) assertNotFrozen(mmf, plan.stage, reviews, deps, checkpoint);
  const specDigest = mmf ? deps.specDigest(mmf) : null;
  const axes = plan.stage === 'review' ? [flags.axis] : [...new Set(reviews.map(r => r.axis))];
  const stalled = () => axes.find(axis => blocksUnderSpec(ledger, lanes.axisRounds(reviews, axis), specDigest) >= 2);
  if (plan.stage === 'repair') return assertConverging(stalled(), plan);
  const inflight = mmf && Object.values(ledger.lanes).find(l => l.tag === 'Review' && l.owner_thread === mmf.thread_id &&
    l.status !== 'done' && reviewAxis(l) === flags.axis);
  if (inflight) throw new Error(`${flags.axis} 轴审查 ${inflight.id} 仍在进行，等它收尾再派下一轮`);
  const head = mmf?.tree && deps.gitHead(mmf.tree).head;
  const bad = invalidReviews.find(r => r.axis === flags.axis && r.reason && r.head === head);
  if (bad) throw new Error(`${flags.axis} 轴 ${bad.id} 的结果文件无效（${bad.reason}）：由该审查者补正 ${bad.file}，不重派审查`);
  const rounds = lanes.axisRounds(reviews, flags.axis);
  const tail = rounds.at(-1);
  const last = tail && lanes.reviewChain(reviews, tail) ? tail : undefined;
  if (last && mmf.tree && last.head === deps.gitHead(mmf.tree).head) {
    throw new Error(`${flags.axis} 轴已审过当前 head ${last.head}（${last.outcome}），没有新提交不再派审。` +
      (last.outcome === 'block' ? '先修复上轮 P0/P1 并提交，再派增量复审。' : '该轴结论仍有效，直接送审。'));
  }
  assertConverging(stalled(), plan);
  ledger.model_plans[plan.plan_id].review_scope = { ...(last ? { mode: 'incremental', base: last.head, prior: last.digest } : { mode: 'full' }),
    ...(specDigest && { spec_digest: specDigest }) };
  const file = reviewResultFile(ledgerPath, '<lane_id>');
  const example = { lane: '<lane_id>', axis: flags.axis, head: '<head>', outcome: 'pass', openFindings: 0 };
  if (flags.axis === 'verifier') {
    example.attestation = {
      parent: '<parent_head>',
      head: '<head>',
      charter: { paths: ['<覆盖路径>'], uncovered: [] },
      artifacts: [{ path: '<trace文件路径>', sha256: '<64位sha256>' }],
      assertions: { visible: ['<可见状态断言>'], sideEffects: ['<副作用断言或 none: 理由>'] },
    };
  }
  if (last) Object.assign(example, { base: last.head, prior: last.digest });
  const scope = last
    ? [`本轮是增量复审：${flags.axis} 轴已审到 ${last.head}。只审 ${last.head}..<head> 的改动，逐条核对上轮 P0/P1 反例及其同类是否关闭；` +
      '只对增量引入或增量暴露的 P0/P1 定级，未改动的代码不重审。先读 Spec/合同声明的威胁模型与适用边界，超出边界的对抗场景最高记 P2。JSON 必须原样带 base 与 prior（上轮结果文件摘要）。']
    : [`独立核对固定基线到 <head> 的 ${flags.axis} 轴。先读 Spec/合同声明的威胁模型与适用边界，超出边界的对抗场景最高记 P2。一次报全：按等价类列出所有 P0/P1，每类附一个反例并说明覆盖的输入范围，不在第一个发现处停。`];
  const review_prompt = [
    ...scope,
    `收尾前把结论写成 JSON 到 result_file ${file}，字段示例：`,
    JSON.stringify(example),
    'openFindings 只计未处理的 P0/P1；P2/P3 写入 deferred 数组，不阻断；pass 须 openFindings=0，block 须 ≥1，矛盾的结果文件无效。仅 Standards 有据免查时可填 skipped，reason 按 delivery-contract.md 的 code-review 免查格式给出独立依据。回报结果路径及 head。',
  ].join('\n');
  return { ...plan, review_prompt };
}

function register(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  assertNotReconciled(ledger, flags, owner);
  if (lanes.STAGE_SPEC[flags.stage]?.launch === 'top') {
    const claimed = topLanesForIssue(ledger, flags.issue).find(lane => lane.bot_dispatch && lane.status !== 'superseded');
    if (claimed) duplicateOwner(claimed);
  }
  const ownerSnap = deps.showThread(owner, env, 1);
  const threadId = String(flags.child || '').trim();
  const snap = threadId && deps.showThread(threadId, env, 5, true);
  if (!snap) throw new Error(`读不到目标线程 "${threadId}"；--child 填 t3_thread_launch 或 delegate_task 返回的 threadId`);
  const readOnly = flags['read-only'] === true;
  const tree = readOnly ? null : deps.ownedTree(flags.repo, snap.worktreePath, flags.base);
  const scope = ledger.model_plans?.[flags['plan-id']]?.review_scope;
  const lane = lanes.registerLane(ledger, { ...flags, tree }, { owner, ownerSnap, childSnap: { ...snap, threadId } });
  if (botManaged(ledger, lane)) lane.bot_managed = true;
  if (lane.tag === 'Review') Object.assign(lane, { result_file: reviewResultFile(ledgerPath, lane.id), review_scope: scope ?? { mode: 'full' } });
  lane.issue_sync = deps.syncIssue(lane.issue, 'started');
  if (lane.launch === 'top' && (process.platform === 'darwin' || deps.ensureSentinel !== ensureSentinel)) {
    return { ...lane, sentinel: startSentinel(ledgerPath, owner, env, deps) };
  }
  return lane;
}

function handoff(ledger, flags, env) {
  if (!env.T3CODE_THREAD_ID?.trim()) throw new Error('handoff 需要 T3CODE_THREAD_ID；请在该 lane 的 T3 线程内执行');
  const thread = herdrLedger.callerThread(flags, env);
  if (flags.id !== undefined && (typeof flags.id !== 'string' || !flags.id.trim())) throw new Error('handoff --id 需要 lane_id');
  const ownedLanes = Object.values(ledger.lanes).filter(lane => lane.thread_id === thread);
  const matches = flags.id ? ownedLanes.filter(lane => lane.id === flags.id) : ownedLanes.filter(lanes.canHandoff);
  if (matches.length !== 1) {
    throw new Error('handoff 找不到本线程唯一的活跃 lane；请按账本核对归属并在需要时传 --id <lane_id>');
  }
  const [{ id }] = matches;
  const { reason, summary, preview } = flags;
  let mmfPlan = null;
  if (flags['mmf-plan'] !== undefined) {
    if (typeof flags['mmf-plan'] !== 'string' || !flags['mmf-plan'].trim()) {
      throw new Error('handoff --mmf-plan 需要有效的验收计划文件路径');
    }
    mmfPlan = path.resolve(flags['mmf-plan']);
    const payload = readJson(mmfPlan);
    if (!payload || typeof payload?.input?.mmf !== 'string' || !payload.input.mmf.trim()) {
      throw new Error(`handoff --mmf-plan 无效或缺少 input.mmf：${mmfPlan}`);
    }
  }
  let compare = null;
  if (flags.compare !== undefined) {
    if (typeof flags.compare !== 'string' || !flags.compare.trim()) {
      throw new Error('handoff --compare 需要有效的对比页文件路径');
    }
    compare = path.resolve(flags.compare);
    if (!readJson(compare)) {
      throw new Error(`handoff --compare 文件不存在或不是有效 JSON：${compare}`);
    }
  }
  const event = lanes.recordHandoff(ledger, id, { reason, summary, preview, mmfPlan, compare });
  const lane = ledger.lanes[id];
  if (lane.bot_dispatch) {
    const { reason, seq, at, ...detail } = event;
    if (reason === 'done') lane.bot_dispatch.done_summary = detail.summary;
    else botDispatch.enqueue(lane, reason, detail);
  }
  return {
    lane_id: id, event_seq: event.seq, reason: event.reason,
    ...(lane.bot_dispatch && { bot_notify: `ap bot-notify --id ${id}` }),
    ...(event.mmf_plan ? { mmf_plan: event.mmf_plan } : {}),
    ...(event.compare ? { compare: event.compare } : {}),
  };
}

function gitHead(tree) {
  const git = (...args) => execFileSync('git', ['-C', tree.path, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return { head: git('rev-parse', '--verify', 'HEAD'), branch: git('symbolic-ref', '--short', 'HEAD') };
}

function pullRequest(tree) {
  const { head, branch } = gitHead(tree);
  const origin = execFileSync('git', ['-C', tree.repo, 'remote', 'get-url', 'origin'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const repo = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  if (!repo || tree.ref !== `refs/heads/${branch}`) throw new Error('合并签核需要登记的 GitHub PR 工作树');
  const { url, headRefOid, headRefName, baseRefName, isCrossRepository, state } = JSON.parse(execFileSync('gh', [
    'pr', 'view', '--repo', repo, '--json', 'url,headRefOid,headRefName,baseRefName,isCrossRepository,state', '--', branch,
  ], { cwd: tree.path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }));
  if (state !== 'OPEN' || isCrossRepository !== false || headRefName !== branch || tree.target !== `refs/heads/${baseRefName}`) {
    throw new Error('合并签核需要登记分支到目标分支的 open PR');
  }
  if (headRefOid !== head) throw new Error(`PR head ${headRefOid} 与工作树 HEAD ${head} 不一致`);
  return { url, head };
}

function mergeRequest(lane, deps) {
  if (!lane.tree) throw new Error(`lane ${lane.id} 缺少合并签核的登记工作树`);
  try { return deps.pullRequest(lane.tree); }
  catch (error) {
    const detail = error.stderr === undefined ? ` ${error.message}` : '';
    throw new Error(`lane ${lane.id} 无法核验当前 PR head。核对 PR 和工作树后重新发起 merge_signoff。${detail}`, { cause: error });
  }
}

const samePullRequest = (a, b) => a?.url === b?.url && a?.head === b?.head;

function landed(tree, head) {
  return /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head) && tree.target.startsWith('refs/heads/') &&
    inTarget(tree.repo, head, tree.target);
}

// 返回第一个能证明分支合入过目标的提交：当前 head 的分支段（first-parent 链在汇入目标主线之前那段）
// 最早一个已进目标，或某轮审过的 head 已进目标。快进与 squash 合入识别不到。
function merged(tree, heads) {
  const git = (...args) => spawnSync('git', ['-C', tree.repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const inTarget = sha => /^[a-f0-9]{40}$/.test(sha) && git('merge-base', '--is-ancestor', sha, tree.target).status === 0;
  const firstParents = ref => { const run = git('rev-list', '--first-parent', ref); return run.status === 0 ? run.stdout.split('\n').filter(Boolean) : []; };
  const [head, ...reviewed] = heads;
  const mainline = new Set(firstParents(tree.target));
  const chain = head ? firstParents(head) : [];
  const own = chain.slice(0, chain.findIndex(sha => mainline.has(sha)) >>> 0);
  if (own.length && inTarget(own.at(-1))) return head;
  return reviewed.find(inTarget) ?? null;
}

function specDigest(lane) {
  const { description } = dispatch.readIssue(lane.dispatch?.spec ?? lane.issue, lane.dispatch?.linearTransport);
  const aelDigest = lane.tree?.path ? dispatch.aelTreeDigest(lane.tree.path) : null;
  return crypto.createHash('sha256')
    .update(String(description ?? ''))
    .update(aelDigest ? `\n--ael--\n${aelDigest}` : '')
    .digest('hex');
}

function listAelChangeFiles(changesDir, prefix = '') {
  if (!fs.existsSync(changesDir) || !fs.statSync(changesDir).isDirectory()) return [];
  const found = [];
  for (const entry of fs.readdirSync(changesDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(changesDir, entry.name);
    if (entry.isDirectory()) found.push(...listAelChangeFiles(full, rel));
    else if (entry.isFile() && entry.name.endsWith('.k')) found.push(`.ael/changes/${rel}`);
  }
  return found.sort();
}

function collectAelCloseout(tree, spec, env = process.env) {
  const treePath = tree?.path;
  const aelDir = treePath ? path.join(treePath, '.ael') : null;
  const hasAelDir = Boolean(aelDir && fs.existsSync(aelDir) && fs.statSync(aelDir).isDirectory());
  if (!hasAelDir && !spec?.ael) return null;
  if (!hasAelDir) {
    return { ok: false, reason: 'MMF 声明了 AEL 契约，但目标工作树缺少 .ael/ 目录' };
  }
  const leftover = listAelChangeFiles(path.join(aelDir, 'changes'));
  if (leftover.length) {
    return { ok: false, reason: `存在未溶解的临时变更契约：${leftover.join(', ')}` };
  }
  const bin = env?.AEL_BIN || 'ael';
  // 存量仓的 strict 报告可达数 MB，默认 1MB 缓冲会以 ENOBUFS 掩盖真实退出码。
  const run = spawnSync(bin, ['check', '--no-daemon', '--strict'], { cwd: treePath, encoding: 'utf8', env, maxBuffer: 256 * 1024 * 1024 });
  if (run.error) {
    return { ok: false, reason: `无法执行 ${bin} check：${run.error.message}` };
  }
  if (run.status === 3) {
    return { ok: false, reason: 'ael check 退出 3 (spec/readonly)：.ael/ 相对基线存在未授权改动，需人类确认或刷新 .ael/ael.pins' };
  }
  if (run.status !== 0) {
    const firstLine = `${run.stderr || ''}\n${run.stdout || ''}`.split('\n').map(l => l.trim()).find(Boolean) || `exit ${run.status}`;
    return { ok: false, reason: `ael check --no-daemon --strict 失败：${firstLine}` };
  }
  return { ok: true };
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

// 必需检查由编排器在送审门禁处亲自执行；求解或执行失败按阻塞处理，不当成无检查。
function collectRequiredChecks(tree, head) {
  try {
    return requiredChecks.resolve(tree.path, requiredChecks.mergeBase(tree.path, tree.target, head), head).checks;
  } catch (error) {
    return [{ name: 'required-checks', status: 'invalid', reason: `求解失败：${error.message.split('\n')[0]}` }];
  }
}

function reviewAxis(leaf) {
  return leaf.model_route?.key?.match(/^review\.(?:implementation|whole-change)\.(standards|spec|verifier)$/)?.[1];
}

function verifyAttestationOnDisk(attestation, expectedHead, searchDirs = []) {
  const shape = lanes.validateAttestationShape(attestation, expectedHead);
  if (!shape.ok) return shape;
  for (const art of attestation.artifacts) {
    const candidates = path.isAbsolute(art.path)
      ? [art.path]
      : searchDirs.filter(Boolean).map(dir => path.resolve(dir, art.path));
    const resolved = candidates.find(p => {
      try { return fs.statSync(p).isFile(); } catch { return false; }
    });
    if (!resolved) return { ok: false, reason: `Execution Trace Artifact 不存在或无法读取：${art.path}` };
    const bytes = fs.readFileSync(resolved);
    if (bytes.length === 0) return { ok: false, reason: `Execution Trace Artifact 为空：${art.path}` };
    const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualSha !== art.sha256.toLowerCase()) {
      return { ok: false, reason: `Execution Trace Artifact SHA-256 摘要不匹配：${art.path}` };
    }
  }
  return { ok: true };
}

// 结论与未处理 P0/P1 数必须一致：pass 为 0，block 至少 1；P2/P3 只进 deferred。
function findingsMismatch({ outcome, openFindings }) {
  if (outcome !== 'pass' && outcome !== 'block') return null;
  if (!Number.isSafeInteger(openFindings) || openFindings < 0) return 'openFindings 须为非负整数，只计未处理 P0/P1';
  if (outcome === 'pass' && openFindings !== 0) return `pass 须 openFindings=0，现为 ${openFindings}；P2/P3 写入 deferred，仍有 P0/P1 就填 block`;
  if (outcome === 'block' && openFindings === 0) return 'block 须至少 1 个未处理 P0/P1；只剩 P2/P3 就填 pass 并写入 deferred';
  return null;
}

// 增量复审的 base 与 prior 以派审时登记的范围为准；结果文件须原样回填，漏写或改写即无效。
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
    const axis = reviewAxis(leaf);
    const scope = leaf.review_scope ?? { mode: 'full' };
    if (!axis || record?.lane !== leaf.id || record.axis !== axis || !record.head ||
        threads.has(leaf.thread_id) || record.changes?.length === 0 ||
        record.base !== scope.base || record.prior !== scope.prior) {
      invalidReviews.push({ id: leaf.id, axis, file: leaf.result_file, legacy: !leaf.review_scope });
      continue;
    }
    const mismatch = findingsMismatch(record);
    if (mismatch) {
      invalidReviews.push({ id: leaf.id, axis, file: leaf.result_file, head: record.head, legacy: false, reason: mismatch });
      continue;
    }
    let verifiedAttestation;
    if (axis === 'verifier' && record.outcome === 'pass') {
      const check = verifyAttestationOnDisk(record.attestation, record.head, [path.dirname(leaf.result_file), lane.tree?.path]);
      if (!check.ok) {
        invalidReviews.push({ id: leaf.id, axis, file: leaf.result_file, legacy: false, reason: check.reason });
        continue;
      }
      verifiedAttestation = { ...record.attestation, verified: true };
    }
    threads.add(leaf.thread_id);
    const { head, base, prior, outcome, reason, openFindings } = record;
    const digest = crypto.createHash('sha256').update(fs.readFileSync(leaf.result_file)).digest('hex');
    reviews.push({
      axis, lane: leaf.id, head, base, prior, digest, outcome, reason, openFindings, created_at: leaf.created_at,
      ...(verifiedAttestation && { attestation: verifiedAttestation }),
    });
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
    const markdown = fs.readFileSync(file);
    if (approvalState(markdown.toString('utf8'), compare.sha256) !== 'bound') return null;
    return { file, sha256: lanes.digest(markdown), at: stat.mtime.toISOString() };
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
    const transport = flags['linear-transport'] ?? lane.dispatch?.linearTransport;
    facts.recover = 'ap dispatch --spec "$SPEC" --waves "$WAVES"' +
      (transport === 'mcp' ? ' --linear-transport mcp' : '') +
      (flags.completed === undefined ? '' : ' --completed "$COMPLETED"');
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
      const parent = deps.parentOf(spec, binding.linearTransport);
      facts.epicKey = parent === null ? null : extractIssueKey(parent);
      if (parent !== null && !facts.epicKey) throw new Error(`未读到 ${spec} 原生父项`);
      const groupKey = ledger.groups[lane.group_key]?.key;
      const ownGroup = spec === dispatch.issueKey(lane.issue) && groupKey === extractIssueKey(spec);
      const wrongParent = ownGroup
        ? parent !== null
        : parent === null || facts.epicKey !== groupKey || dispatch.issueKey(parent) === spec;
      if (wrongParent) facts.dispatchError = '原生父 Epic 与登记分组不符';
      facts.spec = deps.specChain(spec, lane.tree, env, deps, binding.linearTransport);
    } catch (error) {
      if (error.evidenceRejected) facts.specError = error;
      else facts.specReadError = error;
    }
  }
  if (facts.spec && binding.completed) {
    try { dispatch.verifyCompleted(ledger, lane, binding, facts.spec, facts.treeHead, deps); }
    catch (error) {
      if (error.evidenceRejected) facts.dispatchError ||= error.message;
      else facts.specReadError = Object.assign(error, { gate: 'dispatch' });
    }
  }
  if (target === 'dispatch' || facts.specReadError) return facts;
  facts.dispatchPending = binding ? dispatch.progress(ledger, lane).pending : [];
  if (facts.treeHead) facts.requiredChecks = deps.requiredChecks(lane.tree, facts.treeHead);
  if (lane.tree) facts.aelCloseout = (deps.aelCloseout ?? collectAelCloseout)(lane.tree, facts.spec, env);
  Object.assign(facts, collectReviews(ledger, lane));
  const pendingHandoff = lane.wake?.pending_handoff?.reason === 'awaiting_merge' ? lane.wake.pending_handoff : null;
  const file = target === 'merge_confirmed'
    ? binding?.planFile
    : flags['mmf-plan'] || pendingHandoff?.mmf_plan || binding?.planFile;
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
  const compareFile = flags.compare || pendingHandoff?.compare || lane.delivery?.compare?.file;
  const bind = target === 'awaiting_merge' && !lane.delivery?.reviewedAt;
  facts.compare = readComparison(compareFile, bind ? lanes.evidenceKey(facts) : null);
  if (target === 'merge_confirmed') {
    const approval = lane.merge_signoff;
    const current = approval?.status === 'approved' && (approval.pr
      ? approval.pr.head === facts.treeHead && samePullRequest(approval.pr, mergeRequest(lane, deps))
      : !botManaged(ledger, lane));
    const approvedAt = current ? approval.approved_at : null;
    const signoff = approvedAt ? { sha256: facts.compare?.sha256 ?? lane.delivery?.compare?.sha256, at: approvedAt } : null;
    const smyw = facts.compare ? readApproval(facts.compare) : null;
    facts.smywApproval = smyw;
    facts.approval = [smyw, signoff].filter(Boolean).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || null;
  }
  facts.now = new Date().toISOString();
  return facts;
}

function reject(blocks) {
  throw Object.assign(new Error(blocks.map(b => `${b.gate} ${b.missing}，${b.recover}`).join('；')), { blocks, ...blocks[0] });
}

function directMmf(ledger, issue) {
  const key = dispatch.issueKey(issue);
  return Object.values(ledger.lanes).find(lane => {
    if (!lanes.isMmf(lane) || lane.status === 'superseded') return false;
    if (lane.dispatch) return lane.dispatch.spec === key;
    return ledger.groups?.[lane.group_key]?.key !== extractIssueKey(lane.issue) && dispatch.issueKey(lane.issue) === key;
  });
}

function syncIssueGuard(issue, target, ledger) {
  if (!['review', 'done'].includes(target)) return;
  const awaitingApproval = topLanesForIssue(ledger, issue).find(lane => pendingBotApproval(ledger, lane));
  if (awaitingApproval) requireBotApproval(awaitingApproval);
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
    const synced = !kept?.issue && resume && deps.issueState(issue, lane.dispatch?.linearTransport) === state;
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
      if (deps.issueState(issue, lane.dispatch?.linearTransport) !== state) throw new Error(`${issue} 回读未到 ${state}，重跑 set-stage`);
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

function botManaged(ledger, lane) {
  // Any active member can carry the group's approval policy after adoption
  // or after the originating Bot lane closes.
  return lane.bot_dispatch || lane.bot_managed || Object.values(ledger.lanes).some(member =>
    (member.bot_dispatch || member.bot_managed) && member.group_key === lane.group_key && !lanes.isClosed(member));
}

function pendingBotApproval(ledger, lane) {
  return lane.status === 'escalated' && botManaged(ledger, lane);
}

function requireBotApproval(lane) {
  throw new Error(`lane ${lane.id} 等待 ${lane.escalated_kind} 人工批准。请先由负责会话执行 ap resolve --id ${lane.id} --approval-message <messageId>`);
}

function mmfStage(ledger, lane, target, flags, env, deps, checkpoint) {
  const pending = pendingBotApproval(ledger, lane);
  if (pending && (target !== 'merge_confirmed' || lane.escalated_kind !== 'merge_signoff')) requireBotApproval(lane);
  const facts = collectFacts(ledger, lane, target, flags, env, deps);
  if (pending) {
    if (!(Date.parse(facts.smywApproval?.at) > Date.parse(lane.approval_request?.requested_at ?? lane.updated_at))) requireBotApproval(lane);
    if (lane.approval_request?.pr && !samePullRequest(lane.approval_request.pr, mergeRequest(lane, deps))) changedApprovalHead(lane);
    facts.approval = facts.smywApproval;
    delete lane.approval_request;
  }
  return applyStage(ledger, lane, target, { ...lanes.decide(lane, target, facts), facts }, deps, checkpoint);
}

function setStage(ledger, flags, env, deps, checkpoint) {
  const { lane } = owned(ledger, flags, env);
  if (lane.bot_dispatch && lane.tag === 'Epic') {
    if (pendingBotApproval(ledger, lane)) requireBotApproval(lane);
    if (flags.stage !== 'done') throw new Error('Bot 派出的 Epic 总控仅在所有 MMF 收口后执行 ap set-stage --stage done');
    const open = Object.values(ledger.lanes).filter(other => other.id !== lane.id && other.group_key === lane.group_key && !lanes.isClosed(other));
    if (open.length) throw new Error(`Epic 仍有未收口的 lane ${open.map(other => other.id).join(', ')}；由负责人逐条收口后重试`);
    const closeout = closeHierarchy(ledger, lane, true, deps, checkpoint);
    if (closeout.at(-1)?.closed !== true) {
      checkpoint();
      throw new Error(`Epic ${lane.issue} 尚未完成票树收口；核对 ap list 的 closeout 后重试`);
    }
    return finishBotRoot(ledger, lanes.setLaneStage(ledger, lane.id, 'done'), closeout);
  }
  const result = changeStage(ledger, lane, flags, env, deps, checkpoint);
  if (lane.status !== 'done' || lane.launch !== 'top') return result;
  const rootOpen = Object.values(ledger.lanes).some(root => root.id !== lane.id && root.bot_dispatch &&
    root.thread_id === lane.owner_thread && !lanes.isClosed(root));
  const ownerIdle = !rootOpen && lanes.activeOwned(ledger, lane.owner_thread).length === 0;
  const closeout = closeHierarchy(ledger, lane, ownerIdle, deps, checkpoint);
  if (lane.bot_dispatch) return finishBotRoot(ledger, lane, closeout);
  // DD-974/DD-976：Fix 总控只为这一张票存在；Epic 总控在整棵票树归档后完成。最后一条 lane 收口时一并 settle。
  const ownerDone = ownerIdle && (lane.group_key.startsWith('fix:') || closeout.at(-1)?.closed === true);
  const actions = [settleAction(lane), ...(ownerDone ? [settleAction({ thread_id: lane.owner_thread })] : [])];
  return { ...result, thread_actions: actions, ...(closeout.length && { closeout }) };
}

function finishBotRoot(ledger, lane, closeout) {
  botDispatch.enqueue(lane, 'done', { summary: lane.bot_dispatch.done_summary ?? '负责会话已完成 Autopilot 收口', closeout });
  const group = ledger.groups[lane.group_key];
  const groupOpen = Object.values(ledger.lanes).some(other => other.group_key === lane.group_key && !lanes.isClosed(other));
  if (group?.owner_thread === lane.owner_thread && !groupOpen) group.owner_thread = null;
  return { ...lane, thread_actions: [settleAction(lane)], bot_notify: `ap bot-notify --id ${lane.id}`,
    ...(lane.tree && { bot_notify_cwd: lane.tree.repo }) };
}

// DD-974：Epic Closeout 原是 SKILL.md 手工步骤，两次靠人提醒批量归档。lane 自己的票树先收，
// 总控空闲时再收整个分组根票；后代未全终态则只报 pending。失败落账后抛错，重跑 set-stage done 续做。
function closeHierarchy(ledger, lane, ownerIdle, deps, checkpoint) {
  const group = ledger.groups?.[lane.group_key];
  if (lane.kept?.issue || lane.delivery?.kept?.issue || !['epic', 'fix'].includes(group?.kind)) return [];
  const own = extractIssueKey(lanes.isMmf(lane) ? lane.dispatch?.spec || lane.issue : lane.issue);
  const roots = [own, ...(ownerIdle && group.key !== own ? [group.key] : [])];
  try {
    lane.closeout = roots.map(root => deps.closeoutTree(root));
  } catch (err) {
    lane.closeout = [{ error: err.message }];
    checkpoint();
    throw new Error(`${lane.id} 票树归档失败：${err.message}；修好后重跑 ap set-stage --id ${lane.id} --stage done`);
  }
  return lane.closeout;
}

function changeStage(ledger, lane, flags, env, deps, checkpoint) {
  const stage = String(flags.stage || '').trim();
  if (lanes.isMmf(lane)) {
    if (!['awaiting_merge', 'merge_confirmed', 'done'].includes(stage)) {
      reject([{ gate: 'dispatch', missing: `MMF 不能直接切换到 ${stage}`, owner: 'mmf', recover: 'ap list' }]);
    }
    return mmfStage(ledger, lane, stage, flags, env, deps, checkpoint);
  }
  const pending = pendingBotApproval(ledger, lane);
  if (!['awaiting_merge', 'done'].includes(stage)) {
    if (pending) requireBotApproval(lane);
    return lanes.setLaneStage(ledger, lane.id, stage);
  }
  if (stage === 'done' && lane.launch === 'subagent' && lane.status === 'done') return { ...lane, noop: true };
  const borrowed = directMmf(ledger, lane.issue);
  const groupIssue = ledger.groups?.[lane.group_key]?.key;
  const openSiblingDev = stage === 'done' && hasOpenSiblingDev(ledger, lane);
  const ownIssue = !borrowed && !openSiblingDev && (lane.launch !== 'subagent' || !lane.group_key.startsWith('epic:') || extractIssueKey(lane.issue) !== groupIssue);
  const keepTree = stage === 'done' ? keepReason(flags, 'keep-tree') : null;
  const keepIssue = stage === 'done' ? keepReason(flags, 'keep-issue-open') : null;
  const retry = lane.stage_retry;
  if (pending && (retry?.stage !== stage || retry.keepTree !== keepTree || retry.keepIssue !== keepIssue)) requireBotApproval(lane);
  try {
    if (stage === 'done') finish(lane, { keepTree, keepIssue, ownIssue }, deps, checkpoint);
    else if (ownIssue) lane.issue_sync = deps.syncIssue(lane.issue, 'review');
  } catch (err) {
    lanes.escalateLanePolicy(ledger, lane.id, { kind: 'irreversible', reason: `set-stage ${stage} 失败：${err.message}` });
    if (botManaged(ledger, lane)) lane.stage_retry = { stage, keepTree, keepIssue };
    checkpoint();
    throw err;
  }
  delete lane.stage_retry;
  if (pending) delete lane.approval_request;
  return lanes.setLaneStage(ledger, lane.id, stage);
}

function hasOpenSiblingDev(ledger, lane) {
  if (lane.tag !== 'Dev') return false;
  const key = dispatch.issueKey(lane.issue);
  return Object.values(ledger.lanes).some(other => (
    other.id !== lane.id
    && other.tag === 'Dev'
    && other.owner_thread === lane.owner_thread
    && other.status !== 'done'
    && dispatch.issueKey(other.issue) === key
  ));
}

function keepReason(flags, key) {
  if (flags[key] === undefined) return null;
  if (flags[key] !== true) throw new Error(`--${key} 不接受参数值`);
  const reason = typeof flags.reason === 'string' ? flags.reason.trim() : '';
  if (!reason) throw new Error(`--${key} 需要 --reason "<原因>"`);
  return reason;
}

function finish(lane, { keepTree, keepIssue, ownIssue }, deps, checkpoint) {
  if (lane.tree && !keepTree && !lane.tree.retired) {
    deps.retireTree(lane.tree, checkpoint);
    lane.tree.retired = true;
    checkpoint();
  }
  lane.kept = { tree: keepTree, issue: keepIssue || !ownIssue };
  if (ownIssue) lane.issue_sync = deps.syncIssue(lane.issue, keepIssue ? 'review' : 'done');
}

function poll(ledger, flags, env, deps, _checkpoint, ledgerPath) {
  const owner = herdrLedger.callerThread(flags, env);
  const { 'stall-minutes': rawStallMinutes } = flags;
  const stallMinutes = rawStallMinutes === undefined ? undefined : Number(rawStallMinutes);
  if (stallMinutes !== undefined && (rawStallMinutes === true || !Number.isFinite(stallMinutes) || stallMinutes < 0)) {
    throw new Error('--stall-minutes 需要非负分钟数');
  }
  const activeLanes = lanes.activeOwned(ledger, owner);
  const monitored = activeLanes.filter(lanes.canHandoff).map(lane => lane.thread_id);
  const registeredParents = new Set(Object.values(ledger.lanes).filter(lanes.canHandoff).map(lane => lane.owner_thread));
  const nativeParents = deps.activeChildOwners(monitored.filter(id => !registeredParents.has(id)), env);
  const snapshots = Object.fromEntries(monitored.map(id => {
    const snap = deps.showThread(id, env, 1);
    return [id, snap && { ...snap, hasActiveChildren: registeredParents.has(id) || nativeParents.has(id) }];
  }));
  const result = lanes.pollLanes(ledger, owner, snapshots,
    { full: flags.full === true, stallMinutes, sentinelTick: flags['sentinel-tick'] === true });
  const doneTop = Object.values(ledger.lanes).filter(lane => lane.owner_thread === owner && lane.status === 'done' && lane.launch === 'top' &&
    !(lane.bot_dispatch && lane.thread_id === owner));
  const unsettled = deps.unsettledThreads(doneTop.map(lane => lane.thread_id), env);
  const unsettledDone = doneTop.filter(lane => unsettled.has(lane.thread_id))
    .map(lane => ({ lane_id: lane.id, issue: lane.issue, thread_id: lane.thread_id, action: settleAction(lane) }));
  const heartbeat = ledger.heartbeats?.[owner] || null;
  const watching = activeLanes.length;
  const sentinelAlive = deps.sentinelRegistered(SESSION, owner, deps.launchctl, NAMESPACE);
  if (flags.managed === true && watching === 0 && sentinelAlive) {
    deps.retireSentinel({ ledgerPath, session: SESSION, threadId: owner, launchctl: deps.launchctl, namespace: NAMESPACE });
  }
  return {
    ...result, status: unsettledDone.length ? 'attention' : result.status, unsettled_done: unsettledDone,
    watching, sentinel_needed: watching > 0 && !sentinelAlive,
    heartbeat, heartbeat_needed: watching > 0 && !heartbeat, heartbeat_idle: watching === 0 && !!heartbeat,
  };
}

function recordStalledDelivery(ledger, flags, env) {
  const owner = herdrLedger.callerThread(flags, env);
  const receipts = JSON.parse(flags.receipts);
  if (!Array.isArray(receipts) || !receipts.every(receipt =>
    typeof receipt?.lane_id === 'string' && lanes.validTimestamp(receipt.stalled_update))) {
    throw new Error('无效的超时投递回执');
  }
  lanes.recordStalledDelivery(ledger, owner, receipts);
  return { recorded: receipts.length };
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
  const running = new Map(Object.values(ledger.lanes).filter(l => !lanes.isClosed(l)).map(l => [parseIssueRef(l.issue).id, l.id]));
  const dispatched = result.frontier.filter(t => running.has(t.issue)).map(t => ({ ...t, lane_id: running.get(t.issue) }));
  return { ...result, frontier: result.frontier.filter(t => !running.has(t.issue)), dispatched };
}

function activeMmf(ledger, thread) {
  return Object.values(ledger.lanes).find(lane => lanes.isMmf(lane) && lane.thread_id === thread && !lanes.isClosed(lane));
}

function assertNotReconciled(ledger, flags, thread) {
  if (flags.stage !== 'dev') return;
  const completed = activeMmf(ledger, thread)?.dispatch?.completed;
  if (completed && Object.hasOwn(completed, dispatch.issueKey(flags.issue))) {
    throw new Error(`${flags.issue} 已核对落地，无需重复派发`);
  }
}

function notifyBot(ledger, flags, env) {
  if (!env.T3CODE_THREAD_ID) throw new Error('在负责会话内执行 ap bot-notify --id <lane_id>（需要宿主注入 T3CODE_THREAD_ID）');
  const { lane } = owned(ledger, flags, env);
  if (!lane?.bot_dispatch) throw new Error('ap bot-notify --id 需要本线程负责的 Bot 派工 lane');
  const db = openT3State(env);
  try { return botDispatch.nextNotice(lane, t3Home(env), db, flags['message-id']); } finally { db.close(); }
}

function changedApprovalHead(lane) {
  throw new Error(`lane ${lane.id} 的 PR 或 head 已变化。核对当前提交后重新发起 merge_signoff，请董事长批准新版本`);
}

function approvalTarget(lane, kind, request) {
  const pr = request?.pr?.url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d*)\/?$/i);
  return {
    laneId: lane.id, kind, issue: dispatch.issueKey(lane.issue), repo: pr?.[1].toLowerCase(), number: pr?.[2],
    requestedAt: request?.requested_at, reply: request?.reply,
  };
}

function approvalScope(ledger, lane, at) {
  const cutoff = Date.parse(at);
  // Keep resolved and superseded requests because the Chairman can reply to an older notice.
  return Object.values(ledger.lanes)
    .filter(candidate => candidate.bot_dispatch?.bot_id === lane.bot_dispatch.bot_id)
    .flatMap(candidate => candidate.bot_dispatch.notices
      .filter(({ reason, detail }) => {
        if (!lanes.ESCALATION_KINDS.has(reason) || detail.lane_id !== candidate.id) return false;
        const issuedAt = Date.parse(detail.approval_request?.requested_at);
        // Older escalation notices have a lane and action, but no request timestamp or PR binding.
        return !Number.isFinite(issuedAt) || issuedAt <= cutoff;
      })
      .map(({ reason, detail }) => approvalTarget(candidate, reason, detail.approval_request)));
}

function uniquelyNamesApproval(target, kind, current, scope) {
  const matches = request => kind === request.kind && (target.issue
    ? target.issue === request.issue
    : target.number === request.number && (!target.repo || target.repo === request.repo));
  const unknownPr = request => !target.issue && kind === request.kind &&
    !request.number && !lanes.validTimestamp(request.requestedAt);
  return matches(current) && !scope.some(request => (matches(request) || unknownPr(request)) &&
    (request.laneId !== current.laneId || request.requestedAt !== current.requestedAt || request.reply !== current.reply));
}

function suggestedApprovalReply(ledger, lane, now) {
  const request = lane.approval_request;
  const current = approvalTarget(lane, lane.escalated_kind, request);
  const scope = approvalScope(ledger, lane, now);
  const namesCurrent = target => uniquelyNamesApproval(target, current.kind, current, scope);
  if (current.number && namesCurrent({ number: current.number })) return `合并 #${current.number}`;
  if (current.number && namesCurrent({ repo: current.repo, number: current.number })) return `合并 ${current.repo}#${current.number}`;
  if (/^[A-Z][A-Z0-9]*-\d+$/.test(current.issue) && namesCurrent({ issue: current.issue })) {
    return `批准 ${current.issue} ${botDispatch.APPROVAL_LABELS[current.kind]}`;
  }
  return request.reply;
}

function approvesBotRequest(ledger, lane, { text, at }) {
  if (text === lane.approval_request.reply) return true;
  const parsed = botDispatch.parseApprovalReply(text);
  if (!parsed) return false;
  const current = approvalTarget(lane, lane.escalated_kind, lane.approval_request);
  const scope = approvalScope(ledger, lane, at);
  return parsed.targets.some(target => uniquelyNamesApproval(target, parsed.kind, current, scope));
}

function resolve(ledger, flags, env, deps) {
  const { lane } = owned(ledger, flags, env);
  let pr;
  if (pendingBotApproval(ledger, lane)) {
    if (env.T3CODE_THREAD_ID !== lane.owner_thread) throw new Error('由本负责会话记录董事长的批准');
    const request = lane.approval_request;
    const source = flags['approval-thread'] ?? lane.owner_thread;
    const expected = `批准 ${lane.escalated_kind} ${lane.id}`;
    const projectChat = source === lane.owner_thread;
    const botChat = !projectChat && typeof source === 'string' && request?.reply && lane.bot_dispatch &&
      botDispatch.isApprovalConversation(t3Home(env), lane.bot_dispatch, source);
    const db = openT3State(env);
    try {
      const receipt = (projectChat || botChat) && botDispatch.readHumanApproval(db, source, flags['approval-message'], request?.requested_at ?? lane.updated_at);
      const approved = receipt && (projectChat ? receipt.text === expected : approvesBotRequest(ledger, lane, receipt));
      if (!approved) {
        const hint = request?.reply && suggestedApprovalReply(ledger, lane, new Date().toISOString());
        const reply = hint ? `请董事长在派发 Bot 会话回复“${hint}”，由负责会话传原始 --approval-thread <threadId> --approval-message <messageId>。也可` : '';
        throw new Error(`${reply}请董事长在负责会话发送“${expected}”，再由总控执行 ap resolve --id ${lane.id} --approval-message <messageId>。Bot 转述保留待签状态`);
      }
    } finally { db.close(); }
    if (lane.escalated_kind === 'merge_signoff') {
      pr = request?.pr;
      if (!pr || !samePullRequest(pr, mergeRequest(lane, deps))) changedApprovalHead(lane);
    }
  } else if (flags['approval-message'] !== undefined || flags['approval-thread'] !== undefined) {
    throw new Error(`lane ${lane.id} 没有待处理的 Bot 人工签核。用 ap list 核对状态`);
  }
  delete lane.stage_retry;
  delete lane.approval_request;
  const result = lanes.resolveLanePolicy(ledger, lane.id);
  if (pr) result.merge_signoff.pr = pr;
  return result;
}

function escalate(ledger, flags, env) {
  const { lane } = owned(ledger, flags, env);
  if (pendingBotApproval(ledger, lane) && !lane.stage_retry && flags.kind !== lane.escalated_kind) requireBotApproval(lane);
  const result = lanes.escalateLanePolicy(ledger, lane.id, flags);
  delete lane.stage_retry;
  return result;
}

function updateApprovalRequest(ledger, lane, card, previousCard, deps) {
  if (!pendingBotApproval(ledger, lane)) return false;
  const pr = card.kind === 'merge_signoff' ? mergeRequest(lane, deps) : undefined;
  if (lane.approval_request && JSON.stringify(card) === JSON.stringify(previousCard) && samePullRequest(pr, lane.approval_request.pr)) {
    return false;
  }
  const reply = lane.bot_dispatch && `批准 ${dispatch.issueKey(lane.issue)} ${botDispatch.APPROVAL_LABELS[card.kind]} ${crypto.randomBytes(5).toString('hex')}`;
  lane.approval_request = { requested_at: new Date().toISOString(), ...(reply && { reply }), ...(pr && { pr }) };
  if (reply) lane.approval_request.suggested_reply = suggestedApprovalReply(ledger, lane, lane.approval_request.requested_at);
  if (pr) delete lane.merge_signoff;
  return true;
}

function adopt(ledger, flags, env) {
  const caller = herdrLedger.callerThread(flags, env);
  if (botDispatch.actor(t3Home(env), caller)) throw new Error('Bot 保持派发与验收角色；请由接任的项目总控执行 ap adopt');
  const lane = herdrLedger.requireLane(ledger, flags.id);
  if (lane.status === 'superseded') throw new Error(`lane ${lane.id} 已由 ${lane.superseded_by} 接替`);
  if (botManaged(ledger, lane)) lane.bot_managed = true;
  return lanes.adoptLaneWithGroup(ledger, flags.id, flags.from, caller);
}

const COMMANDS = {
  plan: planLane,
  register,
  handoff,
  'bot-notify': notifyBot,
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
  escalate,
  resolve,
  adopt,
};

function runCli(argv, env = process.env, deps = defaultDeps()) {
  if (argv[0] === 'decisions' || argv[0] === 'topology') {
    const [command, sub, ...rest] = argv;
    const { flags } = parseArgs([command, ...rest]);
    if (command === 'decisions') {
      if (sub === 'append') {
        if (!flags.file) throw new Error('decisions append 需要 --file <decisions.tsv>');
        return { exitCode: 0, output: decisionsMod.appendDecision(flags.file, flags) };
      }
      if (sub === 'attention') {
        if (!flags.file) throw new Error('decisions attention 需要 --file <decisions.tsv>');
        return { exitCode: 0, output: decisionsMod.extractAttention(flags.file, { outPath: flags.out }) };
      }
      throw new Error('decisions 仅支持 append | attention');
    }
    if (sub === 'plan') return { exitCode: 0, output: topologyMod.planTopology(JSON.parse(fs.readFileSync(flags.input, 'utf8'))) };
    if (sub === 'merge-prefix') return { exitCode: 0, output: topologyMod.contiguousVerifiedPrefix(JSON.parse(fs.readFileSync(flags.input, 'utf8'))) };
    if (sub === 'patch-id') return { exitCode: 0, output: { base: flags.base, head: flags.head, patchId: topologyMod.computePatchId(flags.repo, flags.base, flags.head) } };
    throw new Error('topology 仅支持 plan | merge-prefix | patch-id');
  }
  const { command, flags } = parseArgs(argv);
  if (!command || command === '--help' || command === '-h') return { exitCode: 0, output: {
    commands: [...Object.keys(COMMANDS), 'model', 'catalog', 'sentinel', 'frontier', 'sync-issue', 'list', 'decisions', 'topology'],
    dispatch: '--spec <MMF> --waves <JSON waves> [--linear-transport mcp|graphql] [--completed <JSON issue-to-commit map>]',
    resolve: '--id <lane_id> [--approval-message <messageId> [--approval-thread <origin Bot conversation>]]',
  } };
  if (command === 'catalog') {
    return { exitCode: 0, output: { catalog: deps.readCatalog(env) } };
  }
  if (command === 'model') {
    const launch = flags.launch;
    if (!['top', 'subagent'].includes(launch)) throw new Error('model 需要 --launch <top|subagent>');
    const key = configKey(flags);
    return { exitCode: 0, output: dispatchModel(key, deps.resolveRole(key, env), launch) };
  }
  const ledgerPath = flags.ledger || defaultLedgerPath();
  if (command === 'sentinel') {
    const threadId = herdrLedger.callerThread(flags, env);
    return deps.runSentinel({
      threadId,
      tag: NAMESPACE,
      hint: WAKE_HINT,
      stallMinutes: lanes.DEFAULT_STALL_MINUTES,
      isOwnerBusy: (id) => deps.isThreadBusy(id, env),
      notify: (message) => process.stderr.write(`${JSON.stringify({ at: new Date().toISOString(), error: message })}\n`),
      poll: () => lockedPoll({ ledgerPath, session: SESSION, threadId, scriptPath: __filename, env,
        managed: flags.managed === true, sentinelTick: true }),
      acknowledgeStalls: (receipts) => runFile(process.execPath,
        [__filename, 'ack-stalled', '--ledger', ledgerPath, '--thread', threadId, '--receipts', JSON.stringify(receipts)], { env }),
    }).then((output) => ({ exitCode: output.exit, output }));
  }
  const ledger = normalizeLegacyLedger(herdrLedger.loadLedger(ledgerPath, SESSION));
  for (const lane of Object.values(ledger.lanes)) lanes.readWake(lane);
  if (command === 'sync-issue') {
    const issue = String(flags.issue || '').trim();
    const target = String(flags.target || '').trim();
    syncIssueGuard(issue, target, ledger);
    return { exitCode: 0, output: deps.syncIssue(issue, target) };
  }
  if (command === 'list') return { exitCode: 0, output: { ledger: ledgerPath, groups: ledger.groups || {}, lanes: Object.values(ledger.lanes) } };
  if (command === 'frontier') return { exitCode: 0, output: frontier(ledger, flags, deps) };
  const handler = command === 'ack-stalled' ? recordStalledDelivery : COMMANDS[command];
  if (!handler) throw new Error(`unknown command "${command}"`);
  const escalationLane = ['escalate', 'record-reply', 'set-stage'].includes(command) ? flags.id : null;
  let previousCard = lanes.escalationCard(ledger.lanes[escalationLane]);
  const checkpoint = () => {
    const lane = ledger.lanes[escalationLane];
    const card = lanes.escalationCard(lane);
    const escalated = escalationLane && lanes.ESCALATION_KINDS.has(card?.kind);
    const newKind = escalated && card.kind !== previousCard?.kind;
    const requested = escalated && (newKind || command === 'escalate') && updateApprovalRequest(ledger, lane, card, previousCard, deps);
    const notify = newKind || requested;
    if (notify && lane.bot_dispatch) {
      const { kind, ...details } = card;
      botDispatch.enqueue(lane, kind, { ...details, approval_request: lane.approval_request });
    }
    herdrLedger.saveLedger(ledgerPath, ledger);
    if (!notify) return;
    previousCard = card;
    deps.notifyHuman([card.lane_id, card.kind, card.reason, card.preview].filter(Boolean).join('\n'), NAMESPACE);
  };
  const output = handler(ledger, flags, env, deps, checkpoint, ledgerPath);
  if (!output.noop) {
    checkpoint();
    const decisionsFile = flags['decisions-file'] || ledger.decisions_file;
    if (decisionsFile && ['set-stage', 'escalate', 'resolve'].includes(command)) {
      decisionsMod.appendDecision(decisionsFile, {
        slice: flags.id || output.id || 'coord',
        decision: `${command}${flags.stage ? ':' + flags.stage : flags.kind ? ':' + flags.kind : ''}`,
        status: command === 'escalate' ? 'escalate' : 'pass',
        reason: flags.reason || flags.note || output.reason || '',
        evidence: flags.preview || flags.compare || '',
      });
    }
  }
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
    process.stderr.write(`${JSON.stringify({ error: err.message, ...(err.blocks && { ...err.blocks[0], blocks: err.blocks }), ...(err.existing && { existing: err.existing }) })}\n`);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { runCli, parseArgs, defaultDeps, verifyAttestationOnDisk, collectAelCloseout, specDigest };
