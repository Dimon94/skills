const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const script = path.resolve(__dirname, "../scripts/link-skills.sh");

// ---------------------------------------------------------------------------
// 夹具：临时主工作树 + 四个运行时目录
// ---------------------------------------------------------------------------
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "link-skills-")));
  const repo = path.join(root, "repo");
  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(repo, "skills/kept"), { recursive: true });
  fs.writeFileSync(path.join(repo, "skills/kept/SKILL.md"), "---\nname: kept\n---\n");
  fs.copyFileSync(script, path.join(repo, "scripts/link-skills.sh"));
  spawnSync("git", ["init", "-q", repo]);
  const dests = ["claude", "agents", "gemini", "codex"].map((d) => path.join(root, d));
  for (const d of dests) fs.mkdirSync(d);
  return { root, repo, dests };
}

function run({ repo, dests }) {
  return spawnSync("bash", [path.join(repo, "scripts/link-skills.sh")], {
    encoding: "utf8",
    env: { ...process.env, CLAUDE_SKILLS_DIR: dests[0], AGENTS_SKILLS_DIR: dests[1], GEMINI_SKILLS_DIR: dests[2], CODEX_SKILLS_DIR: dests[3] },
  });
}

const exists = (p) => fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined;

test("清掉指向本仓已删 Skill 的悬空链接，保留其他悬空链接和有效链接", () => {
  const f = fixture();
  for (const d of f.dests) {
    fs.symlinkSync(path.join(f.repo, "skills/removed"), path.join(d, "removed"));
    fs.symlinkSync(path.join(f.root, "elsewhere/gone"), path.join(d, "foreign"));
  }

  const r = run(f);

  assert.equal(r.status, 0, r.stderr);
  for (const d of f.dests) {
    assert.equal(exists(path.join(d, "removed")), false);
    assert.equal(exists(path.join(d, "foreign")), true);
    assert.equal(fs.readlinkSync(path.join(d, "kept")), path.join(f.repo, "skills/kept"));
  }
});

const LINK_SCRIPT = path.resolve(__dirname, "../scripts/link-skills.sh");

function createFixtureRepo(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "link-skills-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, "repo");
  const home = path.join(base, "home");
  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  assert.equal(spawnSync("git", ["init", repo]).status, 0);
  fs.copyFileSync(LINK_SCRIPT, path.join(repo, "scripts/link-skills.sh"));
  for (const name of ["alpha", "beta"]) {
    fs.mkdirSync(path.join(repo, "skills", name), { recursive: true });
    fs.writeFileSync(path.join(repo, "skills", name, "SKILL.md"), `---\nname: ${name}\n---\n`);
  }
  return { repo, home };
}

test("默认把 skills/ 链入 claude、codex、agents 与 gemini 四个目录", (t) => {
  const { repo, home } = createFixtureRepo(t);
  const env = { ...process.env, HOME: home };
  delete env.CODEX_SKILLS_DIR;
  delete env.AGENTS_SKILLS_DIR;
  delete env.CLAUDE_SKILLS_DIR;
  delete env.GEMINI_SKILLS_DIR;

  const r = spawnSync("bash", [path.join(repo, "scripts/link-skills.sh")], {
    encoding: "utf8",
    env,
  });
  assert.equal(r.status, 0, r.stderr);

  const expectedDests = [
    path.join(home, ".claude/skills"),
    path.join(home, ".codex/skills"),
    path.join(home, ".agents/skills"),
    path.join(home, ".gemini/config/skills"),
  ];
  for (const dest of expectedDests) {
    for (const name of ["alpha", "beta"]) {
      const target = path.join(dest, name);
      assert.ok(fs.lstatSync(target).isSymbolicLink(), `${target} 应为 symlink`);
      assert.equal(
        fs.realpathSync(target),
        fs.realpathSync(path.join(repo, "skills", name))
      );
    }
  }
});

