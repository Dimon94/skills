// ==========================================================================
// smyw 后台守护启动、HTTP 探活与幂等复用
// ==========================================================================
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { loadPlan } from './lib.mjs';

const PROBE_TIMEOUT_MS = 1500;

// 正在运行的服务与磁盘上的 smyw 代码不同即为 Version Skew，复用前必须换新进程。
export const codeVersion = (() => {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const hash = createHash('sha256');
  for (const dir of ['scripts', 'assets']) {
    for (const name of readdirSync(join(root, dir)).sort()) {
      if (/\.(mjs|cjs|js|css|html)$/.test(name)) hash.update(name).update(readFileSync(join(root, dir, name)));
    }
  }
  return hash.digest('hex').slice(0, 16);
})();
const START_TIMEOUT_MS = 8000;
const POLL_INTERVAL_MS = 80;

function sleep(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

function readJsonQuiet(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

function readLogTail(file, maxChars = 800) {
  if (!existsSync(file)) return '';
  try { return readFileSync(file, 'utf8').slice(-maxChars).trim(); } catch { return ''; }
}

function requestApi(info, apiPath, method = 'GET') {
  if (!info || !info.url || !info.token) return Promise.resolve(false);
  return new Promise((res) => {
    let url;
    try { url = new URL('/__smyw/api' + apiPath, info.url); } catch { return res(false); }
    const fn = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = fn({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: { 'X-SMYW-Token': info.token },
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

export function probeLiveInfo(info) {
  return requestApi(info, '/state', 'GET');
}

function matchesConfig(info, { target, driver, port }) {
  const sameTarget = (info.target || '') === target;
  const sameDriver = (info.driver || 'manual') === driver;
  const samePort = !port || Number(info.port) === Number(port);
  return sameTarget && sameDriver && samePort;
}

async function prepareLiveFile(liveFile, desired) {
  const existing = readJsonQuiet(liveFile);
  if (!existing) return { port: desired.port };
  if (await probeLiveInfo(existing)) {
    if (matchesConfig(existing, desired)) {
      if (existing.codeVersion === codeVersion) return { reused: existing };
      desired = { ...desired, port: desired.port || Number(existing.port) };
    }
    await requestApi(existing, '/shutdown', 'POST');
    await sleep(150);
  }
  try { if (existsSync(liveFile)) unlinkSync(liveFile); } catch {}
  return { port: desired.port };
}

function stripDaemonFlags(rawArgs) {
  return rawArgs.filter((a) => a !== '--daemon' && a !== '-d' && a !== '--open');
}

export async function startDaemon({ scriptPath, planPath, adapter, target, port, driver, rawArgs }) {
  const loaded = loadPlan(planPath, { readLegacy: true, adapter });
  if (loaded.errors.length) {
    throw new Error('审阅输入校验失败：\n' + loaded.errors.map((e) => '  ✖ ' + e).join('\n'));
  }

  const planDir = loaded.planDir;
  const liveFile = join(planDir, '.live.json');
  const daemonLog = join(planDir, '.live-daemon.log');
  const desired = {
    target: target || '',
    driver: ['queue', 'claude'].includes(driver) ? driver : 'manual',
    port: Number(port) || 0
  };

  const { reused, port: bindPort } = await prepareLiveFile(liveFile, desired);
  if (reused) return { info: reused, reused: true, liveFile, daemonLog };
  const args = stripDaemonFlags(rawArgs).filter((a, i, all) => !['--port', '-p'].includes(a) && !['--port', '-p'].includes(all[i - 1]));

  const logFd = openSync(daemonLog, 'w');
  let child;
  try {
    child = spawn(process.execPath, [scriptPath, ...args, '--port', String(bindPort)], {
      detached: true,
      stdio: ['ignore', logFd, logFd]
    });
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
      const tail = readLogTail(daemonLog);
      throw new Error(`smyw 后台服务启动失败（exit ${exitCode}），日志：${daemonLog}${tail ? '\n' + tail : ''}`);
    }
    const info = readJsonQuiet(liveFile);
    if (info && info.pid === child.pid && await probeLiveInfo(info)) {
      return { info, reused: false, liveFile, daemonLog };
    }
    await sleep(POLL_INTERVAL_MS);
  }

  try { process.kill(child.pid, 'SIGTERM'); } catch {}
  const tail = readLogTail(daemonLog);
  throw new Error(`smyw 后台服务启动超时，未通过 HTTP 探活，日志：${daemonLog}${tail ? '\n' + tail : ''}`);
}
