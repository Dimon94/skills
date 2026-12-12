// ==========================================================================
// L4: 校验文案、DESIGN.md 零悬空引用、spec-draft.md 与 smyw Wireflow 结构后，
//     原子归档 plan-v<N>.json 与 spec-draft-v<N>.md，成功返回 plan.json 绝对路径。
// L5: smyw 校验进程最多运行 10 秒。任一校验失败均退出 1，不写归档。
// L6: 核验源路径 → 校验版本、spec-draft.md、DESIGN.md 与文案 → smyw --check → 核对改动项 id 唯一性 → 归档双文件。
// ==========================================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertPreviewCopy } from '../copy-lint.mjs';
import { checkDesignBaseline } from '../design-baseline.mjs';
import { requirePlanVersion } from '../feedback.mjs';
import { changeItems } from '../lib/change-items.cjs';
import { assertPreviewTarget, previewDirectory } from '../preview-dir.mjs';
import { PreviewError } from '../preview-error.mjs';
import { checkPreview } from '../render.mjs';

function readPlan(path) {
  try {
    const bytes = readFileSync(path);
    return { bytes, plan: JSON.parse(bytes.toString('utf8')) };
  } catch (error) {
    throw new PreviewError('BLOCKED', `无法读取 Spec 预览输入 ${path}：${error.message}`);
  }
}

function readSpecDraft(path) {
  try {
    const bytes = readFileSync(path);
    if (!bytes.toString('utf8').trim()) {
      throw new PreviewError('MissingEvidence', `Spec 文本源 ${path} 为空。请先写入 spec-draft.md 后再构建。`);
    }
    return bytes;
  } catch (error) {
    if (error instanceof PreviewError) throw error;
    throw new PreviewError('MissingEvidence', `缺少 Spec 文本源 ${path}（${error.code}）。请先将草稿写入预览目录的 spec-draft.md。`);
  }
}

export function build(ref) {
  const directory = previewDirectory(ref);
  const source = join(directory, 'plan.json');
  const specSource = join(directory, 'spec-draft.md');
  assertPreviewTarget(source, directory);
  assertPreviewTarget(specSource, directory);
  const { bytes, plan } = readPlan(source);
  const version = requirePlanVersion(plan, source);
  const specBytes = readSpecDraft(specSource);
  const archive = join(directory, `plan-v${version}.json`);
  const specArchive = join(directory, `spec-draft-v${version}.md`);
  assertPreviewTarget(archive, directory);
  assertPreviewTarget(specArchive, directory);
  checkDesignBaseline(process.cwd());
  assertPreviewCopy(plan);
  checkPreview(source);
  changeItems(plan);
  writeFileSync(archive, bytes);
  writeFileSync(specArchive, specBytes);
  assertPreviewTarget(archive, directory);
  assertPreviewTarget(specArchive, directory);
  return source;
}
