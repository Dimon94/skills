#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ANNOTATION_KINDS,
  CLR_PROMPTS,
  PLAIN_LABELS,
  analyzeRelations,
  assessGraph,
  formatBasis,
  formatBrief,
  loadGraph,
  projectCollapsedGraph,
  saveGraph,
  validateGraph
} from './lib.mjs';
import { buildMermaid, exportMarkdown } from './export-md.mjs';
import { computeSugiyamaLayout } from './layout.mjs';
import { readGraphView, readProjectEpochs } from './kb.mjs';
import { assertWritableOutput } from './project-files.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_HTML = join(__dirname, '..', 'assets', 'app.html');

function readBody(req) {
  return new Promise((res, rej) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1024 * 1024) rej(new Error('Payload too large')); });
    req.on('end', () => {
      try { res(data ? JSON.parse(data) : {}); } catch (e) { rej(e); }
    });
    req.on('error', rej);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

/**
 * 画布和导出只在省略 epoch 时读草稿。历史请求须命中项目登记和原纪元记录。
 * 项目图和索引必须取自同一次读取，避免跨验真恢复拼接两轮结果。
 * @see repo://skills/toc-causal/tests/relations.test.mjs 和 repo://skills/toc-causal/tests/verifications.test.mjs S10
 */
function readCanvasGraph(absGraph, epochs) {
  const [epoch] = epochs;
  if (epochs.length && (epochs.length !== 1 || typeof epoch !== 'string' || !/^epoch-\d{3,}$/.test(epoch))) {
    return { status: 400, error: '纪元编号无效，请从画布的历史列表重新选择。' };
  }
  const project = readProjectEpochs(absGraph, epoch);
  if (epoch && !project?.view) {
    return { status: 404, error: `找不到历史纪元 ${epoch}，请检查项目的冻结记录。` };
  }
  const { graph, record = null } = project ? project.view : readGraphView(absGraph);
  return { graph, record, project };
}

