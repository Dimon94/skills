'use strict';
// ==========================================================================
// L3
//   COORD: skills/t3code-autopilot/scripts/legacy-ledger-acl.js
//   INPUT: loadLedger 返回的 ledger 对象（可能包含历史 spec_signoff / spec_align 字段）
//   OUTPUT: normalizeLegacyLedger(ledger) → 原地幂等归一化为规范 mmf_signoff / mmf_align 字段并返回 ledger
//   POS: 唯一 Anti-Corruption Layer（ACL）；隔离历史 ledger.json 字段翻译，避免旧词渗入核心状态机与提示词
//   TEST: node --test skills/t3code-autopilot/tests/autopilot.test.js
// L5
//   PARAM: 仅在账本加载边界调用；若规范字段已存在则不覆盖，仅清理重复旧键
// ==========================================================================

function normalizeLegacyLane(lane) {
  if (!lane || typeof lane !== 'object') return lane;
  if (Object.hasOwn(lane, 'spec_signoff')) {
    if (!Object.hasOwn(lane, 'mmf_signoff')) lane.mmf_signoff = lane.spec_signoff;
    delete lane.spec_signoff;
  }
  if (Object.hasOwn(lane, 'spec_align')) {
    if (!Object.hasOwn(lane, 'mmf_align')) lane.mmf_align = lane.spec_align;
    delete lane.spec_align;
  }
  if (lane.escalated_kind === 'spec_signoff') {
    lane.escalated_kind = 'mmf_signoff';
  }
  if (lane.wake?.pending_handoff?.reason === 'spec_signoff') {
    lane.wake.pending_handoff.reason = 'mmf_signoff';
  }
  if (Array.isArray(lane.proxy_decisions)) {
    for (const entry of lane.proxy_decisions) {
      if (entry && entry.mode === 'spec-align') entry.mode = 'mmf-align';
    }
  }
  return lane;
}

function normalizeLegacyLedger(ledger) {
  if (!ledger || typeof ledger !== 'object' || !ledger.lanes) return ledger;
  for (const lane of Object.values(ledger.lanes)) normalizeLegacyLane(lane);
  return ledger;
}

module.exports = { normalizeLegacyLane, normalizeLegacyLedger };
