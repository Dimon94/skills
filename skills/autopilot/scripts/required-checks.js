#!/usr/bin/env node
'use strict';

// ============================================================================
// L3-L6 Contract: 必需检查（Required Check）的求解与执行
// - COORD: skills/autopilot/scripts/required-checks.js
// - Owns: 从验证 Skill 的覆盖记录（coverage.json）与改动文件求出当前 head 的必需检查，
//   判定过期与被削弱的覆盖，由调用方（编排器）亲自执行检查。
// - INVARIANT:
//   1. 必需检查只由改动文件与覆盖记录确定，不由模型判断；
//   2. 覆盖记录用覆盖文件的内容指纹标记最近一次确认，与提交哈希无关，rebase 不使其失效；
//   3. 本次改动命中覆盖且指纹与 head 不符 → 过期；缺或坏覆盖记录 → invalid；
//   4. 相对 base 改验证本身（Skill 目录或 harness）、缩小覆盖、改 run 或 pass、删除验证 Skill → invalid，交人确认；
//   5. 通过只来自 resolve 在当前 head 上亲自执行的结果，不读回执或缓存；
//   6. 读不到（Git 出错）与不存在严格区分：读不到一律抛错，由调用方阻塞；
//   7. 威胁模型：面向诚实但会犯错的 lane——通过 git archive 脱离工作树脏改动（含 skip-worktree）
//      读取与执行；主动篡改 .git 对象库、本地 hook/filter、graft 或宿主环境属于 Out-of-Scope（最高记 P2）。
//   8. auditCoverage 单独核对工作树全部验证记录与 HEAD，覆盖路径有本地改动即阻塞，不执行 run。
// - TEST: node --test skills/autopilot/tests/required-checks.test.js
// ============================================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const SKILL_ROOTS = ['.agents/skills', 'skills'];
const SKILL_NAME = /^(formal-)?verify-[a-z0-9-]+$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const DIGEST = /^[0-9a-f]{64}$/;
const BUFFER = 256 * 1024 * 1024;

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: BUFFER });
}

function assertAncestor(repo, base, head) {
  const r = spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', base, head], { encoding: 'utf8' });
  if (r.status === 0) return;
  if (r.status === 1) throw new Error(`base ${base} 不是 head ${head} 的祖先`);
  throw new Error(`git merge-base 失败：${(r.stderr || '').trim() || `exit ${r.status}`}`);
}

function listTree(repo, rev) {
  const raw = git(repo, 'ls-tree', '-r', '-z', rev);
  const files = new Map();
  for (const entry of raw.split('\0')) {
    if (!entry) continue;
    const tab = entry.indexOf('\t');
    const [mode, type, oid] = entry.slice(0, tab).split(' ');
    files.set(entry.slice(tab + 1), { mode, type, oid });
  }
  return files;
}

function changedFiles(repo, base, head) {
  const raw = git(repo, 'diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', base, head);
  return raw ? raw.split('\0').filter(Boolean) : [];
}

// 只去掉行结束符，不吞行尾空白：run 与 solve 用同一个判定。
function lastLine(stdout) {
  const lines = `${stdout ?? ''}`.split(/\r?\n/);
  while (lines.length > 1 && lines.at(-1) === '') lines.pop();
  return { last: lines.at(-1) ?? '', tail: lines.slice(-20).join('\n') };
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// 覆盖记录在边界解析一次；任何字段不合法都返回 problem，不猜。
function parseCoverage(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { problem: 'coverage.json 不是合法 JSON' }; }
  const { fingerprint, covers, run, pass, harness = [], deps = [] } = raw ?? {};
  if (typeof fingerprint !== 'string' || !DIGEST.test(fingerprint)) return { problem: 'fingerprint 不是 64 位十六进制摘要；用 required-checks.js fingerprint --skill <名字> 生成' };
  if (!Array.isArray(covers) || !covers.length || covers.some(c => !canonicalPath(c))) {
    return { problem: 'covers 必须是非空的规范仓库相对路径列表（不以 ./ 或 / 开头，不含 .. 或重复斜杠）' };
  }
  if (!Array.isArray(run) || !run.length || run.some(a => typeof a !== 'string' || !a)) return { problem: 'run 必须是非空参数数组' };
  if (typeof pass !== 'string' || !pass) return { problem: 'pass 必须是末行的固定文本' };
  if (!Array.isArray(harness) || harness.some(c => !canonicalPath(c))) return { problem: 'harness 必须是规范仓库相对路径列表' };
  if (!Array.isArray(deps) || deps.some(c => !canonicalPath(c))) return { problem: 'deps 必须是规范仓库相对路径列表' };
  return { coverage: { fingerprint, covers, run, pass, harness, deps }, hash: sha256(text) };
}

