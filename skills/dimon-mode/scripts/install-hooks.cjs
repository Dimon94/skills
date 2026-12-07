#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { run } = require("../../test-discipline/scripts/install-hooks.cjs");

/* L3-L6 -- dimon-mode hook 安装边界
 * COORD: repo://skills/dimon-mode/scripts/install-hooks.cjs
 * PARAM: 无参数安装；--check 只读；--uninstall 卸载。CLAUDE_SETTINGS 覆盖 ~/.claude/settings.json。
 * OUT: 只注册 Claude PreToolUse（Agent|Task|mcp__t3-code__delegate_task）；Codex 派发工具的 hook 支持 Unknown，不注册。
 * INVARIANT: 注册、认领、备份与原子写入复用 repo://skills/test-discipline/scripts/install-hooks.cjs 的 run()。
 * TEST: repo://skills/dimon-mode/tests/model-roles.test.cjs
 */

const entry = fs.realpathSync(path.resolve(__dirname, "../hooks/model-roles.cjs"));
const hook = { type: "command", command: `node '${entry.replaceAll("'", "'\\''")}'`, timeout: 5 };
run({
  name: "dimon-mode",
  entry: "/dimon-mode/hooks/model-roles.cjs",
  targets: [{
    name: "Claude",
    file: path.resolve(process.env.CLAUDE_SETTINGS || path.join(os.homedir(), ".claude/settings.json")),
    groups: { PreToolUse: [{ matcher: "Agent|Task|mcp__t3-code__delegate_task", hooks: [hook] }] },
  }],
}, process.argv.slice(2));