test("支持 GEMINI_SKILLS_DIR 覆盖并拒绝替换普通目录", (t) => {
  const { repo, home } = createFixtureRepo(t);
  const geminiDir = path.join(home, "custom-gemini");
  fs.mkdirSync(path.join(geminiDir, "alpha"), { recursive: true });

  const r = spawnSync("bash", [path.join(repo, "scripts/link-skills.sh")], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      CODEX_SKILLS_DIR: path.join(home, "codex"),
      CLAUDE_SKILLS_DIR: path.join(home, "c"),
      AGENTS_SKILLS_DIR: path.join(home, "a"),
      GEMINI_SKILLS_DIR: geminiDir,
    },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /refusing to replace non-symlink/);
});

test("重复重链保留 Claude 和 Codex 的 KitMesh 投影，继续链接其他 Skill", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(f.repo, "skills/new"));
  fs.writeFileSync(path.join(f.repo, "skills/new/SKILL.md"), "new");
  const projections = [f.dests[0], f.dests[3]].map((dest) => {
    const target = path.join(dest, "kept");
    const marker = JSON.stringify({ host: path.basename(dest), kind: "skill-projection", schemaVersion: 1 });
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, ".kitmesh-managed.json"), marker);
    fs.writeFileSync(path.join(target, "SKILL.md"), "managed");
    return { target, marker };
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = run(f);
    assert.equal(result.status, 0, result.stderr);
    for (const { target, marker } of projections) {
      assert.ok(result.stdout.includes(`skipped KitMesh: ${target}`));
      assert.ok(fs.lstatSync(target).isDirectory());
      assert.equal(fs.readFileSync(path.join(target, ".kitmesh-managed.json"), "utf8"), marker);
      assert.equal(fs.readFileSync(path.join(target, "SKILL.md"), "utf8"), "managed");
    }
    for (const dest of f.dests) {
      assert.equal(fs.readlinkSync(path.join(dest, "new")), path.join(f.repo, "skills/new"));
    }
  }
});

test("拒绝损坏、宿主不匹配或不完整的 KitMesh 投影", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const target = path.join(f.dests[0], "kept");
  fs.mkdirSync(target);
  const marker = { host: "claude", kind: "skill-projection", schemaVersion: 1 };
  for (const data of [marker, "{", { ...marker, host: "codex" }, { ...marker, schemaVersion: 2 }, { ...marker, kind: "other" }]) {
    fs.writeFileSync(path.join(target, ".kitmesh-managed.json"), typeof data === "string" ? data : JSON.stringify(data));
    if (data !== marker) fs.writeFileSync(path.join(target, "SKILL.md"), "local");
    const result = run(f);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refusing to replace non-symlink/);
    assert.ok(fs.lstatSync(target).isDirectory());
  }
});

test("--check 检测静态副本、外指软链与缺失项，恢复软链后通过", (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const check = () => spawnSync("bash", [path.join(f.repo, "scripts/link-skills.sh"), "--check"], {
    encoding: "utf8",
    env: { ...process.env, CLAUDE_SKILLS_DIR: f.dests[0], AGENTS_SKILLS_DIR: f.dests[1], GEMINI_SKILLS_DIR: f.dests[2], CODEX_SKILLS_DIR: f.dests[3] },
  });

  // 初始全部缺失 -> 必红
  assert.equal(check().status, 1);

  // 先正常软链 -> 必绿
  assert.equal(run(f).status, 0);
  const ok = check();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);

  // 模拟 Magpie 静态副本覆盖 agents 目录 -> 必红
  const agentsTarget = path.join(f.dests[1], "kept");
  fs.unlinkSync(agentsTarget);
  fs.mkdirSync(agentsTarget);
  fs.writeFileSync(path.join(agentsTarget, ".magpie-library"), "copied");
  const copyDrift = check();
  assert.equal(copyDrift.status, 1);
  assert.match(copyDrift.stdout, /non-symlink directory\/file shadows/);

  // 模拟外指软链覆盖 claude 目录 -> 必红
  fs.rmSync(agentsTarget, { recursive: true, force: true });
  fs.symlinkSync(path.join(f.repo, "skills/kept"), agentsTarget);
  const claudeTarget = path.join(f.dests[0], "kept");
  fs.unlinkSync(claudeTarget);
  fs.symlinkSync(path.join(f.root, "elsewhere"), claudeTarget);
  const symDrift = check();
  assert.equal(symDrift.status, 1);
  assert.match(symDrift.stdout, /symlink points to/);
});
