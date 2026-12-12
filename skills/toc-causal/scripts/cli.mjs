#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const execFileAsync = promisify(execFile);
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ANNOTATION_KINDS,
  CLOUD_EDGES,
  CONSTRAINT_TYPES,
  EDGE_GATES,
  KIND_LABEL_ZH,
  META_CHANGE,
  NODE_KINDS,
  NODE_STATUSES,
  STATUS_LABEL_ZH,
  analyzeRelations,
  addEvidence,
  assessGraph,
  describeEvidence,
  formatBasis,
  createEmptyGraph,
  formatRelation,
  formatStatusSummary,
  loadGraph,
  percent,
  saveGraph,
  validateGraph
} from './lib.mjs';
import { exportMarkdown } from './export-md.mjs';
import { assertWritableOutput } from './project-files.mjs';
import { startDaemon, stopDaemon } from './daemon.mjs';
import {
  CONFIG_FILE,
  draftGraphPath,
  formatKbStatus,
  kbFreeze,
  kbInit,
  kbVerify,
  listVerifications,
  loadProjectIndex,
  readGraphView,
  requireKbRoot,
  resolveKbRoot,
  setKbRoot
} from './kb.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function capturePng(chromeBin, url, outPath) {
  // With an empty HOME, Chrome otherwise prompts to create a macOS login keychain.
  const profile = mkdtempSync(join(tmpdir(), 'toc-snapshot-'));
  try {
    await execFileAsync(chromeBin, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars',
      '--window-size=1440,900', '--virtual-time-budget=2000',
      `--user-data-dir=${profile}`,
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      `--screenshot=${outPath}`, `${url}/?snapshot=1`
    ], { timeout: 15000 });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

function parseFlags(args) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        flags[a.slice(2)] = args[++i];
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

function requireFlag(flags, key, hint) {
  const v = flags[key];
  if (!v || v === true) fail(`缺少必填参数 --${key}（${hint}）`);
  return String(v);
}

function printHelp() {
  console.log(`toc-causal CLI — 约束理论因果诊断工作台（Agent-First）

用法：
  node cli.mjs init <file> --title <标题> --goal <目标> [--id <id>]
  node cli.mjs meta set <file> [--title <标题>] [--goal <目标>]
  node cli.mjs status <file>
  node cli.mjs inspect <file> <nodeId|edgeId>
  node cli.mjs check <file>
  node cli.mjs export <file> [--out <mdFile>]
    冻结图只读。补证请用 kb draft-path 找到草稿，导出历史请用 --out 指定纪元目录外的文件。

  node cli.mjs node add <file> --id <id> --kind <${NODE_KINDS.join('|')}> --label <白话标题> [--status <${NODE_STATUSES.join('|')}>] [--constraint-type <${CONSTRAINT_TYPES.join('|')}>] [--subordinate <停做动作>] [--detail <说明>] [--source <来源> --evidence <摘要>]
  node cli.mjs node edit <file> <id> [--label <白话标题>] [--detail <说明>] [--kind <${NODE_KINDS.join('|')}>] [--constraint-type <${CONSTRAINT_TYPES.join('|')}>] [--subordinate <停做动作>]
  node cli.mjs node set-status <file> <id> --status <${NODE_STATUSES.join('|')}> [--constraint-type <${CONSTRAINT_TYPES.join('|')}>] [--subordinate <停做动作>] [--source <来源> --evidence <摘要>] [--archive]
  node cli.mjs node rm <file> <id>

  node cli.mjs edge add <file> --id <id> --from <id1[,id2]> --to <id> [--gate <${EDGE_GATES.join('|')}>] [--note <说明>]
  node cli.mjs edge rm <file> <id>

  node cli.mjs group add <file> --id <id> --label <逻辑块标题> --nodes <n1,n2[,n3]> [--collapsed]
  node cli.mjs group collapse <file> <id>
  node cli.mjs group expand <file> <id>
  node cli.mjs group rm <file> <id>

  node cli.mjs evidence add <file> <nodeId> --source <来源> --summary <事实摘要> [--author <agent|human>] [--supports-edge <指向该节点的边号>]

  node cli.mjs cloud set <file> --goal <A> --need-b <B> --need-c <C> --action-d <D> --action-d-prime <D'>
  node cli.mjs cloud add-assumption <file> --id <id> --edge <${CLOUD_EDGES.join('|')}> --text <假设> [--status <${NODE_STATUSES.join('|')}>] [--injection <破局动作>]

  node cli.mjs question add <file> --id <id> --prompt <白话追问> --options "项1|项2" [--title <短标题>] [--recommend <从零起的索引>] [--anchors <id1,id2>] [--intent <意图>] [--no-custom]
    用 | 分隔 2–4 个互斥的非空选项。--anchors 只填图中已有的节点或边 ID。
    核实事实时省略 --recommend（存为 null）。经营取舍时填本题的选项编号，在 --prompt 写清建议和理由。
  node cli.mjs question list <file>
  node cli.mjs question close <file> <qId>

  node cli.mjs inbox <file>
  node cli.mjs ack <file> <annId|qId>

  node cli.mjs serve <file> [--port <p>] [--daemon] [--open]
  node cli.mjs snapshot <file> [--out <pngFile>]
  node cli.mjs stop <file>

  node cli.mjs kb config [--set <path>]
  node cli.mjs kb init <project> --title <标题> --goal <目标> [--from <graph.json>]
  node cli.mjs kb status <project>
  node cli.mjs kb list <project> [--epoch <id>]  指定纪元可查看历次验真
  node cli.mjs kb draft-path <project>
  node cli.mjs kb freeze <project> --solution <锁定方案> --criteria <验收标准> [--force-reason <例外原因>] [--no-snapshot]
    至少记录一项痛点。结构覆盖低于 70% 才可说明独立问题例外。证据缺口随基线保存。
  node cli.mjs kb verify <project> --outcome <resolved|unresolved> --evidence <真实结果> [--epoch <id>] [--note <说明>]
    只写当前纪元。原参数重试只记一次，新一轮同文观察请在备注中注明观察期。`);
}

