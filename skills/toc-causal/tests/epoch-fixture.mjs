import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// 旧纪元用例依赖 v19 的原边和版本号。只在临时副本中把筛选延误列为痛点。
export function epochFixture(dir) {
  const graph = JSON.parse(readFileSync(new URL('../examples/overseas-video-selection/graph.json', import.meta.url)));
  Object.assign(graph.nodes.find(n => n.id === 'n4'), { kind: 'ude', label: '首批方向迟迟未选出' });
  const file = join(dir, 'epoch-source.json');
  writeFileSync(file, JSON.stringify(graph));
  return file;
}
