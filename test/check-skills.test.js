const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const script = path.resolve(__dirname, "../scripts/check-skills.js");

function suite(skills, knownBrokenLinks) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "check-skills-"));
  for (const [name, body] of Object.entries(skills)) {
    fs.mkdirSync(path.join(root, "skills", name), { recursive: true });
    fs.writeFileSync(path.join(root, "skills", name, "SKILL.md"), body);
  }
  const refs = path.join(root, "skills/sync-upstream-skills/references");
  fs.mkdirSync(refs, { recursive: true });
  const manifest = { schemaVersion: 1, sources: [{ id: "up", skills: [{ name: "snap", knownBrokenLinks }] }] };
  fs.writeFileSync(path.join(refs, "sources.json"), JSON.stringify(manifest));
  return root;
}

function check(root) {
  return spawnSync(process.execPath, [script, root], { encoding: "utf8" });
}

const skill = (name, body = "") => `---\nname: ${name}\ndescription: d\n---\n${body}\n`;

test("自有 Skill 的断链、name 不符、缺 description 都让检查失败", () => {
  const root = suite({
    own: skill("own", "见 [b](../missing/SKILL.md)，`[x](nope.md)` 与 [占位](url) 不算链接"),
    other: skill("wrong"),
    bare: "---\nname: bare\n---\n",
  });
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/own\/SKILL\.md\t断链 \.\.\/missing\/SKILL\.md/);
  assert.match(r.stdout, /error\tskills\/other\/SKILL\.md\tname 是 wrong/);
  assert.match(r.stdout, /error\tskills\/bare\/SKILL\.md\t缺 description/);
  assert.doesNotMatch(r.stdout, /nope|url/);
});

test("快照里登记过的断链只报告；新断链失败；登记过期也失败", () => {
  const link = "../gone/SKILL.md";
  let r = check(suite({ snap: skill("snap", `[g](${link})`) }, [link]));
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /known\tskills\/snap\/SKILL\.md\t断链/);

  r = check(suite({ snap: skill("snap", `[g](${link}) [n](../new/SKILL.md)`) }, [link]));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\t.*断链 \.\.\/new\/SKILL\.md/);

  r = check(suite({ snap: skill("snap") }, [link]));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /knownBrokenLinks 已过期/);
});

// 期望值来源：retro 重放旧错误——herdr-autopilot SKILL.md 曾写死 `herdr agent start <name> --kind pi`，绕过模型配置。
test("Skill 文档手写 herdr agent start --kind 让检查失败", () => {
  const root = suite({
    bad: skill("bad", "```bash\nherdr agent start w --kind pi --pane p1\n```"),
    ok: skill("ok", "不手写 `herdr agent start`，改用 `autopilot.js launch`"),
  });
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/bad\/SKILL\.md\t手写 herdr agent start --kind/);
  assert.doesNotMatch(r.stdout, /skills\/ok\//);
});

// 期望值来源：GLOSSARY.md SKILL.md 词条与 current-system-map.md 不变量——自有 Skill 禁止建 README.md；上游快照豁免。
test("自有 Skill 存在 README.md 让检查失败，上游快照豁免", () => {
  const root = suite({ own: skill("own"), snap: skill("snap") }, []);
  fs.writeFileSync(path.join(root, "skills/own/README.md"), "# dup\n");
  fs.writeFileSync(path.join(root, "skills/snap/README.md"), "# upstream\n");
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/own\/README\.md\t自有 Skill 不建第二份说明 README\.md/);
  assert.doesNotMatch(r.stdout, /skills\/snap\/README\.md/);
});

// 期望值来源：AGENTS.md layer_contracts 规则下沉——AGENTS.md 须配同目录 @AGENTS.md 的 CLAUDE.md，且 repo:// 指针不得悬空。
test("AGENTS.md 缺 CLAUDE.md 或含悬空 repo:// 指针让检查失败，补齐后通过", () => {
  const root = suite({ own: skill("own") }, []);
  fs.writeFileSync(path.join(root, "AGENTS.md"), "见 repo://skills/own/SKILL.md 与 repo://docs/missing.md\n");
  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tAGENTS\.md\t悬空指针 repo:\/\/docs\/missing\.md/);
  assert.match(r.stdout, /error\tAGENTS\.md\t同目录缺少内容为 @AGENTS\.md 的 CLAUDE\.md/);

  fs.writeFileSync(path.join(root, "AGENTS.md"), "见 repo://skills/own/SKILL.md\n");
  fs.writeFileSync(path.join(root, "CLAUDE.md"), "@AGENTS.md\n");
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

// 期望值来源：下游仓 ADR 膨胀实证（comic-drama-studio 25 篇缺 Status、3 组重号）——Skill 无闸门引导写 ADR 与非法 ADR 文件须变红。
test("Skill 引导写 ADR 缺 adr-gate.md、ADR 缺 Status 或重号让检查失败，修复后通过", () => {
  const root = suite({
    bad: skill("bad", "- `docs/adr/`（架构决定）"),
    good: skill("good", "- `docs/adr/`（先过 [adr-gate](../dimon-mode/references/adr-gate.md)）"),
  }, []);
  fs.mkdirSync(path.join(root, "skills/dimon-mode/references"), { recursive: true });
  fs.writeFileSync(path.join(root, "skills/dimon-mode/references/adr-gate.md"), "# gate\n");
  const adrDir = path.join(root, "docs/adr");
  fs.mkdirSync(adrDir, { recursive: true });
  fs.writeFileSync(path.join(adrDir, "0001-a.md"), "# A\n\nNo status here\n");
  fs.writeFileSync(path.join(adrDir, "0001-b.md"), "# B\n\nStatus: superseded\n");
  fs.writeFileSync(path.join(adrDir, "0002-ok.md"), "# C\n\nStatus: superseded (by ADR 0003)\n");

  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/bad\/SKILL\.md\t引导写入 docs\/adr\/ 但缺少 adr-gate\.md/);
  assert.doesNotMatch(r.stdout, /skills\/good\/SKILL\.md/);
  assert.match(r.stdout, /error\tdocs\/adr\/0001-a\.md\t缺少合法 Status:/);
  assert.match(r.stdout, /error\tdocs\/adr\/0001-b\.md\tADR 编号重号 0001/);
  assert.match(r.stdout, /error\tdocs\/adr\/0001-b\.md\t缺少合法 Status:/);
  assert.doesNotMatch(r.stdout, /docs\/adr\/0002-ok\.md/);

  fs.writeFileSync(path.join(root, "skills/bad/SKILL.md"), skill("bad", "- `docs/adr/`（先过 [adr-gate](../dimon-mode/references/adr-gate.md)）"));
  fs.writeFileSync(path.join(adrDir, "0001-a.md"), "# A\n\nStatus: accepted\n");
  fs.unlinkSync(path.join(adrDir, "0001-b.md"));
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

test("ADR 状态须独占一行且唯一", () => {
  const root = suite({ own: skill("own") }, []);
  const dir = path.join(root, "docs/adr");
  fs.mkdirSync(dir, { recursive: true });
  for (const status of ["superseded by anything", "accepted extra", "accepted\nStatus: rejected", "\naccepted"]) {
    fs.writeFileSync(path.join(dir, "0001-example.md"), `Status: ${status}\n`);
    assert.equal(check(root).status, 1, status);
  }
});
