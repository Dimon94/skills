#!/usr/bin/env node
// INPUT: 命令行参数与 Lens 记录文件（toc / cld / ssm）。OUTPUT: 框架选择 JSON、校验结果、Markdown 视图与仓外冻结记录。
// POS: system-lens 唯一读写入口；知识库根目录与写锁复用 toc-causal。TEST: ../tests/lens.test.mjs。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkModel, LENSES, renderMarkdown, route } from './lib.mjs';
import { projectDir, requireKbRoot } from '../../toc-causal/scripts/kb.mjs';
import { withProjectLock } from '../../toc-causal/scripts/project-files.mjs';

const HELP = `用法：node cli.mjs <命令>

  route --participants <unitary|pluralist|coercive> --domain <clear|complicated|complex|chaotic|confused>
        --structure <single-constraint|feedback|both|unknown>
      按判定表选框架，输出 JSON（verdict=route 带 lenses；verdict=reject 带 reason 与 next）。
  check <model.json>     按 model.lens 校验记录：选择依据、Lens 结构（CLD 回路极性 / SSM 根定义与 Accommodation /
                         TOC 纪元引用）、conclusion 与五项 Checklist Model。失败时退出码 1。
  render <model.json>    输出记录的 Markdown 视图。
  freeze <project> <model.json> --criteria <验收标准>
      校验通过后冻结到仓外知识库 projects/<project>/lenses/<lens>/epoch-NNN/，已冻结版本只读。
      lens=toc 时 tocEpoch 必须已由 toc-causal 冻结；带 reroutedFrom 时所指 SSM 版本必须存在。
  list <project>         列出该项目各 Lens 已冻结的版本。

知识库根目录与 toc-causal 共用（TOC_KB_ROOT 或 toc-causal 的 kb config）。`;

function flags(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) continue;
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数 ${args[i]} 缺少取值`);
    out[args[i].slice(2)] = value;
    i++;
  }
  return out;
}

function loadModel(path) {
  if (!path || !existsSync(path)) throw new Error(`找不到模型文件：${path}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (cause) {
    throw new Error(`模型文件不是合法 JSON：${path}`, { cause });
  }
}

function assertValid(path) {
  const model = loadModel(path);
  const { errors, loops } = checkModel(model);
  if (errors.length) throw new Error(`模型 ${path} 未通过校验：\n- ${errors.join('\n- ')}`);
  return { model, loops };
}

function lensDir(project, lens) {
  return join(projectDir(project, requireKbRoot()), 'lenses', lens);
}

// 引用的外部版本必须真实存在：TOC 纪元由 toc-causal 冻结，回流来源是本项目的 SSM 版本。
function assertReferences(project, model) {
  const pDir = projectDir(project, requireKbRoot());
  if (model.lens === 'toc' && !existsSync(join(pDir, 'epochs', model.tocEpoch, 'record.json'))) {
    throw new Error(`toc-causal 纪元不存在：${model.tocEpoch}。先用 toc-causal 的 kb freeze 冻结，再冻结清单记录。`);
  }
  if (model.reroutedFrom && !existsSync(join(lensDir(project, 'ssm'), model.reroutedFrom.epoch, 'record.json'))) {
    throw new Error(`reroutedFrom 指向的 SSM 版本不存在：${model.reroutedFrom.epoch}`);
  }
}

// 编号按全部 epoch 目录取最大值，崩溃留下的半成品目录不会被复用；只有写完 record.json 的才算冻结版本。
function epochDirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => /^epoch-\d{3,}$/.test(name)).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
}

function epochs(dir) {
  return epochDirs(dir).filter(name => existsSync(join(dir, name, 'record.json')));
}

function freeze(project, path, criteria) {
  if (!criteria?.trim()) throw new Error('freeze 需要 --criteria <验收标准>');
  const { model, loops } = assertValid(path);
  assertReferences(project, model);
  const dir = lensDir(project, model.lens);
  mkdirSync(dir, { recursive: true });
  return withProjectLock(dir, replace => {
    const existing = epochs(dir);
    const last = epochDirs(dir).at(-1);
    const id = `epoch-${String((last ? Number(last.slice(6)) : 0) + 1).padStart(3, '0')}`;
    const epochDir = join(dir, id);
    mkdirSync(epochDir); // 目录已存在即抛 EEXIST：冻结版本不可覆写
    const record = {
      id,
      project,
      lens: model.lens,
      frozenAt: new Date().toISOString(),
      supersedes: existing.at(-1) ?? null,
      reroutedFrom: model.reroutedFrom ?? null,
      selection: model.selection,
      route: route(model.selection),
      conclusion: model.conclusion,
      checklist: model.checklist,
      ...(model.lens === 'cld' && { loops, interventions: model.interventions }),
      ...(model.lens === 'ssm' && { accommodations: model.accommodations }),
      ...(model.lens === 'toc' && { tocEpoch: model.tocEpoch }),
      criteria: criteria.trim()
    };
    replace(join(epochDir, 'model.json'), model);
    const header = `> **冻结版本**：\`${id}\`（${record.supersedes ? `取代 \`${record.supersedes}\`` : '首个版本'}）｜冻结于 ${record.frozenAt}\n> **验收标准**：${record.criteria}\n\n`;
    writeFileSync(join(epochDir, 'summary.md'), header + renderMarkdown(model), 'utf8');
    replace(join(epochDir, 'record.json'), record); // 最后写：record.json 存在即冻结完成
    return { id, epochDir };
  });
}

function main([command, ...args]) {
  switch (command) {
    case 'route':
      return console.log(JSON.stringify(route(flags(args)), null, 2));
    case 'check': {
      const { model, loops } = assertValid(args[0]);
      const detail = loops ? `；${loops.length} 个回路全部声明且极性一致\n` + loops.map(l => `- ${l.type}：${l.path.join(' -> ')}`).join('\n') : '';
      return console.log(`OK：${model.lens.toUpperCase()} 记录与五项 Checklist Model 通过校验${detail}`);
    }
    case 'render':
      return process.stdout.write(renderMarkdown(loadModel(args[0])));
    case 'freeze': {
      const { id, epochDir } = freeze(args[0], args[1], flags(args.slice(2)).criteria);
      return console.log(`已冻结 ${id}：${epochDir}`);
    }
    case 'list': {
      const rows = LENSES.flatMap(lens => {
        const dir = lensDir(args[0], lens);
        return epochs(dir).map(id => {
          const r = JSON.parse(readFileSync(join(dir, id, 'record.json'), 'utf8'));
          return `${lens}/${id}\t${r.frozenAt}\t${r.criteria}`;
        });
      });
      return console.log(rows.length ? rows.join('\n') : `项目 ${args[0]} 尚无冻结的 Lens 版本`);
    }
    case undefined:
    case '--help':
    case 'help':
      return console.log(HELP);
    default:
      throw new Error(`未知命令：${command}\n\n${HELP}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
