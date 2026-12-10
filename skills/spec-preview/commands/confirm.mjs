// L4: 返回构建归档 plan-v<N>.json 与 spec-draft-v<N>.md 原始字节的双 SHA-256。确认不写入缓存。
// L6: 根据当前版本检查反馈（无人值守 spec_review: auto 传 --auto 跳过人工反馈校验，仍核验双归档），再读对应双归档。未确认报 NotConfirmed，缺归档报 MissingEvidence。
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { assertFeedbackConfirmed, readEvidence, readVersion } from '../feedback.mjs';
import { assertPreviewTarget, previewDirectory } from '../preview-dir.mjs';

const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function confirm(ref, feedback) {
  const directory = previewDirectory(ref);
  const source = join(directory, 'plan.json');
  assertPreviewTarget(source, directory);
  const version = readVersion(source);
  if (feedback !== '--auto') assertFeedbackConfirmed(feedback, version);
  const archive = join(directory, `plan-v${version}.json`);
  const specArchive = join(directory, `spec-draft-v${version}.md`);
  assertPreviewTarget(archive, directory);
  assertPreviewTarget(specArchive, directory);
  const frozen = readEvidence(archive, '请先构建当前版本的 Spec 预览。');
  const frozenSpec = readEvidence(specArchive, '请先构建当前版本的 Spec 预览以归档 spec-draft.md。');
  return { version, sha256: sha256Hex(frozen), specSha256: sha256Hex(frozenSpec) };
}
