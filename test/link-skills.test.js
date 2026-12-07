const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const script = path.resolve(__dirname, "../scripts/link-skills.sh");

// ---------------------------------------------------------------------------
// 夹具：临时主工作树 + 两个运行时目录
// ---------------------------------------------------------------------------
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "link-skills-")));
  const repo = path.join(root, "repo");
  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(repo, "skills/kept"), { recursive: true });
  fs.writeFileSync(path.join(repo, "skills/kept/SKILL.md"), "---\nname: kept\n---\n");
  fs.copyFileSync(script, path.join(repo, "scripts/link-skills.sh"));
  spawnSync("git", ["init", "-q", repo]);
  const dests = ["claude", "agents"].map((d) => path.join(root, d));
  for (const d of dests) fs.mkdirSync(d);
  return { root, repo, dests };
}

function run({ repo, dests }) {
  return spawnSync("bash", [path.join(repo, "scripts/link-skills.sh")], {
    encoding: "utf8",
    env: { ...process.env, CLAUDE_SKILLS_DIR: dests[0], AGENTS_SKILLS_DIR: dests[1] },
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
