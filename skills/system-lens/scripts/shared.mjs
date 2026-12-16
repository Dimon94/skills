// INPUT: 任意值。OUTPUT: 是否为非空字符串。POS: system-lens 各 Lens 共用的最小判定。TEST: ../tests/lens.test.mjs。
export const text = v => typeof v === 'string' && v.trim() !== '';
