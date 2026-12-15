'use strict';

// L3-L6：拆票后由 MMF 线程登记 to-tickets 的 tracker 票号波次。
// 原生子票决定范围，账本中该线程登记的可写 Dev 叶子证明派发。
// poll 只读本地波次。独立 MMF 可申请派发自己的 Spec，阶段关口仍须核对原生父项。
// 开工、送审和合入确认按原文、当前双锁、原生票顺序取证。
// 免拆时直接 Spec 独占全部场景与改动项。确认依据与票面分别核验，不从无子票推断豁免。
// TEST: node --test skills/t3code-autopilot/tests/
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkSpec, splitSections, readPreviewLock, readScenarios, ids, isElasticSpec, readAelPath, readUiGate } = require('../../to-mmf/scripts/check-mmf.js');
const { assertFeedbackConfirmed } = require('../../spec-preview/feedback.mjs');
const { extractIssueKey } = require('../../herdr-autopilot/scripts/layout.js');
const { parseIssueRef } = require('../../herdr-autopilot/scripts/issue-sync.js');

function issueKey(issue) {
  if (typeof issue !== 'string') throw new Error('开发票需要 Linear 票号或 GitHub issue URL');
  const ref = parseIssueRef(issue);
  if (ref.tracker === 'linear') return ref.id;
  if (ref.tracker === 'github') {
    return `https://github.com/${ref.repo.toLowerCase()}/issues/${ref.number}`;
  }
  throw new Error(`开发票坐标无效：${issue}`);
}

function parseDispatch(ledger, lane, flags, childIssues) {
  if (lane.spec_signoff && lane.spec_signoff.status !== 'approved' && lane.spec_signoff.status !== 'waived') {
    throw new Error(`MMF ${lane.id} 尚未通过人类 spec_signoff 终审放行（当前：${lane.spec_signoff.status}）；先由父总控 escalate --kind spec_signoff 并 resolve 后再执行 ap dispatch`);
  }
  const spec = issueKey(flags.spec);
  const anchor = issueKey(lane.issue);
  const group = ledger.groups[lane.group_key];
  if (spec !== anchor && (group.key !== extractIssueKey(anchor) || !childIssues(anchor).map(issueKey).includes(spec))) {
    throw new Error(`Spec ${spec} 不属于 MMF ${lane.id} 的登记坐标 ${anchor}`);
  }
  if (lane.dispatch && lane.dispatch.spec !== spec) throw new Error(`MMF 已绑定 ${lane.dispatch.spec}`);
  let input;
  try { input = JSON.parse(flags.waves); }
  catch { throw new Error('--waves 需要 JSON 二维数组，例如 [["DD-101"],["DD-102"]]'); }
  if (!Array.isArray(input) || !input.length || !input.every(w => Array.isArray(w) && w.length)) {
    throw new Error('--waves 需要非空票号二维数组，无子票时填写 [[Spec坐标]]');
  }
  const waves = input.map(wave => wave.map(issueKey));
  return { spec, waves };
}

function progress(ledger, lane) {
  const assigned = new Map();
  for (const dev of Object.values(ledger.lanes)) {
    if (dev.tag !== 'Dev' || dev.owner_thread !== lane.thread_id || !dev.tree) continue;
    const issue = issueKey(dev.issue);
    assigned.set(issue, dev.status === 'done' && (assigned.get(issue) ?? true));
  }
  for (const wave of lane.dispatch.waves) {
    const pending = wave.filter(issue => !assigned.get(issue));
    if (pending.length) return { pending, missing: pending.filter(issue => !assigned.has(issue)) };
  }
  return { pending: [], missing: [] };
}

// 保持 runCli 的同步接口。Linear 只读查询复用现有 GraphQL transport，避免 MCP 改写正文。
if (require.main === module) {
  const { createKeychainTransport, readLinear } = require('../../delivery-cycle/scripts/linear-graphql.js');
  readLinear(createKeychainTransport(), `query($id: String!) {
    issue(id: $id) { identifier title description parent { identifier } state { name type } }
  }`, { id: process.argv[2] }).then(({ issue }) => {
    process.stdout.write(JSON.stringify(issue));
  }).catch(error => {
    process.stderr.write(error.code || 'LinearReadFailed');
    process.exitCode = 1;
  });
}