function canonicalPath(c) {
  if (typeof c !== 'string' || !c || c.startsWith('/')) return false;
  const body = c.endsWith('/') ? c.slice(0, -1) : c;
  return body !== '' && body.split('/').every(seg => seg && seg !== '.' && seg !== '..');
}

function covered(file, covers) {
  return covers.some(c => c.endsWith('/') ? file.startsWith(c) : file === c);
}

// 不存在返回 null；存在却读不出直接抛错。
function show(repo, tree, file) {
  const entry = tree.get(file);
  return entry ? git(repo, 'cat-file', 'blob', entry.oid) : null;
}

function discover(tree) {
  const skills = [];
  for (const root of SKILL_ROOTS) {
    const names = new Set([...tree.keys()].filter(f => f.startsWith(`${root}/`)).map(f => f.slice(root.length + 1).split('/')[0]));
    for (const name of [...names].sort()) {
      const dir = path.posix.join(root, name);
      if (SKILL_NAME.test(name) && tree.has(`${dir}/SKILL.md`)) skills.push({ name, dir });
    }
  }
  const seen = new Map();
  for (const { name, dir } of skills) {
    if (seen.has(name)) throw new Error(`验证 Skill 重名：${seen.get(name)} 与 ${dir}`);
    seen.set(name, dir);
  }
  return skills;
}

// 覆盖文件的内容指纹：路径、模式与 blob 一起取摘要，与提交哈希无关；格式同 git ls-tree -r -z。
function fingerprint(repo, head, covers, tree = listTree(repo, head)) {
  const hit = (f) => covers.some(c => f === c || f.startsWith(c.endsWith('/') ? c : `${c}/`));
  return sha256([...tree].filter(([f]) => hit(f))
    .map(([f, { mode, type, oid }]) => `${mode} ${type} ${oid}\t${f}\0`).join(''));
}

function auditCoverage(repo) {
  const inventory = new Set();
  for (const root of SKILL_ROOTS) {
    const parent = path.join(repo, root);
    if (!fs.existsSync(parent)) continue;
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      if (entry.isDirectory() && SKILL_NAME.test(entry.name)) inventory.add(`${root}/${entry.name}/SKILL.md`);
    }
  }
  if (!inventory.size && !fs.existsSync(path.join(repo, '.git'))) return [];
  const tree = listTree(repo, 'HEAD');
  const files = [...tree.keys()];
  for (const file of files) if (file.endsWith('/SKILL.md')) inventory.add(file);
  const dirty = [
    ...git(repo, 'diff', '--name-only', '--no-renames', '-z', 'HEAD', '--').split('\0'),
    ...git(repo, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'),
  ];
  const problems = [];
  for (const { dir } of discover(inventory)) {
    const file = `${dir}/coverage.json`;
    const record = path.join(repo, file);
    if (!fs.existsSync(path.join(repo, dir, 'SKILL.md')) || !fs.existsSync(record)) {
      problems.push({ file, reason: '缺 SKILL.md 或 coverage.json' });
      continue;
    }
    const { coverage, problem } = parseCoverage(fs.readFileSync(record, 'utf8'));
    if (problem) {
      problems.push({ file, reason: problem });
      continue;
    }
    const { covers, harness } = coverage;
    const paths = [...covers, ...harness];
    const missing = paths.filter(c => !files.some(f => covered(f, [c])));
    if (missing.length) problems.push({ file, reason: `HEAD 缺覆盖或支撑路径：${missing.join(', ')}` });
    else if (fingerprint(repo, 'HEAD', covers, tree) !== coverage.fingerprint) {
      problems.push({ file, reason: 'stale：覆盖指纹与 HEAD 不符，请重新确认验证范围后更新指纹' });
    } else if (dirty.some(f => covered(f, paths))) {
      problems.push({ file, reason: 'stale：覆盖或支撑路径有未提交改动，HEAD 指纹不能证明工作树有效' });
    }
  }
  return problems;
}