function assertWriteValid(graph) {
  const errs = validateGraph(graph, { allowIsolated: true });
  if (errs.length) fail(`写操作被校验拒绝：\n${errs.map((e) => '  - ' + e).join('\n')}`);
}

// IN: 顾问在 prompt 解释取舍，推荐只对应本题整理后的选项。
// FAIL: 仅在出题时核对选项、推荐和原图锚点，拒绝后可用原题号重试。
// TEST: repo://skills/toc-causal/tests/toc-causal.test.mjs 的 question add 和 visual advisor。
function addQuestion(graph, flags) {
  const id = requireFlag(flags, 'id', '追问唯一 ID');
  const prompt = requireFlag(flags, 'prompt', '面向业务方的白话追问');
  const options = typeof flags.options === 'string'
    ? flags.options.split('|').map((s) => s.trim()).filter(Boolean)
    : [];
  if (options.length < 2 || options.length > 4 || new Set(options).size !== options.length) {
    fail(`追问 ${id} 的 --options 需要 2–4 个不同的非空选项，用 | 分隔。`);
  }
  const indices = options.map((_, i) => String(i));
  const recommendedIndex = flags.recommend === undefined ? null : indices.indexOf(flags.recommend);
  if (recommendedIndex === -1) {
    fail(`追问 ${id} 的 --recommend 只能填 ${indices.join(' 或 ')}，无建议时省略该参数。`);
  }
  const anchorIds = typeof flags.anchors === 'string'
    ? flags.anchors.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const targets = new Set([...graph.nodes, ...graph.edges].map((item) => item.id));
  const missing = anchorIds.filter((anchor) => !targets.has(anchor));
  if (missing.length) {
    fail(`追问 ${id} 的 --anchors 找不到 ${missing.join('、')}，请改用图中已有的节点或边 ID。`);
  }
  graph.questions.push({
    id,
    title: flags.title && flags.title !== true ? flags.title : prompt.slice(0, 18),
    prompt,
    options,
    recommendedIndex,
    anchorIds,
    intent: flags.intent && flags.intent !== true ? flags.intent : '',
    allowCustom: !flags['no-custom'],
    status: 'open',
    answer: null,
    createdAt: new Date().toISOString()
  });
  return id;
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    printHelp();
    return;
  }

  const cmd = argv[0];

  if (cmd === 'init') {
    const { pos, flags } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const title = requireFlag(flags, 'title', '图谱标题');
    const goal = requireFlag(flags, 'goal', '共同终局目标');
    const id = flags.id && flags.id !== true ? String(flags.id) : undefined;
    const graph = createEmptyGraph({ id, title, goal });
    saveGraph(pos[0], graph);
    console.log(`OK init ${resolve(pos[0])} (v${graph.version})`);
    return;
  }

  if (cmd === 'meta') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'set') {
      if (!pos[0]) fail('用法：meta set <file> [--title <标题>] [--goal <目标>]');
      const { graph } = loadGraph(pos[0]);
      let changed = false;
      if (flags.title && flags.title !== true) {
        graph.title = String(flags.title);
        changed = true;
      }
      if (flags.goal && flags.goal !== true) {
        graph.goal = String(flags.goal);
        changed = true;
      }
      if (!changed) fail('请至少提供 --title 或 --goal 之一');
      assertWriteValid(graph);
      saveGraph(pos[0], graph, META_CHANGE);
      console.log(`OK meta set ${resolve(pos[0])} (v${graph.version})`);
      return;
    }
    fail(`未知 meta 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'status') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const { graph, record } = readGraphView(pos[0]);
    console.log(formatStatusSummary(graph, record));
    return;
  }

  if (cmd === 'inspect') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0] || !pos[1]) fail('用法：inspect <file> <nodeId|edgeId>');
    const { graph } = readGraphView(pos[0]);
    const targetId = pos[1];
    const relations = analyzeRelations(graph);
    const describe = (edge) => `${edge.id}（${formatRelation(graph, edge, relations)}）`;
    const node = graph.nodes.find((n) => n.id === targetId);
    if (node) {
      const inc = graph.edges.filter((e) => e.to === targetId).map(describe);
      const out = graph.edges.filter((e) => e.from.includes(targetId)).map(describe);
      const anns = graph.annotations.filter((a) => a.targetId === targetId && a.status === 'open');
      console.log(`[node:${node.id}] ${KIND_LABEL_ZH[node.kind]} | ${STATUS_LABEL_ZH[node.status]}${node.archived ? ' | 已归档' : ''}`);
      console.log(`标题：${node.label}`);
      if (node.detail) console.log(`详情：${node.detail}`);
      console.log(`入边：${inc.length ? inc.join('；') : '无'}`);
      console.log(`出边：${out.length ? out.join('；') : '无'}`);
      console.log(`证据(${(node.evidence || []).length})：`);
      for (const ev of node.evidence || []) console.log('  - ' + describeEvidence(graph, ev));
      if (anns.length) {
        console.log(`未读批注(${anns.length})：`);
        for (const a of anns) console.log(`  - [${a.id}] (${a.kind}) ${a.text}`);
      }
      return;
    }
    const edge = graph.edges.find((e) => e.id === targetId);
    if (edge) {
      const anns = graph.annotations.filter((a) => a.targetId === targetId && a.status === 'open');
      console.log(`[edge:${edge.id}] ${formatRelation(graph, edge, relations)}（${edge.gate}）`);
      const target = graph.nodes.find(n => n.id === edge.to);
      const bound = (target.evidence || []).filter(ev => ev.supportsEdge?.id === edge.id);
      for (const ev of bound) console.log('  - ' + describeEvidence(graph, ev));
      if (!bound.length) console.log('因果依据未标明，支持范围 Unknown。');
      if (edge.note) console.log(`说明：${edge.note}`);
      if (anns.length) {
        console.log(`未读批注(${anns.length})：`);
        for (const a of anns) console.log(`  - [${a.id}] (${a.kind}) ${a.text}`);
      }
      return;
    }
    const group = (graph.groups || []).find((g) => g.id === targetId);
    if (group) {
      console.log(`[group:${group.id}] ${group.label} | ${group.collapsed ? '已收起' : '已展开'} | 成员(${group.nodeIds.length})：${group.nodeIds.join(', ')}`);
      return;
    }
    fail(`找不到节点、连线或逻辑块：${targetId}`);
  }

  if (cmd === 'check') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const { graph, record } = readGraphView(pos[0]);
    if (record) {
      const basis = formatBasis(graph, record.assessment, { freeze: record });
      console.log([`${record.id} 只读`, basis.summary, ...basis.lines].join('\n'));
      return;
    }
    const assessment = assessGraph(graph);
    const { errors, udeCoverage: cov } = assessment;
    const { summary, lines } = formatBasis(graph, assessment, { warningPrefix: 'WARN: ' });
    if (errors.length) fail(['FAIL', summary, ...lines].join('\n'));
    const covStr = cov.totalUdes ? `, udeCoverage ${cov.coveredUdes}/${cov.totalUdes} (${percent(cov.ratio)}%)` : '';
    console.log(`PASS [${graph.id}] v${graph.version} (${graph.nodes.length} nodes, ${graph.edges.length} edges${covStr})`);
    console.log([summary, ...lines].join('\n'));
    return;
  }

  if (cmd === 'export') {
    const { pos, flags } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const { abs, dir, graph, record } = readGraphView(pos[0]);
    const errs = record ? [] : validateGraph(graph);
    if (errs.length) {
      fail(`导出前校验未通过，请先修复：\n${errs.map((e) => '  - ' + e).join('\n')}`);
    }
    const md = exportMarkdown(graph);
    const outPath = flags.out && flags.out !== true ? resolve(String(flags.out)) : join(dir, `${graph.id}.md`);
    assertWritableOutput(outPath);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, md, 'utf8');
    console.log(`OK export ${outPath} (from ${abs} v${graph.version})`);
    return;
  }

  if (cmd === 'node') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'add') {
      if (!pos[0]) fail('用法：node add <file> --id <id> --kind <k> --label <l>');
      const { graph } = loadGraph(pos[0]);
      const id = requireFlag(flags, 'id', '节点唯一 ID');
      const kind = requireFlag(flags, 'kind', NODE_KINDS.join('|'));
      const label = requireFlag(flags, 'label', '一句话白话标题');
      const status = flags.status && flags.status !== true ? String(flags.status) : 'assumption';
      const nodeObj = {
        id,
        kind,
        label,
        detail: flags.detail && flags.detail !== true ? String(flags.detail) : '',
        status,
        evidence: [],
        archived: Boolean(flags.archive)
      };
      if (flags['constraint-type'] && flags['constraint-type'] !== true) {
        nodeObj.constraintType = String(flags['constraint-type']);
      }
      if (flags.subordinate && flags.subordinate !== true) {
        nodeObj.subordinate = String(flags.subordinate);
      }
      graph.nodes.push(nodeObj);
      if (flags.source && flags.evidence) addEvidence(graph, id, { source: flags.source, summary: flags.evidence });
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `新增节点 ${id}（${label}）`, { resetLayout: true });
      console.log(`OK node add ${id} (v${graph.version})`);
      return;
    }
    if (sub === 'edit') {
      if (!pos[0] || !pos[1]) fail('用法：node edit <file> <id> [--label <l>] [--detail <d>] [--kind <k>] [--constraint-type <t>] [--subordinate <s>]');
      const { graph } = loadGraph(pos[0]);
      const node = graph.nodes.find((n) => n.id === pos[1]);
      if (!node) fail(`找不到节点：${pos[1]}`);
      let changed = false;
      let resetLayout = false;
      if (flags.label && flags.label !== true) {
        node.label = String(flags.label);
        changed = true;
        resetLayout = true;
      }
      if (flags.detail !== undefined && flags.detail !== true) {
        node.detail = String(flags.detail);
        changed = true;
      }
      if (flags.kind && flags.kind !== true) {
        node.kind = String(flags.kind);
        changed = true;
        resetLayout = true;
      }
      if (flags['constraint-type'] && flags['constraint-type'] !== true) {
        node.constraintType = String(flags['constraint-type']);
        changed = true;
      }
      if (flags.subordinate !== undefined && flags.subordinate !== true) {
        node.subordinate = String(flags.subordinate);
        changed = true;
      }
      if (!changed) fail('请至少提供一个可编辑字段（--label / --detail / --kind / --constraint-type / --subordinate）');
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `原地编辑节点 ${node.id}`, { resetLayout });
      console.log(`OK node edit ${node.id} (v${graph.version})`);
      return;
    }
    if (sub === 'set-status') {
      if (!pos[0] || !pos[1]) fail('用法：node set-status <file> <id> --status <s>');
      const { graph } = loadGraph(pos[0]);
      const node = graph.nodes.find((n) => n.id === pos[1]);
      if (!node) fail(`找不到节点：${pos[1]}`);
      node.status = requireFlag(flags, 'status', NODE_STATUSES.join('|'));
      if (flags['constraint-type'] && flags['constraint-type'] !== true) {
        node.constraintType = String(flags['constraint-type']);
      }
      if (flags.subordinate && flags.subordinate !== true) {
        node.subordinate = String(flags.subordinate);
      }
      if (flags.archive) node.archived = true;
      if (flags.source && flags.evidence) addEvidence(graph, node.id, { source: flags.source, summary: flags.evidence });
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `更新节点 ${node.id} 状态为 ${node.status}`);
      console.log(`OK node set-status ${node.id} -> ${node.status} (v${graph.version})`);
      return;
    }
    if (sub === 'rm') {
      if (!pos[0] || !pos[1]) fail('用法：node rm <file> <id>');
      const { graph } = loadGraph(pos[0]);
      const idx = graph.nodes.findIndex((n) => n.id === pos[1]);
      if (idx === -1) fail(`找不到节点：${pos[1]}`);
      graph.nodes.splice(idx, 1);
      graph.edges = graph.edges.filter((e) => e.to !== pos[1] && !e.from.includes(pos[1]));
      graph.groups = (graph.groups || []).map((g) => ({ ...g, nodeIds: g.nodeIds.filter((id) => id !== pos[1]) })).filter((g) => g.nodeIds.length >= 2);
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `删除节点 ${pos[1]}`, { resetLayout: true });
      console.log(`OK node rm ${pos[1]} (v${graph.version})`);
      return;
    }
    fail(`未知 node 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'edge') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'add') {
      if (!pos[0]) fail('用法：edge add <file> --id <id> --from <a,b> --to <c>');
      const { graph } = loadGraph(pos[0]);
      const id = requireFlag(flags, 'id', '连线 ID');
      const from = requireFlag(flags, 'from', '源节点 ID，多因逗号分隔').split(',').map((s) => s.trim()).filter(Boolean);
      const to = requireFlag(flags, 'to', '目标节点 ID');
      const gate = flags.gate && flags.gate !== true ? String(flags.gate) : (from.length > 1 ? 'and' : 'single');
      graph.edges.push({
        id,
        from,
        to,
        gate,
        note: flags.note && flags.note !== true ? String(flags.note) : ''
      });
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `新增连线 ${id}（${from.join('+')} -> ${to}）`, { resetLayout: true });
      console.log(`OK edge add ${id} (v${graph.version})`);
      return;
    }
    if (sub === 'rm') {
      if (!pos[0] || !pos[1]) fail('用法：edge rm <file> <id>');
      const { graph } = loadGraph(pos[0]);
      const idx = graph.edges.findIndex((e) => e.id === pos[1]);
      if (idx === -1) fail(`找不到连线：${pos[1]}`);
      graph.edges.splice(idx, 1);
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `删除连线 ${pos[1]}`, { resetLayout: true });
      console.log(`OK edge rm ${pos[1]} (v${graph.version})`);
      return;
    }
    fail(`未知 edge 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'group') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'add') {
      if (!pos[0]) fail('用法：group add <file> --id <id> --label <标题> --nodes <n1,n2> [--collapsed]');
      const { graph } = loadGraph(pos[0]);
      const id = requireFlag(flags, 'id', '逻辑块唯一 ID');
      const label = requireFlag(flags, 'label', '逻辑块白话标题');
      const nodeIds = requireFlag(flags, 'nodes', '逗号分隔的节点 ID').split(',').map((s) => s.trim()).filter(Boolean);
      graph.groups = graph.groups || [];
      graph.groups.push({ id, label, nodeIds, collapsed: Boolean(flags.collapsed) });
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `新增逻辑块 ${id}（${label}）`, { resetLayout: true });
      console.log(`OK group add ${id} (v${graph.version})`);
      return;
    }
    if (sub === 'collapse' || sub === 'expand') {
      if (!pos[0] || !pos[1]) fail(`用法：group ${sub} <file> <id>`);
      const { graph } = loadGraph(pos[0]);
      const g = (graph.groups || []).find((x) => x.id === pos[1]);
      if (!g) fail(`找不到逻辑块：${pos[1]}`);
      g.collapsed = sub === 'collapse';
      saveGraph(pos[0], graph, `${g.collapsed ? '收起' : '展开'}逻辑块 ${g.id}`, { resetLayout: true });
      console.log(`OK group ${sub} ${g.id} (v${graph.version})`);
      return;
    }
    if (sub === 'rm') {
      if (!pos[0] || !pos[1]) fail('用法：group rm <file> <id>');
      const { graph } = loadGraph(pos[0]);
      const idx = (graph.groups || []).findIndex((x) => x.id === pos[1]);
      if (idx === -1) fail(`找不到逻辑块：${pos[1]}`);
      graph.groups.splice(idx, 1);
      saveGraph(pos[0], graph, `解散逻辑块 ${pos[1]}`, { resetLayout: true });
      console.log(`OK group rm ${pos[1]} (v${graph.version})`);
      return;
    }
    fail(`未知 group 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'evidence') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub !== 'add' || !pos[0] || !pos[1]) fail('用法：evidence add <file> <nodeId> --source <来源> --summary <摘要>');
    const { graph } = loadGraph(pos[0]);
    const ev = addEvidence(graph, pos[1], {
      source: flags.source, summary: flags.summary, supportsEdge: flags['supports-edge'],
      author: typeof flags.author === 'string' ? flags.author : 'agent'
    });
    assertWriteValid(graph);
    saveGraph(pos[0], graph, `为 ${pos[1]} 补充证据 ${ev.id}`);
    console.log(`OK evidence add ${ev.id} -> ${pos[1]} (v${graph.version})`);
    return;
  }

  if (cmd === 'cloud') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'set') {
      if (!pos[0]) fail('用法：cloud set <file> --goal <A> --need-b <B> --need-c <C> --action-d <D> --action-d-prime <D\'>');
      const { graph } = loadGraph(pos[0]);
      const prevAssumptions = graph.cloud?.assumptions || [];
      graph.cloud = {
        goal: requireFlag(flags, 'goal', '共同目标 A'),
        needB: requireFlag(flags, 'need-b', '需求 B'),
        needC: requireFlag(flags, 'need-c', '需求 C'),
        actionD: requireFlag(flags, 'action-d', '动作 D'),
        actionDPrime: requireFlag(flags, 'action-d-prime', "对立动作 D'"),
        assumptions: prevAssumptions
      };
      assertWriteValid(graph);
      saveGraph(pos[0], graph, '更新核心冲突云');
      console.log(`OK cloud set (v${graph.version})`);
      return;
    }
    if (sub === 'add-assumption') {
      if (!pos[0]) fail('用法：cloud add-assumption <file> --id <id> --edge <B-D|C-D\'|D-D\'> --text <假设>');
      const { graph } = loadGraph(pos[0]);
      if (!graph.cloud) fail('请先运行 cloud set 创建冲突云 5 格。');
      const id = requireFlag(flags, 'id', '假设 ID');
      const edge = requireFlag(flags, 'edge', CLOUD_EDGES.join('|'));
      const text = requireFlag(flags, 'text', '隐含假设内容');
      const status = flags.status && flags.status !== true ? String(flags.status) : 'assumption';
      const injection = flags.injection && flags.injection !== true ? String(flags.injection) : '';
      graph.cloud.assumptions = graph.cloud.assumptions || [];
      graph.cloud.assumptions.push({ id, edge, text, status, injection });
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `冲突云新增假设 ${id}`);
      console.log(`OK cloud add-assumption ${id} (v${graph.version})`);
      return;
    }
    fail(`未知 cloud 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'question') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'add') {
      if (!pos[0]) fail('用法：question add <file> --id <id> --prompt <问题> --options <项1|项2>');
      const { graph } = loadGraph(pos[0]);
      const id = addQuestion(graph, flags);
      assertWriteValid(graph);
      saveGraph(pos[0], graph, `新增顾问追问 ${id}`);
      console.log(`OK question add ${id} (v${graph.version})`);
      return;
    }
    if (sub === 'list') {
      if (!pos[0]) fail('用法：question list <file>');
      const { graph } = loadGraph(pos[0]);
      const qs = graph.questions || [];
      if (!qs.length) {
        console.log('QUESTIONS EMPTY (0)');
        return;
      }
      for (const q of qs) {
        const ans = q.answer ? ` -> 已选：${q.answer.choice}${q.answer.note ? `（补充：${q.answer.note}）` : ''}` : '';
        console.log(`[${q.id}] (${q.status}) ${q.title} | ${q.prompt}${ans}`);
      }
      return;
    }
    if (sub === 'close') {
      if (!pos[0] || !pos[1]) fail('用法：question close <file> <qId>');
      const { graph } = loadGraph(pos[0]);
      const q = (graph.questions || []).find((x) => x.id === pos[1]);
      if (!q) fail(`找不到追问：${pos[1]}`);
      q.status = 'closed';
      saveGraph(pos[0], graph, `关闭顾问追问 ${q.id}`);
      console.log(`OK question close ${q.id} (v${graph.version})`);
      return;
    }
    fail(`未知 question 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'inbox') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const { graph } = loadGraph(pos[0]);
    const open = graph.annotations.filter((a) => a.status === 'open');
    const answered = (graph.questions || []).filter((q) => q.status === 'answered');
    if (!open.length && !answered.length) {
      console.log('INBOX EMPTY (0 open annotations, 0 answered questions)');
      return;
    }
    const fmtTarget = (t) => {
      if (t.type === 'node') {
        const n = graph.nodes.find((x) => x.id === t.id);
        return n ? `node:${t.id}「${n.label}」` : `node:${t.id}`;
      }
      if (t.type === 'group') {
        const g = (graph.groups || []).find((x) => x.id === t.id);
        return g ? `group:${t.id}「${g.label}」` : `group:${t.id}`;
      }
      if (t.type === 'cloud' && t.id.startsWith('assumption:')) {
        const aid = t.id.slice('assumption:'.length);
        const a = (graph.cloud?.assumptions || []).find((x) => x.id === aid);
        return a ? `cloud:${t.id}「${a.text}」` : `cloud:${t.id}`;
      }
      return `${t.type}:${t.id}`;
    };
    for (const q of answered) {
      const anchors = q.anchorIds?.length ? ` anchors(${q.anchorIds.join(',')})` : '';
      const note = q.answer?.note ? ` | 补充：${q.answer.note}` : '';
      console.log(`[${q.id}] (question-answer${anchors}) ${q.prompt} => ${q.answer?.choice || ''}${note}`);
    }
    for (const a of open) {
      const targetStr = Array.isArray(a.targets) && a.targets.length > 1
        ? `multi(${a.targets.map(fmtTarget).join(' + ')})`
        : fmtTarget({ type: a.targetType, id: a.targetId });
      console.log(`[${a.id}] ${targetStr} (${a.kind}) ${a.clrPrompt ? `[${a.clrPrompt}] ` : ''}${a.text}`);
    }
    return;
  }

  if (cmd === 'ack') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0] || !pos[1]) fail('用法：ack <file> <annId|qId>');
    const { graph } = loadGraph(pos[0]);
    const ann = graph.annotations.find((a) => a.id === pos[1]);
    if (ann) {
      ann.status = 'resolved';
      saveGraph(pos[0], graph, `处理批注 ${ann.id}`);
      console.log(`OK ack ${ann.id} (v${graph.version})`);
      return;
    }
    const q = (graph.questions || []).find((x) => x.id === pos[1]);
    if (q) {
      q.status = 'closed';
      saveGraph(pos[0], graph, `消费顾问追问回答 ${q.id}`);
      console.log(`OK ack ${q.id} (v${graph.version})`);
      return;
    }
    fail(`找不到批注或追问：${pos[1]}`);
  }

  if (cmd === 'serve') {
    const { pos, flags } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const servePath = join(__dirname, 'serve.mjs');
    if (flags.daemon) {
      const res = await startDaemon({
        serveScript: servePath,
        graphPath: pos[0],
        port: flags.port ? Number(flags.port) : 0,
        open: Boolean(flags.open)
      });
      console.log(`${res.reused ? 'REUSED' : 'STARTED'} ${res.info.url} (pid ${res.info.pid})`);
      return;
    }
    const { startServer } = await import('./serve.mjs');
    const info = await startServer({ graphPath: pos[0], port: flags.port ? Number(flags.port) : 0 });
    console.log(`LISTENING ${info.url} (pid ${info.pid})`);
    return;
  }

  if (cmd === 'snapshot') {
    const { pos, flags } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const { abs, dir, graph } = loadGraph(pos[0]);
    const errs = validateGraph(graph);
    if (errs.length) fail(`截图前校验未通过：\n${errs.map((e) => '  - ' + e).join('\n')}`);
    const chromePaths = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      'google-chrome',
      'chromium'
    ];
    const chromeBin = chromePaths.find((p) => (p.startsWith('/') ? existsSync(p) : true));
    if (!chromeBin) fail('未找到 Chrome/Chromium，无法生成 PNG 截图。');
    const outPath = flags.out && flags.out !== true
      ? resolve(String(flags.out))
      : join(dir, `${graph.id}-v${graph.version}.png`);
    assertWritableOutput(outPath);
    mkdirSync(dirname(outPath), { recursive: true });
    const { startServer } = await import('./serve.mjs');
    const srv = await startServer({ graphPath: abs, port: 0, writeLiveFile: false });
    try {
      await capturePng(chromeBin, srv.url, outPath);
    } finally {
      await new Promise((r) => srv.server.close(r));
    }
    console.log(`OK snapshot ${outPath}`);
    return;
  }

  if (cmd === 'kb') {
    const sub = argv[1];
    const { pos, flags } = parseFlags(argv.slice(2));
    if (sub === 'config') {
      if (flags.set && flags.set !== true) {
        const saved = setKbRoot(String(flags.set));
        console.log(`OK kbRoot=${saved} (saved to ${CONFIG_FILE})`);
        return;
      }
      const root = resolveKbRoot();
      if (!root) {
        fail('UNCONFIGURED: 尚未配置仓外知识库路径。请先询问用户的知识库目录，再运行 cli.mjs kb config --set <路径>');
      }
      console.log(`OK kbRoot=${root}`);
      return;
    }
    if (sub === 'init') {
      if (!pos[0]) fail('用法：kb init <project> --title <标题> --goal <目标> [--from <graph.json>]');
      const fromGraph = flags.from && flags.from !== true ? String(flags.from) : null;
      const title = fromGraph ? (flags.title && flags.title !== true ? String(flags.title) : undefined) : requireFlag(flags, 'title', '项目标题');
      const goal = fromGraph ? (flags.goal && flags.goal !== true ? String(flags.goal) : undefined) : requireFlag(flags, 'goal', '终局目标');
      const res = kbInit({ project: pos[0], title, goal, fromGraph });
      console.log(`OK kb init ${pos[0]} -> ${res.draftPath}`);
      return;
    }
    if (sub === 'status') {
      if (!pos[0]) fail('用法：kb status <project>');
      console.log(formatKbStatus(pos[0]));
      return;
    }
    if (sub === 'list') {
      if (!pos[0]) fail('用法：kb list <project> [--epoch <id>]');
      if (flags.epoch !== undefined) {
        const history = listVerifications({ project: pos[0], epochId: flags.epoch });
        if (!history.length) console.log(`EMPTY [${pos[0]}] ${flags.epoch} 尚无验真记录`);
        for (const v of history) {
          console.log(`${v.verifiedAt} [${v.outcome}] 证据：${v.evidence} | 备注：${v.note}`);
        }
        return;
      }
      const { index } = loadProjectIndex(pos[0]);
      if (!index.epochs.length) {
        console.log(`EMPTY [${pos[0]}] 尚无冻结纪元`);
        return;
      }
      for (const e of index.epochs) {
        console.log(`${e.id} [${e.status}] ${e.frozenAt.slice(0, 10)} | 约束：${e.constraints.join('；')} | 方案：${e.solution}`);
      }
      return;
    }
    if (sub === 'draft-path') {
      if (!pos[0]) fail('用法：kb draft-path <project>');
      requireKbRoot();
      console.log(draftGraphPath(pos[0]));
      return;
    }
    if (sub === 'freeze') {
      if (!pos[0]) fail('用法：kb freeze <project> --solution <方案> --criteria <验收标准>');
      const res = kbFreeze({ project: pos[0], solution: flags.solution, criteria: flags.criteria, forceReason: flags['force-reason'] });
      console.log([res.basis.summary, ...res.basis.lines].join('\n'));
      if (!flags['no-snapshot']) {
        const chromePaths = [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium'
        ];
        const chromeBin = chromePaths.find((p) => existsSync(p));
        if (chromeBin) {
          const pngPath = join(res.epochDir, 'snapshot.png');
          const { startServer } = await import('./serve.mjs');
          const srv = await startServer({ graphPath: draftGraphPath(pos[0]), snapshotEpoch: res.epochId, writeLiveFile: false });
          try {
            await capturePng(chromeBin, srv.url, pngPath);
          } catch {} finally {
            await new Promise((r) => srv.server.close(r));
          }
        }
      }
      console.log(`OK kb freeze ${pos[0]} -> ${res.epochId} (${res.epochDir})`);
      return;
    }
    if (sub === 'verify') {
      if (!pos[0]) fail('用法：kb verify <project> --outcome <resolved|unresolved> --evidence <真实结果>');
      const { epoch: epochId, outcome, evidence, note } = flags;
      const res = kbVerify({ project: pos[0], epochId, outcome, evidence, note });
      console.log(`OK kb verify ${pos[0]} ${res.epochId} -> ${res.outcome} | 下一步草稿：${res.draftPath}`);
      return;
    }
    fail(`未知 kb 子命令：${sub || '(空)'}`);
  }

  if (cmd === 'stop') {
    const { pos } = parseFlags(argv.slice(1));
    if (!pos[0]) fail('缺少图谱文件路径：<file>');
    const stopped = await stopDaemon(pos[0]);
    console.log(stopped ? 'OK stopped' : 'OK already stopped');
    return;
  }

  fail(`未知命令：${cmd}。运行 --help 查看用法。`);
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
