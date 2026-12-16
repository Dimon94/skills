const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const skill = path.resolve(__dirname, "..");
const hook = path.join(skill, "hooks/model-roles.cjs");
const installer = path.join(skill, "scripts/install-hooks.cjs");

function box(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dimon-mode-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { roles: path.join(dir, "model-roles.json"), settings: path.join(dir, "settings.json") };
}

function fire(b, tool) {
  const input = JSON.stringify({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: {} });
  const out = spawnSync(process.execPath, [hook], { input, encoding: "utf8", env: { ...process.env, MODEL_ROLES: b.roles } });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout && JSON.parse(out.stdout).hookSpecificOutput;
}

const ROLES = {
  work: { research: { agent: "codex", model: "gpt-x", effort: "xhigh", label: "调研" } },
  review: { implementation: { spec: { agent: "claude", model: "opus", effort: "medium" } } },
};

test("派发工具注入按任务类型的模型路由，不给权限决定", (t) => {
  const b = box(t);
  fs.writeFileSync(b.roles, JSON.stringify(ROLES));
  for (const tool of ["Agent", "mcp__t3-code__delegate_task"]) {
    const out = fire(b, tool);
    assert.match(out.additionalContext, /work\.research（调研）→ codex\/gpt-x\/xhigh/);
    assert.match(out.additionalContext, /review\.implementation\.spec → claude\/opus\/medium/);
    assert.equal(out.permissionDecision, undefined);
  }
  assert.equal(fire(b, "Edit"), "");
});

test("配置缺失时指向 setup", (t) => {
  assert.match(fire(box(t), "Agent").additionalContext, /delivery-pipeline-setup/);
});

test("支持 v11 groups（Model Pool）引用，跳过 off 成员并展开嵌套组", (t) => {
  const b = box(t);
  fs.writeFileSync(b.roles, JSON.stringify({
    version: 11,
    groups: {
      base: {
        label: "基础编码池",
        routing: "order",
        members: [
          { agent: "codex", model: "gpt-disabled", effort: "low" },
          { agent: "codex", model: "gpt-6.3-astra", effort: "medium" },
        ],
        off: [0],
      },
      coder: {
        label: "主力编码池",
        routing: "order",
        members: [{ group: "base" }],
        off: [],
      },
    },
    work: {
      backend: { group: "coder", label: "后端开发", hint: "服务端" },
    },
    review: {},
  }));
  const out = fire(b, "mcp__t3-code__delegate_task");
  assert.match(out.additionalContext, /work\.backend（后端开发）→ codex\/gpt-6\.3-astra\/medium \[pool:coder, order\]/);
  assert.doesNotMatch(out.additionalContext, /undefined/);
});

test("安装幂等、可检查、可卸载，保留他人配置", (t) => {
  const b = box(t);
  fs.writeFileSync(b.settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "other" }] }] } }));
  const env = { ...process.env, CLAUDE_SETTINGS: b.settings };
  const call = (...args) => spawnSync(process.execPath, [installer, ...args], { env, encoding: "utf8" });
  assert.equal(call().status, 0);
  const once = fs.readFileSync(b.settings, "utf8");
  assert.equal(call().status, 0);
  assert.equal(fs.readFileSync(b.settings, "utf8"), once);
  assert.match(call("--check").stdout, /installed/);
  const groups = JSON.parse(once).hooks.PreToolUse;
  assert.deepEqual(groups.map((g) => g.matcher), ["Bash", "Agent|Task|mcp__t3-code__delegate_task"]);
  assert.equal(call("--uninstall").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(b.settings, "utf8")).hooks.PreToolUse.map((g) => g.matcher), ["Bash"]);
});
