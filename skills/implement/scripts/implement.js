// L3/L4  核收片级回执。集成场景默认逐项实跑或回查，--reuse 和 --cold 只作用于有声明的本地检查。
// L5     input 是 Brief 或 MmfPlan。record 由执行 Skill 传入，格式见 delivery-contract.md。
// L6     核收完整派发清单的范围和落地提交；独立核验集成 HEAD 上每个原场景的批准检查与门禁。
// L6     前置门禁通过后才能查库。冷跑隔离或停用写失败退出 2。任何来源都复读 HEAD 与门禁回执。
// TEST   node --test skills/implement/tests/*.test.js 及 node skills/to-tickets/references/stop-turn/verify-contract.cjs --json
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { isUtf8 } = require('node:buffer');
const { spawnSync } = require('node:child_process');
const { isDeepStrictEqual: equal } = require('node:util');
const { covers } = require('../../delegate-ticket/scripts/prepare.js');

const text = value => typeof value === 'string' && value.trim() !== '';
const revision = value => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const command = value => Array.isArray(value) && value.length > 0 && value.every(arg => text(arg) && !arg.includes('\0'));
const scenarioCommand = binding => binding?.effect === 'external' ? binding.readback : binding?.check;
const maxOutputBytes = 1024 * 1024;
function git(...args) {
  const result = spawnSync('git', args);
  return result.status === 0 ? result.stdout : null;
}

// 只有 Git 的 ASCII 对象标识和提交列表走文本通道。
function revisions(...args) {
  return git(...args)?.toString('ascii').trimEnd();
}

function scopeGaps(brief, commit) {
  if (!revision(brief.base) || !revision(commit) || !git('merge-base', '--is-ancestor', brief.base, commit)) {
    return [`当前提交未基于 ${brief.base}`];
  }
  const paths = git('diff', '--no-renames', '--name-only', '-z', brief.base, commit, '--');
  if (!paths || (paths.length && paths.at(-1) !== 0)) return ['无法读取提交范围'];
  if (!isUtf8(paths)) return ['提交含非 UTF-8 路径，无法匹配派发合同中的文件名'];
  if (!Array.isArray(brief.writable) || !brief.writable.every(text)) return ['派发合同缺可写文件列表'];
  return paths.toString('utf8').split('\0').slice(0, -1)
    .filter(file => !brief.writable.some(entry => covers(entry, file))).map(file => `超出可写范围 ${file}`);
}

function reportedGaps(record) {
  const kinds = ['dirty', 'stale', 'tampered', 'missing-slice', 'unlanded', 'unbound', 'not-run', 'failed', 'claim-mismatch', 'no-readback', 'gate'];
  if (record.gaps === undefined) return [];
  return Array.isArray(record.gaps) && record.gaps.every(g => kinds.includes(g?.kind) && Array.isArray(g.rerun))
    ? [...record.gaps] : [{ kind: 'gate', actual: '请按 Gap 提交未完成项', rerun: [] }];
}

function sliceEvidence(brief, record, head) {
  const { ticket, slice_id, scenarios, base, check } = brief;
  const gaps = reportedGaps(record);
  const gap = (kind, actual) => gaps.push({ kind, actual, slice: slice_id, rerun: command(check) ? check : [] });
  const run = record.run;
  const commit = head === base ? null : head;
  if (!commit) gap('missing-slice', '缺本片提交');
  if (!command(check) || !equal(check, run?.check) || run?.base !== head || run?.ok !== true || !text(run?.observed)) {
    gap('not-run', `${ticket}/${slice_id} 缺当前提交上合同命令的通过记录与实际结果`);
  }
  for (const reason of scopeGaps(brief, head)) gap('unlanded', reason);
  if (git('status', '--porcelain', '-z')?.length !== 0) gap('dirty', '工作区有未提交内容，检查结果无法绑定到提交');
  return { ticket, slice_id, scenarios, base, commit, check, observed: run?.observed || '', gaps };
}

