const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const script = path.resolve(__dirname, "../scripts/install-development-workflow.sh");

test("重装链接本仓 smyw，链接依赖仍按最终来源检查", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "workflow-links-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sources = path.join(home, "sources");
  const projects = {
    "mattpocock-skills": ["mattpocock/skills", [
      ...["research", "domain-modeling", "wayfinder"].map((name) => `skills/engineering/${name}`),
      "skills/productivity/grilling",
    ]],
    "brainstorming-only": ["Dimon94/brainstorming-only", ["brainstorming-only", "office-hours-only"]],
    "delivery-pipeline": ["Dimon94/delivery-pipeline", [
      "skills/delivery-pipeline", "skills/delivery-pipeline-codex-app", "skills/delivery-pipeline-setup",
    ]],
    "fireworks-tech-graph": ["yizhiyanhua-ai/fireworks-tech-graph", ["skills/fireworks-tech-graph"]],
    "codex-complexity-optimizer": ["Kappaemme-git/codex-complexity-optimizer", ["complexity-optimizer"]],
  };
  for (const [project, [remote, skills]] of Object.entries(projects)) {
    const checkout = path.join(sources, project);
    fs.mkdirSync(checkout, { recursive: true });
    assert.equal(spawnSync("git", ["init", checkout]).status, 0);
    assert.equal(spawnSync("git", ["-C", checkout, "remote", "add", "origin", `https://github.com/${remote}.git`]).status, 0);
    for (const skill of skills) {
      fs.mkdirSync(path.join(checkout, skill), { recursive: true });
      fs.writeFileSync(path.join(checkout, skill, "SKILL.md"), "fixture\n");
    }
  }
  const agents = path.join(home, ".agents/skills");
  const claude = path.join(home, ".claude/skills");
  const env = { ...process.env, HOME: home, WORKFLOW_SKILL_SOURCE_ROOT: sources,
    AGENTS_SKILLS_DIR: agents, CLAUDE_SKILLS_DIR: claude };
  for (const key of ["MATTPOCOCK_SKILLS_DIR", "BRAINSTORMING_SKILLS_DIR", "DELIVERY_PIPELINE_DIR",
    "FIREWORKS_TECH_GRAPH_DIR", "COMPLEXITY_OPTIMIZER_DIR", "SMYW_REPO_DIR", "FORCE_COLOR", "COLORTERM"]) delete env[key];
  const run = (...flags) => spawnSync("bash", [script, ...flags], { env, encoding: "utf8" });
  const root = path.resolve(__dirname, "..");
  fs.mkdirSync(agents, { recursive: true });
  fs.mkdirSync(claude, { recursive: true });
  const upstream = path.join(sources, "show-me-you-want-skill/skills/smyw");
  env.SMYW_REPO_DIR = path.join(sources, "show-me-you-want-skill");
  fs.mkdirSync(upstream, { recursive: true });
  assert.equal(spawnSync("git", ["init", env.SMYW_REPO_DIR]).status, 0);
  assert.equal(spawnSync("git", ["-C", env.SMYW_REPO_DIR, "remote", "add", "origin",
    "https://github.com/nishuzumi/show-me-you-want-skill.git"]).status, 0);
  const upstreamSkill = path.join(upstream, "SKILL.md");
  fs.writeFileSync(upstreamSkill, "old upstream\n");
  fs.symlinkSync(upstream, path.join(agents, "smyw"));

  let result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const destination of [agents, claude]) {
    assert.equal(fs.realpathSync(path.join(destination, "delegate-ticket")), path.join(root, "skills/delegate-ticket"));
    const smyw = path.join(destination, "smyw");
    assert.ok(fs.lstatSync(smyw, { throwIfNoEntry: false })?.isSymbolicLink());
    assert.equal(fs.realpathSync(smyw), path.join(root, "skills/smyw"));
    // 上游夹具也有 research，本仓版本必须胜出。
    assert.equal(fs.realpathSync(path.join(destination, "research")), path.join(root, "skills/research"));
  }
  assert.equal(fs.readFileSync(upstreamSkill, "utf8"), "old upstream\n");
  fs.renameSync(env.SMYW_REPO_DIR, path.join(home, "retired-smyw-source"));
  delete env.SMYW_REPO_DIR;
  // 4 个 0 打开的 mattpocock Skill 不再默认链接
  assert.equal(fs.lstatSync(path.join(agents, "wayfinder"), { throwIfNoEntry: false }), undefined);
  const intermediate = path.join(home, "library-domain-modeling");
  fs.symlinkSync("sources/mattpocock-skills/skills/engineering/domain-modeling", intermediate);
  const target = path.join(agents, "domain-modeling");
  fs.unlinkSync(target);
  fs.symlinkSync(intermediate, target);

  // 独立预期来自用户验收：正确来源通过，安装不能抢写中间链接。
  result = run("--check");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  result = run("--offline");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.readlinkSync(target), intermediate);

  fs.unlinkSync(intermediate);
  fs.symlinkSync("sources/mattpocock-skills/skills/engineering/research", intermediate);
  result = run("--check");
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr.replace(/\s+/g, " "), /expected symlink .*domain-modeling/);
  assert.equal(fs.readlinkSync(target), intermediate);
});