// 同一 Skill 在 base 上有合法覆盖记录时，同一改动不得改验证本身（Skill 目录与 harness 声明的支撑文件，
// coverage.json 只许更新 fingerprint），也不得缩小 covers、harness 或改动 run、pass。
function weakening(repo, baseTree, dir, coverage, changed) {
  const text = show(repo, baseTree, `${dir}/coverage.json`);
  const before = text === null ? null : parseCoverage(text).coverage;
  if (!before) return null;
  const harness = [`${dir}/`, ...before.harness, ...coverage.harness];
  const touched = changed.filter(f => f !== `${dir}/coverage.json` && covered(f, harness));
  if (touched.length) return `验证本身被改动：${touched.join(', ')}`;
  const dropped = [...before.covers.filter(c => !covered(c, coverage.covers)), ...before.harness.filter(c => !covered(c, coverage.harness))];
  if (dropped.length) return `covers 或 harness 缩小：${dropped.join(', ')}`;
  if (JSON.stringify(before.run) !== JSON.stringify(coverage.run)) return 'run 命令被改动';
  if (before.pass !== coverage.pass) return 'pass 文本被改动';
  if (JSON.stringify(before.deps ?? []) !== JSON.stringify(coverage.deps ?? [])) return 'deps 依赖挂载列表被改动';
  return null;
}

// 求解：base..head 的改动 × 覆盖记录 → 每个命中验证的状态。
// status: due（需要执行）| stale | invalid
function solve(repo, base, head) {
  if (!SHA.test(head) || !SHA.test(base)) throw new Error('base/head 必须是完整提交哈希');
  assertAncestor(repo, base, head);
  const [before, after] = [listTree(repo, base), listTree(repo, head)];
  const changed = changedFiles(repo, base, head);
  const checks = [];
  const current = discover(after);
  for (const gone of discover(before).filter(b => !current.some(s => s.dir === b.dir))) {
    checks.push({ name: gone.name, status: 'invalid', reason: `验证 Skill ${gone.dir} 在本次改动中被删除，覆盖撤销需人工确认（Type 1）` });
  }
  for (const skill of current) {
    const text = show(repo, after, `${skill.dir}/coverage.json`);
    if (text === null) {
      checks.push({ name: skill.name, status: 'invalid', reason: '验证 Skill 缺 coverage.json 覆盖记录' });
      continue;
    }
    const { coverage, hash, problem } = parseCoverage(text);
    if (problem) { checks.push({ name: skill.name, status: 'invalid', reason: problem }); continue; }
    const hits = changed.filter(f => covered(f, coverage.covers));
    const own = changed.filter(f => f.startsWith(`${skill.dir}/`) || covered(f, coverage.harness));
    if (!hits.length && !own.length) continue;
    const entry = { name: skill.name, hits, run: coverage.run, pass: coverage.pass, deps: coverage.deps, coverageHash: hash };
    const weakened = weakening(repo, before, skill.dir, coverage, changed);
    if (weakened) {
      checks.push({ ...entry, status: 'invalid', reason: `覆盖记录被削弱（${weakened}），需人工确认（Type 1），由人在目标分支单独提交` });
    } else if (fingerprint(repo, head, coverage.covers, after) !== coverage.fingerprint) {
      checks.push({ ...entry, status: 'stale', reason: `覆盖代码在最近一次确认后改过（${hits.join(', ') || '覆盖范围'}）；确认验证仍成立后用 required-checks.js fingerprint --skill ${skill.name} 更新指纹；验证本身要改时由人在目标分支单独提交，lane 再 rebase` });
    } else {
      checks.push({ ...entry, status: 'due', reason: '' });
    }
  }
  return { base, head, changed: changed.length, checks };
}

