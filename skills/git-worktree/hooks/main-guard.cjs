#!/usr/bin/env node
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { extractPatchTargets, extractWriteTargets } = require("../../test-discipline/hooks/core.cjs");

/* L3-L6 -- 主工作树写前拦截门禁（Claude / Codex / Pi 共享核心）
 * COORD: repo://skills/git-worktree/hooks/main-guard.cjs
 * IN: stdin 为 Claude/Codex PreToolUse JSON（tool_name、tool_input、cwd）；Pi 经 evaluateToolCall 复用同一核心。
 * OUT: 命中主工作树 main/master 的源码写入、apply_patch、变异 git 命令或裸 git worktree add 时，输出 permissionDecision=deny 并退出码 2；其余放行并退出码 0。
 * INVARIANT: 写入目标与补丁路径解析复用 repo://skills/test-discipline/hooks/core.cjs 的 extractWriteTargets / extractPatchTargets。
 * INVARIANT: git 目标树按 cd、shell 变量与 -C 逐段推演，heredoc 正文不当命令；cd 到不存在目录不改变目标，未知变量按字面解析。
 * INVARIANT: 放行 linked worktree 写入、/tmp 与 /dev/null 重定向、worktree.sh、只读查询与 git merge --ff-only / fetch / pull --ff-only。
 * FAIL: stdin 非法或非 Git 仓库时静默放行，不阻断无关工具；主树判定只看实时 git common-dir 与 HEAD 分支。
 * TEST: repo://skills/git-worktree/tests/main-guard.test.cjs
 */

const FILE_WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const WORKTREE_SCRIPT = /(?:^|[;&|]\s*)(?:bash\s+)?[^\n]*worktree\.sh\b/;
const GIT_MUTATE_SUBCMD = /^(?:commit|add|stash|cherry-pick|apply|am|rm|mv|revert|rebase)$/;

function realPathSafe(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    const parent = path.dirname(target);
    if (parent === target) return target;
    return path.join(realPathSafe(parent), path.basename(target));
  }
}

