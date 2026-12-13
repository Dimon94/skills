#!/usr/bin/env node
// ==========================================================================
// L3
//   COORD: skills/t3code-autopilot/scripts/topology.js
//   INPUT: plan（按 MMF 依赖图与 writeSet 划分 Autopilot-full 并行与 Autopilot-stack 堆叠）
//          merge-prefix（计算堆叠栈自底向上连续已验真可合入前缀）
//          patch-id（计算 base..head 的稳定 git patch-id，用于 rebase 后验真沿用判定）
//   OUTPUT: JSON 拓扑与门禁裁决结果
//   POS: ADR 0026 第 3 节交付拓扑分层映射的确定性内核（保持 1 MMF = 1 MR）
//   TEST: node --test skills/t3code-autopilot/tests/adr-0026-gates.test.js
// L4
//   IN: mmfs = [{ id, blockedBy?: string[], writeSet?: string[] }]
//   OUT: full（无依赖且写入互斥的独立并行 MMF）、stacks（自底向上拓扑序堆叠链）
//   FAIL: 存在重复 id、未知 blockedBy、或依赖成环时 fail-close 抛出错误
// ==========================================================================
'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

function sharesWriteSet(a, b) {
  if (!a.writeSet.size || !b.writeSet.size) return false;
  for (const target of a.writeSet) if (b.writeSet.has(target)) return true;
  return false;
}

function planTopology(mmfs) {
  if (!Array.isArray(mmfs) || !mmfs.length) {
    throw new Error('mmfs 必须为非空数组');
  }
  const byId = new Map();
  for (const raw of mmfs) {
    const id = String(raw?.id || '').trim();
    if (!id) throw new Error('每个 MMF 必须有非空 id');
    if (byId.has(id)) throw new Error(`重复的 MMF id：${id}`);
    byId.set(id, {
      id,
      blockedBy: Array.isArray(raw.blockedBy) ? raw.blockedBy.map((d) => String(d).trim()).filter(Boolean) : [],
      writeSet: new Set(Array.isArray(raw.writeSet) ? raw.writeSet.map((w) => String(w).trim()).filter(Boolean) : []),
    });
  }

  for (const node of byId.values()) {
    for (const dep of node.blockedBy) {
      if (!byId.has(dep)) throw new Error(`MMF ${node.id} 的依赖 ${dep} 不在当前清单中`);
      if (dep === node.id) throw new Error(`MMF ${node.id} 不能依赖自身`);
    }
  }

  // 拓扑排序（同时检测环）
  const inDegree = new Map([...byId.keys()].map((id) => [id, 0]));
  const dependents = new Map([...byId.keys()].map((id) => [id, []]));
  for (const node of byId.values()) {
    for (const dep of node.blockedBy) {
      inDegree.set(node.id, inDegree.get(node.id) + 1);
      dependents.get(dep).push(node.id);
    }
  }
  const queue = [...byId.keys()].filter((id) => inDegree.get(id) === 0);
  const topo = [];
  while (queue.length) {
    const id = queue.shift();
    topo.push(id);
    for (const next of dependents.get(id)) {
      inDegree.set(next, inDegree.get(next) - 1);
      if (inDegree.get(next) === 0) queue.push(next);
    }
  }
  if (topo.length !== byId.size) {
    const cyclic = [...byId.keys()].filter((id) => !topo.includes(id));
    throw new Error(`MMF 依赖成环：${cyclic.join(', ')}`);
  }

  // 无向连通分量（依赖边或 writeSet 重叠都归入同一栈）
  const adj = new Map([...byId.keys()].map((id) => [id, new Set()]));
  const ids = [...byId.keys()];
  for (const node of byId.values()) {
    for (const dep of node.blockedBy) {
      adj.get(node.id).add(dep);
      adj.get(dep).add(node.id);
    }
  }
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (sharesWriteSet(byId.get(ids[i]), byId.get(ids[j]))) {
        adj.get(ids[i]).add(ids[j]);
        adj.get(ids[j]).add(ids[i]);
      }
    }
  }

  const visited = new Set();
  const full = [];
  const stacks = [];
  for (const id of topo) {
    if (visited.has(id)) continue;
    const comp = [];
    const dfs = [id];
    visited.add(id);
    while (dfs.length) {
      const cur = dfs.pop();
      comp.push(cur);
      for (const nxt of adj.get(cur)) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          dfs.push(nxt);
        }
      }
    }
    const ordered = topo.filter((x) => comp.includes(x));
    if (ordered.length === 1) full.push(ordered[0]);
    else stacks.push(ordered);
  }

  return {
    invariant: '1 MMF = 1 MR',
    autopilot_full: full,
    autopilot_stack: stacks,
  };
}

function canReuseVerification({ previousPatchId, currentPatchId }) {
  if (!previousPatchId || !currentPatchId) return false;
  return String(previousPatchId).trim() === String(currentPatchId).trim();
}

function contiguousVerifiedPrefix(stack) {
  if (!Array.isArray(stack)) throw new Error('stack 必须为数组');
  const mergeable = [];
  const blocked = [];
  let halted = false;
  let haltReason = null;

  for (const item of stack) {
    const id = String(item?.id || '').trim();
    if (!id) throw new Error('stack 元素缺少 id');
    if (halted) {
      blocked.push({ id, reason: `blocked_by_lower_stack:${haltReason}` });
      continue;
    }
    if (!item.verified) {
      halted = true;
      haltReason = `${id}:unverified`;
      blocked.push({ id, reason: 'unverified' });
      continue;
    }
    if (item.patchId || item.verifiedPatchId) {
      if (!canReuseVerification({ previousPatchId: item.verifiedPatchId, currentPatchId: item.patchId })) {
        halted = true;
        haltReason = `${id}:patch_id_changed`;
        blocked.push({ id, reason: 'patch_id_changed' });
        continue;
      }
    }
    mergeable.push(id);
  }
  return { mergeable, blocked };
}

function computePatchId(repoDir, baseRef, headRef) {
  const diff = execFileSync('git', ['-C', repoDir, 'diff', `${baseRef}..${headRef}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (!diff.trim()) return '';
  const out = execFileSync('git', ['patch-id', '--stable'], { input: diff, encoding: 'utf8' });
  return out.trim().split(/\s+/)[0] || '';
}

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  }
  return { cmd, flags };
}

if (require.main === module) {
  try {
    const { cmd, flags } = parseArgs(process.argv.slice(2));
    if (cmd === 'plan') {
      const data = JSON.parse(fs.readFileSync(flags.input, 'utf8'));
      console.log(JSON.stringify(planTopology(data), null, 2));
    } else if (cmd === 'merge-prefix') {
      const data = JSON.parse(fs.readFileSync(flags.input, 'utf8'));
      console.log(JSON.stringify(contiguousVerifiedPrefix(data), null, 2));
    } else if (cmd === 'patch-id') {
      if (!flags.repo || !flags.base || !flags.head) throw new Error('用法: topology.js patch-id --repo <dir> --base <ref> --head <ref>');
      const patchId = computePatchId(flags.repo, flags.base, flags.head);
      console.log(JSON.stringify({ base: flags.base, head: flags.head, patchId }, null, 2));
    } else {
      throw new Error('未知命令；支持 plan | merge-prefix | patch-id');
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  }
}

module.exports = { planTopology, contiguousVerifiedPrefix, canReuseVerification, computePatchId };
