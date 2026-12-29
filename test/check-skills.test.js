const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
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

// 期望值来源：JB-959 仓内 docs/research 漂移与弃用独立 docs/adr 决定——Skill 引导写 ADR/docs/research 或仓内残留 docs/adr/ 须变红，明确禁止写入的 Skill 通过。
test("Skill 引导写 ADR 或 docs/research、或仓内存在 docs/adr/ 让检查失败，合规后通过", () => {
  const root = suite({
    badAdr: skill("badAdr", "- `docs/adr/` for architecture decisions"),
    badAdrEn: skill("badAdrEn", "Write an ADR when a decision is hard to reverse."),
    badResearch: skill("badResearch", "Save the research findings to `docs/research/` in the repo."),
    good: skill("good", "Never write standalone `docs/adr/` files or save static notes to `docs/research/`."),
  }, []);
  const adrDir = path.join(root, "docs/adr");
  fs.mkdirSync(adrDir, { recursive: true });
  fs.writeFileSync(path.join(adrDir, "0001-a.md"), "# A\n");

  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/badAdr\/SKILL\.md\t禁止引导写入独立 ADR/);
  assert.match(r.stdout, /error\tskills\/badAdrEn\/SKILL\.md\t禁止引导写入独立 ADR/);
  assert.match(r.stdout, /error\tskills\/badResearch\/SKILL\.md\t禁止引导写入仓内 docs\/research\//);
  assert.match(r.stdout, /error\tdocs\/adr\t已弃用独立 docs\/adr\/ 目录/);
  assert.doesNotMatch(r.stdout, /skills\/good\/SKILL\.md/);

  fs.writeFileSync(path.join(root, "skills/badAdr/SKILL.md"), skill("badAdr", "Record Design Rationale in the commit body."));
  fs.writeFileSync(path.join(root, "skills/badAdrEn/SKILL.md"), skill("badAdrEn", "Never create ADR files."));
  fs.writeFileSync(path.join(root, "skills/badResearch/SKILL.md"), skill("badResearch", "Keep research findings session-only."));
  fs.rmSync(adrDir, { recursive: true, force: true });
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

test("Terminology Linting 拦住目标 Skill 正文中文与禁用中译词，豁免代码块/frontmatter/快照/豁免 Skill", () => {
  const root = suite({
    bad: skill("bad", "运行吞吐检查点"),
    cjk: skill("cjk", "This line has 中文正文 in prose."),
    ok: "---\nname: ok\ndescription: 保留吞吐检查点中文触发词\n---\n`吞吐检查点`\n```\n中文代码块\n```\nEnglish body only.\n",
    exempt: skill("exempt", "吞吐检查点与中文正文"),
    snap: skill("snap", "吞吐检查点与中文正文"),
  }, []);
  fs.mkdirSync(path.join(root, "docs/terminology"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/terminology/termbase.json"), JSON.stringify({
    schemaVersion: 1,
    policy: { exemptSkills: ["exempt"] },
    entries: [
      { id: "tc", canonical: "Throughput Checkpoint", avoid: ["吞吐检查点"], disambiguate: false },
    ],
  }));
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/bad\/SKILL\.md\t禁用中译词「吞吐检查点」→ 改用 Throughput Checkpoint/);
  assert.match(r.stdout, /error\tskills\/cjk\/SKILL\.md\t正文含中文「中文正文」→ 非豁免 Skill 正文须为纯英文/);
  assert.doesNotMatch(r.stdout, /skills\/(ok|exempt|snap)\//);
});

test("断锚点 #heading-anchor 让检查失败，标题存在时通过", () => {
  const root = suite({
    a: skill("a", "## Throughput Checkpoint\n见 [self](#throughput-checkpoint) 与 [bad](#missing-anchor) 与 [cross](../b/SKILL.md#nope)"),
    b: skill("b", "## Valid Target\n"),
  }, []);
  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/a\/SKILL\.md\t断锚点 #missing-anchor/);
  assert.match(r.stdout, /error\tskills\/a\/SKILL\.md\t断锚点 \.\.\/b\/SKILL\.md#nope/);
  assert.doesNotMatch(r.stdout, /#throughput-checkpoint/);

  fs.writeFileSync(path.join(root, "skills/a/SKILL.md"), skill("a", "## Throughput Checkpoint\n见 [self](#throughput-checkpoint) 与 [cross](../b/SKILL.md#valid-target)"));
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

test("Fitness Function: 交付 Skill 残留 spec_signoff 或 spec-preview 双锁引导时失败，清理后通过", () => {
  const root = suite({
    "autopilot": skill("autopilot", "Use `ap escalate --kind spec_signoff` under compatibility dual-lock."),
    retro: skill("retro", "Run `spec-preview corpus <repo> <issue>` to collect feedback."),
  }, []);
  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/autopilot\/SKILL\.md\t残留已退役旧词 `spec_signoff`/);
  assert.match(r.stdout, /error\tskills\/autopilot\/SKILL\.md\t残留已退役的 spec-preview 双锁引导/);
  assert.match(r.stdout, /error\tskills\/retro\/SKILL\.md\t残留已退役的 spec-preview 双锁引导/);

  fs.writeFileSync(path.join(root, "skills/autopilot/SKILL.md"), skill("autopilot", "Use `ap escalate --kind mmf_signoff` for MMF signoff."));
  fs.writeFileSync(path.join(root, "skills/retro/SKILL.md"), skill("retro", "Ingest `decisions.tsv` via `smyw --adapter audit`."));
  fs.mkdirSync(path.join(root, "skills/code-review/references"), { recursive: true });
  fs.writeFileSync(path.join(root, "skills/code-review/SKILL.md"), skill("code-review", "See [ref](references/preview-verdicts.md)."));
  fs.writeFileSync(path.join(root, "skills/code-review/references/preview-verdicts.md"), "Pass verdicts to `spec-preview compare`.");
  r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/code-review\/references\/preview-verdicts\.md\t残留已退役的 spec-preview 双锁引导/);

  fs.writeFileSync(path.join(root, "skills/code-review/references/preview-verdicts.md"), "Present verdicts in `smyw`.");
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

// 期望值来源：retro/correct 重放——skills/ui/SKILL.md 与 skills/system-lens/SKILL.md 因未加引号的 description 含 `: ` 被 pi YAML parser 静默丢弃。
test("frontmatter 未加引号的标量含 ': '、' #' 或未闭合引号时失败，加双引号后通过", () => {
  const root = suite({
    colon: "---\nname: colon\ndescription: UI entrypoint: research prior art.\n---\n",
    hash: "---\nname: hash\ndescription: Handle #1 issue.\n---\n",
    unclosed: "---\nname: unclosed\ndescription: \"unterminated string\n---\n",
    ok: "---\nname: ok\ndescription: \"UI entrypoint: research #1 prior art.\"\n---\n",
  }, []);
  let r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /error\tskills\/colon\/SKILL\.md\tfrontmatter 第 3 行字段 description 未加引号却含 ': '/);
  assert.match(r.stdout, /error\tskills\/hash\/SKILL\.md\tfrontmatter 第 3 行字段 description 未加引号却含 ' #'/);
  assert.match(r.stdout, /error\tskills\/unclosed\/SKILL\.md\tfrontmatter 第 3 行字段 description 引号未闭合/);
  assert.doesNotMatch(r.stdout, /skills\/ok\/SKILL\.md/);

  fs.writeFileSync(path.join(root, "skills/colon/SKILL.md"), "---\nname: colon\ndescription: \"UI entrypoint: research prior art.\"\n---\n");
  fs.writeFileSync(path.join(root, "skills/hash/SKILL.md"), "---\nname: hash\ndescription: \"Handle #1 issue.\"\n---\n");
  fs.writeFileSync(path.join(root, "skills/unclosed/SKILL.md"), "---\nname: unclosed\ndescription: \"terminated string\"\n---\n");
  r = check(root);
  assert.equal(r.status, 0, r.stdout);
});

test("全仓校验发现历史漂移和未提交改动，不执行覆盖记录中的命令", () => {
  const root = suite({ "verify-core": skill("verify-core") });
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const commit = () => {
    git("add", "-A");
    git("-c", "user.name=test", "-c", "user.email=t@test", "commit", "-qm", "fixture");
  };
  git("init", "-q");
  const code = path.join(root, "core.js");
  const record = path.join(root, "skills/verify-core/coverage.json");
  fs.writeFileSync(code, "v1");
  commit();
  const { fingerprint } = require("../skills/autopilot/scripts/required-checks.js");
  const confirm = (covers) => fs.writeFileSync(record, JSON.stringify({
    fingerprint: fingerprint(root, "HEAD", covers), covers, run: ["never-run-this"], pass: "PASS",
  }));
  confirm(["core.js"]);
  commit();
  assert.equal(check(root).status, 0);
  fs.writeFileSync(code, "v2");
  assert.equal(check(root).status, 1);
  commit();
  fs.writeFileSync(path.join(root, "other"), "unrelated");
  commit();
  const stale = check(root);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /verify-core\/coverage.json.*stale/);
  confirm(["core.js"]);
  assert.equal(check(root).status, 0);
  fs.mkdirSync(path.join(root, "src"));
  git("mv", "core.js", "src/core.js");
  commit();
  confirm(["src/"]);
  assert.equal(check(root).status, 0);
  fs.writeFileSync(path.join(root, "src/new.js"), "new");
  assert.equal(check(root).status, 1);
  fs.unlinkSync(path.join(root, "src/new.js"));
  confirm(["missing"]);
  assert.equal(check(root).status, 1);
  fs.writeFileSync(record, "{}");
  assert.equal(check(root).status, 1);
  fs.unlinkSync(record);
  assert.equal(check(root).status, 1);
});

test("拦截 code-review 残留仅 docs-only 豁免旧文案，修复后通过", () => {
  const root = suite({
    "code-review": "---\nname: code-review\ndescription: test\n---\n\nOnly an explicit `verifierExemption` with `kind: \"docs-only\"` may skip runtime Differential Verification.\n",
  });
  const bad = check(root);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /code-review\/SKILL\.md.*deterministic-only/);

  fs.writeFileSync(
    path.join(root, "skills/code-review/SKILL.md"),
    "---\nname: code-review\ndescription: test\n---\n\nAn explicit `verifierExemption` with `kind: \"deterministic-only\"` or `kind: \"docs-only\"` may skip runtime Differential Verification.\n"
  );
  const good = check(root);
  assert.equal(good.status, 0, good.stdout);
});
