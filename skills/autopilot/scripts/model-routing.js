'use strict';

// L3-L6: Model Config 解析 work（含模型组与 fallbacks）、catalog 并校验 review 矩阵；本 Adapter 只生成 T3 参数。
// model/catalog/plan 每次现读配置。缺项或缺少 T3 provider 映射时失败，不能生成继承父模型的调用。
// TEST: node --test skills/autopilot/tests/autopilot.test.js

const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROVIDERS = {
  claude: { instance: 'claudeAgent', effortKey: 'effort', prefix: '/' },
  codex: { instance: 'codex', effortKey: 'reasoningEffort', prefix: '$' },
  antigravity: { instance: 'antigravity', effortKey: 'thought_level', prefix: '/' },
  pi: { instance: 'pi', effortKey: 'thinking', prefix: '/' },
};

function configPath(env = process.env) {
  return env.AUTOPILOT_MODEL_ROLES || path.join(os.homedir(), '.config', 'delivery-pipeline', 'model-roles.json');
}

function runSetup(args) {
  const script = path.join(os.homedir(), '.agents', 'skills', 'delivery-pipeline-setup', 'scripts', 'model_config.py');
  const result = spawnSync('python3', [script, ...args], { encoding: 'utf8' });
  if (result.status !== 0) {
    const detail = result.error?.message || (result.stdout || result.stderr || '').trim();
    throw new Error(`模型配置解析失败（${args[1]}）：${detail}；请运行 delivery-pipeline-setup 核对`);
  }
  return JSON.parse(result.stdout);
}

function resolveConfiguredRole(key, env) {
  const config = configPath(env);
  const [kind, task, axis] = key.split('.');
  if (kind === 'work') {
    return runSetup(['resolve', config, task]);
  }
  const snapshot = runSetup(['show', config]);
  if (!snapshot.validation.valid) {
    throw new Error(`模型配置 ${config}：${snapshot.file_state} ${snapshot.validation.errors.join('；')}；请运行 delivery-pipeline-setup 核对`);
  }
  return snapshot.config.review[task][axis] || (axis === 'verifier' ? snapshot.config.review[task].spec : undefined);
}

function readConfiguredCatalog(env) {
  const config = configPath(env);
  const items = runSetup(['catalog', config]);
  if (!Array.isArray(items) || items.some(item => !item || typeof item.id !== 'string' || !item.id)) {
    throw new Error(`模型配置 ${config} catalog 格式无效；请运行 delivery-pipeline-setup 核对`);
  }
  return items;
}

function configKey(flags, taskDefault, reviewRequired = false) {
  const { task, 'review-scope': scope, axis } = flags;
  if (reviewRequired || scope || axis) {
    if (task || !['implementation', 'whole-change'].includes(scope) || !['standards', 'spec', 'verifier'].includes(axis)) {
      throw new Error('审查派发需要 --review-scope <implementation|whole-change> 和 --axis <standards|spec|verifier>');
    }
    return `review.${scope}.${axis}`;
  }
  const chosen = task || taskDefault;
  if (typeof chosen !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(chosen)) {
    throw new Error('模型路由需要显式 --task <任务类型>');
  }
  return `work.${chosen}`;
}

function buildLaunchTarget(key, triple, launch, label = key) {
  const { agent, model, effort } = triple;
  const provider = Object.hasOwn(PROVIDERS, agent) && PROVIDERS[agent];
  if (!provider) throw new Error(`模型配置 ${label} 的 agent "${agent}" 没有 T3 provider 映射`);
  const options = { [provider.effortKey]: effort };
  const launch_args = launch === 'top'
    ? { modelSelection: { provider: provider.instance, instanceId: provider.instance, model, options } }
    : { target: { providerInstanceId: provider.instance, model, options }, runtimeMode: 'inherit' };
  return { model_route: { key, agent, model, effort }, skill_prefix: provider.prefix, launch_args };
}

function dispatchModel(key, role, launch) {
  if (!role) throw new Error(`模型配置缺少 ${key}`);
  const primary = buildLaunchTarget(key, role, launch);
  const rawFallbacks = Array.isArray(role.recovery_plan?.fallbacks)
    ? role.recovery_plan.fallbacks
    : (Array.isArray(role.fallbacks) ? role.fallbacks : []);
  const fallbacks = rawFallbacks.map((fb, idx) => buildLaunchTarget(key, fb, launch, `${key}.fallbacks[${idx}]`));
  return { ...primary, fallbacks };
}

function assertDispatchedModel(route, child) {
  const expected = `${PROVIDERS[route.agent].instance}/${route.model}`;
  const actual = `${child.providerInstanceId || 'Unknown'}/${child.model || 'Unknown'}`;
  if (actual !== expected) throw new Error(`${route.key} 预期 ${expected}，线程读回 ${actual}；请用计划的 launch_args 启动`);
}

// 子线程权限必须继承总控；收窄模式会在无人值守时停在审批上。
const RUNTIME_RANK = ['approval-required', 'auto-accept-edits', 'auto', 'full-access'];

function assertInheritedRuntime(owner, child) {
  const want = RUNTIME_RANK.indexOf(owner.runtimeMode);
  const got = RUNTIME_RANK.indexOf(child.runtimeMode);
  if (want < 0 || got < 0 || got < want) {
    throw new Error(`子线程权限 ${child.runtimeMode || 'Unknown'} 低于总控 ${owner.runtimeMode || 'Unknown'}；用 plan.launch_args 原样启动（runtimeMode: inherit），不要显式降级`);
  }
}

module.exports = { assertInheritedRuntime, resolveConfiguredRole, readConfiguredCatalog, configKey, dispatchModel, assertDispatchedModel };