function mergeBase(repo, target, head) {
  return git(repo, 'merge-base', target, head).trim();
}

// 执行：用 git archive 把 head 已提交快照解包到临时目录再跑命令，脱离工作树脏改动。
function execute(repo, head, check, timeoutMs = 30 * 60 * 1000) {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'required-check-'));
  try {
    const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', head], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: BUFFER * 4 });
    execFileSync('tar', ['-xf', '-', '-C', tree], { input: tar, stdio: ['pipe', 'ignore', 'pipe'], maxBuffer: BUFFER });
    for (const dep of check.deps ?? []) {
      const clean = dep.endsWith('/') ? dep.slice(0, -1) : dep;
      const src = path.resolve(repo, clean);
      const dst = path.join(tree, clean);
      if (fs.existsSync(dst)) throw new Error(`deps 路径 ${dep} 已存在于归档快照，禁止覆盖已提交内容`);
      if (!fs.existsSync(src)) throw new Error(`deps 路径 ${dep} 在仓库工作树中不存在`);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.symlinkSync(src, dst);
    }
    return run(tree, head, check, timeoutMs);
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}

function run(tree, head, check, timeoutMs) {
  const started = Date.now();
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  env.GIT_CEILING_DIRECTORIES = path.dirname(fs.realpathSync.native(tree));
  const r = spawnSync(check.run[0], check.run.slice(1), { cwd: tree, env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  const { last, tail } = lastLine(r.stdout);
  return { head, name: check.name, coverageHash: check.coverageHash, exit: r.status, last,
    passed: r.status === 0 && last === check.pass, ms: Date.now() - started, tail };
}

// 求解并执行到期检查：due 变 pass 或 fail。每次都由调用方亲自执行，不读任何回执。
function resolve(repo, base, head) {
  const result = solve(repo, base, head);
  result.checks = result.checks.map(check => {
    if (check.status !== 'due') return check;
    const outcome = execute(repo, head, check);
    return outcome.passed
      ? { ...check, status: 'pass', reason: '', ms: outcome.ms }
      : { ...check, status: 'fail', reason: `退出码 ${outcome.exit}，末行 ${JSON.stringify(outcome.last)}`, tail: outcome.tail };
  });
  return result;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!rest[i]?.startsWith('--') || rest[i + 1] === undefined) throw new Error(`参数不合法：${rest[i]}`);
    flags[rest[i].slice(2)] = rest[i + 1];
  }
  return { cmd, flags };
}

function main(argv) {
  const { cmd, flags } = parseArgs(argv);
  const repo = path.resolve(flags.repo ?? '.');
  const head = flags.head ?? git(repo, 'rev-parse', 'HEAD').trim();
  if (cmd === 'solve') {
    const base = flags.base ?? mergeBase(repo, flags.target ?? 'main', head);
    const result = solve(repo, base, head);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.checks.every(c => c.status === 'due') ? 0 : 1;
  }
  if (cmd === 'fingerprint') {
    const dir = SKILL_ROOTS.map(root => path.join(repo, root, flags.skill ?? '')).find(d => fs.existsSync(path.join(d, 'coverage.json')));
    if (!flags.skill || !dir) throw new Error(`找不到验证 Skill 的 coverage.json：${flags.skill}`);
    const { covers } = JSON.parse(fs.readFileSync(path.join(dir, 'coverage.json'), 'utf8'));
    if (!Array.isArray(covers) || !covers.length || covers.some(c => !canonicalPath(c))) throw new Error('coverage.json 的 covers 不合法');
    process.stdout.write(`${fingerprint(repo, head, covers)}\n`);
    return 0;
  }
  throw new Error('用法：required-checks.js solve|fingerprint [--repo <path>] [--head <sha>] [--base <sha>|--target <ref>] [--skill <name>]');
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 2; }
}

module.exports = { auditCoverage, parseCoverage, solve, resolve, fingerprint, mergeBase };
