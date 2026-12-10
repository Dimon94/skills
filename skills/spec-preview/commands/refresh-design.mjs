// L3: 合入主干后刷新目标项目 DESIGN.md 现状坐标区块，保留「视觉与交互约束」节并校验零悬空引用。
import { refreshDesign } from '../design-baseline.mjs';

export function runRefreshDesign(appDir = '') {
  return refreshDesign(process.cwd(), appDir);
}
