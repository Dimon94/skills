'use strict';

// ============================================================================
// L3-L6 Contract: herdr-autopilot 后端选择与配置（tui | core）
// - COORD: skills/herdr-autopilot/scripts/backend.js
// - Owns: backend 校验、config.json 读写（全局 default_backend 与按仓库覆盖）、
//   运行时探测与确定性解析顺序。
// - 解析优先级（新入队 lane）：
//   1. CLI --backend 或 env HERDR_AUTOPILOT_BACKEND
//   2. 同 Epic 已活跃 lane 的 backend（若与显式指定冲突则 fail-close）
//   3. config.json 的 projects[canonicalRepo] → default_backend
//   4. 运行时探测：仅 tui 在跑选 tui，仅 core 在跑选 core；双跑或零跑均 fail-close。
// - 已登记 lane 始终使用账本中 lane.backend（旧账本缺省按 tui 兼容）。
// - TEST: node --test skills/herdr-autopilot/tests/autopilot.test.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { canonicalPath } = require('./closeout.js');

const VALID_BACKENDS = new Set(['tui', 'core']);
const DEFAULT_BACKEND = 'tui';

function validateBackend(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!VALID_BACKENDS.has(normalized)) {
    throw new Error(`invalid backend "${value}"; allowed: tui, core`);
  }
  return normalized;
}

function laneBackend(lane) {
  return lane?.backend ? validateBackend(lane.backend) : DEFAULT_BACKEND;
}

function defaultConfigPath(ledgerPath) {
  return path.join(path.dirname(ledgerPath), 'config.json');
}

function loadConfig(configPath) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { version: 1, default_backend: null, projects: {} };
  }
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`corrupt config at ${configPath}`);
  }
  const defaultBackend = parsed.default_backend ? validateBackend(parsed.default_backend) : null;
  const projects = {};
  if (parsed.projects && typeof parsed.projects === 'object') {
    for (const [repo, backend] of Object.entries(parsed.projects)) {
      projects[canonicalPath(repo) || repo] = validateBackend(backend);
    }
  }
  return { version: 1, default_backend: defaultBackend, projects };
}

function saveConfig(configPath, config) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tmpPath = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, configPath);
}

function setBackendConfig(configPath, { backend, repo } = {}) {
  const valid = validateBackend(backend);
  const config = loadConfig(configPath);
  if (repo) {
    const key = canonicalPath(repo);
    if (!key) throw new Error(`invalid --repo "${repo}"`);
    config.projects[key] = valid;
  } else {
    config.default_backend = valid;
  }
  saveConfig(configPath, config);
  return { config_path: configPath, ...config };
}

function commandRunning(bin, args) {
  const res = spawnSync(bin, args, { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'] });
  return !res.error && res.status === 0;
}

function detectRunningBackends() {
  const running = [];
  if (commandRunning('herdr', ['status', 'server'])) running.push('tui');
  if (commandRunning('hc', ['server', 'status'])) running.push('core');
  return running;
}

function resolveBackend({ flag, env = process.env, epicBackend = null, repo = null, configPath = null, probe = detectRunningBackends }) {
  const explicitRaw = flag || env.HERDR_AUTOPILOT_BACKEND || null;
  const explicit = explicitRaw ? validateBackend(explicitRaw) : null;
  if (explicit && epicBackend && explicit !== epicBackend) {
    throw new Error(`Epic 已有活跃 lane 运行在 "${epicBackend}"，拒绝用 --backend ${explicit} 拆散同一 Epic`);
  }
  if (explicit) return { backend: explicit, source: flag ? 'flag' : 'env' };
  if (epicBackend) return { backend: validateBackend(epicBackend), source: 'epic' };

  const config = loadConfig(configPath);
  const repoKey = canonicalPath(repo);
  if (repoKey && config.projects[repoKey]) {
    return { backend: config.projects[repoKey], source: 'project_config' };
  }
  if (config.default_backend) {
    return { backend: config.default_backend, source: 'default_config' };
  }

  const running = probe();
  if (running.length === 1) return { backend: running[0], source: 'auto_probe' };
  if (running.length > 1) {
    throw new Error(
      `本机同时运行了多个后端（${running.join(', ')}），请显式传 --backend tui|core，或运行 config --backend <tui|core> [--repo <path>] 设默认`
    );
  }
  throw new Error(
    '未检测到运行中的 Herdr TUI（herdr）或 Core（hc）；请先启动对应服务，或显式传 --backend tui|core'
  );
}

module.exports = {
  VALID_BACKENDS,
  DEFAULT_BACKEND,
  validateBackend,
  laneBackend,
  defaultConfigPath,
  loadConfig,
  saveConfig,
  setBackendConfig,
  detectRunningBackends,
  resolveBackend,
};
