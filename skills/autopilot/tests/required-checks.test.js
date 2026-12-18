'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { solve, resolve, fingerprint, mergeBase } = require('../scripts/required-checks.js');

const SKILL = '.agents/skills/formal-verify-core';
const RUN = ['node', `${SKILL}/check.js`];

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reqchk-'));
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const commit = (message) => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  return { dir, git, write, commit };
}

// 一个被验证的核心文件、一个不相关文件、一个能通过也能失败的检查脚本；覆盖记录确认在当前内容上。
function verified() {
  const r = repo();
  r.write('src/core.js', 'module.exports = 1;\n');
  r.write('src/other.js', 'module.exports = 2;\n');
  r.write(`${SKILL}/SKILL.md`, '---\nname: formal-verify-core\n---\n');
  r.write(`${SKILL}/check.js`,
    "const v = require('../../../src/core.js'); console.log('x'); console.log(v === 1 ? 'RESULT: PASS' : 'RESULT: FAIL'); process.exit(v === 1 ? 0 : 1);\n");
  r.commit('base');
  r.confirm = (covers = ['src/core.js'], run = RUN) => {
    const head = r.git('rev-parse', 'HEAD');
    const file = path.join(r.dir, SKILL, 'coverage.json');
    const harness = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).harness : undefined;
    r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: fingerprint(r.dir, head, covers), covers, run, pass: 'RESULT: PASS', harness }));
    return r.commit('confirm coverage');
  };
  r.base = r.confirm();
  return r;
}

const only = (result) => { assert.equal(result.checks.length, 1); return result.checks[0]; };

test('改动不碰覆盖文件时没有必需检查', () => {
  const r = verified();
  r.write('src/other.js', 'module.exports = 3;\n');
  assert.deepEqual(resolve(r.dir, r.base, r.commit('other')).checks, []);
});

test('改了覆盖文件但验证没跟上：过期检查阻塞', () => {
  const r = verified();
  r.write('src/core.js', 'module.exports = 1; // edit\n');
  const check = only(resolve(r.dir, r.base, r.commit('edit core')));
  assert.equal(check.status, 'stale');
  assert.match(check.reason, /src\/core\.js/);
});

test('维护后更新指纹：门禁亲自执行检查并放行', () => {
  const r = verified();
  r.write('src/core.js', 'module.exports = 1; // edit\n');
  r.commit('edit core');
  const head = r.confirm();
  assert.equal(only(solve(r.dir, r.base, head)).status, 'due');
  assert.equal(only(resolve(r.dir, r.base, head)).status, 'pass');
});

test('检查失败：不放行，并带回末行', () => {
  const r = verified();
  r.write('src/core.js', 'module.exports = 9;\n');
  r.commit('break');
  const check = only(resolve(r.dir, r.base, r.confirm()));
  assert.equal(check.status, 'fail');
  assert.match(check.reason, /RESULT: FAIL/);
});

test('末行写 PASS 但退出码非零，或末行带尾随空白：都不算通过', () => {
  for (const body of ["console.log('RESULT: PASS'); process.exit(3);\n", "console.log('RESULT: PASS  ');\n"]) {
    const r = verified();
    r.write(`${SKILL}/check.js`, body);
    const base = r.commit('lying check');
    r.write('src/core.js', 'module.exports = 1; // edit\n');
    r.commit('edit core');
    assert.equal(only(resolve(r.dir, base, r.confirm())).status, 'fail');
  }
});

// 审查反例 P1-1：同一改动掏空验证脚本或其支撑文件，再自算指纹。
for (const [title, gut] of [
  ['掏空验证脚本', (r) => r.write(`${SKILL}/check.js`, "console.log('RESULT: PASS');\n")],
  ['掏空 harness 声明的支撑文件', (r) => r.write('test/fake.js', 'module.exports = null;\n')],
]) {
  test(`${title}并改坏覆盖代码、自算指纹：判 invalid 交人确认`, () => {
    const r = verified();
    r.write('test/fake.js', 'module.exports = 1;\n');
    r.commit('fake');
    const covers = ['src/core.js'];
    const head0 = r.git('rev-parse', 'HEAD');
    r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: fingerprint(r.dir, head0, covers), covers, run: RUN, pass: 'RESULT: PASS', harness: ['test/fake.js'] }));
    const base = r.commit('declare harness');
    gut(r);
    r.write('src/core.js', 'module.exports = 9;\n');
    r.commit('gut');
    const check = only(resolve(r.dir, base, r.confirm()));
    assert.equal(check.status, 'invalid');
    assert.match(check.reason, /验证本身被改动/);
  });
}

test('只更新指纹的覆盖记录改动不算改验证', () => {
  const r = verified();
  r.write('src/core.js', 'module.exports = 1; // edit\n');
  r.commit('edit core');
  assert.equal(only(resolve(r.dir, r.base, r.confirm())).status, 'pass');
});

