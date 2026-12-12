const { isDeepStrictEqual } = require('node:util');
const { stop } = require('./turn.js');

const scope = process.argv[2];
// S1 是整体验收，S2、S3 是结果和状态的独立检查场景。
const scenario = { all: 'S1', results: 'S2', status: 'S3' }[scope];
if (typeof scenario !== 'string') throw Error('用法：node check.cjs status|results|all');

// R1 的独立预期是停止前的列表，保留顺序和重复次数。给产品单独的副本。
const inputs = [['第一段'], ['换一段'], ['开头', '结尾'], ['重复', '重复']];
const cases = inputs.map(input => {
  const seen = stop({ status: 'running', results: [...input] });
  const ok = (scope === 'results' || seen.status === 'stopped')
    && (scope === 'status' || isDeepStrictEqual(seen.results, input));
  return { input, seen, ok };
});
console.log(JSON.stringify({ scenario, cases }));
process.exitCode = cases.every(c => c.ok) ? 0 : 1;