function isWithin(root, target) {
  const rel = path.relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function mainWorktreeInfo(dir) {
  if (!dir) return null;
  let probe = dir;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    probe = parent;
  }
  try {
    const commonDir = execFileSync("git", ["-C", probe, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const mainRoot = realPathSafe(path.dirname(commonDir));
    const mainBranch = execFileSync("git", ["-C", mainRoot, "symbolic-ref", "--quiet", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return { mainRoot, mainBranch };
  } catch {
    return null;
  }
}

function isProtectedMain(info) {
  return Boolean(info && (info.mainBranch === "main" || info.mainBranch === "master"));
}

function splitSegments(command) {
  return command.split(/\s*(?:&&|\|\||;|\n)\s*/).filter(Boolean);
}

function stripQuotes(token) {
  if (!token || token.length < 2) return token;
  if ((token.startsWith("'") && token.endsWith("'")) || (token.startsWith("\"") && token.endsWith("\""))) {
    return token.slice(1, -1);
  }
  return token;
}

function stripHeredocBodies(command) {
  const kept = [];
  let terminator = null;
  for (const line of command.split("\n")) {
    if (terminator) {
      if (line.trim() === terminator) terminator = null;
      continue;
    }
    kept.push(line);
    const opener = line.match(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1/);
    if (opener) terminator = opener[2];
  }
  return kept.join("\n");
}

function expandWord(token, vars) {
  return stripQuotes(token)
    .replace(/^~(?=\/|$)/, os.homedir())
    .replace(/\$\{(\w+)\}|\$(\w+)/g, (raw, braced, bare) => vars[braced || bare] ?? process.env[braced || bare] ?? raw);
}

function gitCommandViolation(command, cwd) {
  const vars = {};
  let dir = cwd;
  for (const segment of splitSegments(stripHeredocBodies(command))) {
    if (WORKTREE_SCRIPT.test(segment)) continue;
    const tokens = segment.trim().split(/\s+/);
    if (tokens[0] === "export") tokens.shift();
    const assign = tokens.length === 1 && tokens[0].match(/^([A-Za-z_]\w*)=(.*)$/);
    if (assign) {
      vars[assign[1]] = expandWord(assign[2], vars);
      continue;
    }
    if (tokens[0] === "cd" && tokens[1]) {
      const next = path.resolve(dir, expandWord(tokens[1], vars));
      if (fs.existsSync(next)) dir = next;
      continue;
    }
    if (tokens[0] !== "git") continue;
    let targetDir = dir;
    let idx = 1;
    while (idx < tokens.length && tokens[idx].startsWith("-")) {
      if (tokens[idx] === "-C" && tokens[idx + 1]) {
        targetDir = path.resolve(dir, expandWord(tokens[idx + 1], vars));
        idx += 2;
        continue;
      }
      if (tokens[idx].startsWith("-C") && tokens[idx].length > 2) {
        targetDir = path.resolve(dir, expandWord(tokens[idx].slice(2), vars));
        idx += 1;
        continue;
      }
      idx += 1;
    }
    const sub = tokens[idx] || "";
    const rest = tokens.slice(idx + 1);
    const info = mainWorktreeInfo(targetDir);
    if (!isProtectedMain(info)) continue;
    if (sub === "worktree" && rest[0] === "add") {
      return `主工作树 (${info.mainBranch}) 所在仓库禁止直接执行 git worktree add；请改用 bash ~/.agents/skills/git-worktree/scripts/worktree.sh new <type>/<scope>`;
    }
    if (!isWithin(info.mainRoot, realPathSafe(targetDir))) continue;

    if (GIT_MUTATE_SUBCMD.test(sub)) {
      return `主工作树 (${info.mainBranch}) 禁止直接执行 git ${sub}`;
    }
    if (sub === "checkout" && rest.some((arg) => arg === "-b" || arg === "-B")) {
      return `主工作树 (${info.mainBranch}) 禁止切建新分支`;
    }
    if (sub === "switch" && rest.some((arg) => arg === "-c" || arg === "-C")) {
      return `主工作树 (${info.mainBranch}) 禁止切建新分支`;
    }
    if (sub === "reset" && rest.includes("--hard")) {
      return `主工作树 (${info.mainBranch}) 禁止执行 git reset --hard`;
    }
  }
  return null;
}

function checkTargetPaths(rawTargets, cwd, sourceLabel) {
  for (const rawTarget of rawTargets) {
    if (!rawTarget || rawTarget === "/dev/null" || rawTarget.startsWith("/tmp/")) continue;
    const absTarget = realPathSafe(path.resolve(cwd, rawTarget));
    const info = mainWorktreeInfo(path.dirname(absTarget));
    if (isProtectedMain(info) && isWithin(info.mainRoot, absTarget)) {
      return `禁止${sourceLabel}向主工作树 (${info.mainBranch}) 写入 ${path.relative(info.mainRoot, absTarget) || "."}；请先用 worktree.sh new <type>/<scope> 建任务树。`;
    }
  }
  return null;
}

function checkShellCommand(command, cwd, syntax = "shell") {
  if (typeof command !== "string" || !command.trim()) return null;
  if (syntax === "shell" && WORKTREE_SCRIPT.test(command)) return null;
  if (syntax === "shell") {
    const gitReason = gitCommandViolation(command, cwd);
    if (gitReason) return `${gitReason}；主工作树仅用于集成，请在 Linked Worktree 中操作。`;
  }
  return checkTargetPaths(extractWriteTargets(command, syntax), cwd, syntax === "codemode" ? "经 codemode " : "经 Bash ");
}

function evaluateEvent(event) {
  if (!event || event.hook_event_name !== "PreToolUse") return null;
  const tool = event.tool_name;
  const input = event.tool_input || {};
  const cwd = event.cwd || process.cwd();

  if (FILE_WRITE_TOOLS.has(tool)) {
    const rawTarget = input.file_path || input.notebook_path;
    return rawTarget ? checkTargetPaths([rawTarget], cwd, "直接") : null;
  }

  if (tool === "apply_patch") {
    const patch = typeof input.command === "string" ? input.command : (typeof input.patch === "string" ? input.patch : "");
    return patch ? checkTargetPaths(extractPatchTargets(patch), cwd, "经 apply_patch ") : null;
  }

  if (tool === "Bash") {
    return checkShellCommand(input.command, cwd, "shell");
  }

  return null;
}

function evaluateToolCall({ toolName, input = {}, cwd = process.cwd() } = {}) {
  if (toolName === "write" || toolName === "edit") {
    return typeof input.path === "string" ? checkTargetPaths([input.path], cwd, "直接") : null;
  }
  if (toolName === "bash") return checkShellCommand(input.command, cwd, "shell");
  if (toolName === "codemode") return checkShellCommand(input.code, cwd, "codemode");
  return null;
}

function main() {
  const raw = fs.readFileSync(0, "utf8").trim();
  if (!raw) return;
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }
  const reason = evaluateEvent(event);
  if (!reason) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  }));
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

if (require.main === module) main();

module.exports = { evaluateEvent, evaluateToolCall };
