// INPUT: 项目索引、冻结纪元、工作稿。OUTPUT: 验真历史及其兼容摘要、下一工作稿。
// POS: Reality Epoch 独占验真和归属，CLI 与画布读取投影。TEST: ../tests/verifications.test.mjs。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {
  META_CHANGE, activeNodes, assessGraph, assessFreeze, assertDistinctPremises, createEmptyGraph, draftProject,
  formatBasis, loadGraph, lockedNodes, matchesFrozenAssessment, nextEvidenceId, recordChange, saveGraph
} from './lib.mjs';
import { encodeJson, frozenEpoch, withProjectLock, writeJsonAtomic } from './project-files.mjs';
import { exportMarkdown } from './export-md.mjs';

export const CONFIG_FILE = join(homedir(), '.config', 'toc-causal', 'config.json');
const journalPath = dir => join(dir, '.verification.json');
const sha256 = text => createHash('sha256').update(text).digest('hex');
const read = path => readFileSync(path, 'utf8');
const optional = path => existsSync(path) ? read(path) : null;
const digest = text => text === null ? null : sha256(text);

function parse(text, path) {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new Error(`项目资料损坏，请核对 ${path}。`, { cause });
  }
}

export function readUserConfig() {
  if (!existsSync(CONFIG_FILE)) return {};
  try { return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

export function setKbRoot(kbRoot) {
  const abs = resolve(String(kbRoot).replace(/^~(?=\/|$)/, homedir()));
  const cfg = readUserConfig();
  cfg.kbRoot = abs;
  writeJsonAtomic(CONFIG_FILE, cfg);
  mkdirSync(join(abs, 'projects'), { recursive: true });
  return abs;
}

export function resolveKbRoot() {
  if (process.env.TOC_KB_ROOT && process.env.TOC_KB_ROOT.trim()) {
    return resolve(process.env.TOC_KB_ROOT.trim().replace(/^~(?=\/|$)/, homedir()));
  }
  const cfg = readUserConfig();
  if (cfg.kbRoot && String(cfg.kbRoot).trim()) {
    return resolve(String(cfg.kbRoot).trim().replace(/^~(?=\/|$)/, homedir()));
  }
  return null;
}

export function requireKbRoot() {
  const root = resolveKbRoot();
  if (!root) {
    throw new Error(
      'UNCONFIGURED: 尚未配置仓外知识库路径。请先询问用户的知识库目录，再运行 cli.mjs kb config --set <路径>'
    );
  }
  return root;
}

export function projectDir(project, kbRoot = requireKbRoot()) {
  const slug = String(project || '').trim();
  if (!slug || slug === '.' || /[/\\]|\.\./.test(slug)) {
    throw new Error(`项目名非法：${project}（仅允许单层 slug，不可含路径分隔符）`);
  }
  return join(kbRoot, 'projects', slug);
}

// PARAM: 目录名是项目标识。旧索引和冻结记录可能保留输入两端的空白，仅比较时去掉。
const sameProject = (stored, dir) => typeof stored === 'string' && stored.trim() === basename(dir);

export function draftGraphPath(project, kbRoot = requireKbRoot()) {
  return join(projectDir(project, kbRoot), 'draft', 'graph.json');
}

function editProject(project, write) {
  const dir = projectDir(project);
  if (!existsSync(dir)) throw new Error(`找不到项目 ${project}，请先运行 kb init ${project}。`);
  return withProjectLock(dir, replace => write(readIndex(dir), replace));
}

function readIndex(pDir) {
  const idxPath = join(pDir, 'index.json');
  const project = basename(pDir);
  if (!existsSync(idxPath)) {
    throw new Error(`知识库中尚无项目 "${project}"（${idxPath}）。请先运行 cli.mjs kb init ${project} --title ... --goal ...`);
  }
  const raw = read(idxPath);
  const index = parse(raw, idxPath);
  if (!sameProject(index?.project, pDir) || !Array.isArray(index.epochs) ||
      index.currentEpoch !== (index.epochs.at(-1)?.id ?? null)) {
    throw new Error(`项目 ${project} 索引与纪元链冲突，请核对 ${idxPath}。`);
  }
  return { pDir, idxPath, index, raw };
}

function pendingError(project) {
  return new Error(`项目 ${project} 验真保存中或已中断，请用原参数重试 kb verify 后再查看。`);
}

// CHAIN: 索引先于草稿发布，必须先取索引再检查凭据。否则恢复可能在读完旧稿后清掉凭据。TEST: S9、S10。
function consistentRead(pDir, select) {
  const pending = journalPath(pDir);
  const state = readIndex(pDir);
  if (existsSync(pending)) throw pendingError(basename(pDir));
  const result = select(state);
  if (existsSync(pending) || read(state.idxPath) !== state.raw) throw pendingError(basename(pDir));
  return result;
}

export function loadProjectIndex(project, kbRoot = requireKbRoot()) {
  return consistentRead(projectDir(project, kbRoot), ({ pDir, idxPath, index }) => ({ pDir, idxPath, index }));
}

export function kbInit({ project: input, title, goal, fromGraph }) {
  const pDir = projectDir(input);
  const project = basename(pDir);
  const idxPath = join(pDir, 'index.json');
  const dPath = join(pDir, 'draft', 'graph.json');

  if (existsSync(idxPath)) {
    throw new Error(`项目 "${project}" 已存在：${pDir}。请直接运行 cli.mjs kb status ${project}`);
  }

  let graph;
  if (fromGraph) {
    graph = loadGraph(fromGraph).graph;
    if (title) graph.title = title;
    if (goal) graph.goal = goal;
  } else {
    graph = createEmptyGraph({ id: project, title, goal });
  }

  saveGraph(dPath, graph);
  mkdirSync(join(pDir, 'epochs'), { recursive: true });
  const index = {
    project,
    title: graph.title,
    goal: graph.goal,
    currentEpoch: null,
    draftParentEpoch: null,
    createdAt: new Date().toISOString(),
    epochs: []
  };
  writeJsonAtomic(idxPath, index);
  return { pDir, draftPath: dPath, index };
}

export function kbFreeze(options) {
  return editProject(options.project, (state, replace) => {
    if (existsSync(journalPath(state.pDir))) throw pendingError(options.project);
    return freeze(options, state, replace);
  });
}

const constraintLabels = constraints => constraints.map(n => `${n.id}:${n.label}`);

// 在项目写锁内重读工作稿。所有拒绝均先于纪元目录、截图和索引发布。
function freeze(options, { pDir, idxPath, index }, replace) {
  const { graph } = loadGraph(join(pDir, 'draft', 'graph.json'));
  const { relations, ...assessment } = assessGraph(graph);
  const gate = assessFreeze(assessment, options);
  const basis = formatBasis(graph, assessment, { freeze: gate });
  if (gate.decision !== 'ready') {
    throw new Error([`项目 ${index.project} 无法冻结现状基线`, basis.summary, ...basis.lines].join('\n'));
  }
  const { constraints, injections, udeCoverage, ...judgment } = assessment;

  const nextNum = index.epochs.length + 1;
  const epochId = `epoch-${String(nextNum).padStart(3, '0')}`;
  const epochDir = join(pDir, 'epochs', epochId);
  if (existsSync(epochDir)) {
    throw new Error(`不可变保护：纪元目录已存在且禁止覆写：${epochDir}`);
  }

  const now = new Date().toISOString();
  const supersedes = index.currentEpoch || null;
  const record = {
    id: epochId,
    project: basename(pDir),
    status: 'locked',
    frozenAt: now,
    supersedes,
    graphVersion: graph.version,
    udeCoverage,
    assessment: judgment,
    forceReason: gate.forceReason,
    constraints,
    injections,
    solution: gate.solution,
    criteria: gate.criteria,
    verifications: [],
    verification: null
  };

  mkdirSync(epochDir, { recursive: true });
  replace(join(epochDir, 'graph.json'), graph);
  replace(join(epochDir, 'record.json'), record);

  const header = [
    `> **纪元基线**：\`${epochId}\`（${supersedes ? `取代 \`${supersedes}\`` : '首个基线'}）| 冻结于 ${now}`,
    `> **锁定方案**：${record.solution}`,
    `> **验收标准（PDCA）**：${record.criteria}`,
    ''
  ].join('\n');
  writeFileSync(join(epochDir, 'summary.md'), header + '\n' + exportMarkdown(graph, relations), 'utf8');

  index.title = graph.title;
  index.goal = graph.goal;
  index.currentEpoch = epochId;
  delete index.draftFingerprint;
  index.draftParentEpoch = epochId;
  index.epochs.push({
    id: epochId,
    status: 'locked',
    frozenAt: now,
    supersedes,
    constraints: constraintLabels(constraints),
    solution: record.solution,
    criteria: record.criteria,
    verifiedAt: null,
    outcome: null
  });
  replace(idxPath, index);
  return { epochId, epochDir, record, index, basis };
}

/** @typedef {{verifiedAt:string, outcome:'resolved'|'unresolved', evidence:string, note:string}} Verification */
const validTime = time => typeof time === 'string' && new Date(time).toJSON() === time;
const validOutcome = outcome => outcome === 'resolved' || outcome === 'unresolved';
const observationKey = v => JSON.stringify([v.outcome, v.evidence.trim(), v.note.trim()]);

function findEpoch(index, id) {
  const { project, currentEpoch } = index;
  const meta = index.epochs.find(e => e.id === id);
  if (typeof id !== 'string' || !/^epoch-\d{3,}$/.test(id) || !meta) {
    throw new Error(`项目 ${project} 找不到纪元 "${id}"，当前为 ${currentEpoch ?? '未冻结'}。请运行 kb list ${project} 核对 --epoch。`);
  }
  return meta;
}

function files(pDir, id) {
  const epoch = join(pDir, 'epochs', id);
  return {
    receipt: join(epoch, 'verification.json'),
    record: join(epoch, 'record.json'),
    index: join(pDir, 'index.json'),
    draft: join(pDir, 'draft', 'graph.json')
  };
}

// PAIR: 当前稿指纹与验真序列同时提交。指纹仅属于当前纪元，旧纪元仍可只有单条。TEST: S7。
function readHistory({ pDir, index }, meta) {
  const paths = files(pDir, meta.id);
  const project = basename(pDir);
  const invalid = () => new Error(`项目 ${project} 的 ${meta.id} 验真资料冲突或损坏，请核对 ${paths.record}、verification.json 和项目索引。`);
  const raw = { record: optional(paths.record), receipt: optional(paths.receipt) };
  const record = parse(raw.record, paths.record);
  if (!sameProject(record?.project, pDir) || record.id !== meta.id || !validTime(record.frozenAt) ||
      record.frozenAt !== meta.frozenAt || record.supersedes !== meta.supersedes ||
      record.solution !== meta.solution || record.criteria !== meta.criteria ||
      !Array.isArray(record.constraints) || !isDeepStrictEqual(constraintLabels(record.constraints), meta.constraints)) throw invalid();

  const receipt = parse(raw.receipt, paths.receipt);
  const legacy = record.verifications === undefined;
  if (legacy && meta.id === index.currentEpoch && Object.hasOwn(index, 'draftFingerprint')) throw invalid();
  const single = record.verification ?? receipt;
  const history = legacy ? (single == null ? [] : [single]) : record.verifications;
  if (!Array.isArray(history)) throw invalid();
  const seen = new Set();
  for (const v of history) {
    if (!validTime(v?.verifiedAt) || !validOutcome(v.outcome) || typeof v.evidence !== 'string' ||
        !v.evidence.trim() || typeof v.note !== 'string') throw invalid();
    const key = observationKey(v);
    if (seen.has(key)) throw invalid();
    seen.add(key);
  }
  const last = history.at(-1) ?? null;
  if ((!legacy || record.verification != null) && !isDeepStrictEqual(record.verification, last)) throw invalid();
  if ((!legacy || raw.receipt !== null) && !isDeepStrictEqual(receipt, last)) throw invalid();
  if (raw.receipt !== null && !receipt) throw invalid();
  const status = last?.outcome ?? 'locked';
  if (record.status !== status || meta.status !== status || meta.outcome !== (last?.outcome ?? null) ||
      meta.verifiedAt !== (last?.verifiedAt ?? null)) throw invalid();
  return { paths, record, history, raw, legacy };
}

/** IN: 已知纪元（含已替代的纪元）。OUT: 提交顺序，非法目标或冲突不冒充空序列。
 * @returns {ReadonlyArray<Verification>} */
export function listVerifications({ project, epochId }) {
  return consistentRead(projectDir(project), state => readHistory(state, findEpoch(state.index, epochId)).history);
}

function deriveDraft(frozenGraph, draft, record, verification, { replayLegacy = false } = {}) {
  const { id: targetId } = record;
  const { outcome, verifiedAt: now } = verification;
  const nextDraft = structuredClone(frozenGraph);
  nextDraft.title = draft.title;
  // 无版本旧图在 parentEpoch 之后才写入 version，整稿指纹包含字段顺序。
  nextDraft.parentEpoch = targetId;
  nextDraft.version = draft.version;
  nextDraft.history = [...draft.history];
  nextDraft.layout = {};

  if (outcome === 'resolved') {
    const resolvedIds = new Set(
      activeNodes(nextDraft).filter((n) => n.kind === 'core_problem').map((n) => n.id)
    );
    for (const n of nextDraft.nodes) {
      if (resolvedIds.has(n.id)) {
        n.archived = true;
        n.evidence = n.evidence || [];
        n.evidence.push({
          id: replayLegacy ? `ev-verify-${targetId}` : nextEvidenceId(nextDraft, `ev-verify-${targetId}`),
          source: `${targetId} 验真(resolved)`,
          summary: verification.evidence,
          author: 'agent'
        });
      }
    }
    // 联合边保留已归档的必要条件，供复诊时核对原判断。
    nextDraft.edges = nextDraft.edges.filter((e) =>
      !resolvedIds.has(e.to) && (e.gate === 'and' || !resolvedIds.has(e.from[0]))
    );
    nextDraft.groups = (nextDraft.groups || [])
      .map((g) => ({ ...g, nodeIds: g.nodeIds.filter((id) => !resolvedIds.has(id)) }))
      .filter((g) => g.nodeIds.length >= 2);
    nextDraft.annotations = [];
    nextDraft.questions = [];
  } else {
    nextDraft.annotations = nextDraft.annotations || [];
    nextDraft.annotations.push({
      id: `ann-verify-${targetId}`,
      targetType: 'node',
      targetId: record.constraints[0]?.id || '',
      targets: record.constraints.map((c) => ({ type: 'node', id: c.id })),
      kind: 'objection',
      clrPrompt: '方案执行后约束未解除，是否遗漏了并行约束或前置假设为假？',
      text: `[${targetId} 验真未解除] ${verification.evidence}${verification.note ? ' — ' + verification.note : ''}`,
      author: 'agent',
      version: nextDraft.version,
      status: 'open',
      createdAt: now
    });
  }

  const summary = outcome === 'resolved'
    ? `基于 ${targetId}（约束已解除）派生下一纪元草稿`
    : `${targetId} 验真未解除，拉回草稿复诊`;
  recordChange(nextDraft, summary, now);
  return nextDraft;
}

function fingerprint(graph) {
  return { title: graph.title, version: graph.version, hash: sha256(JSON.stringify(graph)) };
}

function draftConflict(project) {
  return new Error(`项目 ${project} 草稿冲突，无法确认归属或合并补录。请用 kb draft-path ${project} 找到草稿，运行 status、inspect 和 inbox 核对。`);
}

function readFrozenGraph(pDir, record) {
  const path = join(pDir, 'epochs', record.id, 'graph.json');
  const graph = parse(optional(path), path);
  const invalid = () => new Error(`项目 ${basename(pDir)} 的 ${record.id} 冻结图与记录冲突，请核对 ${path} 和 record.json。`);
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph.edges) || graph.version !== record.graphVersion) throw invalid();
  const { constraints, injections } = lockedNodes(graph);
  if (!constraints.length || !injections.length || !isDeepStrictEqual(constraints, record.constraints) ||
      !isDeepStrictEqual(injections, record.injections) || !matchesFrozenAssessment(graph, record)) throw invalid();
  return graph;
}

// 旧版保存时间可能略晚于验真，解除时还会移除已归档前提。仅从冻结原件重放，结果只用于核对。
function legacyFingerprint(frozen, draft, record, verification) {
  const at = draft.history[frozen.history.length]?.at;
  if (!validTime(at)) throw draftConflict(record.project);
  const original = deriveDraft(frozen, frozen, record, verification, { replayLegacy: true });
  original.history.at(-1).at = at;
  if (verification.outcome === 'resolved' && !isDeepStrictEqual(original.edges, draft.edges)) {
    const archived = new Set(record.constraints.map(n => n.id));
    original.edges = frozen.edges.flatMap(edge => {
      const from = edge.from.filter(id => !archived.has(id));
      if (archived.has(edge.to) || !from.length) return [];
      return [{ ...edge, from, gate: from.length === 1 ? 'single' : 'and' }];
    });
  }
  return fingerprint(original);
}

// INVARIANT: 首次核对冻结图，后续核对上次派生的整稿。只有可核实的改名可以合并。TEST: S2、S3、S7。
function checkDraft(index, draft, frozen, state) {
  const { history, record, legacy } = state;
  // 旧图未记版本时，沿用 recordChange 从 0 起算的规则，仍须比对整个冻结原件。
  if (!history.length && frozen.version === undefined) {
    frozen = { ...frozen, version: 0 };
    if (draft && draft.version === undefined) draft.version = 0;
  }
  if (index.draftParentEpoch !== record.id || !Array.isArray(draft?.history) ||
      (history.length && draft.parentEpoch !== record.id) ||
      !Number.isSafeInteger(draft.version) || typeof draft.title !== 'string') throw draftConflict(index.project);
  let base = index.draftFingerprint;
  if (!history.length) {
    base = fingerprint(frozen);
  } else if (!base && legacy) {
    base = legacyFingerprint(frozen, draft, record, history[0]);
  }
  if (!base || !Number.isSafeInteger(base.version)) throw draftConflict(index.project);
  const count = draft.version - base.version;
  if (count < 0 || count > draft.history.length) throw draftConflict(index.project);
  const length = draft.history.length - count;
  const prior = { ...draft, version: base.version, history: draft.history.slice(0, length) };
  if (count) prior.title = base.title;
  if (fingerprint(prior).hash !== base.hash) throw draftConflict(index.project);
  for (const [i, edit] of draft.history.slice(length).entries()) {
    if (edit?.summary !== META_CHANGE || edit.version !== base.version + i + 1 || !validTime(edit.at)) throw draftConflict(index.project);
  }
}

// CHAIN: 保留旧值指纹和完整目标，原子发布凭据后才替换文件。恢复先核对全部目标，最后替换草稿，单独读 inbox 也能看到完整一轮。
// FAIL: 第三种内容保留现场。只有同一项目、纪元和观察可续写，读端不替调用方提交。TEST: S9、S10。
function publish(pDir, plan, replace, resume) {
  const { epochId, before, next } = plan;
  const paths = files(pDir, epochId);
  const pending = journalPath(pDir);
  const check = name => {
    const actual = optional(paths[name]);
    if (actual === encodeJson(next[name])) return false;
    if (digest(actual) === before[name]) return true;
    if (name === 'draft') throw draftConflict(basename(pDir));
    throw new Error(`项目 ${basename(pDir)} 验真资料冲突，请核对 ${paths[name]} 和 ${pending}。`);
  };
  const missing = Object.keys(paths).filter(check);
  if (!resume) replace(pending, { plan, hash: sha256(JSON.stringify(plan)) }, () => check('draft'));
  for (const name of missing) {
    replace(paths[name], next[name], () => check(name));
  }
  unlinkSync(pending);
}

function appendVerification(state, meta, observation, replace) {
  const { pDir, index } = state;
  const epoch = readHistory(state, meta);
  const { paths, record, history, raw } = epoch;
  const frozen = readFrozenGraph(pDir, record);
  const key = observationKey(observation);
  const prior = history.find(v => observationKey(v) === key);
  if (prior) return prior;

  assertDistinctPremises(frozen);
  const draftText = optional(paths.draft);
  const draft = parse(draftText, paths.draft);
  checkDraft(index, draft, frozen, epoch);
  const verification = { verifiedAt: new Date().toISOString(), ...observation };
  const nextDraft = deriveDraft(frozen, draft, record, verification);
  record.verifications = [...history, verification];
  record.verification = verification;
  record.status = verification.outcome;
  Object.assign(meta, { status: record.status, outcome: record.status, verifiedAt: verification.verifiedAt });
  index.title = nextDraft.title;
  index.draftFingerprint = fingerprint(nextDraft);
  publish(pDir, {
    epochId: meta.id,
    before: { record: digest(raw.record), receipt: digest(raw.receipt), draft: digest(draftText), index: digest(state.raw) },
    next: { receipt: verification, record, draft: nextDraft, index }
  }, replace, false);
  return verification;
}

/** IN: 缺省纪元为当前，结论与去首尾空白的证据、备注共同标识观察。
 * OUT: 重发返回原回执及当前索引，不要求后来编辑仍可合并。旧纪元一律只读。TEST: S1–S8。 */
export function kbVerify({ project, epochId, outcome, evidence, note = '' }) {
  return editProject(project, (state, replace) => {
    const { pDir } = state;
    const { currentEpoch } = state.index;
    if (!currentEpoch) throw new Error(`项目 ${project} 尚无已冻结纪元，请先运行 kb freeze ${project}。`);
    const targetId = epochId === undefined ? currentEpoch : epochId;
    const meta = findEpoch(state.index, targetId);
    if (targetId !== currentEpoch) {
      throw new Error(`项目 ${project} 的 ${targetId} 已由 ${currentEpoch} 替代。请用 kb list ${project} --epoch ${targetId} 查看历史。`);
    }
    if (!validOutcome(outcome)) throw new Error(`项目 ${project} 的 --outcome 非法，请用 resolved 或 unresolved。`);
    if (typeof evidence !== 'string' || !evidence.trim()) throw new Error(`项目 ${project} 请用 --evidence 提供非空证据。`);
    if (typeof note !== 'string') throw new Error(`项目 ${project} 请填写 --note 的内容或省略此参数。`);
    const observation = { outcome, evidence: evidence.trim(), note: note.trim() };
    const pending = journalPath(pDir);
    let verification, index = state.index;
    if (existsSync(pending)) {
      const { plan, hash } = parse(read(pending), pending) ?? {};
      if (!plan || hash !== sha256(JSON.stringify(plan)) || plan.epochId !== targetId ||
          !sameProject(plan.next?.index?.project, pDir) || plan.next.index.currentEpoch !== targetId ||
          plan.next.record?.id !== targetId) {
        throw new Error(`项目 ${project} 提交凭据冲突，请核对 ${pending}。`);
      }
      if (observationKey(plan.next.receipt) !== observationKey(observation)) throw pendingError(project);
      assertDistinctPremises(readFrozenGraph(pDir, plan.next.record));
      publish(pDir, plan, replace, true);
      verification = plan.next.receipt;
      index = plan.next.index;
    } else {
      verification = appendVerification(state, meta, observation, replace);
    }
    return { epochId: targetId, outcome, verification, draftPath: join(pDir, 'draft', 'graph.json'), index };
  });
}

function snapshot(pDir, index, epochId) {
  if (!index.epochs.some(e => e.id === epochId)) return null;
  const meta = findEpoch(index, epochId);
  const { record, history } = readHistory({ pDir, index }, meta);
  const { verifications, ...summary } = record;
  // 沿用原记录里的约束、动作和覆盖，缺失的历史判断不可用当前规则补算。
  const { constraints, injections, udeCoverage } = record;
  const assessment = record.assessment ? { ...record.assessment, constraints, injections, udeCoverage } : null;
  return { graph: readFrozenGraph(pDir, record), record: { ...summary, assessment, verification: history.at(-1) ?? null } };
}

export function readProjectEpochs(graphPath, epochId) {
  const pDir = draftProject(resolve(graphPath));
  if (!pDir) return null;
  return consistentRead(pDir, ({ index }) => ({
    pDir, index, view: epochId ? snapshot(pDir, index, epochId) : loadGraph(join(pDir, 'draft', 'graph.json'))
  }));
}

export function loadEpochSnapshot(pDir, epochId) {
  return consistentRead(pDir, ({ index }) => snapshot(pDir, index, epochId));
}

// 直接打开冻结图与从草稿切换到历史共用同一份判断，包括未记录的旧纪元。
export function readGraphView(path) {
  const abs = resolve(path);
  const epoch = frozenEpoch(abs);
  if (!epoch || basename(epoch.file) !== 'graph.json') return loadGraph(abs);
  const view = loadEpochSnapshot(epoch.pDir, epoch.epochId);
  if (!view) throw new Error(`未登记的纪元 ${epoch.epochId}，请核对 ${epoch.pDir} 的项目索引。`);
  return { abs, dir: dirname(abs), ...view };
}

export function formatKbStatus(project) {
  return consistentRead(projectDir(project), formatStatus);
}

function formatStatus({ pDir, index }) {
  const dPath = join(pDir, 'draft', 'graph.json');
  const draftLoaded = existsSync(dPath) ? loadGraph(dPath).graph : null;
  const cur = index.currentEpoch ? index.epochs.find((e) => e.id === index.currentEpoch) : null;
  const chain = index.epochs.length
    ? index.epochs.map((e) => `${e.id}[${e.status}]`).join(' -> ')
    : '尚无冻结纪元';
  const lines = [
    `[KB:${index.project}] ${index.title}`,
    `知识库目录：${pDir}`,
    `演进链：${chain}`,
    cur ? `当前基线：${cur.id} (${cur.status}) | 约束：${cur.constraints.join('；')}` : '当前基线：未冻结',
    cur ? `锁定方案：${cur.solution} | 验收标准：${cur.criteria}` : '锁定方案：待诊断收敛',
    draftLoaded ? `活跃草稿：v${draftLoaded.version}（活跃节点 ${activeNodes(draftLoaded).length}，路径 ${dPath}）` : '活跃草稿：无'
  ];
  return lines.join('\n');
}