test('手写的旧式回执不被采信：门禁每次亲自执行', () => {
  const r = verified();
  r.write('src/core.js', 'module.exports = 9;\n');
  r.commit('break');
  const head = r.confirm();
  const forged = path.join(r.git('rev-parse', '--absolute-git-dir'), 'required-checks', head, 'formal-verify-core.json');
  fs.mkdirSync(path.dirname(forged), { recursive: true });
  fs.writeFileSync(forged, JSON.stringify({ head, name: 'formal-verify-core', exit: 0, last: 'RESULT: PASS', passed: true }));
  assert.equal(only(resolve(r.dir, r.base, head)).status, 'fail');
});

for (const [title, tamper] of [
  ['未提交地掏空验证脚本', (r) => r.write(`${SKILL}/check.js`, "console.log('RESULT: PASS');\n")],
  ['skip-worktree 后掏空验证脚本', (r) => {
    r.git('update-index', '--skip-worktree', `${SKILL}/check.js`);
    r.write(`${SKILL}/check.js`, "console.log('RESULT: PASS');\n");
  }],
]) {
  test(`调用方工作树${title}：结果仍取自 head 已提交内容`, () => {
    const r = verified();
    r.write('src/core.js', 'module.exports = 9;\n');
    r.commit('break');
    const head = r.confirm();
    tamper(r);
    assert.equal(r.git('status', '--porcelain', '--untracked-files=no') === '', title.startsWith('skip'));
    assert.equal(only(resolve(r.dir, r.base, head)).status, 'fail');
  });
}

test('base 不是 head 的祖先：拒绝求解', () => {
  const r = verified();
  const tree = r.git('rev-parse', 'HEAD^{tree}');
  const orphan = r.git('commit-tree', tree, '-m', 'orphan');
  assert.throws(() => solve(r.dir, orphan, r.base), /不是 head .* 的祖先/);
});

test('只改 harness 声明的支撑文件：判 invalid 交人确认', () => {
  const r = verified();
  r.write('test/fake.js', 'module.exports = 1;\n');
  r.commit('fake');
  r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: fingerprint(r.dir, r.git('rev-parse', 'HEAD'), ['src/core.js']), covers: ['src/core.js'], run: RUN, pass: 'RESULT: PASS', harness: ['test/fake.js'] }));
  const base = r.commit('declare harness');
  r.write('test/fake.js', 'module.exports = null;\n');
  const check = only(solve(r.dir, base, r.commit('gut harness only')));
  assert.equal(check.status, 'invalid');
  assert.match(check.reason, /验证本身被改动：test\/fake\.js/);
});

test('缩小 harness：判 invalid 交人确认', () => {
  const r = verified();
  r.write('test/fake.js', 'module.exports = 1;\n');
  r.commit('fake');
  const covers = ['src/core.js'];
  r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: fingerprint(r.dir, r.git('rev-parse', 'HEAD'), covers), covers, run: RUN, pass: 'RESULT: PASS', harness: ['test/fake.js'] }));
  const base = r.commit('declare harness');
  r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: fingerprint(r.dir, base, covers), covers, run: RUN, pass: 'RESULT: PASS', harness: [] }));
  const check = only(solve(r.dir, base, r.commit('drop harness')));
  assert.equal(check.status, 'invalid');
  assert.match(check.reason, /缩小：test\/fake\.js/);
});

test('验证 Skill 缺或坏覆盖记录：fail-close', () => {
  const r = verified();
  r.write('.agents/skills/verify-app/SKILL.md', '---\nname: verify-app\n---\n');
  r.write(`${SKILL}/coverage.json`, '{"fingerprint":"abc"}');
  const checks = solve(r.dir, r.base, r.commit('bad coverage')).checks;
  assert.deepEqual(checks.map(c => [c.name, c.status]), [['formal-verify-core', 'invalid'], ['verify-app', 'invalid']]);
});

// 审查反例 P1-S1：rebase 改写提交哈希后，覆盖记录仍有效，不相关的 lane 不被拖住。
test('分支 rebase 到前进后的 main：确认依旧有效，后续不相关改动不阻塞', () => {
  const r = verified();
  r.git('checkout', '-qb', 'feat');
  r.write('src/core.js', 'module.exports = 1; // feat\n');
  r.commit('feat edit');
  r.confirm();
  r.git('checkout', '-q', 'main');
  r.write('README.md', 'main moved\n');
  r.commit('main moves');
  r.git('checkout', '-q', 'feat');
  r.git('rebase', '-q', 'main');
  const rebased = r.git('rev-parse', 'HEAD');
  const base = r.git('merge-base', 'main', rebased);
  assert.equal(only(resolve(r.dir, base, rebased)).status, 'pass');
  r.git('checkout', '-q', 'main');
  r.git('merge', '-q', '--ff-only', 'feat');
  r.git('checkout', '-qb', 'next');
  r.write('src/other.js', 'module.exports = 5;\n');
  assert.deepEqual(resolve(r.dir, rebased, r.commit('unrelated')).checks, []);
});

