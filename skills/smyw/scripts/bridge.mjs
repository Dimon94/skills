#!/usr/bin/env node
// smyw bridge CLI: lets the main AI conversation interact with a running serve.mjs instance.
// Uses node:http with timeout=0 so long-poll wait never hits undici's 5-minute headersTimeout.
// Commands:
//   node bridge.mjs wait   <plan.json|dir> [--brief] [--timeout 0]
//   node bridge.mjs status <plan.json|dir> "<progress text>"
//   node bridge.mjs reply  <plan.json|dir> --text "<reply>" [--file <md>] [--stdin] [--no-reload] [--keep-edits] [--absorbed <ids>]
//   node bridge.mjs info   <plan.json|dir>
//   node bridge.mjs stop   <plan.json|dir>
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

function usage(code) {
  console.log([
    '用法:',
    '  node bridge.mjs wait   <plan.json|dir> [--brief] [--timeout 0]',
    '  node bridge.mjs status <plan.json|dir> "<进度说明>"',
    '  node bridge.mjs reply  <plan.json|dir> --text "<回复内容>" [--file <reply.md>] [--stdin] [--no-reload] [--keep-edits] [--absorbed <ids>]',
    '  node bridge.mjs info   <plan.json|dir>',
    '  node bridge.mjs stop   <plan.json|dir>',
    '',
    '说明:',
    '  --brief          wait 只输出极简指针 JSON（reqFile/logFile/preview），降低主 Agent token 消耗',
    '  --timeout <sec>  wait 超时秒数，默认 0（无限静默等待，零轮询，直到收到消息或服务关闭）',
    '  --keep-edits     reply 在方案版本更新后保留草稿，除非显式指定已吸收的 id',
    '  --absorbed <ids> reply 显式吸收画布编辑，多个 id 用逗号分隔'
  ].join('\n'));
  process.exit(code);
}

function fail(msg, code = 1) {
  console.error('✖ ' + msg);
  process.exit(code);
}

function loadLiveInfo(target, overrides) {
  let url = overrides.url || null;
  let token = overrides.token || null;
  let file = null;
  if (target) {
    const p = resolve(target);
    const dir = existsSync(p) && statSync(p).isDirectory() ? p : dirname(p);
    file = join(dir, '.live.json');
    if (existsSync(file)) {
      try {
        const info = JSON.parse(readFileSync(file, 'utf8'));
        if (!url) url = info.url;
        if (!token) token = info.token;
      } catch (e) {
        fail('解析 ' + file + ' 失败：' + e.message);
      }
    }
  }
  if (!url || !token) fail('找不到运行中的 smyw 服务（未找到 ' + (file || '.live.json') + '）');
  return { url: url.replace(/\/$/, ''), token, file };
}

function reqJson(baseUrl, path, token, method = 'GET', body) {
  return new Promise((res, rej) => {
    const u = new URL('/__smyw/api' + path, baseUrl);
    const fn = u.protocol === 'https:' ? httpsRequest : httpRequest;
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = { 'X-SMYW-Token': token };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = fn({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method,
      headers,
      timeout: 0
    }, (r) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try { res({ status: r.statusCode, data: JSON.parse(raw) }); }
        catch { res({ status: r.statusCode, data: { ok: false, raw } }); }
      });
    });
    req.setTimeout(0);
    req.on('error', rej);
    if (payload) req.write(payload);
    req.end();
  });
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

const args = process.argv.slice(2);
const cmd = args[0];
if (!cmd || cmd === '-h' || cmd === '--help') usage(0);

let target = null, textArg = null, fileArg = null, deltaArg = null, absorbedArg = null, useStdin = false, noReload = false, keepEdits = false, brief = false, timeout = 0;
const overrides = {};
const positionals = [];

for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a === '--text' || a === '-m') textArg = args[++i];
  else if (a === '--file' || a === '-f') fileArg = args[++i];
  else if (a === '--delta') deltaArg = args[++i];
  else if (a === '--absorbed') absorbedArg = args[++i];
  else if (a === '--stdin') useStdin = true;
  else if (a === '--no-reload') noReload = true;
  else if (a === '--keep-edits') keepEdits = true;
  else if (a === '--brief') brief = true;
  else if (a === '--timeout') timeout = Number(args[++i] || 0);
  else if (a === '--url') overrides.url = args[++i];
  else if (a === '--token') overrides.token = args[++i];
  else positionals.push(a);
}

target = positionals[0];
const info = loadLiveInfo(target, overrides);

try {
  if (cmd === 'info') {
    const { data } = await reqJson(info.url, '/state', info.token);
    console.log(JSON.stringify({ url: info.url + '/__smyw/', state: data }, null, 2));
  } else if (cmd === 'stop') {
    const { data } = await reqJson(info.url, '/shutdown', info.token, 'POST', {});
    console.log(JSON.stringify(data, null, 2));
  } else if (cmd === 'status') {
    const st = textArg || positionals[1] || (deltaArg ? '' : 'Agent 正在修改方案…');
    const { data } = await reqJson(info.url, '/agent/status', info.token, 'POST', { status: st, delta: deltaArg || undefined });
    console.log(JSON.stringify(data, null, 2));
  } else if (cmd === 'reply') {
    let text = textArg || '';
    if (fileArg) text = readFileSync(resolve(fileArg), 'utf8');
    else if (useStdin) text = await readStdin();
    const absorbed = absorbedArg?.split(',').map((s) => s.trim()).filter(Boolean);
    const { data } = await reqJson(info.url, '/agent/reply', info.token, 'POST', { text, reload: !noReload, absorbed, keepEdits: keepEdits || undefined });
    console.log(JSON.stringify(data, null, 2));
  } else if (cmd === 'wait') {
    const { data } = await reqJson(info.url, `/agent/next?wait=1&timeout=${encodeURIComponent(timeout)}`, info.token);
    if (brief && data && data.item) {
      const it = data.item;
      console.log(JSON.stringify({
        ok: true,
        id: it.id,
        kind: it.kind,
        baseVersion: it.baseVersion,
        reqFile: it.reqFile,
        editsFile: it.editsFile || null,
        editCount: it.editCount || 0,
        logFile: it.logFile,
        context: it.context,
        preview: String(it.text || '').slice(0, 120)
      }, null, 2));
    } else {
      console.log(JSON.stringify(data, null, 2));
    }
  } else {
    usage(2);
  }
} catch (e) {
  fail(e.message);
}
