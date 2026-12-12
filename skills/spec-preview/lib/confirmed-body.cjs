// L3: changes、check-spec 和 check-tickets 共用正文中的锁行与代码块边界。
// L4: inspectPreviewLock 无锁返回 undefined，含锁返回 { lock } 或 { error }。历史单摘要锁可读，核对正文必须双锁。
// L4: canonicalSpecBody 返回归一文本。verifyConfirmedBody 成功无返回值，SpecBodyDrift 附 drift。
// L5: lock 是 confirm 签发的 { version, sha256, specSha256 }，摘要针对归档原始字节。
// L6: 先核正文唯一锁行，再核确认版原文摘要，最后比对正文。差异行号取未经归一的已发布正文。
// TEST: node --test skills/spec-preview/tests/{confirmed-body,scenarios}.test.mjs
const { createHash } = require('node:crypto');
const { PreviewError } = require('./preview-error.cjs');

const lockLine = /^[ \t]*(?:[-*][ \t]+)?[`*]*Preview[`*]*:[`*]*[ \t]+[`*]*v(.*)\r?$/;
const lockFields = /^([^\s`*]+)(?:[ \t]+sha256:([^\s`*]*))?(?:[ \t]+spec-sha256:([^\s`*]*))?[`*]*[ \t]*$/;
const digest = /^[a-f0-9]{64}$/;
const sha256Hex = bytes => createHash('sha256').update(bytes).digest('hex');

function mismatch(reason) {
  return new PreviewError('PreviewLockMismatch', `${reason}。请核对当前版本和 confirm 签发的双锁。`);
}

function parseLock(fields) {
  const match = lockFields.exec(fields);
  if (!match) return { error: mismatch('正文 Preview 锁行格式无效') };
  const [, version, sha256, specSha256] = match;
  if (!sha256) return { error: new PreviewError('BLOCKED', '正文锁行缺少 sha256。请使用 confirm 签发的双锁。') };
  if (!/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(Number(version))) return { error: mismatch('正文锁行的 version 无效') };
  if (!digest.test(sha256)) return { error: mismatch('正文锁行的 sha256 无效') };
  if (specSha256 === undefined) return { lock: { version: Number(version), sha256 } };
  if (!digest.test(specSha256)) return { error: mismatch('正文锁行的 spec-sha256 无效') };
  return { lock: { version: Number(version), sha256, specSha256 } };
}

function scanBody(text) {
  const lines = [];
  let preview;
  let fence;
  let block = 'start';
  for (const [index, raw] of text.split('\n').entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)\r?$/.exec(raw);
    if (fence || marker) {
      lines.push({ line: index + 1, raw, code: true });
      if (!fence) fence = marker[1];
      else if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      block = 'start';
      continue;
    }
    if (block === 'start' && /^(?: {4}|\t)/.test(raw)) {
      lines.push({ line: index + 1, raw, code: true });
      continue;
    }
    const match = lockLine.exec(raw);
    if (match) {
      preview = preview ? { error: mismatch(`正文第 ${index + 1} 行重复出现 Preview 锁`) } : parseLock(match[1]);
      continue;
    }
    if (/^ {0,3}(?:[-*+]|\d+[.)])[ \t]+/.test(raw)) block = 'list';
    else if (block !== 'list' || /^\S/.test(raw)) block = raw.trim() ? 'paragraph' : 'start';
    lines.push({ line: index + 1, raw });
  }
  if (lines.at(-1)?.raw === '' && !fence) lines.pop();
  return { lines, preview };
}

function inspectPreviewLock(text) {
  return scanBody(text).preview;
}

function readBody(text) {
  const { lines, preview } = scanBody(text);
  if (preview?.error) throw preview.error;
  if (preview && !preview.lock.specSha256) {
    throw new PreviewError('BLOCKED', '正文锁行缺少 spec-sha256。请使用 confirm 签发的双锁。');
  }
  return { lines, lock: preview?.lock };
}