// 祖先关系直接证明落地。改写的提交先由 Git 筛出补丁候选，再核对路径、模式与前后 blob。
function landed(base, commit, head) {
  if (git('merge-base', '--is-ancestor', commit, head) !== null) return true;
  const pending = revisions('rev-list', `${base}..${commit}`, '--not', head);
  const candidates = revisions('rev-list', '--cherry-mark', '--right-only', '--no-merges', `${commit}...${head}`);
  if (!pending || !candidates) return false;
  const delta = sha => git('diff-tree', '--raw', '-r', '-z', '--no-commit-id', '--no-renames', '--no-abbrev', sha, '--');
  const remaining = pending.split('\n').map(delta);
  if (remaining.some(change => !change?.length)) return false;
  for (const line of candidates.split('\n')) {
    if (!line.startsWith('=')) continue;
    const candidate = delta(line.slice(1));
    const index = remaining.findIndex(change => candidate?.equals(change));
    if (index !== -1) remaining.splice(index, 1);
    if (!remaining.length) return true;
  }
  return false;
}

// Dispatch 是已派全集。只从清单找回执，不能从已交回的片反推清单。
function verifyDispatch({ dispatch, evidence }, head, gaps) {
  if (dispatch?.mode === 'waived' && text(dispatch.decision) && equal(evidence, [])) return;
  const briefs = dispatch?.briefs;
  if (dispatch?.mode !== 'split' || !Array.isArray(briefs) || !briefs.length || !Array.isArray(evidence)) {
    gaps.push({ kind: 'missing-slice', actual: '缺完整派发清单与回执，或缺单会话实现说明', rerun: [] });
    return;
  }
  for (const brief of briefs) {
    const same = e => e?.ticket === brief?.ticket && e?.slice_id === brief?.slice_id;
    const matches = evidence.filter(same);
    const [e] = matches;
    const slice = brief?.slice_id;
    if (!text(slice) || !text(brief.ticket) || matches.length !== 1 || briefs.filter(same).length !== 1
        || e.base !== brief.base || !Array.isArray(brief.scenarios) || !equal(e.scenarios, brief.scenarios)
        || !command(brief.check) || !equal(e.check, brief.check) || !text(e.observed)
        || !equal(e.gaps, []) || !revision(e.commit) || e.base === e.commit) {
      gaps.push({ kind: 'missing-slice', slice, actual: `${brief?.ticket}/${slice} 缺唯一通过回执`, rerun: [] });
      continue;
    }
    const reasons = scopeGaps(brief, e.commit);
    if (reasons.length || !landed(e.base, e.commit, head)) {
      gaps.push({ kind: 'unlanded', slice, actual: reasons.join('、') || `${e.ticket}/${slice}@${e.commit} 未落入 ${head}`, rerun: [] });
    }
  }
  for (const e of evidence) {
    if (!briefs.some(b => b?.ticket === e?.ticket && b?.slice_id === e?.slice_id)) {
      gaps.push({ kind: 'missing-slice', slice: e?.slice_id, actual: `${e?.ticket} 回执没有对应派发合同`, rerun: [] });
    }
  }
}

const sha256 = data => createHash('sha256').update(data).digest('hex');
const list = value => Array.isArray(value) ? value : [];

