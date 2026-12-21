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
    {
      hook_event_name: "PreToolUse",
      cwd: main,
      tool_name: "Bash",
      tool_input: {
        command: `git fetch origin main && git worktree add -b feat/dd-870-keyword-discovery '${main}-dd-870' origin/main`,
      },
    },
    {
      hook_event_name: "PreToolUse",
      cwd: wt,
      tool_name: "Bash",
      tool_input: { command: `git worktree add -b feat/escape '${main}-escape' main` },
    },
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
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git worktree list --porcelain" } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: `git worktree remove '${wt}'` } },
    { hook_event_name: "PreToolUse", cwd: main, tool_name: "Bash", tool_input: { command: "git diff > /tmp/task.patch" } },
  ];

  for (const ev of allowEvents) {
    const res = runGuard(ev);
    assert.equal(res.status, 0, `unexpected deny for ${JSON.stringify(ev.tool_input)}: ${res.stderr}`);
    assert.equal(res.stdout, "");
  }
});

test("git 门禁跟随 cd 与 shell 变量判定目标树，heredoc 正文不当命令（2026-12-21 误拦回放）", () => {
  const { main, wt } = makeFixture();
  const bash = (cwd, command) => runGuard({ hook_event_name: "PreToolUse", cwd, tool_name: "Bash", tool_input: { command } });
  const allow = [
    `cd ${wt} && git add a.txt && git commit -q -F - <<'EOF'\nfix: msg\n\nbody line\nEOF\ngit log --oneline -1`,
    `cd "${wt}" && git fetch -q origin; git add a.txt`,
    `W=${wt}; git -C $W add a.txt && git -C "$W" commit -m ok && git -C \${W} log -1`,
    `export W=${wt} && cd $W && git add a.txt`,
    `cat >> ${wt}/t.js <<'EOF'\nfoo && git add a.txt\nEOF`,
  ];
  for (const command of allow) assert.equal(bash(main, command).status, 0, `expected allow: ${command}`);

  const deny = [
    `cd ${wt} && cd ${main} && git add a.txt`,
    `W=${main}; git -C $W commit -m bad`,
    `cd ${wt}/missing; git add a.txt`,
    `git -C $UNSET add a.txt`,
  ];
  for (const command of deny) assert.equal(bash(main, command).status, 2, `expected deny: ${command}`);
  assert.equal(bash(wt, `cd ${main} && git commit -m bad`).status, 2);
});

test("Codex PreToolUse 阻断主工作树 apply_patch 并放行 Linked Worktree apply_patch", () => {
  const { main, wt } = makeFixture();
  const patchMain = [
    "*** Begin Patch",
    "*** Update File: a.txt",
    "@@",
    "-a",
    "+b",
    "*** End Patch",
  ].join("\n");

  const denied = runGuard({
    hook_event_name: "PreToolUse",
    cwd: main,
    tool_name: "apply_patch",
    tool_input: { command: patchMain },
  });
  assert.equal(denied.status, 2);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, "deny");

  const allowed = runGuard({
    hook_event_name: "PreToolUse",
    cwd: wt,
    tool_name: "apply_patch",
    tool_input: { command: patchMain },
  });
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stdout, "");
});

test("Pi 扩展在 tool_call 阻断主工作树 write/edit/bash/codemode 并支持 GIT_WORKTREE_GUARD=0", async () => {
  const { main, wt } = makeFixture();
  const piMod = await import(path.join(skillDir, "hooks/pi-guard.js"));
  const handlers = {};
  piMod.default({ on: (ev, fn) => { handlers[ev] = fn; } });
  assert.equal(typeof handlers.tool_call, "function");

  const denyWrite = handlers.tool_call({ toolName: "write", input: { path: "a.txt" } }, { cwd: main });
  assert.equal(denyWrite?.block, true);
  assert.match(denyWrite?.reason, /主工作树/);

  const denyCodemode = handlers.tool_call(
    { toolName: "codemode", input: { code: "tools.edit({ path: 'a.txt' })" } },
    { cwd: main },
  );
  assert.equal(denyCodemode?.block, true);

  const allowWt = handlers.tool_call({ toolName: "edit", input: { path: "a.txt" } }, { cwd: wt });
  assert.equal(allowWt, undefined);

  const allowFf = handlers.tool_call({ toolName: "bash", input: { command: "git merge --ff-only origin/main" } }, { cwd: main });
  assert.equal(allowFf, undefined);

  process.env.GIT_WORKTREE_GUARD = "0";
  try {
    const disabledHandlers = {};
    piMod.default({ on: (ev, fn) => { disabledHandlers[ev] = fn; } });
    assert.equal(disabledHandlers.tool_call, undefined);
  } finally {
    delete process.env.GIT_WORKTREE_GUARD;
  }
});

test("install-hooks.cjs 统一安装、--check 与 --uninstall Claude/Codex/Pi 并保留他人配置", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wt-install-"));
  const claudeSettings = path.join(dir, "claude-settings.json");
  const codexHooks = path.join(dir, "codex-hooks.json");
  const piDir = path.join(dir, "pi-ext");
  fs.writeFileSync(claudeSettings, JSON.stringify({
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "other" }] }] },
  }));
  fs.writeFileSync(codexHooks, JSON.stringify({
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "rtk hook codex" }] }] },
  }));
  const env = {
    ...process.env,
    CLAUDE_SETTINGS: claudeSettings,
    CODEX_HOOKS: codexHooks,
    PI_EXTENSIONS_DIR: piDir,
  };

  const install = spawnSync(process.execPath, [installerScript], { env, encoding: "utf8" });
  assert.equal(install.status, 0, install.stderr);
  assert.match(install.stdout, /Claude: installed/);
  assert.match(install.stdout, /Codex: installed/);
  assert.match(install.stdout, /Pi: installed/);

  const check = spawnSync(process.execPath, [installerScript, "--check"], { env, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);

  assert.equal(JSON.parse(fs.readFileSync(claudeSettings, "utf8")).hooks.PreToolUse.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(codexHooks, "utf8")).hooks.PreToolUse.length, 2);
  assert.ok(fs.lstatSync(path.join(piDir, "git-worktree-guard.js")).isSymbolicLink());

  const uninstall = spawnSync(process.execPath, [installerScript, "--uninstall"], { env, encoding: "utf8" });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(claudeSettings, "utf8")).hooks.PreToolUse.map((g) => g.matcher), ["Bash"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(codexHooks, "utf8")).hooks.PreToolUse.map((g) => g.matcher), ["Bash"]);
  assert.equal(fs.existsSync(path.join(piDir, "git-worktree-guard.js")), false);
});
