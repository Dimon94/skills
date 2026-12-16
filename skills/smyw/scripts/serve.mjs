#!/usr/bin/env node
// smyw Live Reverse-Proxy & Patch Review Server
// Reserves /__smyw/* for the review shell, patch assets, and Live Bridge API,
// and transparently reverse-proxies the target project (HTTP/HTTPS dev server or local static dir)
// on all other paths without modifying project source code.
//
// Usage:
//   node serve.mjs <plan.json|dir> [--target http://localhost:3000|./app] [--port 0] [--host 127.0.0.1] [--daemon] [--open] [--check]
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { loadPlan, stableKey } from './lib.mjs';
import { freezeVisualBaseline, reconcilePrototypeVersion } from './adapters.mjs';
import { codeVersion, startDaemon } from './daemon.mjs';
import { approvalState, bindingLine, sha256 } from './approval.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const assetsDir = join(here, '..', 'assets');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon'
};

function escJson(o) {
  return JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// Preserves non-UTF-8 (e.g. GBK) byte sequences by doing ASCII tag insertion in latin1,
// and targets the LAST </body> so inline JS strings containing "</body>" aren't broken.
function injectIntoHtmlBuffer(buf, injectTag) {
  const str = buf.toString('latin1');
  const tag = '\n' + injectTag + '\n';
  const lower = str.toLowerCase();
  let idx = lower.lastIndexOf('</body>');
  if (idx < 0) idx = lower.lastIndexOf('</html>');
  const out = idx >= 0 ? (str.slice(0, idx) + tag + str.slice(idx)) : (str + tag);
  return Buffer.from(out, 'latin1');
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return null; }
}

function readBody(req) {
  return new Promise((res, rej) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => res(Buffer.concat(chunks)));
    req.on('error', rej);
  });
}

function sendJson(res, status, obj) {
  if (res.headersSent) return;
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': buf.length
  });
  res.end(buf);
}

