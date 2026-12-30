'use strict';

// L3-L6: Refresh is the source of Bot identity and message receipts. Autopilot
// owns the outgoing notice until the target conversation's T3 projection proves delivery.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const FAILED_DELIVERIES = new Set(['failed', 'interrupted', 'cancelled', 'rolled_back']);
const APPROVAL_LABELS = {
  mmf_signoff: '方案签核', merge_signoff: '合并', irreversible: '不可逆操作',
  scope_drift: '范围变更', circuit_breaker: '解除熔断',
};

function withBotState(home, read) {
  const file = path.join(home, 'bots.sqlite');
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try { return read(db); } finally { db.close(); }
}

function actor(home, thread) {
  return withBotState(home, db => db.prepare(`
    SELECT bot_id FROM bot_thread_links
    WHERE thread_id = ? AND relation IN ('conversation', 'run')
    UNION SELECT bot_id FROM bot_runs WHERE thread_id = ?
    UNION SELECT bot_id FROM bot_group_members WHERE thread_id = ?
  `).get(thread, thread, thread)?.bot_id) ?? null;
}

function launch(db, home, thread) {
  const row = db.prepare(`
    SELECT json_extract(t.payload_json, '$.launchedFrom.threadId') AS origin,
           json_extract(t.payload_json, '$.launchedFrom.environmentId') AS environment,
           json_extract(m.payload_json, '$.senderThreadId') AS sender,
           r.provider_instance_id AS providerInstanceId,
           json_extract(r.payload_json, '$.modelSelection.model') AS model
    FROM orchestration_v2_projection_threads t
    JOIN orchestration_v2_projection_runs r ON r.thread_id = t.thread_id AND r.ordinal = 1
    JOIN orchestration_v2_projection_messages m
      ON m.thread_id = r.thread_id AND m.run_id = r.run_id AND m.role = 'user'
      AND m.message_id = json_extract(r.payload_json, '$.userMessageId')
    WHERE t.thread_id = ? AND t.archived_at IS NULL AND t.deleted_at IS NULL
      AND json_extract(t.payload_json, '$.createdBy') = 'agent'
      AND json_extract(t.payload_json, '$.creationSource') = 'mcp'
      AND json_extract(t.payload_json, '$.lineage.parentThreadId') IS NULL
  `).get(thread);
  if (!row?.origin || row.environment || row.origin !== row.sender) return null;
  const botId = actor(home, row.origin);
  return botId ? { bot_id: botId, origin_thread: row.origin, providerInstanceId: row.providerInstanceId, model: row.model } : null;
}

function isApprovalConversation(home, dispatch, thread) {
  return !!withBotState(home, db => db.prepare(`
    SELECT 1 FROM bot_thread_links origin
    JOIN bot_thread_links candidate ON candidate.bot_id = origin.bot_id AND candidate.relation = 'conversation'
    JOIN bots b ON b.id = origin.bot_id AND b.status = 'enabled'
    WHERE origin.bot_id = ? AND origin.thread_id = ? AND origin.relation = 'conversation'
      AND candidate.thread_id = ? AND (candidate.thread_id = origin.thread_id OR candidate.at > origin.at)
  `).get(dispatch.bot_id, dispatch.origin_thread, thread));
}

function enqueue(lane, reason, detail) {
  const notices = lane.bot_dispatch.notices;
  const last = notices.at(-1);
  if (last?.reason === reason && (reason === 'done' || !last.receipt) &&
      JSON.stringify(last.detail) === JSON.stringify(detail)) return last.seq;
  const seq = notices.length + 1;
  notices.push({ seq, reason, detail });
  return seq;
}

function nextNotice(lane, home, db, messageId) {
  const dispatch = lane.bot_dispatch;
  const outstanding = dispatch.notices.filter(notice => !notice.receipt &&
    (!notice.detail.approval_request || notice.detail.approval_request.reply === lane.approval_request?.reply));
  const recorded = messageId && dispatch.notices.find(notice => notice.receipt?.message_id === messageId);
  if (recorded) return { lane_id: lane.id, pending: outstanding.length, receipt: recorded.receipt, event_seq: recorded.seq };
  const [pending] = outstanding;
  if (!pending) return { lane_id: lane.id, pending: 0 };
  const destination = withBotState(home, bots => bots.prepare(`
    SELECT b.conversation_thread_id AS target
    FROM bots b
    JOIN bot_thread_links l ON l.bot_id = b.id AND l.relation = 'conversation' AND l.thread_id = b.conversation_thread_id
    WHERE b.id = ? AND b.status = 'enabled'
  `).get(dispatch.bot_id)?.target);
  const live = destination && db.prepare(`
    SELECT 1 FROM orchestration_v2_projection_threads
    WHERE thread_id = ? AND archived_at IS NULL AND deleted_at IS NULL
  `).get(destination);
  if (!live) throw new Error(`Bot ${dispatch.bot_id} 暂无可用的当前会话；在 Refresh 打开该 Bot 的聊天，再由本执行会话重跑 ap bot-notify --id ${lane.id}。交接仍待投递`);
  const pendingCount = outstanding.length;
  const message = `[autopilot Bot 交接] ${lane.issue} · ${lane.id} · #${pending.seq} · ${pending.reason}\n` +
    `执行线程 ${lane.thread_id}，当前总控 ${lane.owner_thread}\n${JSON.stringify(pending.detail)}`;
  if (messageId === undefined) {
    const attempts = pending.failed_attempts?.filter(attempt => attempt.thread_id === destination).length ?? 0;
    const identity = [lane.thread_id, lane.id, pending.seq, destination];
    if (attempts) identity.push(attempts);
    const requestId = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    return { lane_id: lane.id, pending: pendingCount, event_seq: pending.seq, action: {
      tool: 't3_thread_send', threadId: destination, message, mode: 'queue', clientRequestId: `autopilot:${requestId}`,
    } };
  }
  const received = typeof messageId === 'string' && db.prepare(`
    SELECT r.status FROM orchestration_v2_projection_messages m
    JOIN orchestration_v2_projection_runs r ON r.thread_id = m.thread_id AND r.run_id = m.run_id
    WHERE m.thread_id = ? AND m.message_id = ? AND m.role = 'user'
      AND json_extract(m.payload_json, '$.senderThreadId') = ?
      AND json_extract(m.payload_json, '$.text') = ?
  `).get(destination, messageId, lane.owner_thread, message);
  if (!received) {
    throw new Error(`当前 Bot 会话 ${destination} 尚未回读到本次交接；本执行会话重跑 ap bot-notify --id ${lane.id}，按返回的 action 重试。交接仍待投递`);
  }
  if (received.status !== 'completed') {
    const delivery = { thread_id: destination, message_id: messageId, run_status: received.status };
    const retry = FAILED_DELIVERIES.has(received.status);
    if (retry) {
      const failures = pending.failed_attempts ??= [];
      if (!failures.some(attempt => attempt.thread_id === destination && attempt.message_id === messageId)) failures.push(delivery);
    }
    return { lane_id: lane.id, pending: pendingCount, event_seq: pending.seq,
      delivery, ...(retry && { retry: true }) };
  }
  pending.receipt = { thread_id: destination, message_id: messageId, at: new Date().toISOString() };
  return { lane_id: lane.id, pending: pendingCount - 1, receipt: pending.receipt, event_seq: pending.seq };
}

