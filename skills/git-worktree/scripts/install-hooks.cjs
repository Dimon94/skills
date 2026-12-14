#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { run } = require("../../test-discipline/scripts/install-hooks.cjs");

/* L3-L6 -- git-worktree 多宿主主树写拦截安装边界（Claude / Codex / Pi）
 * COORD: repo://skills/git-worktree/scripts/install-hooks.cjs
 * PARAM: 无参数安装；--check 只读；--uninstall 卸载。
 * PARAM: CLAUDE_SETTINGS / CODEX_HOOKS / PI_EXTENSIONS_DIR 覆盖默认用户配置路径。
 * OUT: 注册 Claude PreToolUse（Write|Edit|MultiEdit|NotebookEdit|Bash）、Codex PreToolUse（apply_patch|Bash）与 Pi 扩展 symlink（git-worktree-guard.js）。
 * INVARIANT: 写用户全局配置前须取得用户明确授权；卸载只清理本 Skill 条目，保留他人配置。
 * TEST: repo://skills/git-worktree/tests/main-guard.test.cjs
 */

const hooksDir = fs.realpathSync(path.resolve(__dirname, "../hooks"));
const entry = path.join(hooksDir, "main-guard.cjs");
const hook = { type: "command", command: `node '${entry.replaceAll("'", "'\\''")}'`, timeout: 5 };

run({
  name: "git-worktree",
  entry: "/git-worktree/hooks/main-guard.cjs",
  targets: [
    {
      name: "Claude",
      file: path.resolve(process.env.CLAUDE_SETTINGS || path.join(os.homedir(), ".claude/settings.json")),
      groups: { PreToolUse: [{ matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash", hooks: [hook] }] },
    },
    {
      name: "Codex",
      file: path.resolve(process.env.CODEX_HOOKS || path.join(os.homedir(), ".codex/hooks.json")),
      groups: { PreToolUse: [{ matcher: "apply_patch|Bash", hooks: [hook] }] },
    },
    {
      name: "Pi",
      file: path.resolve(process.env.PI_EXTENSIONS_DIR || path.join(os.homedir(), ".pi/agent/extensions"), "git-worktree-guard.js"),
      source: path.join(hooksDir, "pi-guard.js"),
    },
  ],
  note: "Codex：请在 /hooks 中信任 git-worktree 条目\n",
}, process.argv.slice(2));
