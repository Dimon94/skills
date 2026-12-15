// L3/L4  implement 内部取证。共享场景报告解析，持久条目只接受可重验的本地实跑通过记录。
// L5     Git 公共目录下 implement-evidence/{entries,guards,poison}，文件名取完整键摘要。
//        隔离另加随机运行标识，无过期时间。键绑定提交、计划、原场景、双锁、判据、依赖和运行环境。
// L6     查找先取条目，再按隔离、停用顺序复核。冷跑先隔离后实跑，分歧先停用后撤自己的隔离。
// TEST   node --test skills/implement/tests/*.test.js
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isUtf8 } = require('node:buffer');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const canonical = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value;
const digest = value => sha256(JSON.stringify(value, canonical));

function caseReport(stdout, id) {
  if (!isUtf8(stdout)) return null;
  let report;
  try {
    report = JSON.parse(stdout.toString().trimEnd().split('\n').at(-1));
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const valid = c => typeof c?.ok === 'boolean' && Object.hasOwn(c, 'input') && Object.hasOwn(c, 'seen');
  return report?.scenario === id && Array.isArray(report.cases) && report.cases.length && report.cases.every(valid) ? report : null;
}

function fileHash(file) {
  if (!fs.statSync(file).isFile()) return null;
  const fd = fs.openSync(file, 'r');
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(256 * 1024);
    let size;
    while ((size = fs.readSync(fd, buffer)) > 0) hash.update(buffer.subarray(0, size));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

// 相对目录在每份导出副本里含义不同，遇到它时不能用核收工作树替代。
function toolPath(name, search) {
  if (name.includes('/')) return path.isAbsolute(name) ? name : null;
  for (const dir of search.split(path.delimiter)) {
    if (!path.isAbsolute(dir)) return null;
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  return null;
}

function evidenceKey(binding, identity, plan) {
  if (binding.effect === 'external') return { miss: 'external' };
  if (binding.reuse === undefined) return { miss: 'undeclared' };
  const unknown = { miss: 'unknown-key' };
  const { files, tools } = binding.reuse || {};
  const names = list => Array.isArray(list) && list.every(s => typeof s === 'string' && s.trim() && !s.includes('\0'));
  const { spec } = plan;
  const lock = typeof spec === 'string' && require('../../spec-preview/lib/confirmed-body.cjs').inspectPreviewLock(spec)?.lock;
  const validPreview = Boolean(lock?.specSha256 && spec === `Preview: v${lock.version} sha256:${lock.sha256} spec-sha256:${lock.specSha256}`);
  const validThinLock = typeof spec === 'string' && (/^elastic:[0-9a-f]{64}(?::ui:[0-9a-f]{64})?$/i.test(spec)
    || /^UI:\s*confirmed\s+\S+\s+sha256:[0-9a-f]{64}$/i.test(spec));
  if ((!validPreview && !validThinLock)
      || !names(files) || !files.every(path.isAbsolute) || !names(tools) || !process.env.PATH) return unknown;
  const { id, check } = binding;
  const scenario = plan.scenarios.find(s => s.id === id);
  const env = { PATH: process.env.PATH, platform: process.platform, arch: process.arch, node: process.version };
  try {
    const dependencies = Object.fromEntries(files.map(file => [file, fileHash(file)]));
    if (Object.values(dependencies).includes(null)) return unknown;
    const programs = new Map();
    for (const name of new Set([check[0], ...tools])) {
      const file = toolPath(name, env.PATH);
      if (!file) return unknown;
      fs.accessSync(file, fs.constants.X_OK);
      const hash = fileHash(file);
      if (!hash) return unknown;
      programs.set(name, { path: file, sha256: hash });
    }
    const verifier = fileHash(path.join(__dirname, 'implement.js'));
    if (!verifier) return unknown;
    return { key: { ...identity, spec, scenariosSha256: digest(scenario), scenario: id, check,
      sources: Object.fromEntries(binding.sources.map(file => [file, plan.frozen.sources[file]])),
      files: dependencies, tools: Object.fromEntries(programs), env, verifier } };
  } catch (error) {
    if (error.code) return unknown;
    throw error;
  }
}

function complete(key, o, stdout) {
  if (o?.source !== 'executed' || o.id !== key.scenario || o.head !== key.head || o.planDigest !== key.planDigest
      || !equal(o.check, key.check) || !Number.isInteger(o.exit) || !Number.isSafeInteger(o.durationMs) || o.durationMs < 0
      || typeof stdout !== 'string' || sha256(stdout) !== o.stdoutSha256) return false;
  const report = caseReport(Buffer.from(stdout), key.scenario);
  if (!report || !equal(report.cases, o.cases)) return false;
  return o.outcome === (o.exit === 0 && o.cases.every(c => c.ok) ? 'passed' : 'failed');
}

function readEntry(file, key) {
  const corrupt = { miss: 'corrupt' };
  try {
    const bytes = fs.readFileSync(file);
    if (!isUtf8(bytes)) return corrupt;
    const e = JSON.parse(bytes);
    if (!equal(e?.key, key) || typeof e.at !== 'string' || !Number.isFinite(Date.parse(e.at))
        || e.observation?.outcome !== 'passed' || !complete(key, e.observation, e.stdout)) return corrupt;
    return { hit: e };
  } catch (error) {
    if (error.code === 'ENOENT') return { miss: 'absent' };
    if (error instanceof SyntaxError || error instanceof RangeError || error.code) return corrupt;
    throw error;
  }
}

function remove(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch (error) {
    if (error.code) return false;
    throw error;
  }
}

// 先写完整记录，再独占链接到最终名字。写满磁盘时不能留下半份永久停用。
function publish(file, record, allowExisting = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), '.' + randomUUID());
  try {
    fs.writeFileSync(tmp, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    try {
      fs.linkSync(tmp, file);
    } catch (error) {
      // 只有目标记录已存在才能证明停用。创建目录时也可能遇到 EEXIST。
      if (!allowExisting || error.code !== 'EEXIST') throw error;
    }
  } finally {
    remove(tmp);
  }
}

function readProtection(dir, name, reason) {
  try {
    return fs.readdirSync(dir).some(f => reason === 'quarantined' ? f.startsWith(name + '.') : f === name + '.json')
      ? reason : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error.code) return 'guard-unknown';
    throw error;
  }
}

// 每次 yield 都在一次真实读写后。CLI 连续执行，固定交错测试在相同的读写边界推进。
function finish(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function evidenceStore(commonDir) {
  const root = commonDir && path.join(commonDir, 'implement-evidence');
  const entryPath = name => path.join(root, 'entries', name + '.json');
  const guardPath = (name, token) => path.join(root, 'guards', name + '.' + token + '.json');
  const owned = new Map();

  // 停用先于撤隔离。相反的读取顺序可能在交接时先后看到两处都空。
  function* protection(name) {
    const held = readProtection(path.join(root, 'guards'), name, 'quarantined');
    yield held;
    const stopped = readProtection(path.join(root, 'poison'), name, 'poisoned');
    yield stopped;
    return stopped || held;
  }

  function* lookupSteps(key) {
    if (!root) return { miss: 'guard-unknown' };
    const name = digest(key);
    const entry = readEntry(entryPath(name), key);
    yield entry;
    const miss = yield* protection(name);
    return miss ? { miss } : entry;
  }

  function lookup(key, mode) {
    return mode === 'reuse' ? finish(lookupSteps(key)) : { miss: mode };
  }

  function* storeSteps(key, observation, stdout) {
    if (observation?.outcome !== 'passed' || !complete(key, observation, stdout)) return 'skipped';
    if (!root) return 'failed';
    const name = digest(key);
    const file = entryPath(name);
    const tmp = file + '.' + randomUUID();
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const entry = { key, observation, stdout, at: new Date().toISOString() };
      fs.writeFileSync(tmp, JSON.stringify(entry), { flag: 'wx', mode: 0o600 });
      if (yield* protection(name)) return 'skipped';
      fs.renameSync(tmp, file);
      return 'stored';
    } catch (error) {
      if (error.code) return 'failed';
      throw error;
    } finally {
      remove(tmp);
    }
  }

  const store = (key, observation, stdout) => finish(storeSteps(key, observation, stdout));

  function quarantine(key) {
    if (!root) return { failed: 'ENOENT' };
    const name = digest(key);
    const token = randomUUID();
    try {
      publish(guardPath(name, token), { key: name, token, pid: process.pid, host: os.hostname(), at: new Date().toISOString() });
      owned.set(token, name);
      return { token };
    } catch (error) {
      if (error.code) return { failed: error.code };
      throw error;
    }
  }

  function* compareSteps(key, token, fresh, stdout) {
    const name = digest(key);
    if (owned.get(token) !== name) throw Error('冷跑只能处理本次创建的隔离记录');
    owned.delete(token);
    if (!complete(key, fresh, stdout)) return { agree: null, fresh: 'incomplete', guard: 'held' };
    const { hit: entry, miss } = readEntry(entryPath(name), key);
    const same = entry && fresh.outcome === entry.observation.outcome && equal(
      fresh.cases.map(caseValues), entry.observation.cases.map(caseValues));
    let result = entry ? { agree: true } : { agree: null, entry: miss };
    if (entry && !same) {
      try {
        publish(path.join(root, 'poison', name + '.json'), { entry, fresh, stdout }, true);
      } catch (error) {
        if (!error.code) throw error;
        remove(entryPath(name));
        return { agree: false, poison: 'failed', guard: 'held' };
      }
      result = { agree: false, poison: 'written' };
    }
    yield result;
    if (!remove(guardPath(name, token))) return { ...result, guard: 'held' };
    if (result.agree !== false && fresh.outcome === 'passed') result.stored = store(key, fresh, stdout);
    return { ...result, guard: 'released' };
  }

  const compare = (key, token, fresh, stdout) => finish(compareSteps(key, token, fresh, stdout));
  return { lookup, store, quarantine, compare, lookupSteps, storeSteps, compareSteps };
}

const caseValues = ({ input, seen, ok }) => [input, seen, ok];
module.exports = { evidenceKey, evidenceStore, caseReport };