function restoreLinks(text) {
  return text
    .replace(/(?<![!\\])\[([^\]]+)\]\(<(https?:\/\/[^>\s]+)>\)/g, (link, label, url) => {
      try {
        return decodeURI(url) === label ? label : link;
      } catch (error) {
        if (!(error instanceof URIError)) throw error;
        return link;
      }
    })
    .replace(/(?<![!\\])\[([A-Z]+-\d+)\]\(https:\/\/linear\.app\/[\w-]+\/issue\/\1(?:\/[^)\s/?#]*)?\)/g, '$1');
}

function canonicalInline(line) {
  const parts = line.match(/(`+)(?!`).*?(?<!`)\1(?!`)|[^`]+|`+/g) ?? [];
  const plain = parts.filter(part => !part.startsWith('`')).join('');
  if (/<issue(?:\s|\/?>)/.test(plain)) {
    throw new PreviewError('WrongChannel', '正文含 Linear 渲染标签。请从 GraphQL 读取 description 原文。');
  }
  const singleStar = plain.match(/\*/g)?.length === 1;
  for (let i = 1; i < parts.length - 1; i++) {
    if (!/^`[^`]+`$/.test(parts[i])) continue;
    if (!/\*\*[^*`]+\*\* $/.test(parts[i - 1]) || !/^\*\*[^*`]+\*\*/.test(parts[i + 1])) continue;
    parts[i - 1] = parts[i - 1].replace(/\*\* $/, ' ');
    parts[i + 1] = parts[i + 1].slice(2);
  }
  return parts.map(part => {
    if (part.startsWith('`')) return part;
    return restoreLinks(singleStar ? part.replace(/(?<!\\)\\\*/, '*') : part);
  }).join('');
}

function canonicalLines(lines) {
  const result = [];
  let section = '正文';
  for (const row of lines) {
    const { raw } = row;
    if (row.code) {
      result.push({ ...row, section, value: raw });
      continue;
    }
    section = /^#{1,6} +(.+)$/.exec(raw)?.[1] ?? section;
    let value = raw.replace(/^[-*] /, '- ');
    const prev = result.at(-1);
    if (value.startsWith('- ') && prev?.paragraph) {
      result.push({ line: row.line, section, raw: '', value: '' });
    }
    if (/^\|.*\|$/.test(prev?.value) && /^\|(?: *:?-{2,}:? *\|)+$/.test(value)) {
      value = value.replace(/-{2,}/g, '---');
    }
    const paragraph = !!raw && !/^(?:[\s#|>]|[-*+] |\d+[.)] )/.test(raw);
    result.push({ ...row, section, paragraph, value: canonicalInline(value) });
  }
  return result;
}

function canonicalSpecBody(text) {
  return canonicalLines(readBody(text).lines).map(row => row.value).join('\n') + '\n';
}

/** @typedef {{line:number, section:string, scenario:string|null, expected:string, actual:string}} BodyDrift */
function verifyConfirmedBody(bodyText, confirmedText, lock) {
  const published = readBody(bodyText);
  if (!published.lock) throw mismatch('正文缺少 Preview 锁行');
  if (published.lock.version !== lock.version) throw mismatch('正文锁行的 version 与确认版不符');
  if (published.lock.sha256 !== lock.sha256) throw mismatch('正文锁行的 sha256 与确认版不符');
  if (published.lock.specSha256 !== lock.specSha256) throw mismatch('正文锁行的 spec-sha256 与确认版不符');
  if (sha256Hex(confirmedText) !== lock.specSha256) {
    throw mismatch('确认版原文与锁行的 spec-sha256 不符');
  }

  const expected = canonicalLines(readBody(confirmedText.toString('utf8')).lines);
  const actual = canonicalLines(published.lines);
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (expected[i]?.value === actual[i]?.value) continue;
    const line = actual[i]?.line ?? bodyText.split('\n').length + 1;
    const section = expected[i]?.section ?? actual[i].section;
    const scenario = /^\| *(S\d+) *\|/.exec(expected[i]?.raw)?.[1] ?? null;
    const location = scenario ? `${section} · ${scenario}` : section;
    const error = new PreviewError('SpecBodyDrift', `已发布正文第 ${line} 行（${location}）与确认版不同。请恢复原文或重新确认后发布。`);
    error.drift = { line, section, scenario, expected: expected[i]?.raw ?? '', actual: actual[i]?.raw ?? '' };
    throw error;
  }
}

module.exports = { canonicalSpecBody, verifyConfirmedBody, inspectPreviewLock, sha256Hex };
