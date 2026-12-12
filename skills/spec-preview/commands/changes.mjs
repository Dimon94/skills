// ==========================================================================
// L3: changes 从只读预览缓存取得双归档，正文核对归 lib/confirmed-body.cjs。
// L4: 只读。任一双锁不符（plan-v<N>.json / spec-draft-v<N>.md / 当前 spec-draft.md）报 PreviewLockMismatch，缺文件报 MissingEvidence。
// L5: lock.version 对应当前 plan.json，lock.sha256 与 lock.specSha256 对应双归档原始字节。
// L6: 当前版本与方案摘要 → 正文锁、原文摘要与正文差异 → 当前草稿 → 提取改动项。
// TEST: skills/spec-preview/tests/{scenarios,unified-review,confirmed-body}.test.mjs
// ==========================================================================
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readEvidence, readVersion } from '../feedback.mjs';
import { changeItems } from '../lib/change-items.cjs';
import { verifyConfirmedBody } from '../lib/confirmed-body.cjs';
import { assertPreviewTarget, previewDirectory } from '../preview-dir.mjs';
import { PreviewError } from '../preview-error.mjs';

const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function changes(ref, lock, bodyText) {
  const directory = previewDirectory(ref);
  const source = join(directory, 'plan.json');
  const specSource = join(directory, 'spec-draft.md');
  assertPreviewTarget(source, directory);
  assertPreviewTarget(specSource, directory);
  const version = readVersion(source);
  if (version !== lock.version) {
    throw new PreviewError('PreviewLockMismatch', `version 不符，当前预览为 v${version}，锁定版为 v${lock.version}。请重新确认当前预览。`);
  }

  const archive = join(directory, `plan-v${version}.json`);
  const specArchive = join(directory, `spec-draft-v${version}.md`);
  assertPreviewTarget(archive, directory);
  assertPreviewTarget(specArchive, directory);
  const frozen = readEvidence(archive, '请先构建当前版本的 Spec 预览。');
  if (sha256Hex(frozen) !== lock.sha256) {
    throw new PreviewError('PreviewLockMismatch', `${archive} 的 sha256 与锁定行不一致。请重新确认当前预览。`);
  }
  const frozenSpec = readEvidence(specArchive, '请先构建当前版本的 Spec 预览以归档 spec-draft.md。');
  verifyConfirmedBody(bodyText, frozenSpec, lock);
  const liveSpec = readEvidence(specSource, '缺少当前 spec-draft.md。请核对预览目录后重新构建。');
  if (sha256Hex(liveSpec) !== lock.specSha256) {
    throw new PreviewError('PreviewLockMismatch', `${specSource} 的 SHA-256 与双锁 spec-sha256 不一致。请重新构建并确认当前预览。`);
  }

  let plan;
  try {
    plan = JSON.parse(frozen);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new PreviewError('BLOCKED', `无法解析 ${archive}：${error.message}。请重新构建并确认预览。`);
  }
  return changeItems(plan);
}
