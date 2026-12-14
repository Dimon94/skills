#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { run } = require("../../test-discipline/scripts/install-hooks.cjs");

/* L3-L6 -- git-worktree 主树写拦截 hook 安装边界
 * COORD: repo://skills/git-worktree/scripts/install-hooks.cjs
 * PARAM: 无参数安装；--check 只读；--uninstall 卸载。CLAUDE_SETTINGS 覆盖 ~/.claude/settings.json。
 * OUT: 注册 Claude PreToolUse（Write|Edit|MultiEdit|NotebookEdit|Bash）；复用 test-discipline 的 run()。
 * INVARIANT: 写用户全局配置前须取得用户明确授权；卸载只清理本 Skill 条目，保留他人配置。
 * TEST: repo://skills/git-worktree/tests/main-guard.test.cjs
 */

const entry = fs.realpathSync(path.resolve(__dirname, "../hooks/main-guard.cjs"));
const hook = { type: "command", command: `node '${entry.replaceAll("'", "'\\''")}'`, timeout: 5 };
run({
  name: "git-worktree",
  entry: "/git-worktree/hooks/main-guard.cjs",
  targets: [{
    name: "Claude",
    file: path.resolve(process.env.CLAUDE_SETTINGS || path.join(os.homedir(), ".claude/settings.json")),
    groups: { PreToolUse: [{ matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash", hooks: [hook] }] },
  }],
}, process.argv.slice(2));
