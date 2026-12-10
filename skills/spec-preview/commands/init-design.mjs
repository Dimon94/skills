// L4: 初始化目标项目 DESIGN.md（支持单应用仓根或 Monorepo 应用目录）并自检零悬空引用。
import { initDesign } from '../design-baseline.mjs';

export function runInitDesign(appDir = '') {
  return initDesign(process.cwd(), appDir);
}
