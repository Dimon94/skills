#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ANNOTATION_KINDS,
  CLR_PROMPTS,
  KIND_LABEL_ZH,
  STATUS_LABEL_ZH,
  loadGraph,
  saveGraph,
  validateGraph
} from './lib.mjs';
import { buildMermaid, exportMarkdown } from './export-md.mjs';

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

export async function startServer({ graphPath, port = 0 }) {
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
          const { graph } = loadGraph(absGraph);
          sendJson(res, 200, {
            graph,
            errors: validateGraph(graph),
            clrPrompts: CLR_PROMPTS,
            kindLabels: KIND_LABEL_ZH,
            statusLabels: STATUS_LABEL_ZH,
            mermaid: buildMermaid(graph)
          });
        } catch (err) {
          sendJson(res, 500, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/annotate') {
        try {
          const body = await readBody(req);
          const { targetType, targetId, kind, clrPrompt, text, author } = body;
          if (!['node', 'edge', 'cloud'].includes(targetType)) {
            sendJson(res, 400, { error: 'Invalid targetType' });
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
          const ann = {
            id: `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            targetType,
            targetId: String(targetId || ''),
            kind,
            clrPrompt: clrPrompt ? String(clrPrompt) : '',
            text: String(text).trim(),
            author: author ? String(author) : 'human',
            version: graph.version,
            status: 'open',
            createdAt: new Date().toISOString()
          };
          graph.annotations.push(ann);
          saveGraph(absGraph, graph, `新增画布批注 ${ann.id}（${targetType}:${targetId}）`);
          sendJson(res, 200, { ok: true, annotation: ann, version: graph.version });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/export') {
        try {
          const { graph } = loadGraph(absGraph);
          const errs = validateGraph(graph);
          if (errs.length) {
            sendJson(res, 400, { error: 'Validation failed', details: errs });
            return;
          }
          const md = exportMarkdown(graph);
          const outPath = join(graphDir, `${graph.id}.md`);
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
  writeFileSync(liveFile, JSON.stringify(info, null, 2) + '\n', 'utf8');
  process.on('SIGTERM', () => { cleanupLive(); server.close(() => process.exit(0)); });
  process.on('SIGINT', () => { cleanupLive(); server.close(() => process.exit(0)); });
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