// 规范化集合和字段顺序，保留 argv 顺序与派发时的 Brief.base。
function digest({ scenarioChecks, frozen, dispatch }) {
  function canonical(key, value) {
    if (!value || typeof value !== 'object') return value;
    if (!Array.isArray(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
    if (key === 'check' || key === 'readback') return value;
    if (key === 'scenarioChecks' || key === 'briefs') {
      const id = item => key === 'briefs' ? JSON.stringify([item?.ticket, item?.slice_id]) : item?.id;
      return [...value].sort((a, b) => id(a) === id(b) ? 0 : id(a) < id(b) ? -1 : 1);
    }
    return [...value].sort();
  }
  return sha256(JSON.stringify({ scenarioChecks, sources: frozen?.sources, dispatch }, canonical));
}

function approvedChecks(plan, gaps) {
  const scenarios = list(plan.scenarios);
  const bindings = list(plan.scenarioChecks);
  const ids = new Set(scenarios.map(s => s?.id));
  if (!ids.size || ids.size !== scenarios.length || bindings.length !== ids.size) {
    gaps.push({ kind: 'unbound', actual: '原场景与批准检查必须逐项对应', rerun: [] });
  }
  for (const s of scenarios) {
    const b = bindings.find(item => item?.id === s?.id);
    const partial = list(plan.dispatch?.briefs).some(brief => equal(brief?.check, b?.check)
      && list(s?.covers).some(ref => !list(brief?.owns).includes(ref)));
    if (!text(s?.id) || !b || !text(s.seam) || b.seam !== s.seam || !text(s.then) || b.expected !== s.then
        || !Array.isArray(s.covers) || !Array.isArray(b.covers) || !equal(new Set(b.covers), new Set(s.covers))
        || !command(b.check) || !['local', 'external'].includes(b.effect)
        || !Number.isSafeInteger(b.timeoutMs) || b.timeoutMs <= 0 || partial) {
      gaps.push({ kind: 'unbound', scenario: s?.id, expected: s?.then, actual: '缺覆盖原场景的批准检查', rerun: [] });
    }
  }
  return bindings;
}

// 核对命令行显式指定的脚本，包含预加载和内联命令里的字面路径。
function entryScripts(argv) {
  if (!command(argv)) return [];
  const [program, ...args] = argv;
  const script = /\.(?:[cm]?[jt]sx?|py|rb|pl|(?:ba|z|k)?sh)$/i;
  if (script.test(program) || (program.includes('/') && !path.isAbsolute(program))) return [path.normalize(program)];
  const interpreter = /^(?:node|python[\d.]*|ruby|perl|(?:ba|z|k)?sh)$/.test(path.basename(program));
  const files = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['-e', '--eval', '-c', '-p', '--print'].includes(arg)) {
      const literals = (args[i + 1] || '').split(/[\s()'"`;&|]+/);
      files.push(...literals.filter(file => script.test(file)));
      break;
    }
    if (['--require', '-r', '--import'].includes(arg)) {
      const preload = args[++i];
      if (script.test(preload)) files.push(preload);
      continue;
    }
    if (arg.startsWith('-')) continue;
    if (!interpreter && !script.test(arg)) continue;
    files.push(arg);
    break;
  }
  return files.map(file => path.normalize(file));
}

function verifySources(frozen, bindings, head, gaps) {
  const sources = frozen?.sources;
  if (!revision(frozen?.at) || !git('cat-file', '-e', `${frozen.at}^{commit}`)
      || !sources || typeof sources !== 'object' || Array.isArray(sources) || !Object.keys(sources).length) {
    gaps.push({ kind: 'tampered', actual: '缺冻结提交或判据源 blob', rerun: [] });
    return;
  }
  const paths = new Set(Object.keys(sources));
  for (const binding of bindings) {
    const declared = list(binding?.sources);
    const missing = entryScripts(scenarioCommand(binding)).filter(file => !declared.includes(file));
    if (!declared.length || missing.length) {
      gaps.push({ kind: 'tampered', scenario: binding?.id, rerun: [],
        actual: missing.length ? `未冻结入口脚本 ${missing.join('、')}` : '场景缺判据源' });
    }
    for (const file of declared) paths.add(file);
  }
  for (const file of paths) {
    const blob = sources[file];
    const valid = text(file) && !file.includes('\0') && file.split('/').every(part => part && part !== '.' && part !== '..');
    const matches = ref => revision(ref) && git('--literal-pathspecs', 'ls-tree', '-z', ref, '--', file)
      ?.toString().match(/^100(?:644|755) blob ([a-f0-9]+)\t/)?.[1] === blob;
    if (!valid || !revision(blob) || !matches(frozen.at) || !matches(head)) {
      gaps.push({ kind: 'tampered', expected: blob, actual: `判据源 ${file} 缺失或与冻结版本不符`, rerun: [] });
    }
  }
}

// Eligibility comes from code-review §2. Each author supplies their own evidence
// for the same assertion about the reviewed diff.
const RISKS = new Set(['permissions', 'data-exposure', 'persistent-state', 'external-contract']);

function standardsExemption(reason) {
  if (typeof reason !== 'string') return null;
  const [basis, evidence, observation, ...extra] = reason.split('|').map(field => field.trim());
  if (!evidence || !observation || extra.length) return null;
  if (basis === 'code-review: no-risk') return 'no-risk';
  const covered = /^code-review: covered\(([^()]+)\)$/.exec(basis)?.[1];
  if (!covered) return null;
  const risks = covered.split(',').map(risk => risk.trim());
  if (risks.some(risk => !RISKS.has(risk)) || new Set(risks).size !== risks.length) return null;
  return risks.sort().join(',');
}

function deterministicOnlyExemption(reason) {
  if (typeof reason !== 'string') return false;
  const [basis, gatesRun, observation, ...extra] = reason.split('|').map(field => field.trim());
  if (!gatesRun || !observation || extra.length) return false;
  return basis === 'deterministic-only' || basis === 'code-review: deterministic-only';
}

function receipts(gates, head, gaps) {
  const checks = [];
  const hasVerifier = list(gates).some(gate => gate?.name === 'Verifier' && gate.base === head);
  const required = hasVerifier ? ['E2E', 'ablation', 'full', 'Verifier'] : ['E2E', 'ablation', 'full', 'Standards', 'Spec'];
  for (const name of required) {
    const matches = list(gates).filter(gate => gate?.name === name && gate.base === head);
    const [gate] = matches;
    // Standards / Verifier 免查理由沿用 detail，审查出处由调度核对独立 Review lane 或 deterministic-only 豁免。
    const exempt = gate?.status === 'n/a' && (['E2E', 'ablation'].includes(name) ||
      (name === 'Standards' && standardsExemption(gate.detail) !== null) ||
      (name === 'Verifier' && deterministicOnlyExemption(gate.detail)));
    if (matches.length !== 1 || !text(gate?.detail) || !(exempt || gate.status === 'pass')) {
      gaps.push({ kind: 'gate', actual: `${name} 缺当前提交的唯一通过回执或合法豁免`, rerun: [] });
    }
    if (gate) checks.push({ name, status: gate.status, source: 'receipt' });
  }
  return checks;
}

// 每条命令拿到独立的副本，前一条命令写入的文件不能改变后一条的判据。
function execute(check, timeoutMs, head, sources) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmf-'));
  try {
    const cwd = path.join(root, 'export');
    fs.mkdirSync(cwd);
    const archive = path.join(root, 'head.tar');
    if (!git('archive', '--format=tar', '--output=' + archive, head)
        || spawnSync('tar', ['-xf', archive], { cwd }).status !== 0) {
      return { error: '无法导出集成提交' };
    }
    fs.unlinkSync(archive);
    // export-ignore / export-subst 可能使导出内容与 Git 中的 blob 不同。
    for (const [file, blob] of Object.entries(sources)) {
      const exported = path.join(cwd, file);
      if (revisions('hash-object', '--no-filters', '--', exported) !== blob) return { tampered: file };
    }
    const start = performance.now();
    const result = spawnSync(check[0], check.slice(1), {
      cwd, detached: true, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: maxOutputBytes,
      env: { PATH: process.env.PATH },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // spawnSync 超时或超限时只终止组长。删除副本前一并终止仍在使用它的后代。
    if (result.error && result.pid > 1) {
      try {
        process.kill(-result.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
    return { exit: result.status, stdout: result.stdout, durationMs: Math.round(performance.now() - start),
      error: result.error?.code || result.signal };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function compareClaims(claims, observation, stdout, passed, gap) {
  for (const claim of claims) {
    if (claim.check && !equal(claim.check, observation.check)) {
      gap('unbound', JSON.stringify(claim.check));
      continue;
    }
    const readback = observation.source === 'readback';
    const actual = readback ? observation.observed : stdout.trim();
    const mismatch = (claim.ok !== undefined && claim.ok !== passed)
      || (claim.observed !== undefined && claim.observed !== actual)
      || (readback && claim.locator !== observation.locator)
      || ['source', 'outcome', 'cases', 'exit', 'stdoutSha256'].some(k => k in claim && !equal(claim[k], observation[k]));
    if (mismatch) gap('claim-mismatch', readback ? JSON.stringify({ locator: observation.locator, observed: actual }) : actual);
  }
}

function prepareReuse(binding, identity, plan, reuse, db) {
  const start = performance.now();
  const { key, miss } = require('./evidence.cjs').evidenceKey(binding, identity, plan);
  const { hit, miss: reason } = key ? db.lookup(key, reuse.mode) : { miss };
  const { id } = binding;
  if (hit) {
    const entry = sha256(JSON.stringify(hit));
    const durationMs = Math.round(performance.now() - start);
    reuse.estimatedSavedMs += hit.observation.durationMs - durationMs;
    reuse.hits.push(id);
    const observation = { ...hit.observation, ...identity, source: 'reused', entry, executedAt: hit.at, durationMs };
    return { observation, stdout: hit.stdout };
  }
  reuse.misses.push({ id, reason });
  if (!key || reuse.mode !== 'cold') return { key };
  const { token } = db.quarantine(key);
  if (token) return { key, token };
  reuse.cold.push({ id, agree: null, guard: 'failed' });
  return {};
}

function observe(binding, identity, plan, claims, gaps, reuse, db) {
  const { id, expected, effect, timeoutMs } = binding;
  const external = effect === 'external';
  const check = scenarioCommand(binding);
  const runnable = command(check) && !plan.scenarioChecks.some(b => b.effect === 'external' && equal(check, b.check));
  const linked = plan.evidence.filter(e => e.scenarios.includes(id));
  const gap = (kind, actual) => gaps.push({ kind, scenario: id, expected, actual,
    slice: linked.length === 1 ? linked[0].slice_id : undefined, rerun: runnable ? check : [] });
  const evidence = linked.map(e => `${e.ticket}/${e.slice_id}@${e.commit}`);
  const current = claims.filter(c => c.id === id);
  if (!runnable) {
    if (reuse) reuse.misses.push({ id, reason: external ? 'external' : 'unknown-key' });
    if (external) gap('no-readback', '缺独立的只读回查命令');
    else gap('unbound', '本地命令与外部操作相同');
    return;
  }
  const pending = reuse && prepareReuse(binding, identity, plan, reuse, db);
  if (pending?.observation) {
    compareClaims(current, pending.observation, pending.stdout, true, gap);
    return { id, expected, observation: pending.observation, evidence };
  }
  const run = execute(check, timeoutMs, identity.head, plan.frozen.sources);
  if (run.tampered) {
    if (pending?.token) reuse.cold.push({ id, ...db.compare(pending.key, pending.token, null, '') });
    gap('tampered', `导出判据源 ${run.tampered} 与冻结版本不符`);
    return;
  }
  const stdout = run.stdout || Buffer.alloc(0);
  const report = !run.error && require('./evidence.cjs').caseReport(stdout, id);
  const cases = report ? report.cases : [];
  const failed = cases.filter(c => !c.ok);
  const passed = cases.length > 0 && !failed.length && run.exit === 0;
  const common = { id, ...identity, check, stdoutSha256: sha256(stdout) };
  let observation;
  if (external) {
    const seen = cases[0]?.seen;
    if (!text(seen?.locator) || !text(seen?.observed)
        || !cases.every(c => c.seen?.locator === seen.locator && c.seen?.observed === seen.observed)) {
      gap('no-readback', run.error || '缺可核对的 locator 与 observed');
      return;
    }
    observation = { ...common, source: 'readback', locator: seen.locator, observed: seen.observed };
  } else {
    const outcome = !report ? 'not-run' : passed ? 'passed' : 'failed';
    observation = { ...common, source: 'executed', outcome, cases, exit: run.exit ?? null, durationMs: run.durationMs ?? 0 };
    if (!report) gap('not-run', run.error || '标准输出末行缺有效场景用例');
  }
  for (const { input, seen } of failed) gap('failed', JSON.stringify({ input, seen }));
  if (report && !failed.length && run.exit !== 0) gap('failed', `exit ${run.exit}`);
  const output = stdout.toString();
  if (pending?.token) reuse.cold.push({ id, ...db.compare(pending.key, pending.token, observation, output) });
  else if (pending?.key) db.store(pending.key, observation, output);
  compareClaims(current, observation, output, passed, gap);
  return { id, expected, observation, evidence };
}

function mmfVerdict(plan, record, head, mode) {
  const reuse = mode === 'off' ? null : { mode, hits: [], misses: [], estimatedSavedMs: 0, cold: [] };
  const identity = { head, planDigest: digest(plan) };
  const gaps = [];
  const scenarios = [];
  if (!revision(head) || head !== plan.base) gaps.push({ kind: 'stale', expected: plan.base, actual: head, rerun: [] });
  if (git('--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all')?.length !== 0) {
    gaps.push({ kind: 'dirty', actual: '请在干净的集成提交核收', rerun: [] });
  }
  const bindings = approvedChecks(plan, gaps);
  verifySources(plan.frozen, bindings, head, gaps);
  verifyDispatch(plan, head, gaps);
  if (!gaps.length) {
    const current = list(record.observations).filter(c => c && (c.head ?? c.base ?? head) === head
      && (c.planDigest === undefined || c.planDigest === identity.planDigest));
    let db;
    if (reuse && bindings.some(b => b.effect === 'local' && b.reuse)) {
      const common = git('rev-parse', '--path-format=absolute', '--git-common-dir');
      db = require('./evidence.cjs').evidenceStore(common && isUtf8(common) ? common.toString().slice(0, -1) : null);
    }
    for (const binding of bindings) {
      const result = observe(binding, identity, plan, current, gaps, reuse, db);
      if (result) scenarios.push(result);
    }
    const actual = revisions('rev-parse', 'HEAD');
    if (actual !== head) gaps.push({ kind: 'stale', expected: head, actual, rerun: [] });
  }
  const checks = receipts(record.gates, head, gaps);
  gaps.push(...reportedGaps(record));
  return { mmf: plan.mmf, ...identity, verdict: gaps.length ? 'return' : 'pass', scenarios, checks,
    gaps: gaps.map(gap => ({ ...gap, head })), ...(reuse && { reuse }) };
}

function implement(input, record = {}, options = { reuse: 'off' }) {
  const { reuse = 'off' } = options;
  if (!['off', 'reuse', 'cold'].includes(reuse)) throw new TypeError('implement 的 reuse 只接受 off、reuse 或 cold');
  const head = revisions('rev-parse', 'HEAD') ?? null;
  return 'mmf' in input ? mmfVerdict(input, record, head, reuse) : sliceEvidence(input, record, head);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !['--reuse', '--cold'].includes(args[0]))) {
    console.error('implement 选项无效，请使用 implement [--reuse | --cold]');
    process.exit(1);
  }
  const { input, record } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const result = implement(input, record, { reuse: args[0]?.slice(2) });
  const unsafe = result.reuse?.cold.some(c => c.guard === 'failed' || c.poison === 'failed');
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = unsafe ? 2 : result.gaps.length ? 1 : 0;
}
module.exports = { implement, standardsExemption };