function openBrowser(url) {
  try {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

export async function startLiveServer(opts = {}) {
  const readReview = () => loadPlan(opts.planPath, { readLegacy: true, adapter: opts.adapter });
  const loaded = readReview();
  if (loaded.errors.length) {
    const err = new Error('审阅输入校验失败：\n' + loaded.errors.map((e) => '  ✖ ' + e).join('\n'));
    err.code = 'INVALID_PLAN';
    throw err;
  }

  let { plan: currentPlan, spec, adapter = 'plan', audit = null, baselineInputs = [] } = loaded;
  const { planPath, planDir, specFile } = loaded;
  if (adapter === 'prototype') {
    currentPlan = {
      ...currentPlan,
      version: reconcilePrototypeVersion({
        planDir,
        explicitVersion: loaded.explicitVersion ?? null,
        fingerprint: loaded.prototypeFingerprint || ''
      })
    };
  }
  const review = () => ({ plan: currentPlan, spec, adapter, ...(audit ? { audit } : {}), rev });
  const planKey = stableKey(currentPlan.id || planPath);
  const liveFile = join(planDir, '.live.json');
  const inboxDir = join(planDir, '.live-inbox');
  const logFile = join(planDir, '.live-log.md');
  const editsFile = join(planDir, '.smyw-edits.json');
  const token = randomBytes(16).toString('hex');
  const host = opts.host || '127.0.0.1';
  const port = Number(opts.port) || 0;
  const driver = ['queue', 'claude'].includes(opts.driver) ? opts.driver : 'manual';
  const claudeBin = opts.claudeBin || 'claude';
  const cwd = opts.cwd ? resolve(opts.cwd) : process.cwd();
  let claudeSessionId = opts.resume || null;
  let claudeNeedsFork = !opts.noFork && !!claudeSessionId;
  let activeClaudeProc = null;
  let activeStreamId = null;
  let activeStreamText = '';

  let rev = 1;
  let lastVersion = Number(currentPlan.version) || 1;
  let activeBaseVersion = lastVersion;
  let activeEditIds = new Set();
  let activeHadPlanEdits = false;
  let busy = false;
  let busyStatus = '';
  let lastAgentSeenAt = 0;
  let agentPickedUp = false;
  const messages = [];
  const pendingInbox = [];
  const waiters = [];
  const sseClients = new Set();

  const approvalPath = () => join(inboxDir, `approved-v${lastVersion}.md`);
  // 确认绑定被审内容的字节：送审改写 plan.json（版本号不变）后旧确认自动失效。
  const reviewedDigest = () => {
    let bytes;
    try { bytes = statSync(planPath).isFile() ? readFileSync(planPath) : null; } catch { bytes = null; }
    return sha256(bytes ?? JSON.stringify(currentPlan));
  };
  const approval = () => {
    let markdown = null;
    try { markdown = readFileSync(approvalPath(), 'utf8'); } catch {}
    const state = approvalState(markdown, reviewedDigest());
    return { approved: state === 'bound', approvalState: state };
  };

  function loadSavedEdits() {
    if (!existsSync(editsFile)) return { exists: false, ops: [], planEdits: null };
    try {
      const parsed = JSON.parse(readFileSync(editsFile, 'utf8'));
      return {
        exists: true,
        ops: Array.isArray(parsed.ops) ? parsed.ops : [],
        planEdits: parsed.planEdits && typeof parsed.planEdits === 'object' ? parsed.planEdits : null
      };
    } catch { return { exists: false, ops: [], planEdits: null }; }
  }
  function saveDiskEdits(data) {
    try {
      writeFileSync(editsFile, JSON.stringify({
        format: 'smyw-edit@1',
        updatedAt: new Date().toISOString(),
        ops: Array.isArray(data.ops) ? data.ops : [],
        planEdits: data.planEdits && typeof data.planEdits === 'object' ? data.planEdits : null
      }, null, 2) + '\n');
      return true;
    } catch { return false; }
  }

  function absorbEdits(ids, clearPlanEdits = false) {
    if (!ids.length && !clearPlanEdits) return ids;
    const cur = loadSavedEdits();
    const set = new Set(ids);
    cur.ops = cur.ops.filter((op) => !set.has(String(op?.id)));
    if (clearPlanEdits) cur.planEdits = null;
    if (!saveDiskEdits(cur)) return [];
    broadcast('edits_absorbed', { ids, clearPlanEdits });
    return ids;
  }

  function absorbActiveEdits(version) {
    if (version === activeBaseVersion) return [];
    return absorbEdits([...activeEditIds], activeHadPlanEdits);
  }

  function startTurn(item) {
    activeBaseVersion = lastVersion;
    // A disk write can precede both pickup and the debounced watcher.
    try {
      const next = readReview();
      if (!next.errors.length) activeBaseVersion = Number(next.plan.version) || lastVersion;
    } catch {}
    activeEditIds = new Set(item.editIds || []);
    activeHadPlanEdits = !!item.hasPlanEdits;
    busy = true;
  }

  function getTarget() {
    const raw = opts.target || currentPlan.target || '';
    if (!raw) return { kind: 'none' };
    if (/^https?:\/\//i.test(raw)) return { kind: 'http', url: new URL(raw) };
    return { kind: 'dir', dir: resolve(planDir, raw) };
  }

  function isAgentConnected() {
    if (driver === 'claude') return true;
    if (waiters.length > 0 || agentPickedUp) return true;
    return lastAgentSeenAt > 0 && (Date.now() - lastAgentSeenAt) < 15000;
  }

  function buildClaudePrompt(item) {
    const lines = [
      '你正在作为 smyw 实时预览助手，响应用户在浏览器评审画布里发来的修改意见或直接编辑操作。',
      '',
      `- 当前 plan 文件：${planPath}（当前版本 v${activeBaseVersion}）`,
      `- 本轮用户指令文件：${item.reqFile}`
    ];
    if (item.editsFile) {
      lines.push(`- 用户在画布上做的结构化编辑操作 JSON（smyw-edit@1）：${item.editsFile}（共 ${item.editCount} 条净操作）`);
    }
    if (item.context && item.context.label) {
      const ctxLoc = [item.context.page ? `page=${item.context.page}` : '', item.context.panel ? `panel=${item.context.panel}` : '', item.context.selector || item.context.id || ''].filter(Boolean).join(', ');
      lines.push(`- 当前选中目标：${item.context.label} (${ctxLoc})`);
    }
    lines.push('', '用户消息：', item.text || '（用户提交了画布直接编辑操作，无额外文字）', '', '处理要求：');
    lines.push('1. 如用户只是提问或讨论方案，直接结合代码与 plan.json 回答。');
    lines.push('2. 如需修改原型：只修改 .smyw 方案目录下的 plan.json（version 递增 +1）与 patches/*.js / patches/*.css，绝对不要修改原项目源码。');
    lines.push('3. 最后用简洁中文回复用户改了什么。');
    return lines.join('\n');
  }

  function runClaudeTurn(item) {
    startTurn(item);
    const prompt = buildClaudePrompt(item);
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose'];
    if (claudeSessionId) {
      args.push('--resume', claudeSessionId);
      if (claudeNeedsFork) args.push('--fork-session');
    }
    activeStreamId = 'msg-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
    activeStreamText = '';
    busyStatus = claudeSessionId ? '正在调用 Claude 分叉会话处理…' : 'Claude 思考中…';
    broadcastAgentStatus();

    const child = spawn(claudeBin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    activeClaudeProc = child;
    let buf = '';
    let stderrBuf = '';
    let finalResultText = '';

    const pushDelta = (delta) => {
      if (!delta) return;
      activeStreamText += delta;
      broadcast('chunk', { id: activeStreamId, delta });
    };

    const handleLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let ev;
      try { ev = JSON.parse(trimmed); } catch { return; }
      if (ev.session_id) {
        claudeSessionId = String(ev.session_id);
        claudeNeedsFork = false;
      }
      if (ev.type === 'stream_event' && ev.event) {
        const inner = ev.event;
        if (inner.type === 'content_block_delta' && inner.delta && inner.delta.type === 'text_delta' && inner.delta.text) {
          pushDelta(inner.delta.text);
        } else if (inner.type === 'content_block_start' && inner.content_block && inner.content_block.type === 'tool_use') {
          busyStatus = '正在调用 ' + (inner.content_block.name || '工具') + '…';
          broadcastAgentStatus();
        }
        return;
      }
      if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
        for (const blk of ev.message.content) {
          if (blk && blk.type === 'tool_use') {
            busyStatus = '正在执行 ' + (blk.name || '工具') + '…';
            broadcastAgentStatus();
          } else if (blk && blk.type === 'text' && blk.text) {
            if (!activeStreamText) pushDelta(blk.text);
            else if (blk.text.startsWith(activeStreamText) && blk.text.length > activeStreamText.length) {
              pushDelta(blk.text.slice(activeStreamText.length));
            }
          }
        }
        return;
      }
      if (ev.type === 'result' && typeof ev.result === 'string') finalResultText = ev.result;
    };

    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        handleLine(buf.slice(0, idx));
        buf = buf.slice(idx + 1);
      }
    });
    child.stderr.on('data', (chunk) => { stderrBuf += chunk.toString('utf8'); });

    const finish = (errMsg) => {
      if (activeClaudeProc !== child) return;
      activeClaudeProc = null;
      if (buf.trim()) handleLine(buf);
      busy = false;
      const reloadRes = reloadFromDisk('claude', errMsg ? undefined : absorbActiveEdits);
      activeEditIds.clear();
      activeHadPlanEdits = false;
      const text = errMsg || activeStreamText.trim() || finalResultText.trim() || (reloadRes.changed ? (`已更新方案至 v${reloadRes.version}。`) : '已完成处理。');
      const msg = {
        id: activeStreamId || ('msg-' + Date.now().toString(36)),
        role: errMsg ? 'system' : 'assistant',
        text,
        ts: new Date().toISOString(),
        error: !!errMsg
      };
      if (reloadRes.ok && reloadRes.version !== activeBaseVersion) {
        msg.versionFrom = activeBaseVersion;
        msg.versionTo = reloadRes.version;
      }
      messages.push(msg);
      appendLog(`## [AGENT ${msg.ts}]\n${text}\n`);
      activeStreamId = null;
      activeStreamText = '';
      busyStatus = '';
      broadcast('chat_message', msg);
      // Approval notifications are delivered through the bridge.
      const nextChat = pendingInbox.findIndex((item) => item.kind === 'chat');
      if (nextChat >= 0) {
        runClaudeTurn(pendingInbox.splice(nextChat, 1)[0]);
      } else {
        const next = pendingInbox.shift();
        if (next && !wakeWaiter(next)) pendingInbox.unshift(next);
        broadcastAgentStatus();
      }
    };

    child.on('error', (err) => finish(`无法启动 claude CLI（${claudeBin}）：${err.message}`));
    child.on('close', (code) => {
      if (code === 0) finish(null);
      else finish(`claude 执行失败（退出码 ${code}）${stderrBuf.trim() ? '：' + stderrBuf.trim().slice(0, 280) : ''}`);
    });
  }

  function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try { res.write(payload); } catch { sseClients.delete(res); }
    }
  }

  function broadcastAgentStatus() {
    broadcast('agent_status', {
      agentConnected: isAgentConnected(),
      busy,
      busyStatus,
      ...approval(),
      version: lastVersion,
      pendingCount: pendingInbox.length
    });
  }

  function appendLog(line) {
    try {
      const prev = existsSync(logFile) ? readFileSync(logFile, 'utf8') : `# smyw Live Log: ${currentPlan.title || ''}\n\n`;
      writeFileSync(logFile, prev + line + '\n');
    } catch {}
  }

  function wakeWaiter(item) {
    while (waiters.length) {
      const w = waiters.shift();
      if (w.done) continue;
      w.done = true;
      if (w.timer) clearTimeout(w.timer);
      if (w.res.destroyed || w.res.writableEnded || w.res.socket?.destroyed) continue;
      try {
        sendJson(w.res, 200, { ok: true, item });
      } catch {
        w.res.destroy();
        pendingInbox.unshift(item);
        agentPickedUp = false;
        busy = true;
        busyStatus = '已入队，等待 Agent 接单…';
        broadcastAgentStatus();
        return true;
      }
      agentPickedUp = true;
      lastAgentSeenAt = Date.now();
      startTurn(item);
      busyStatus = 'Agent 已收到消息，正在修改方案…';
      broadcastAgentStatus();
      return true;
    }
    return false;
  }

  const watchedMap = new Map();
  let watchDebounce = null;
  function scheduleReload(reason) {
    clearTimeout(watchDebounce);
    watchDebounce = setTimeout(() => {
      if (!reloadFromDisk(reason).ok) syncWatchers();
    }, 140);
  }
  function syncWatchers() {
    const wanted = new Set([planDir]);
    for (const pg of Array.isArray(currentPlan.pages) ? currentPlan.pages : []) {
      if (pg && pg.patch) wanted.add(resolve(planDir, pg.patch));
      if (pg && pg.css) wanted.add(resolve(planDir, pg.css));
      if (pg && pg.html) wanted.add(resolve(planDir, pg.html));
    }
    for (const [f, w] of watchedMap.entries()) {
      if (!wanted.has(f)) { try { w.close(); } catch {} watchedMap.delete(f); }
    }
    for (const f of wanted) {
      if (watchedMap.has(f) || !existsSync(f)) continue;
      try {
        const w = watch(f, (eventType, filename) => {
          if (f === planDir) {
            if (!filename || filename === basename(planPath) || filename === specFile || (adapter === 'prototype' && /\.html?$/i.test(filename))) {
              scheduleReload('file:' + (filename || f));
            }
            return;
          }
          if (eventType === 'rename') {
            w.close();
            watchedMap.delete(f);
          }
          scheduleReload('file:' + f);
        });
        w.on('error', () => {});
        watchedMap.set(f, w);
      } catch {}
    }
  }

  function reloadFromDisk(reason = 'watch', beforeUpdate) {
    let next;
    try { next = readReview(); } catch (e) {
      broadcast('plan_error', { errors: [e.message] });
      return { ok: false, changed: false, version: lastVersion, errors: [e.message] };
    }
    if (next.errors.length) {
      broadcast('plan_error', { errors: next.errors });
      return { ok: false, changed: false, version: lastVersion, errors: next.errors };
    }
    if (next.adapter === 'prototype') {
      next.plan = {
        ...next.plan,
        version: reconcilePrototypeVersion({
          planDir,
          explicitVersion: next.explicitVersion ?? null,
          fingerprint: next.prototypeFingerprint || ''
        })
      };
    }
    const nextVer = Number(next.plan.version) || lastVersion;
    beforeUpdate?.(nextVer);
    currentPlan = next.plan;
    spec = next.spec;
    audit = next.audit || null;
    baselineInputs = next.baselineInputs || [];
    lastVersion = nextVer;
    rev++;
    syncWatchers();
    broadcast('plan_updated', {
      ...review(), version: nextVer, reason, ...approval(),
      inflightEditIds: busy ? [...activeEditIds] : []
    });
    return { ok: true, changed: true, version: nextVer, rev, errors: [] };
  }

  syncWatchers();

  function checkToken(req, urlObj) {
    const h = req.headers['x-smyw-token'] || urlObj.searchParams.get('token') || '';
    return h === token;
  }

  function buildInjectTag(urlObj) {
    const side = urlObj.searchParams.get('__smyw_side') || '';
    const pageId = urlObj.searchParams.get('__smyw_page') || '';
    const panelId = urlObj.searchParams.get('__smyw_panel') || '';
    const diff = urlObj.searchParams.get('__smyw_diff') || '1';
    const present = urlObj.searchParams.get('__smyw_present') === '1' ? '&present=1' : '';
    const pg = (currentPlan.pages || []).find((p) => p.id === pageId);
    const hasPatch = side === 'after' && pg && pg.patch ? '1' : '0';
    const hasCss = side === 'after' && pg && pg.css ? '1' : '0';
    const panelQs = panelId ? `&panel=${encodeURIComponent(panelId)}` : '';
    return `<script src="/__smyw/inject.js?side=${encodeURIComponent(side)}&page=${encodeURIComponent(pageId)}&diff=${encodeURIComponent(diff)}&patch=${hasPatch}&css=${hasCss}${panelQs}${present}&v=${rev}"></script>`;
  }

  function serveLocalFile(res, filePath, injectTag) {
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const raw = readFileSync(filePath);
    const buf = ext === '.html' && injectTag ? injectIntoHtmlBuffer(raw, injectTag) : raw;
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store', 'Content-Length': buf.length });
    res.end(buf);
  }

  let boundPort = 0;

  function proxyToUpstream(req, res, urlObj, targetUrl) {
    const cleanUrl = new URL(urlObj.pathname + urlObj.search, targetUrl);
    ['__smyw_side', '__smyw_page', '__smyw_panel', '__smyw_diff', '__smyw_present', '__smyw_v'].forEach((k) => cleanUrl.searchParams.delete(k));
    const isHttps = targetUrl.protocol === 'https:';
    const reqFn = isHttps ? httpsRequest : httpRequest;

    const headers = Object.assign({}, req.headers, {
      host: targetUrl.host,
      origin: targetUrl.origin
    });
    delete headers['accept-encoding'];
    delete headers['if-none-match'];
    delete headers['if-modified-since'];

    const proxyOrigin = `http://${host}:${boundPort}`;

    const upReq = reqFn({
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (isHttps ? 443 : 80),
      method: req.method,
      path: cleanUrl.pathname + cleanUrl.search,
      headers
    }, (upRes) => {
      const outHeaders = Object.assign({}, upRes.headers);
      // Strip iframe-blocking headers
      delete outHeaders['x-frame-options'];
      delete outHeaders['content-security-policy'];
      delete outHeaders['content-security-policy-report-only'];

      // Rewrite Location redirects & Set-Cookie Domain so auth flows stay inside the proxy
      if (outHeaders.location && String(outHeaders.location).startsWith(targetUrl.origin)) {
        outHeaders.location = proxyOrigin + String(outHeaders.location).slice(targetUrl.origin.length);
      }
      if (outHeaders['set-cookie']) {
        const list = Array.isArray(outHeaders['set-cookie']) ? outHeaders['set-cookie'] : [outHeaders['set-cookie']];
        outHeaders['set-cookie'] = list.map((c) => String(c).replace(/;\s*domain=[^;]+/gi, '').replace(/;\s*secure\b/gi, ''));
      }

      const ct = String(upRes.headers['content-type'] || '').toLowerCase();
      const status = upRes.statusCode || 200;
      const isHtml = ct.includes('text/html');
      const isEncoded = !!upRes.headers['content-encoding'];
      const isIframeFetch = urlObj.searchParams.has('__smyw_side') || req.headers['sec-fetch-dest'] === 'iframe';
      const shouldInject = isHtml && isIframeFetch && !isEncoded && req.method !== 'HEAD' && status !== 204 && status !== 304;

      if (shouldInject) {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => {
          if (res.headersSent) return;
          const buf = injectIntoHtmlBuffer(Buffer.concat(chunks), buildInjectTag(urlObj));
          delete outHeaders['transfer-encoding'];
          outHeaders['content-length'] = String(buf.length);
          outHeaders['cache-control'] = 'no-store';
          res.writeHead(status, outHeaders);
          res.end(buf);
        });
      } else {
        if (!res.headersSent) res.writeHead(status, outHeaders);
        upRes.pipe(res);
      }
    });

    upReq.on('error', (err) => {
      if (res.headersSent) { try { res.destroy(); } catch {} return; }
      res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<div style="font-family:sans-serif;padding:32px;color:#b91c1c"><h3>无法连接到目标项目：${escapeHtml(targetUrl.origin)}</h3><p>${escapeHtml(err.message)}</p><p>请确认目标开发服务器已经启动。</p></div>`);
    });
    res.on('close', () => { if (!res.writableEnded) upReq.destroy(); });
    req.pipe(upReq);
  }

  const server = createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${host}`);
      const p = urlObj.pathname;

      // 1. smyw Review Shell & Internal Assets (/__smyw/*)
      if (p === '/__smyw' || p === '/__smyw/') {
        const tpl = readFileSync(join(assetsDir, 'shell.html'), 'utf8');
        const verTag = encodeURIComponent(codeVersion || String(rev));
        const boot = { ...review(), token, key: planKey, savedEdits: loadSavedEdits(), driver, codeVersion };
        const html = tpl
          .replace('__TITLE__', () => escapeHtml((currentPlan.title || 'smyw') + ' · 变更预览'))
          .replace('__BOOT__', () => escJson(boot))
          .replace('/__smyw/shell.css', `/__smyw/shell.css?v=${verTag}`)
          .replace('/__smyw/shell.js', `/__smyw/shell.js?v=${verTag}`);
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': buf.length });
        res.end(buf);
        return;
      }
      if (p === '/__smyw/shell.css') return serveLocalFile(res, join(assetsDir, 'shell.css'));
      if (p === '/__smyw/shell.js') return serveLocalFile(res, join(assetsDir, 'shell.js'));
      if (p === '/__smyw/spec-flow.mjs') return serveLocalFile(res, join(assetsDir, 'spec-flow.mjs'));
      if (p === '/__smyw/inject.js') return serveLocalFile(res, join(assetsDir, 'inject.js'));

      // Page patch JS / CSS
      const pm = /^\/__smyw\/patch\/([^/]+)\.(js|css)$/.exec(p);
      if (pm) {
        const pid = safeDecode(pm[1]);
        if (pid === null) { res.writeHead(400); res.end('bad request'); return; }
        const kind = pm[2];
        const pg = (currentPlan.pages || []).find((x) => x.id === pid);
        const rel = pg && (kind === 'js' ? pg.patch : pg.css);
        if (!rel) { res.writeHead(404); res.end('no patch'); return; }
        return serveLocalFile(res, resolve(planDir, rel));
      }

      // Standalone local HTML page (file-backed or virtual inlineHtml from audit adapter)
      const lm = /^\/__smyw\/local\/([^/]+)(\/.*)?$/.exec(p);
      if (lm) {
        const pid = safeDecode(lm[1]);
        const rest = lm[2] === undefined ? null : safeDecode(lm[2]);
        if (pid === null || (lm[2] !== undefined && rest === null)) { res.writeHead(400); res.end('bad request'); return; }
        const pg = (currentPlan.pages || []).find((x) => x.id === pid);
        if (!pg || (!pg.html && !pg.inlineHtml)) { res.writeHead(404); res.end('no local page'); return; }
        if (pg.inlineHtml && rest === null) {
          const buf = injectIntoHtmlBuffer(Buffer.from(pg.inlineHtml, 'utf8'), buildInjectTag(urlObj));
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': buf.length });
          res.end(buf);
          return;
        }
        if (!pg.html) { res.writeHead(404); res.end('no local page'); return; }
        const pageFile = resolve(planDir, pg.html);
        if (rest === null) {
          res.writeHead(302, { Location: `/__smyw/local/${encodeURIComponent(pid)}/${encodeURIComponent(basename(pageFile))}${urlObj.search}` });
          res.end();
          return;
        }
        const pageDir = dirname(pageFile);
        const file = resolve(pageDir, '.' + rest);
        if (!file.startsWith(pageDir + sep)) { res.writeHead(403); res.end('forbidden'); return; }
        return serveLocalFile(res, file, file === pageFile ? buildInjectTag(urlObj) : null);
      }

      // Read-only evidence pointer preview for audit adapter (confined strictly inside planDir)
      if (p === '/__smyw/evidence' && req.method === 'GET') {
        const rawPtr = urlObj.searchParams.get('path') || '';
        if (!rawPtr) { res.writeHead(400); res.end('missing path'); return; }
        const rootReal = realpathSync(planDir);
        const target = resolve(planDir, rawPtr);
        if (!existsSync(target) || !statSync(target).isFile()) { res.writeHead(404); res.end('not found'); return; }
        const targetReal = realpathSync(target);
        if (targetReal !== rootReal && !targetReal.startsWith(rootReal + sep)) {
          res.writeHead(403); res.end('forbidden'); return;
        }
        return serveLocalFile(res, targetReal);
      }

      // 2. Live Agent Bridge API (/__smyw/api/*)
      if (p.startsWith('/__smyw/api/')) {
        if (!checkToken(req, urlObj)) return sendJson(res, 401, { ok: false, error: 'invalid token' });
        const ep = p.slice('/__smyw/api'.length);

        if (ep === '/state' && req.method === 'GET') {
          return sendJson(res, 200, {
            ok: true,
            adapter,
            agentConnected: isAgentConnected(),
            busy,
            busyStatus,
            ...approval(),
            version: lastVersion,
            rev,
            pendingCount: pendingInbox.length,
            spec,
            ...(audit ? { audit } : {}),
            messages
          });
        }

        if (ep === '/events' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive'
          });
          res.write(`event: agent_status\ndata: ${JSON.stringify({ agentConnected: isAgentConnected(), busy, busyStatus, ...approval(), version: lastVersion, pendingCount: pendingInbox.length })}\n\n`);
          sseClients.add(res);
          req.on('close', () => sseClients.delete(res));
          return;
        }

        if (ep === '/edits' && req.method === 'GET') {
          return sendJson(res, 200, Object.assign({ ok: true }, loadSavedEdits()));
        }

        if (ep === '/edits' && req.method === 'POST') {
          let body = {};
          try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {}
          saveDiskEdits(body);
          return sendJson(res, 200, { ok: true });
        }

        if (ep === '/chat' && req.method === 'POST') {
          let body = {};
          try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {}
          const rawText = String(body.text || '').trim();
          const edits = Array.isArray(body.edits) ? body.edits : [];
          const hasPlanEdits = !!(body.planEdits && typeof body.planEdits === 'object');
          if (!rawText && !edits.length && !hasPlanEdits && !body.feedbackMarkdown) {
            return sendJson(res, 400, { ok: false, error: 'empty text and no edits' });
          }
          const displayText = rawText || `已提交 ${edits.length} 处画布直接编辑${hasPlanEdits ? '及流程/后端调整' : ''}，请按这些修改更新方案。`;

          const msg = { id: 'msg-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex'), role: 'user', text: displayText, ts: new Date().toISOString() };
          messages.push(msg);
          broadcast('chat_message', msg);

          mkdirSync(inboxDir, { recursive: true });
          const itemId = 'req-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
          const fname = `feedback-v${lastVersion}-${itemId.slice(-6)}.md`;
          const reqFile = join(inboxDir, fname);
          let editsFilePath = null;
          if (edits.length || hasPlanEdits) {
            editsFilePath = join(inboxDir, `edits-v${lastVersion}-${itemId.slice(-6)}.json`);
            writeFileSync(editsFilePath, JSON.stringify({
              format: 'smyw-edit@1',
              plan: currentPlan.id || planKey,
              base: { version: lastVersion, rev },
              ops: edits,
              planEdits: body.planEdits || null
            }, null, 2) + '\n');
          }
          const mdLines = [
            `# 用户修改指令 (${itemId})`,
            `- 时间: ${msg.ts}`,
            `- 当前版本: v${lastVersion}`,
            body.context ? `- 选中对象: ${body.context.label || ''} (\`${body.context.selector || body.context.id || ''}\`, page=${body.context.page || ''}${body.context.panel ? `, panel=${body.context.panel}` : ''}, kind=${body.context.kind || 'node'})` : null,
            editsFilePath ? `- 结构化画布编辑文件: ${editsFilePath}（共 ${edits.length} 条净操作）` : null,
            '',
            '## 用户消息',
            displayText,
            body.feedbackMarkdown ? '\n## 附带评审反馈汇总\n' + body.feedbackMarkdown : ''
          ].filter((x) => x !== null).join('\n');
          writeFileSync(reqFile, mdLines);
          appendLog(`## [USER ${msg.ts}]\n${displayText}\n`);

          const submittedEditIds = edits.map((o) => o && o.id ? String(o.id) : '').filter(Boolean);
          const item = {
            id: itemId,
            kind: 'chat',
            text: displayText,
            context: body.context || null,
            reqFile,
            editsFile: editsFilePath,
            editCount: edits.length,
            editIds: submittedEditIds,
            hasPlanEdits,
            logFile,
            baseVersion: lastVersion,
            ts: msg.ts
          };
          if (driver === 'claude') {
            if (activeClaudeProc) {
              pendingInbox.push(item);
              busyStatus = `Claude 处理中，另有 ${pendingInbox.length} 条消息排队…`;
              broadcastAgentStatus();
            } else {
              runClaudeTurn(item);
            }
          } else if (!wakeWaiter(item)) {
            pendingInbox.push(item);
            busy = true;
            if (!agentPickedUp) busyStatus = '已入队，等待 Agent 接单…';
            broadcastAgentStatus();
          }
          return sendJson(res, 200, { ok: true, id: itemId, reqFile, editsFile: editsFilePath });
        }

        if (ep === '/approve' && req.method === 'POST') {
          let body = {};
          try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {}
          if (body.version !== undefined && body.version !== lastVersion) {
            return sendJson(res, 409, { ok: false, error: `当前方案已更新为 v${lastVersion}，请查看后再确认。` });
          }
          mkdirSync(inboxDir, { recursive: true });
          const reqFile = approvalPath();
          const msg = { id: 'msg-' + Date.now().toString(36), role: 'system', text: '✓ 用户已确认方案，可以开始修改真实项目代码', ts: new Date().toISOString() };
          const itemId = 'apr-' + Date.now().toString(36);
          writeFileSync(reqFile, `# 方案已确认 (v${lastVersion})\n${bindingLine(reviewedDigest())}\n\n${body.feedbackMarkdown || ''}\n`);
          let baselineFile = null;
          if (adapter === 'prototype') {
            baselineFile = freezeVisualBaseline({
              inboxDir,
              version: lastVersion,
              baselineInputs,
              selectedPrototype: body.selectedPrototype || null
            }).file;
          }
          messages.push(msg);
          broadcast('chat_message', msg);
          appendLog(`## [APPROVED ${msg.ts}] v${lastVersion}\n`);
          const item = { id: itemId, kind: 'approve', text: '用户已确认方案，请开始实现代码', reqFile, ...(baselineFile ? { baselineFile } : {}), logFile, baseVersion: lastVersion, ts: msg.ts };
          if (activeClaudeProc || !wakeWaiter(item)) pendingInbox.push(item);
          broadcastAgentStatus();
          return sendJson(res, 200, { ok: true, approved: true, ...(baselineFile ? { baselineFile } : {}) });
        }

        if (ep === '/agent/next' && req.method === 'GET') {
          lastAgentSeenAt = Date.now();
          if (!activeClaudeProc && pendingInbox.length) {
            const item = pendingInbox.shift();
            startTurn(item);
            agentPickedUp = true;
            busyStatus = 'Agent 已接单，正在处理…';
            broadcastAgentStatus();
            return sendJson(res, 200, { ok: true, item });
          }
          if (urlObj.searchParams.get('wait') !== '1') {
            broadcastAgentStatus();
            return sendJson(res, 200, { ok: true, item: null });
          }
          const timeoutSec = Number(urlObj.searchParams.get('timeout') || 0);
          const waiter = { res, done: false, timer: null };
          if (timeoutSec > 0) {
            waiter.timer = setTimeout(() => {
              if (waiter.done) return;
              waiter.done = true;
              sendJson(res, 200, { ok: true, item: null, timeout: true });
            }, timeoutSec * 1000);
          }
          waiters.push(waiter);
          broadcastAgentStatus();
          req.on('close', () => {
            waiter.done = true;
            if (waiter.timer) clearTimeout(waiter.timer);
            const idx = waiters.indexOf(waiter);
            if (idx >= 0) waiters.splice(idx, 1);
            broadcastAgentStatus();
          });
          return;
        }

        if (ep === '/agent/status' && req.method === 'POST') {
          let body = {};
          try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {}
          lastAgentSeenAt = Date.now();
          busy = true;
          if (body.status) busyStatus = String(body.status);
          if (body.delta) {
            if (!activeStreamId) activeStreamId = 'msg-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
            broadcast('chunk', { id: activeStreamId, delta: String(body.delta) });
          }
          broadcastAgentStatus();
          return sendJson(res, 200, { ok: true });
        }

        if (ep === '/agent/reply' && req.method === 'POST') {
          let body = {};
          try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch {}
          lastAgentSeenAt = Date.now();
          agentPickedUp = false;
          busy = false;
          busyStatus = '';
          const explicitAbsorbed = Array.isArray(body.absorbed) ? body.absorbed.map(String) : null;
          let absorbed = explicitAbsorbed ? absorbEdits(explicitAbsorbed) : [];
          let reload = { ok: true, changed: false, version: lastVersion, errors: [] };
          if (body.reload !== false) {
            reload = reloadFromDisk('reply', (version) => {
              if (!explicitAbsorbed && body.keepEdits !== true) absorbed = absorbActiveEdits(version);
            });
          }
          activeEditIds.clear();
          activeHadPlanEdits = false;
          const text = String(body.text || '').trim() || '已更新方案预览。';
          const msg = {
            id: activeStreamId || ('msg-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex')),
            role: 'assistant',
            text,
            ts: new Date().toISOString(),
            versionFrom: activeBaseVersion,
            versionTo: reload.version
          };
          activeStreamId = null;
          messages.push(msg);
          appendLog(`## [AGENT ${msg.ts}] (v${activeBaseVersion} → v${reload.version})\n${text}\n`);
          broadcast('chat_message', msg);
          broadcastAgentStatus();
          return sendJson(res, 200, { ok: true, message: msg, reload, absorbed });
        }

        if (ep === '/reload' && req.method === 'POST') {
          return sendJson(res, 200, reloadFromDisk('api'));
        }

        if (ep === '/shutdown' && req.method === 'POST') {
          sendJson(res, 200, { ok: true });
          setTimeout(() => close(), 60);
          return;
        }

        return sendJson(res, 404, { ok: false, error: 'unknown api endpoint' });
      }

      // 3. Only redirect top-level browser visits to `/` (never redirect iframe visits!)
      const isIframeFetch = urlObj.searchParams.has('__smyw_side') || req.headers['sec-fetch-dest'] === 'iframe';
      if (p === '/' && !isIframeFetch) {
        res.writeHead(302, { Location: '/__smyw/' });
        res.end();
        return;
      }

      const tgt = getTarget();
      if (tgt.kind === 'http') {
        return proxyToUpstream(req, res, urlObj, tgt.url);
      }
      if (tgt.kind === 'dir') {
        const cleanPath = safeDecode(p === '/' ? '/index.html' : p);
        if (cleanPath === null) { res.writeHead(400); res.end('bad request'); return; }
        const baseDir = resolve(tgt.dir);
        let candidate = resolve(baseDir, '.' + cleanPath);
        if (candidate !== baseDir && !candidate.startsWith(baseDir + sep)) {
          res.writeHead(403); res.end('forbidden'); return;
        }
        if (!existsSync(candidate) || statSync(candidate).isDirectory()) {
          const idx = join(candidate, 'index.html');
          if (existsSync(idx)) candidate = idx;
          else if (existsSync(join(baseDir, 'index.html'))) candidate = join(baseDir, 'index.html');
        }
        const wantInject = isIframeFetch ? buildInjectTag(urlObj) : null;
        return serveLocalFile(res, candidate, wantInject);
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('未配置 target（请在 plan.json 中设置 target 或通过 --target 指定目标 URL / 本地目录）');
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal error: ' + (err && err.message ? err.message : String(err)));
      }
    }
  });

  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.keepAliveTimeout = 0;

  await new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(port, host, () => res());
  });

  boundPort = server.address().port;
  const baseUrl = `http://${host}:${boundPort}`;
  const reviewUrl = `${baseUrl}/__smyw/`;
  const info = { url: baseUrl, reviewUrl, port: boundPort, host, token, planPath, target: opts.target || '', driver, pid: process.pid, codeVersion, startedAt: new Date().toISOString() };
  writeFileSync(liveFile, JSON.stringify(info, null, 2) + '\n');

  let closed = false;
  function close() {
    if (closed) return Promise.resolve();
    closed = true;
    if (activeClaudeProc) { try { activeClaudeProc.kill(); } catch {} activeClaudeProc = null; }
    clearTimeout(watchDebounce);
    for (const w of watchedMap.values()) { try { w.close(); } catch {} }
    watchedMap.clear();
    for (const r of sseClients) { try { r.end(); } catch {} }
    sseClients.clear();
    while (waiters.length) {
      const w = waiters.shift();
      if (!w.done) { w.done = true; if (w.timer) clearTimeout(w.timer); try { sendJson(w.res, 200, { ok: false, closed: true }); } catch {} }
    }
    try {
      if (existsSync(liveFile)) {
        const cur = JSON.parse(readFileSync(liveFile, 'utf8'));
        if (cur.pid === process.pid) unlinkSync(liveFile);
      }
    } catch {}
    return new Promise((res) => server.close(() => res()));
  }

  return { server, url: reviewUrl, baseUrl, port: boundPort, host, token, liveFile, inboxDir, logFile, info, close, reloadFromDisk };
}

