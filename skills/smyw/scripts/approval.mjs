// smyw 确认文件格式的唯一定义：写入方 serve.mjs 与读取方（spec-preview、t3code-autopilot）共用。
import { createHash } from 'node:crypto';

const BINDING = /^<!-- smyw-binding: sha256:([0-9a-f]{64}) -->$/m;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export const bindingLine = (digest) => `<!-- smyw-binding: sha256:${digest} -->`;

/** @returns {'none' | 'legacy' | 'stale' | 'bound'} legacy 为无绑定的旧格式，stale 为绑定的内容已变化。 */
export function approvalState(markdown, digest) {
  if (markdown == null) return 'none';
  const bound = BINDING.exec(markdown)?.[1];
  if (!bound) return 'legacy';
  return bound === digest ? 'bound' : 'stale';
}
