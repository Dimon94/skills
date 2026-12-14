const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const skillDir = path.resolve(__dirname, "..");
const hookScript = path.join(skillDir, "hooks/main-guard.cjs");
const installerScript = path.join(skillDir, "scripts/install-hooks.cjs");
const worktreeScript = path.join(skillDir, "scripts/worktree.sh");

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function makeFixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wt-guard-")));
  const main = path.join(dir, "app");
  fs.mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  git(main, "config", "user.email", "t@t");
  git(main, "config", "user.name", "t");
  fs.writeFileSync(path.join(main, "a.txt"), "a\n");
  git(main, "add", ".");
  git(main, "commit", "-qm", "init");
  const wt = execFileSync("bash", [worktreeScript, "new", "feat/work"], { cwd: main, encoding: "utf8" }).trim();
  return { dir, main, wt };
}

function runGuard(event) {
  return spawnSync(process.execPath, [hookScript], {
    input: JSON.stringify(event),
    encoding: "utf8",
  });
}

test("PreToolUse 阻断主工作树 Write/Edit 与 Bash 写入/变异逃逸", () => {
  const { main, wt } = makeFixture();
  const denyEvents = [
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Write", tool_input: { file_path: "a.txt" } },
    { hook_event_name: "PreToolUse", cwd: wt, tool_name: "Edit", tool_input: { file_path: path.join(main, "a.txt") } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "echo hi > a.txt" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "sed -i '' 's/a/b/' a.txt" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "node -e \"fs.writeFileSync('a.txt','x')\"" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git checkout -b feat/bad" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git add a.txt && git commit -m bad" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git stash" } },
    { hook_event_name: "PreToolUse", cwd: wt, tool_name: "Bash", tool_input: { command: `git -C '${main}' commit -m bad` } },
  ];

  for (const ev of denyEvents) {
    const res = runGuard(ev);
    assert.equal(res.status, 2, `expected deny for ${JSON.stringify(ev.tool_input)}`);
    const payload = JSON.parse(res.stdout);
    assert.equal(payload.hookSpecificOutput.permissionDecision, "deny");
    assert.match(payload.hookSpecificOutput.permissionDecisionReason, /主工作树/);
  }
});

test("PreToolUse 放行 Linked Worktree 写入与主树只读/快进/worktree.sh 命令", () => {
  const { main, wt } = makeFixture();
  const allowEvents = [
    { hook_event_name: "PreToolUse", cwd: wt, tool_name: "Write", tool_input: { file_path: "a.txt" } },
    { hook_event_name: "PreToolUse", cwd: wt, tool_name: "Bash", tool_input: { command: "echo hi > a.txt && git add a.txt && git commit -m ok" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git status --short" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git fetch origin && git merge --ff-only origin/main" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: `git -C '${wt}' commit -m ok` } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: `bash '${worktreeScript}' new feat/next` } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git diff > /tmp/task.patch" } },
  ];

  for (const ev of allowEvents) {
    const res = runGuard(ev);
    assert.equal(res.status, 0, `unexpected deny for ${JSON.stringify(ev.tool_input)}: ${res.stderr}`);
    assert.equal(res.stdout, "");
  }
});

test("install-hooks.cjs 幂等安装、--check 与 --uninstall 并保留他人配置", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wt-install-"));
  const settings = path.join(dir, "settings.json");
  fs.writeFileSync(settings, JSON.stringify({
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "other" }] }] },
  }));
  const env = { ...process.env, CLAUDE_SETTINGS: settings };

  const install = spawnSync(process.execPath, [installerScript], { env, encoding: "utf8" });
  assert.equal(install.status, 0, install.stderr);
  const check = spawnSync(process.execPath, [installerScript, "--check"], { env, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);

  const installed = JSON.parse(fs.readFileSync(settings, "utf8")).hooks.PreToolUse;
  assert.equal(installed.length, 2);

  const uninstall = spawnSync(process.execPath, [installerScript, "--uninstall"], { env, encoding: "utf8" });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  const after = JSON.parse(fs.readFileSync(settings, "utf8")).hooks.PreToolUse;
  assert.deepEqual(after.map((g) => g.matcher), ["Bash"]);
});