function isEntrypoint(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(process.argv[1]) === resolve(fileURLToPath(metaUrl));
  }
}

if (isEntrypoint(import.meta.url)) {
  const args = process.argv.slice(2);
  let planPath = null, target = null, adapter = null, port = 0, host = '127.0.0.1', doOpen = false, checkOnly = false, daemon = false;
  let driver = 'manual', resume = null, noFork = false, claudeBin = 'claude', cwd = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--target' || a === '-t') target = args[++i];
    else if (a === '--adapter' || a === '-a') adapter = args[++i];
    else if (a === '--port' || a === '-p') port = Number(args[++i] || 0);
    else if (a === '--host') host = args[++i];
    else if (a === '--driver') driver = args[++i];
    else if (a === '--resume') resume = args[++i];
    else if (a === '--no-fork') noFork = true;
    else if (a === '--claude-bin') claudeBin = args[++i];
    else if (a === '--cwd') cwd = args[++i];
    else if (a === '--daemon' || a === '-d') daemon = true;
    else if (a === '--open') doOpen = true;
    else if (a === '--check') checkOnly = true;
    else if (a === '-h' || a === '--help') {
      console.log('用法: node serve.mjs <plan.json|prototype-dir|statechart-dir|decisions.tsv> [--adapter plan|prototype|statechart|audit] [--target <url|dir>] [--port 0] [--host 127.0.0.1] [--driver manual|queue|claude] [--resume <sid>] [--no-fork] [--daemon] [--open] [--check]');
      process.exit(0);
    } else if (!planPath) planPath = a;
  }
  if (!planPath) {
    console.error('✖ 请指定 plan.json、UI 原型目录、/statechart 目录或 decisions.tsv 路径');
    process.exit(2);
  }
  if (checkOnly) {
    try {
      const res = loadPlan(planPath, { checkStyles: true, adapter });
      res.warnings.forEach((w) => console.log('⚠ ' + w));
      res.errors.forEach((e) => console.error('✖ ' + e));
      console.log(res.summary);
      if (res.errors.length) process.exit(1);
      console.log('✔ 校验通过');
      process.exit(0);
    } catch (e) {
      console.error('✖ ' + e.message);
      process.exit(1);
    }
  }
  if (daemon) {
    try {
      const scriptPath = realpathSync(fileURLToPath(import.meta.url));
      const { info, reused, liveFile, daemonLog } = await startDaemon({
        scriptPath, planPath, adapter, target, port, driver, rawArgs: args
      });
      console.log(reused ? '✔ 已复用运行中的 smyw 实时评审服务（已探活）' : '✔ smyw 实时评审服务已启动（后台守护，已探活）');
      console.log('  评审地址: ' + info.reviewUrl);
      console.log('  进程 PID: ' + info.pid);
      console.log('  会话文件: ' + liveFile);
      console.log('  日志文件: ' + daemonLog);
      if (doOpen) openBrowser(info.reviewUrl);
      process.exit(0);
    } catch (e) {
      console.error('✖ ' + e.message);
      process.exit(1);
    }
  }
  try {
    const srv = await startLiveServer({ planPath, adapter, target, port, host, driver, resume, noFork, claudeBin, cwd });
    console.log('✔ smyw 实时评审服务已启动');
    console.log('  评审地址: ' + srv.url);
    console.log('  会话文件: ' + srv.liveFile);
    if (doOpen) openBrowser(srv.url);
    const onSig = () => srv.close().then(() => process.exit(0));
    process.on('SIGINT', onSig);
    process.on('SIGTERM', onSig);
  } catch (e) {
    console.error('✖ ' + e.message);
    process.exit(1);
  }
}