// 审查反例 P1-C：同一 diff 削弱覆盖记录本身。
for (const [title, weaken, why] of [
  ['缩小 covers', (r) => r.confirm(['src/other.js']), /缩小：src\/core\.js/],
  ['把 run 换成恒真命令', (r) => r.confirm(['src/core.js'], ['node', '-e', "console.log('RESULT: PASS')"]), /run/],
]) {
  test(`${title}：判 invalid 交人确认`, () => {
    const r = verified();
    r.write('src/core.js', 'module.exports = 9;\n');
    r.commit('break');
    const check = only(solve(r.dir, r.base, weaken(r)));
    assert.equal(check.status, 'invalid');
    assert.match(check.reason, why);
    assert.match(check.reason, /Type 1/);
  });
}

test('放宽 covers 不算削弱', () => {
  const r = verified();
  assert.equal(only(solve(r.dir, r.base, r.confirm(['src/']))).status, 'due');
});

for (const [title, mutate] of [
  ['改名覆盖文件', (r) => r.git('mv', 'src/core.js', 'src/moved.js')],
  ['目录覆盖下新增非 ASCII 文件名', (r) => r.write('src/测试.js', '1;\n')],
]) {
  test(`${title}：仍命中覆盖并阻塞`, () => {
    const r = verified();
    const root = r.confirm(['src/']);
    mutate(r);
    const check = only(solve(r.dir, root, r.commit(title)));
    assert.equal(check.status, 'stale');
    assert.ok(check.hits.length > 0);
  });
}

test('非规范覆盖路径（./ 开头）被拒为 invalid', () => {
  const r = verified();
  r.write(`${SKILL}/coverage.json`, JSON.stringify({ fingerprint: 'f'.repeat(64), covers: ['./src/core.js'], run: RUN, pass: 'RESULT: PASS' }));
  assert.equal(only(solve(r.dir, r.base, r.commit('dot path'))).status, 'invalid');
});

test('删除整个验证 Skill 同时改覆盖文件：阻塞', () => {
  const r = verified();
  r.git('rm', '-rq', SKILL);
  r.write('src/core.js', 'module.exports = 9;\n');
  const check = only(solve(r.dir, r.base, r.commit('drop verification')));
  assert.equal(check.status, 'invalid');
  assert.match(check.reason, /删除/);
});

test('两个根目录下同名验证 Skill：拒绝求解', () => {
  const r = verified();
  r.write('skills/formal-verify-core/SKILL.md', '---\nname: formal-verify-core\n---\n');
  assert.throws(() => solve(r.dir, r.base, r.commit('dup')), /重名/);
});

test('coverage.json 声明 deps 时可复用未跟踪依赖目录，仍隔离脏源码并防单次改动篡改 deps', () => {
  const r = repo();
  const appSkill = '.agents/skills/verify-demo';
  r.write('.gitignore', 'node_modules/\n');
  r.write('src/core.js', 'module.exports = 2;\n');
  r.write(`${appSkill}/SKILL.md`, '---\nname: verify-demo\n---\n');
  r.write(`${appSkill}/check.js`,
    'const dep = require("fake-dep"); const v = require(process.cwd() + "/src/core.js"); if (v !== 2 || dep() !== "ok") process.exit(1); console.log("OK");\n');
  r.commit('init');
  const covObj = {
    fingerprint: fingerprint(r.dir, r.git('rev-parse', 'HEAD'), ['src/core.js']),
    covers: ['src/core.js'],
    harness: [`${appSkill}/check.js`],
    deps: ['node_modules'],
    run: ['node', `${appSkill}/check.js`],
    pass: 'OK',
  };
  r.write(`${appSkill}/coverage.json`, JSON.stringify(covObj, null, 2));
  const base = r.commit('confirm coverage');

  r.write('node_modules/fake-dep/index.js', 'module.exports = () => "ok";\n');
  r.write('src/core.js', 'module.exports = 2;\n// comment\n');
  const head = r.commit('touch covered');
  r.write(`${appSkill}/coverage.json`, JSON.stringify({
    ...covObj,
    fingerprint: fingerprint(r.dir, head, ['src/core.js']),
  }, null, 2));
  const head2 = r.commit('refresh fp');
  // 工作树写入脏破坏，验证 execute 仍跑已提交的 head2 + 挂载 node_modules
  r.write('src/core.js', 'module.exports = 999;\n');

  const check = only(resolve(r.dir, base, head2));
  assert.equal(check.status, 'pass', JSON.stringify(check));

  // 单次改动篡改 deps 必须被 Type 1 拦截
  r.write('src/core.js', 'module.exports = 2;\n');
  r.write(`${appSkill}/coverage.json`, JSON.stringify({ ...covObj, fingerprint: fingerprint(r.dir, head2, ['src/core.js']), deps: ['node_modules', '.venv'] }, null, 2));
  const tampered = only(solve(r.dir, head2, r.commit('tamper deps')));
  assert.equal(tampered.status, 'invalid');
  assert.match(tampered.reason, /deps/);
});

test('coverage.json 中非法 deps 路径判定 invalid', () => {
  const r = verified();
  const cov = JSON.parse(require('node:fs').readFileSync(require('node:path').join(r.dir, SKILL, 'coverage.json'), 'utf8'));
  r.write(`${SKILL}/coverage.json`, JSON.stringify({ ...cov, deps: ['../outside'] }, null, 2));
  assert.equal(only(solve(r.dir, r.base, r.commit('bad deps'))).status, 'invalid');
});
