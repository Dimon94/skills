#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: skills/autopilot/scripts/decisions.js
//   INPUT: append（追加 1 行决策与证据指针到 decisions.tsv）| start（跨会话续写时追加 start 拼接行）| attention（从 decisions.tsv 提炼 Attention.md）
//   OUTPUT: JSON 摘要；append/start 原子追加一行 TSV；attention 返回异常列表并可选写 Attention.md
//   POS: ADR 0026 切片内确定性留痕与晨间审计提炼入口；产出的 decisions.tsv + Attention.md 与 smyw audit 适配器同形
//   TEST: node --test skills/autopilot/tests/adr-0026-gates.test.js
// L4
//   IN: status ∈ {pass, warn, block, escalate, fail, unknown, info}；可选 failureOwner ∈ {env, coordinator, worker}；slice 与 decision 必填非空
//   OUT: append 仅追加不覆写历史行（带 failureOwner 时以 owner=<owner> 规范写入 reason）；attention 确定性筛出非 pass/info 异常行
//   FAIL: 缺必填参数、非法 status/failureOwner 或空文件时 fail-close 退出 1
// ==========================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HEADER = ['timestamp', 'slice', 'decision', 'status', 'reason', 'evidence'];
const VALID_STATUS = new Set(['pass', 'warn', 'block', 'escalate', 'fail', 'unknown', 'info']);
const VALID_FAILURE_OWNERS = new Set(['env', 'coordinator', 'worker']);
const ATTENTION_STATUS = new Set(['warn', 'block', 'escalate', 'fail', 'unknown']);

function sanitizeCell(value) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
}

function appendDecision(filePath, entry) {
  const slice = sanitizeCell(entry?.slice);
  const decision = sanitizeCell(entry?.decision);
  const status = sanitizeCell(entry?.status).toLowerCase();
  const rawOwner = entry?.failureOwner ?? entry?.['failure-owner'] ?? '';
  const failureOwner = sanitizeCell(rawOwner).toLowerCase();
  let reason = sanitizeCell(entry?.reason);
  const evidence = sanitizeCell(entry?.evidence);
  const timestamp = sanitizeCell(entry?.timestamp) || new Date().toISOString();

  if (!slice) throw new Error('appendDecision 缺少必填字段 slice');
  if (!decision) throw new Error('appendDecision 缺少必填字段 decision');
  if (!VALID_STATUS.has(status)) {
    throw new Error(`非法 status「${status}」；仅支持 ${[...VALID_STATUS].join(', ')}`);
  }
  if (failureOwner && !VALID_FAILURE_OWNERS.has(failureOwner)) {
    throw new Error(`非法 failureOwner「${failureOwner}」；仅支持 ${[...VALID_FAILURE_OWNERS].join(', ')}`);
  }
  if (failureOwner && !/^owner=(?:env|coordinator|worker)\b/.test(reason)) {
    reason = reason ? `owner=${failureOwner}: ${reason}` : `owner=${failureOwner}`;
  }

  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  const exists = fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
  const row = [timestamp, slice, decision, status, reason, evidence].join('\t') + '\n';
  const payload = exists ? row : HEADER.join('\t') + '\n' + row;
  fs.appendFileSync(filePath, payload, 'utf8');
  return {
    filePath: path.resolve(filePath),
    timestamp,
    slice,
    decision,
    status,
    ...(failureOwner ? { failureOwner } : {}),
    reason,
    evidence,
  };
}

function readDecisions(filePath) {
  if (!fs.existsSync(filePath)) throw new Error(`找不到决策账本：${filePath}`);
  const lines = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  if (!lines.length) throw new Error(`决策账本为空：${filePath}`);
  const columns = lines[0].split('\t').map((c) => c.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split('\t').map((c) => c.trim());
    const record = {};
    columns.forEach((col, idx) => { record[col] = cells[idx] ?? ''; });
    rows.push({ line: i + 1, rowId: `row-${i}`, ...record });
  }
  return { columns, rows };
}

function startRun(filePath, entry = {}) {
  const evidence = sanitizeCell(entry?.evidence);
  if (!evidence) throw new Error('startRun 缺少必填字段 evidence（本次会话/run 标识）');

  let priorRows = 0;
  let priorRange = 'none';
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    const { rows } = readDecisions(filePath);
    priorRows = rows.length;
    if (priorRows > 0) {
      const firstTs = rows[0].timestamp;
      const lastTs = rows[priorRows - 1].timestamp;
      priorRange = firstTs === lastTs ? firstTs : `${firstTs}..${lastTs}`;
    }
  }

  const decision = priorRows > 0
    ? `resume ledger (prior ${priorRows} rows: ${priorRange})`
    : 'start ledger';
  const reason = sanitizeCell(entry?.reason) || 'cross-session handoff';
  const appended = appendDecision(filePath, {
    slice: 'start',
    decision,
    status: 'info',
    reason,
    evidence,
    timestamp: entry?.timestamp,
  });
  return { ...appended, priorRows, priorRange };
}

function extractAttention(filePath, { outPath } = {}) {
  const { rows } = readDecisions(filePath);
  const items = rows.filter((r) => ATTENTION_STATUS.has(String(r.status || '').toLowerCase()));
  const lines = [
    `# Morning Attention (${items.length} / ${rows.length})`,
    '',
  ];
  if (!items.length) {
    lines.push('全部切片决策均无异常，无需额外人工介入。');
  } else {
    for (const item of items) {
      const ev = item.evidence ? ` · 证据: \`${item.evidence}\`` : '';
      lines.push(`- **${item.rowId}** [${item.status}] \`${item.slice}\` — ${item.decision}：${item.reason || '（无说明）'}${ev}`);
    }
  }
  const markdown = lines.join('\n') + '\n';
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, markdown, 'utf8');
  }
  return { total: rows.length, attentionCount: items.length, items, markdown, ...(outPath ? { outPath: path.resolve(outPath) } : {}) };
}

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  }
  return { cmd, flags };
}

if (require.main === module) {
  try {
    const { cmd, flags } = parseArgs(process.argv.slice(2));
    if (cmd === 'append') {
      if (!flags.file) throw new Error('用法: decisions.js append --file <decisions.tsv> --slice <id> --decision "<摘要>" --status <status> [--failure-owner <env|coordinator|worker>] [--reason "<理由>"] [--evidence "<路径>"]');
      const res = appendDecision(flags.file, flags);
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'start') {
      if (!flags.file) throw new Error('用法: decisions.js start --file <decisions.tsv> --evidence "<run-or-thread-id>" [--reason "<理由>"]');
      const res = startRun(flags.file, flags);
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'attention') {
      if (!flags.file) throw new Error('用法: decisions.js attention --file <decisions.tsv> [--out <Attention.md>]');
      const res = extractAttention(flags.file, { outPath: flags.out });
      console.log(JSON.stringify(res, null, 2));
    } else {
      throw new Error('未知命令；支持 append | start | attention');
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  }
}

module.exports = { HEADER, VALID_STATUS, VALID_FAILURE_OWNERS, appendDecision, startRun, readDecisions, extractAttention };
