#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/* L3-L6 -- 派发前注入 model-roles
 * COORD: repo://skills/dimon-mode/hooks/model-roles.cjs
 * IN: stdin 为 Claude PreToolUse JSON；只处理 Agent 与 delegate_task 派发。
 * PARAM: MODEL_ROLES 覆盖 ~/.config/delivery-pipeline/model-roles.json。
 * OUT: additionalContext 列出 work.<类型> 与 review.<阶段>.<轴> 的 agent/model/effort。
 * OUT: 配置缺失时提示跑 /delivery-pipeline-setup；其他事件静默退出 0。
 * INVARIANT: 只追加上下文；不输出权限决定，不改写派发参数，不用退出码 2。
 * FAIL: stdin 或配置不是合法 JSON 时写 stderr 并退出 1（宿主视为非阻断错误）。
 * TEST: repo://skills/dimon-mode/tests/model-roles.test.cjs
 */

const SPAWN = /^(Agent|Task|mcp__t3-code__delegate_task)$/;

function route(r) {
  return `${r.agent}/${r.model}/${r.effort}`;
}

function lines(roles) {
  const work = Object.entries(roles.work || {}).map(([type, r]) => `- work.${type}（${r.label || type}）→ ${route(r)}`);
  const review = Object.entries(roles.review || {}).flatMap(([stage, axes]) =>
    Object.entries(axes).map(([axis, r]) => `- review.${stage}.${axis} → ${route(r)}`));
  return [...work, ...review];
}

function context(file) {
  if (!fs.existsSync(file)) return `[dimon-mode] 未找到 ${file}；先跑 /delivery-pipeline-setup，再按任务类型选模型。`;
  const roles = JSON.parse(fs.readFileSync(file, "utf8"));
  return ["[dimon-mode] 派发前按任务类型选模型（来源 model-roles.json）：", ...lines(roles),
    "用户点名的模型优先；宿主不支持该 agent 时说明并按 fallbacks/candidates 退。"].join("\n");
}

const event = JSON.parse(fs.readFileSync(0, "utf8"));
if (event.hook_event_name === "PreToolUse" && SPAWN.test(event.tool_name)) {
  const file = process.env.MODEL_ROLES || path.join(os.homedir(), ".config/delivery-pipeline/model-roles.json");
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: context(file) } }));
}