export async function startServer({ graphPath, port = 0, writeLiveFile = true, snapshotEpoch }) {
  const absGraph = resolve(graphPath);
  const graphDir = dirname(absGraph);
  const liveFile = join(graphDir, '.toc-live.json');
  const token = randomBytes(16).toString('hex');

  const cleanupLive = () => {
    try { if (existsSync(liveFile)) unlinkSync(liveFile); } catch {}
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/') {
      const html = readFileSync(APP_HTML, 'utf8').replace('__TOC_TOKEN__', token);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      if (req.headers['x-toc-token'] !== token) {
        sendJson(res, 403, { error: 'Invalid session token' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        try {
          const view = readCanvasGraph(absGraph, snapshotEpoch ? [snapshotEpoch] : url.searchParams.getAll('epoch'));
          if (view.error) return sendJson(res, view.status, { error: view.error });
          const { graph, record: epochRecord, project: epInfo } = view;
          const { relations, ...draft } = epochRecord ? { relations: analyzeRelations(graph) } : assessGraph(graph);
          const assessment = epochRecord ? epochRecord.assessment : draft;
          // toggleGroup 只表达本次查看与冻结时折叠状态的差异。原图和导出保持冻结状态。
          const toggled = new Set(url.searchParams.getAll('toggleGroup'));
          const groups = epochRecord && toggled.size
            ? graph.groups.map((g) => toggled.has(g.id) ? { ...g, collapsed: !g.collapsed } : g)
            : graph.groups;
          const projected = projectCollapsedGraph({ ...graph, groups }, relations);
          const autoLayout = computeSugiyamaLayout(projected);
          sendJson(res, 200, {
            graph,
            projected,
            autoLayout,
            errors: assessment?.errors || [],
            warnings: assessment ? [...assessment.warnings, assessment.coverageGap].filter(Boolean) : [],
            udeCoverage: assessment?.udeCoverage ?? null,
            assessment,
            basis: formatBasis(graph, assessment, { freeze: epochRecord }),
            brief: formatBrief(assessment, epochRecord),
            constraintTypeLabels: PLAIN_LABELS.constraintType,
            clrPrompts: CLR_PROMPTS,
            kindLabels: PLAIN_LABELS.kind,
            statusLabels: PLAIN_LABELS.status,
            mermaid: buildMermaid(graph, relations),
            epochs: epInfo ? epInfo.index.epochs : [],
            currentEpoch: epInfo ? epInfo.index.currentEpoch : null,
            readonly: Boolean(epochRecord),
            epochRecord
          });
        } catch (err) {
          sendJson(res, 500, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/annotate') {
        try {
          const body = await readBody(req);
          const { targetType, targetId, targets, kind, clrPrompt, text, author } = body;
          const normalizedTargets = Array.isArray(targets) && targets.length
            ? targets.map((t) => ({ type: String(t.type || ''), id: String(t.id || '') }))
            : [{ type: String(targetType || ''), id: String(targetId || '') }];
          if (normalizedTargets.some((t) => !['node', 'edge', 'cloud', 'group'].includes(t.type) || !t.id)) {
            sendJson(res, 400, { error: 'Invalid targets' });
            return;
          }
          if (!ANNOTATION_KINDS.includes(kind)) {
            sendJson(res, 400, { error: 'Invalid annotation kind' });
            return;
          }
          if (!text || !String(text).trim()) {
            sendJson(res, 400, { error: 'Annotation text required' });
            return;
          }
          const { graph } = loadGraph(absGraph);
          const first = normalizedTargets[0];
          const ann = {
            id: `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            targetType: normalizedTargets.length > 1 ? 'multi' : first.type,
            targetId: normalizedTargets.length > 1 ? normalizedTargets.map((t) => `${t.type}:${t.id}`).join(',') : first.id,
            targets: normalizedTargets,
            kind,
            clrPrompt: clrPrompt ? String(clrPrompt) : '',
            text: String(text).trim(),
            author: author ? String(author) : 'human',
            version: graph.version,
            status: 'open',
            createdAt: new Date().toISOString()
          };
          graph.annotations.push(ann);
          saveGraph(absGraph, graph, `新增画布批注 ${ann.id}（${ann.targetId}）`);
          sendJson(res, 200, { ok: true, annotation: ann, version: graph.version });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/answer') {
        try {
          const body = await readBody(req);
          const { questionId, choice, note } = body;
          if (!questionId || !choice || !String(choice).trim()) {
            sendJson(res, 400, { error: 'questionId and choice are required' });
            return;
          }
          const { graph } = loadGraph(absGraph);
          const q = (graph.questions || []).find((x) => x.id === String(questionId));
          if (!q) {
            sendJson(res, 404, { error: `找不到顾问追问：${questionId}` });
            return;
          }
          q.status = 'answered';
          q.answer = {
            choice: String(choice).trim(),
            note: note ? String(note).trim() : '',
            answeredAt: new Date().toISOString()
          };
          saveGraph(absGraph, graph, `回答顾问追问 ${q.id}`);
          sendJson(res, 200, { ok: true, question: q, version: graph.version });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/layout') {
        try {
          const body = await readBody(req);
          const { graph } = loadGraph(absGraph);
          if (body.reset) {
            graph.layout = {};
          } else if (body.positions && typeof body.positions === 'object') {
            graph.layout = { ...(graph.layout || {}) };
            for (const [id, pt] of Object.entries(body.positions)) {
              if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
                graph.layout[id] = { x: Math.round(Number(pt.x)), y: Math.round(Number(pt.y)) };
              }
            }
          } else {
            sendJson(res, 400, { error: 'Expected positions object or reset:true' });
            return;
          }
          saveGraph(absGraph, graph);
          sendJson(res, 200, { ok: true, layout: graph.layout });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/group') {
        try {
          const body = await readBody(req);
          const { graph } = loadGraph(absGraph);
          graph.groups = Array.isArray(graph.groups) ? graph.groups : [];

          if (body.action === 'add') {
            const label = String(body.label || '').trim();
            const nodeIds = Array.isArray(body.nodeIds) ? body.nodeIds.map(String) : [];
            const id = body.id ? String(body.id) : `g-${Date.now().toString(36).slice(-4)}`;
            graph.groups.push({ id, label, nodeIds, collapsed: body.collapsed !== false });
            const errs = validateGraph(graph, { allowIsolated: true });
            if (errs.length) {
              sendJson(res, 400, { error: errs.join('；') });
              return;
            }
            saveGraph(absGraph, graph, `画布打包逻辑块 ${id}（${label}）`, { resetLayout: true });
            sendJson(res, 200, { ok: true, groupId: id, version: graph.version });
            return;
          }

          if (body.action === 'collapse' || body.action === 'expand') {
            const g = graph.groups.find((x) => x.id === body.id);
            if (!g) { sendJson(res, 404, { error: `找不到逻辑块：${body.id}` }); return; }
            g.collapsed = body.action === 'collapse';
            saveGraph(absGraph, graph, `${g.collapsed ? '收起' : '展开'}逻辑块 ${g.id}`, { resetLayout: true });
            sendJson(res, 200, { ok: true, version: graph.version });
            return;
          }

          if (body.action === 'collapse_verified') {
            const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
            let count = 0;
            for (const g of graph.groups) {
              const members = (g.nodeIds || []).map((id) => nodeMap.get(id)).filter(Boolean);
              if (members.length && members.every((m) => m.status === 'verified') && !g.collapsed) {
                g.collapsed = true;
                count++;
              }
            }
            if (count > 0) saveGraph(absGraph, graph, `一键收起 ${count} 个已核实逻辑块`, { resetLayout: true });
            sendJson(res, 200, { ok: true, collapsedCount: count, version: graph.version });
            return;
          }

          if (body.action === 'rm') {
            const idx = graph.groups.findIndex((x) => x.id === body.id);
            if (idx === -1) { sendJson(res, 404, { error: `找不到逻辑块：${body.id}` }); return; }
            graph.groups.splice(idx, 1);
            saveGraph(absGraph, graph, `解散逻辑块 ${body.id}`, { resetLayout: true });
            sendJson(res, 200, { ok: true, version: graph.version });
            return;
          }

          sendJson(res, 400, { error: `Unknown group action: ${body.action}` });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/export') {
        try {
          const body = await readBody(req);
          if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'epoch')) {
            return sendJson(res, 400, { error: '导出请求只接受纪元编号 epoch，请重新选择后导出。' });
          }
          const epochs = url.searchParams.getAll('epoch');
          if (Object.hasOwn(body, 'epoch')) epochs.push(body.epoch);
          const view = readCanvasGraph(absGraph, epochs);
          if (view.error) return sendJson(res, view.status, { error: view.error });
          const { graph, record } = view;
          const errs = record ? [] : validateGraph(graph);
          if (errs.length) {
            sendJson(res, 400, { error: 'Validation failed', details: errs });
            return;
          }
          const md = exportMarkdown(graph);
          const outPath = join(graphDir, record ? `${graph.id}.${record.id}.md` : `${graph.id}.md`);
          assertWritableOutput(outPath);
          writeFileSync(outPath, md, 'utf8');
          sendJson(res, 200, { ok: true, path: outPath, markdown: md });
        } catch (err) {
          sendJson(res, 500, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/shutdown') {
        sendJson(res, 200, { ok: true });
        cleanupLive();
        setTimeout(() => { server.close(() => process.exit(0)); }, 40);
        return;
      }
    }

    res.writeHead(404);
    res.end('Not found');
  });

  server.keepAliveTimeout = 60000;
  await new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(port, '127.0.0.1', res);
  });

  const actualPort = server.address().port;
  const info = {
    url: `http://127.0.0.1:${actualPort}`,
    port: actualPort,
    pid: process.pid,
    token,
    graphPath: absGraph
  };
  if (writeLiveFile) {
    writeFileSync(liveFile, JSON.stringify(info, null, 2) + '\n', 'utf8');
    process.on('SIGTERM', () => { cleanupLive(); server.close(() => process.exit(0)); });
    process.on('SIGINT', () => { cleanupLive(); server.close(() => process.exit(0)); });
  }
  return { ...info, server };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const graphPath = args[0];
  const portIdx = args.indexOf('--port');
  const port = portIdx !== -1 ? Number(args[portIdx + 1]) : 0;
  if (!graphPath) {
    console.error('Usage: node serve.mjs <graph.json> [--port <p>]');
    process.exit(1);
  }
  startServer({ graphPath, port }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