function readHumanApproval(db, thread, messageId, since) {
  // A queued edit preserves the message's author attributes. Require a host
  // dispatch event for the same text, as well as the current projection.
  const receipt = typeof messageId === 'string' && db.prepare(`
    SELECT json_extract(e.payload_json, '$.createdAt') AS at, json_extract(e.payload_json, '$.text') AS text
    FROM orchestration_v2_projection_messages m
    JOIN orchestration_v2_projection_runs run ON run.thread_id = m.thread_id AND run.run_id = m.run_id
      AND run.status IN ('running', 'waiting', 'completed')
    JOIN orchestration_events e ON e.stream_id = m.thread_id AND e.aggregate_kind = 'thread'
      AND e.application_event_version = 2 AND e.event_type = 'message.updated'
      AND json_extract(e.payload_json, '$.id') = m.message_id
    JOIN orchestration_command_receipts r ON r.command_id = e.command_id AND r.aggregate_id = m.thread_id
      AND r.aggregate_kind = 'thread' AND r.command_type = 'message.dispatch' AND r.status = 'accepted'
    WHERE m.thread_id = ? AND m.message_id = ? AND m.role = 'user'
      AND json_extract(m.payload_json, '$.text') = json_extract(e.payload_json, '$.text')
      AND json_extract(e.payload_json, '$.role') = 'user'
      AND json_extract(e.payload_json, '$.createdBy') = 'user'
      AND json_extract(e.payload_json, '$.creationSource') IN ('web', 'mobile')
      AND json_extract(e.payload_json, '$.senderThreadId') IS NULL
      AND json_extract(e.payload_json, '$.linkedSender') IS NULL
      AND json_extract(e.payload_json, '$.scheduledTaskId') IS NULL
      AND json_extract(e.payload_json, '$.context.guest') IS NULL
    ORDER BY e.sequence LIMIT 1
  `).get(thread, messageId);
  return typeof receipt?.text === 'string' && Date.parse(receipt.at) > Date.parse(since) ? receipt : null;
}

function parseApprovalReply(text) {
  const sentence = text.normalize('NFKC').trim().replace(/[。.!]+$/u, '').trimEnd();
  const prefix = /^(?:批准|同意)[ \t]*,?[ \t]*/u.exec(sentence);
  const body = prefix ? sentence.slice(prefix[0].length) : sentence;
  const issueFirst = prefix && /^([a-z][a-z0-9]*-\d+)[ \t]*/i.exec(body);
  for (const [kind, action] of Object.entries(APPROVAL_LABELS)) {
    if (issueFirst && body.slice(issueFirst[0].length) === action) {
      return { kind, targets: [{ issue: issueFirst[1].toUpperCase() }] };
    }
    if ((!prefix && kind !== 'merge_signoff') || !body.startsWith(action)) continue;
    const list = body.slice(action.length).replace(/^[ \t]*:?[ \t]*/u, '').split(/[ \t]*(?:和|与|及|、|,)[ \t]*/u);
    const targets = list.map(target => {
      if (/^[a-z][a-z0-9]*-\d+$/i.test(target)) return { issue: target.toUpperCase() };
      if (kind !== 'merge_signoff') return null;
      const pr = /^(?:([\w.-]+\/[\w.-]+)[ \t]*)?#[ \t]*([1-9]\d*)$/u.exec(target);
      return pr ? { repo: pr[1]?.toLowerCase(), number: pr[2] } : null;
    });
    if (targets.every(Boolean)) return { kind, targets };
  }
  return null;
}

module.exports = { actor, launch, enqueue, nextNotice, readHumanApproval, isApprovalConversation, parseApprovalReply, APPROVAL_LABELS };
