'use strict';

// L3-L6：拆票后由 MMF 线程登记 to-tickets 的 tracker 票号波次。
// 原生子票决定范围，账本中该线程登记的可写 Dev 叶子证明派发。
// poll 只读本地波次；待合入及收口前重新读取子票，先校验再触碰外部状态。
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

function checkTickets(spec, waves, children) {
  const expected = new Set(children.length ? children.map(issueKey) : [spec]);
  const actual = waves.flat();
  const provided = new Set(actual);
  const missing = [...expected].filter(issue => !provided.has(issue));
  const extra = actual.filter(issue => !expected.has(issue));
  if (missing.length || extra.length || provided.size !== actual.length) {
    throw new Error(`${spec} 波次与原生票不符：缺少 [${missing}]，多出 [${extra}]；每票只列一次`);
  }
}

function bindDispatch(ledger, lane, flags, childIssues) {
  if (lane.spec_signoff && lane.spec_signoff.status !== 'approved') {
    throw new Error(`MMF ${lane.id} 尚未通过人类 spec_signoff 终审放行（当前：${lane.spec_signoff.status}）；先由父总控 escalate --kind spec_signoff 并 resolve 后再执行 ap dispatch`);
  }
  const spec = issueKey(flags.spec);
  const anchor = issueKey(lane.issue);
  const group = ledger.groups[lane.group_key];
  const startsAtEpic = group.key === extractIssueKey(anchor);
  const allowed = startsAtEpic ? [anchor, ...childIssues(anchor).map(issueKey)] : [anchor];
  if (!allowed.includes(spec)) {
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
  checkTickets(spec, waves, childIssues(spec));
  lane.dispatch = { spec, waves };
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

function requireDelivery(ledger, lane, childIssues) {
  if (!lane.dispatch) throw new Error(`${lane.id} 尚未交接开发；MMF 线程先执行 ap dispatch`);
  const { spec, waves } = lane.dispatch;
  checkTickets(spec, waves, childIssues(spec));
  const { missing, pending } = progress(ledger, lane);
  if (missing.length) throw new Error(`${lane.id} 缺开发者：${missing.join(', ')}`);
  if (pending.length) throw new Error(`${lane.id} 开发未收口：${pending.join(', ')}`);
}

module.exports = { issueKey, bindDispatch, progress, requireDelivery };