function readIssue(issue) {
  const ref = parseIssueRef(issue);
  if (ref.tracker === 'linear') {
    const run = spawnSync(process.execPath, [__filename, ref.id], { encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`GraphQL ${issue} ${run.stderr || '读取失败'}`);
    const value = JSON.parse(run.stdout);
    if (value?.identifier !== ref.id) throw new Error(`GraphQL 未读到 ${issue}`);
    return { ...value, parent: value.parent === null ? null : value.parent?.identifier };
  }
  if (ref.tracker !== 'github' || !/^[\w-]+\/[\w.-]+$/.test(ref.repo)) throw new Error(`无效票号 ${issue}`);
  const [owner, repo] = ref.repo.split('/');
  const query = 'query($owner:String!,$repo:String!,$n:Int!){repository(owner:$owner,name:$repo){issue(number:$n){title body state parent{url}}}}';
  const run = spawnSync('gh', ['api', 'graphql', '-f', 'query=' + query, '-f', 'owner=' + owner, '-f', 'repo=' + repo,
    '-F', 'n=' + ref.number], { encoding: 'utf8', timeout: 30000 });
  if (run.status !== 0) throw new Error(`GraphQL 未读到 ${issue}`);
  const result = JSON.parse(run.stdout);
  const value = result.data?.repository?.issue;
  if (!value || result.errors?.length) throw new Error(`GraphQL 未读到 ${issue}`);
  return { title: value.title, description: value.body, parent: value.parent === null ? null : value.parent?.url,
    state: { type: value.state === 'CLOSED' ? 'completed' : 'started', name: value.state } };
}

function issueState(issue) {
  const { state } = readIssue(issue);
  if (state?.type === 'completed') return 'done';
  if (state?.type !== 'started') throw new Error(`${issue} 状态无法核实`);
  // herdr 的 GitHub review 只核对 OPEN，不产生状态切换。
  return state.name === 'OPEN' || /review|待验收/i.test(state.name) ? 'review' : 'started';
}

function waiver(directory, version, sections) {
  const file = path.join(directory, '.live-inbox', `approved-v${version}.md`);
  const decision = sections.get('Dependencies')?.match(/^(?:[-*] )?(?:Dispatch: waived|免拆票依据[：:])[ \t]+(\S.*)$/m);
  if (decision) return decision[1];
  assertFeedbackConfirmed(file, version);
  return fs.readFileSync(file, 'utf8').match(/→[ \t]*((?:确认)?(?:免拆票|不拆票|整份 Spec 不拆票).*)/u)?.[1];
}

// M2 的输入是票面。已确认整票时只投影原 Spec，不创建子票，也不跳过 M2。
function wholeSpec(key, sections, scenarios, changes) {
  const flow = [...ids(sections.get('Business Flow') || '')];
  const stories = [...(sections.get('User Stories') || '').matchAll(/^\s*(\d+)\./gm)].map(m => m[1]);
  return [
    `## ${key}: 整份 Spec`, 'Kind: behavior', 'Owns: ' + flow.join(', '), 'Stories: ' + stories.join(', '),
    'Preview: ' + changes.map(change => change.id).join(', '), 'Blocked by: None',
    '### What to build', 'Scenarios: ' + [...scenarios.keys()].join(', '),
    'Interface: Spec / Implementation Decisions', 'Ensures: Spec / Business Flow',
    '### Acceptance criteria', ...[...scenarios].map(([id, covers]) => `- [ ] ${id}（${[...covers].join(', ')}）`),
  ].join('\n');
}

function ticketBody(issue, value) {
  if (!value?.description || !value.title) throw new Error(`${issue} 缺少原生票正文`);
  const body = value.description.replace(/^## [^\s:：]+[:：][^\n]*\n/, '');
  if (/^## /m.test(body)) throw new Error(`${issue} 票面含额外票块`);
  return `## ${extractIssueKey(issue)}: ${value.title}\n${body}`;
}

function rejectedEvidence(message, gate = 'spec-lock') {
  return Object.assign(new Error(message), { gate, evidenceRejected: true });
}

function checkedWaves(directory, version, description, tickets, { elastic = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-tickets-'));
  try {
    const body = path.join(tmp, 'spec.md');
    const draft = path.join(tmp, 'tickets.md');
    fs.writeFileSync(body, description);
    fs.writeFileSync(draft, tickets);
    const args = [require.resolve('../../to-tickets/scripts/check-tickets.js'), '--require-scenarios'];
    if (!elastic) {
      args.push('--preview', path.join(directory, `plan-v${version}.json`),
        '--confirmed', path.join(directory, `spec-draft-v${version}.md`));
    }
    args.push(body, draft);
    const check = spawnSync(process.execPath, args, { encoding: 'utf8' });
    const lines = check.stdout?.trimEnd().split('\n') || [];
    const waves = lines.find(line => line.startsWith('info\twaves\t'))?.split('\t')[2];
    const diagnostic = lines.find(line => line.startsWith('error\t'));
    if (diagnostic) throw rejectedEvidence(diagnostic, 'tickets');
    if (check.status !== 0 || (!elastic && lines.at(-1) !== 'ok') || !waves) {
      throw new Error(check.stderr?.trim() || 'check-tickets 未读到可派发波次');
    }
    return waves.split(/\s{2,}/).map(wave => wave.replace(/^\d+:/, '').split(','));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function collectSpecChain(spec, tree, env, deps) {
  const { description } = deps.readIssue(spec);
  if (!description) throw new Error(`GraphQL 未读到 ${spec} 原文`);
  const sections = splitSections(description);
  const lock = readPreviewLock(sections);
  const ael = readAelPath(sections);
  if ((ael || !lock?.specSha256) && isElasticSpec(sections)) {
    const errors = checkSpec(description, true);
    if (errors.length) {
      const gate = errors[0][0] === 'ui-gate' ? 'ui-gate' : 'spec-lock';
      throw rejectedEvidence(errors.map(([rule, message]) => `${rule}: ${message}`).join('; '), gate);
    }
    const uiGate = readUiGate(sections);
    const scenarios = ael ? new Map() : readScenarios(sections, true).scenarios;
    const specDigest = crypto.createHash('sha256').update(description).digest('hex');
    try {
      const children = deps.childIssues(spec).map(issueKey);
      const mode = children.length ? 'sliced' : 'waived';
      const tickets = children.length ? children : [spec];
      let waves = [[spec]];
      if (children.length) {
        const text = children.map(id => ticketBody(id, deps.readIssue(id))).join('\n\n');
        const byKey = new Map(tickets.map(id => [extractIssueKey(id), id]));
        if (byKey.size !== tickets.length) throw rejectedEvidence('原生票短键冲突，无法唯一核对波次', 'tickets');
        waves = checkedWaves(null, null, description, text, { elastic: true }).map(wave => wave.map(id => byKey.get(id)));
      }
      return {
        elastic: true,
        ael,
        hasUi: uiGate ? uiGate.hasUi : false,
        uiBaselineSha: uiGate?.uiBaselineSha || null,
        specDigest,
        scenarios: [...scenarios.keys()],
        tickets,
        mode,
        waves,
      };
    } catch (error) {
      error.gate = 'tickets';
      throw error;
    }
  }
  if (!lock?.specSha256) throw rejectedEvidence('PreviewLockMismatch 缺少确认版双锁');
  const { version, sha256: planSha, specSha256: specSha } = lock;
  const repo = path.basename(tree.repo);
  const key = extractIssueKey(spec);
  const cache = path.isAbsolute(env.XDG_CACHE_HOME || '') ? env.XDG_CACHE_HOME : path.join(os.homedir(), '.cache');
  const directory = path.join(cache, 'dverity', 'spec-preview', repo, key);
  const run = spawnSync(process.execPath, [require.resolve('../../spec-preview/spec-preview.mjs'), 'changes',
    repo, key, String(version), planSha, specSha], {
    input: description, cwd: tree.repo, encoding: 'utf8', env: { ...process.env, XDG_CACHE_HOME: cache },
  });
  if (run.status !== 0) {
    const diagnostic = run.stderr?.trim() || 'changes 读取失败';
    if (/^(?:PreviewLockMismatch|SpecBodyDrift)\b/.test(diagnostic)) throw rejectedEvidence(diagnostic);
    throw new Error(diagnostic);
  }
  const changes = JSON.parse(run.stdout);
  if (!Array.isArray(changes) || !changes.length) {
    throw rejectedEvidence('changes=[]，缺少可审查的改动项', 'review');
  }
  const { scenarios } = readScenarios(sections, true);
  try {
    const children = deps.childIssues(spec).map(issueKey);
    const mode = children.length ? 'sliced' : 'waived';
    if (!children.length && !deps.waiver(directory, version, sections)) throw rejectedEvidence(`${spec} 缺免拆票确认依据`, 'tickets');
    const tickets = children.length ? children : [spec];
    const text = children.length ? children.map(id => ticketBody(id, deps.readIssue(id))).join('\n\n')
      : wholeSpec(key, sections, scenarios, changes);
    // 票头不能用带冒号的 URL。M2 输出的短键只在本组原生票里反查。
    const byKey = new Map(tickets.map(id => [extractIssueKey(id), id]));
    if (byKey.size !== tickets.length) throw rejectedEvidence('原生票短键冲突，无法唯一核对波次', 'tickets');
    const waves = checkedWaves(directory, version, description, text).map(wave => wave.map(id => byKey.get(id)));
    const planId = JSON.parse(fs.readFileSync(path.join(directory, `plan-v${version}.json`))).id;
    return { version, planSha, specSha, planId, scenarios: [...scenarios.keys()], tickets, mode, waves };
  } catch (error) {
    error.gate = 'tickets';
    throw error;
  }
}

module.exports = { issueKey, parseDispatch, progress, collectSpecChain, readIssue, issueState, waiver };
