import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Pi 的 import.meta.url 保留 symlink 入口，必须先解析真实文件再加载相邻核心。
const require = createRequire(realpathSync(fileURLToPath(import.meta.url)));
const { evaluateToolCall } = require("./main-guard.cjs");

/* L3-L6 -- Pi 主工作树写前拦截扩展
 * COORD: repo://skills/git-worktree/hooks/pi-guard.js
 * IN: Pi tool_call 事件（edit/write input.path、bash input.command、codemode input.code 与 ctx.cwd）。
 * OUT: 命中主工作树 main/master 写入或变异命令时返回 { block: true, reason } 阻断执行；其余返回 undefined。
 * PARAM: GIT_WORKTREE_GUARD，加载时读一次；仅值 0 关闭，默认启用。
 * TEST: repo://skills/git-worktree/tests/main-guard.test.cjs
 */
export default function register(pi) {
  if (process.env.GIT_WORKTREE_GUARD === "0") return;
  pi.on("tool_call", (event, ctx) => {
    const reason = evaluateToolCall({
      toolName: event.toolName,
      input: event.input,
      cwd: ctx?.cwd || process.cwd(),
    });
    if (!reason) return undefined;
    return { block: true, reason };
  });
}
