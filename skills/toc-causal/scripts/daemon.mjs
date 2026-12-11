import { closeSync, existsSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { loadGraph, validateGraph } from './lib.mjs';

const PROBE_TIMEOUT_MS = 1500;
const START_TIMEOUT_MS = 8000;
const POLL_INTERVAL_MS = 80;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readJsonQuiet(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

function readLogTail(file, maxChars = 600) {
  if (!existsSync(file)) return '';
  try { return readFileSync(file, 'utf8').slice(-maxChars).trim(); } catch { return ''; }
}

function requestApi(info, apiPath, method = 'GET') {
  if (!info?.url || !info?.token) return Promise.resolve(false);
  return new Promise((res) => {
    let url;
    try { url = new URL('/api' + apiPath, info.url); } catch { return res(false); }
    const req = httpRequest({
      hostname: url.hostname,
      port: url.port || 80,
      path: url.pathname + url.search,
      method,
      headers: { 'X-TOC-Token': info.token },
      timeout: PROBE_TIMEOUT_MS
    }, (r) => {
      r.resume();
      res(r.statusCode === 200);
    });
    req.on('timeout', () => { req.destroy(); res(false); });
    req.on('error', () => res(false));
    req.end();
  });
}

function liveFileFor(graphPath) {
  return join(dirname(resolve(graphPath)), '.toc-live.json');
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {}
}

export async function startDaemon({ serveScript, graphPath, port = 0, open = false }) {
  const { abs, dir, graph } = loadGraph(graphPath);
  const errs = validateGraph(graph);
  if (errs.length) {
    throw new Error(`图谱校验未通过，无法启动画布：\n${errs.map((e) => '  - ' + e).join('\n')}`);
  }

  const liveFile = liveFileFor(abs);
  const daemonLog = join(dir, '.toc-daemon.log');
  const existing = readJsonQuiet(liveFile);
  if (existing && await requestApi(existing, '/state', 'GET')) {
    if (!port || Number(existing.port) === Number(port)) {
      if (open) openBrowser(existing.url);
      return { info: existing, reused: true, liveFile };
    }
    await requestApi(existing, '/shutdown', 'POST');
    await sleep(150);
  }
  try { if (existsSync(liveFile)) unlinkSync(liveFile); } catch {}

  const logFd = openSync(daemonLog, 'w');
  const args = [serveScript, abs];
  if (port) args.push('--port', String(port));
  let child;
  try {
    child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', logFd, logFd] });
  } finally {
    closeSync(logFd);
  }

  let exited = false;
  let exitCode = null;
  child.once('exit', (code) => { exited = true; exitCode = code; });
  child.unref();

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(`画布后台服务启动失败（exit ${exitCode}）：${readLogTail(daemonLog)}`);
    }
    const info = readJsonQuiet(liveFile);
    if (info && info.pid === child.pid && await requestApi(info, '/state', 'GET')) {
      if (open) openBrowser(info.url);
      return { info, reused: false, liveFile };
    }
    await sleep(POLL_INTERVAL_MS);
  }

  try { process.kill(child.pid, 'SIGTERM'); } catch {}
  throw new Error(`画布后台服务启动超时：${readLogTail(daemonLog)}`);
}

export async function stopDaemon(graphPath) {
  const liveFile = liveFileFor(graphPath);
  const info = readJsonQuiet(liveFile);
  if (!info) return false;
  const ok = await requestApi(info, '/shutdown', 'POST');
  await sleep(100);
  try { if (existsSync(liveFile)) unlinkSync(liveFile); } catch {}
  return ok;
}
