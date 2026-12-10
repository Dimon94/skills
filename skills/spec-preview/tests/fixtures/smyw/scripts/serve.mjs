// 夹具实现 smyw v0.3.0 serve.mjs --check 的最小结构校验。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const args = process.argv.slice(2);
const source = args.find(arg => !arg.startsWith('-'));
if (!args.includes('--check') || !source) {
  console.error('用法: serve.mjs <plan.json> --check');
  process.exit(2);
}

const planPath = resolve(source);
const planDir = dirname(planPath);
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const errors = [];
const pages = Array.isArray(plan?.pages) ? plan.pages : [];
const flows = Array.isArray(plan?.flows) ? plan.flows : [];
const backend = Array.isArray(plan?.backend) ? plan.backend : [];
const hasSpecDraft = existsSync(resolve(planDir, 'spec-draft.md'));
if (!pages.length && !flows.length && !backend.length && !hasSpecDraft) {
  errors.push('方案不能为空：至少需要提供 pages、flows、backend 或同目录 spec-draft.md 之一');
}
for (const page of pages) {
  if (!page?.id) errors.push('pages 中存在缺少 id 的页面');
  if (!page?.path && !page?.html) errors.push(`页面「${page?.name || page?.id}」必须提供 path 或 html`);
  for (const field of ['patch', 'css', 'html']) {
    if (page?.[field] && !existsSync(resolve(planDir, page[field]))) {
      errors.push(`页面「${page?.name || page?.id}」的 ${field} 文件不存在：${page[field]}`);
    }
  }
}
if (errors.length) {
  for (const err of errors) console.error('✖ ' + err);
  process.exit(1);
}
console.log('✔ 校验通过');
