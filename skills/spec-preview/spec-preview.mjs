// ==========================================================================
// L3
//   COORD: skills/spec-preview/spec-preview.mjs
//   POS: spec-preview 的契约脚本，解析 CLI 后调用 commands/<command>.mjs。
//   INPUT: 目标项目根目录与下列位置参数。smyw 校验与桥接入口由 smyw.mjs 解析。
//   TEST: node skills/spec-preview/tests/check-skeleton.mjs；node --test skills/spec-preview/tests/*.test.mjs
// L4
//   OUT: 成功退出 0，路径用绝对路径（plan.json），锁定行用 Preview: v<N> sha256:<hex> spec-sha256:<hex>，改动项、语料与基线刷新结果用 JSON。
//   FAIL: PreviewError 输出 <错误码>\t<说明> 到 stderr，退出 1。
//   INVARIANT: 写入目标限于用户缓存。恢复在附件校验失败时保留原状。
// L5
//   PARAM: ref = <repo> <issue>；repo 是目录名，issue 是 Issue 标识或草稿 id。
//   PARAM: lock = <version> <sha256>；版本为正整数，SHA-256 为 64 位小写十六进制。
//   PARAM: feedback、as-built 为文件路径；verdicts、items 为 JSON 数组。
//   PARAM: restore 的 files 为两份已下载附件的路径数组。
//   PARAM: SMYW_DIR 指向 smyw Skill 目录，缺省 ~/.agents/skills/smyw。
//   PARAM: changes 还需 spec-sha256 与标准输入中的已发布 Markdown 原文，锁行须匹配 confirm 输出。
//   PARAM: Issue 规模标签为 scope:bug、scope:small、scope:mmf。
// L6
//   CHAIN: 校验位置参数 → 调用唯一命令单元 → 编码返回值或报告错误。
// ==========================================================================
import { readFileSync } from 'node:fs';
import { init } from './commands/init.mjs';
import { runInitDesign } from './commands/init-design.mjs';
import { runRefreshDesign } from './commands/refresh-design.mjs';
import { build } from './commands/build.mjs';
import { confirm } from './commands/confirm.mjs';
import { corpus } from './commands/corpus.mjs';
import { changes } from './commands/changes.mjs';
import { compare } from './commands/compare.mjs';
import { delta } from './commands/delta.mjs';
import { rekey } from './commands/rekey.mjs';
import { restore } from './commands/restore.mjs';
import { PreviewError } from './preview-error.mjs';

/** @typedef {{ repo: string, issue: string }} PreviewRef */
/** @typedef {{ version: number, sha256: string, specSha256: string }} PreviewLock */
/** @typedef {{ id: string, kind: 'page' | 'node' | 'step' | 'backend', change: 'added' | 'removed' | 'modified' }} ChangeItem */
/** @typedef {{ id: string, verdict: 'match' | 'deviation' | 'missing' | 'extra', evidence: { screenshot?: string, code?: string[] }, accepted?: string }} ItemVerdict */
/** @typedef {{ id: string, kind: ChangeItem['kind'], change: ChangeItem['change'], before: DeltaEvidence, after: DeltaEvidence }} DeltaItem */
/** @typedef {{ screenshot?: string, code?: string[], check?: string }} DeltaEvidence */

const signatures = {
  init:             { run: init,             args: ['ref'],                              format: String },
  'init-design':    { run: runInitDesign,    args: ['optional-app-dir'],                 format: String },
  'refresh-design': { run: runRefreshDesign, args: ['optional-app-dir'],                 format: JSON.stringify },
  build:            { run: build,            args: ['ref'],                              format: String },
  confirm:          { run: confirm,          args: ['ref', 'feedback'],                  format: formatLock },
  corpus:           { run: corpus,           args: ['ref'],                              format: JSON.stringify },
  changes:          { run: changes,          args: ['ref', 'dual-lock', 'body'],         format: JSON.stringify },
  compare:       { run: compare,       args: ['ref', 'lock', 'as-built', 'verdicts'], format: String },
  delta:         { run: delta,         args: ['ref', 'items'],                     format: String },
  rekey:         { run: rekey,         args: ['ref', 'ref'] },
  restore:       { run: restore,       args: ['ref', 'files'],                     format: String },
};

function formatLock({ version, sha256, specSha256 }) {
  return `Preview: v${version} sha256:${sha256} spec-sha256:${specSha256}`;
}

function readLock(rawVersion, sha256) {
  const version = Number(rawVersion);
  if (!/^[1-9]\d*$/.test(rawVersion) || !Number.isSafeInteger(version) || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new PreviewError('BLOCKED', 'lock 需要正整数版本和 64 位小写 SHA-256');
  }
  return { version, sha256 };
}

function readDualLock(rawVersion, sha256, specSha256) {
  const base = readLock(rawVersion, sha256);
  if (!/^[a-f0-9]{64}$/.test(specSha256)) {
    throw new PreviewError('BLOCKED', 'dual-lock 需要 64 位小写 spec-sha256');
  }
  return { ...base, specSha256 };
}

function readPublishedBody() {
  const text = process.stdin.isTTY ? '' : readFileSync(0, 'utf8');
  if (!text.trim()) {
    throw new PreviewError('BLOCKED', 'changes 缺少已发布正文。请从标准输入传入 Linear GraphQL 的 description 原文。');
  }
  return text;
}

function readArray(value, name) {
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new PreviewError('BLOCKED', `${name} 必须是 JSON 数组`);
  }
  if (!Array.isArray(parsed)) throw new PreviewError('BLOCKED', `${name} 必须是 JSON 数组`);
  return parsed;
}

const parameters = {
  ref: { words: ['repo', 'issue'], read: (repo, issue) => ({ repo, issue }) },
  'optional-app-dir': { words: ['[app-dir]'], optional: true, read: (appDir = '') => String(appDir) },
  lock: { words: ['version', 'sha256'], read: readLock },
  'dual-lock': { words: ['version', 'sha256', 'spec-sha256'], read: readDualLock },
  body: { words: [], read: readPublishedBody },
  feedback: { words: ['feedback'], read: String },
  'as-built': { words: ['as-built'], read: String },
  verdicts: { words: ['verdicts-json'], read: value => readArray(value, 'verdicts') },
  items: { words: ['items-json'], read: value => readArray(value, 'items') },
  files: { words: ['files-json'], read: value => readArray(value, 'files') },
};

function parseArgs(command, args, signature) {
  const fields = signature.args.map(name => parameters[name]);
  const words = fields.flatMap(field => field.words);
  const minArgs = fields.filter(f => !f.optional).flatMap(f => f.words).length;
  const maxArgs = words.length;
  if (args.length < minArgs || args.length > maxArgs || args.some(arg => !arg.trim())) {
    throw new PreviewError('BLOCKED', `用法：spec-preview.mjs ${command} ${words.map(word => `<${word}>`).join(' ')}`);
  }
  let offset = 0;
  return fields.map(({ words, optional, read }) => {
    if (optional && offset >= args.length) return read();
    const raw = args.slice(offset, offset + words.length);
    offset += words.length;
    return read(...raw);
  });
}

async function main([command, ...args]) {
  if (!Object.hasOwn(signatures, command)) {
    throw new PreviewError('BLOCKED', `可用命令：${Object.keys(signatures).join('、')}`);
  }
  const signature = signatures[command];
  const result = await signature.run(...parseArgs(command, args, signature));
  if (signature.format) console.log(signature.format(result));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof PreviewError)) throw error;
  console.error(`${error.code}\t${error.message}`);
  process.exitCode = 1;
}
