#!/usr/bin/env node
// Integration tests for smyw:
// 1. Plan validation (--check)
// 2. Local static directory target & HTML script injection (Before vs After)
// 3. HTTP reverse-proxy target (strips X-Frame-Options/CSP, injects inject.js, forwards APIs)
// 4. Live Agent Bridge CLI (wait, status, draft absorption, atomic reload, approve, stop)
// 5. Framework-agnostic static CSS dead-class audit & zero framework hardcoding check
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { startLiveServer } from '../scripts/serve.mjs';

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serveCli = join(root, 'scripts/serve.mjs');
const bridgeCli = join(root, 'scripts/bridge.mjs');
const exampleDir = join(root, 'examples/risk-console');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('✔ ' + name);
  } catch (e) {
    console.error('✖ ' + name);
    console.error(e);
    process.exitCode = 1;
  }
}

const work = mkdtempSync(join(tmpdir(), 'smyw-mode2-test-'));
cpSync(exampleDir, work, { recursive: true });
const planPath = join(work, 'plan.json');

try {
  await test('CLI --check validates bundled risk-console plan.json', async () => {
    const { stdout } = await execFileAsync('node', [serveCli, planPath, '--check']);
    assert.match(stdout, /校验通过/);
    assert.match(stdout, /界面改动 7 处/);
  });

  await test('Local-dir target serves shell, injects SDK into Before/After, and serves patch JS', async () => {
    const srv = await startLiveServer({ planPath, port: 0 });
    try {
      const shellRes = await fetch(srv.url);
      assert.equal(shellRes.status, 200);
      const shellHtml = await shellRes.text();
      assert.match(shellHtml, /smyw-boot/);
      assert.match(shellHtml, /订单风控审核工作台/);

      const beforeRes = await fetch(srv.baseUrl + '/index.html?__smyw_side=before&__smyw_page=risk-orders');
      assert.equal(beforeRes.status, 200);
      const beforeHtml = await beforeRes.text();
      assert.match(beforeHtml, /\/__smyw\/inject\.js\?side=before&page=risk-orders&diff=1&patch=0/);

      const afterRes = await fetch(srv.baseUrl + '/index.html?__smyw_side=after&__smyw_page=risk-orders');
      assert.equal(afterRes.status, 200);
      const afterHtml = await afterRes.text();
      assert.match(afterHtml, /\/__smyw\/inject\.js\?side=after&page=risk-orders&diff=1&patch=1/);

      const presentRes = await fetch(srv.baseUrl + '/index.html?__smyw_side=after&__smyw_page=risk-orders&__smyw_panel=panel-rules&__smyw_present=1');
      assert.equal(presentRes.status, 200);
      const presentHtml = await presentRes.text();
      assert.match(presentHtml, /\/__smyw\/inject\.js\?side=after&page=risk-orders&diff=1&patch=1&css=0&panel=panel-rules&present=1/);

      const patchRes = await fetch(srv.baseUrl + '/__smyw/patch/risk-orders.js');
      assert.equal(patchRes.status, 200);
      const patchText = await patchRes.text();
      assert.match(patchText, /window\.__smyw/);

      // Malformed percent-encoding should return 400 without crashing server
      const badLocal = await fetch(srv.baseUrl + '/%E0%A4%A');
      assert.equal(badLocal.status, 400);
      const badPatch = await fetch(srv.baseUrl + '/__smyw/patch/%E0%A4%A.js');
      assert.equal(badPatch.status, 400);
    } finally {
      await srv.close();
    }
  });

  await test('HTTP reverse-proxy strips X-Frame-Options/CSP, injects SDK, and proxies API POSTs', async () => {
    let lastUpstreamUrl = '';
    const upstream = createServer((req, res) => {
      lastUpstreamUrl = req.url || '';
      if (req.url === '/api/ping' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ pong: true }));
        return;
      }
      if (req.url === '/redirect-me') {
        res.writeHead(302, {
          Location: `http://127.0.0.1:${upstream.address().port}/login`,
          'Set-Cookie': 'sid=abc; Path=/; Domain=example.com; Secure; HttpOnly'
        });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "frame-ancestors 'none'"
      });
      res.end('<!doctype html><html><body><div id="root">Upstream App</div></body></html>');
    });
    await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
    const upPort = upstream.address().port;

    const srv = await startLiveServer({ planPath, target: `http://127.0.0.1:${upPort}`, port: 0 });
    try {
      const pageRes = await fetch(srv.baseUrl + '/risk/orders?foo=1&__smyw_side=after&__smyw_page=risk-orders&__smyw_present=1');
      assert.equal(pageRes.status, 200);
      assert.equal(pageRes.headers.get('x-frame-options'), null);
      assert.equal(pageRes.headers.get('content-security-policy'), null);
      assert.equal(lastUpstreamUrl, '/risk/orders?foo=1');
      const html = await pageRes.text();
      assert.match(html, /Upstream App/);
      assert.match(html, /\/__smyw\/inject\.js\?.*present=1/);

      const apiRes = await fetch(srv.baseUrl + '/api/ping', { method: 'POST' });
      const apiJson = await apiRes.json();
      assert.equal(apiJson.pong, true);

      // Upstream 302 Location should be rewritten to proxy origin and Set-Cookie stripped of Domain/Secure
      const redirRes = await fetch(srv.baseUrl + '/redirect-me', { redirect: 'manual' });
      assert.equal(redirRes.status, 302);
      assert.equal(redirRes.headers.get('location'), `${srv.baseUrl}/login`);
      const cookie = redirRes.headers.get('set-cookie') || '';
      assert.doesNotMatch(cookie, /Domain=/i);
      assert.doesNotMatch(cookie, /;\s*Secure\b/i);
    } finally {
      await srv.close();
      await new Promise((r) => upstream.close(r));
    }
  });

  await test('Live Agent Bridge CLI: wait --brief, status, hot-reload reply, approve, stop', async () => {
    const srv = await startLiveServer({ planPath, port: 0 });
    try {
      const waitPromise = execFileAsync('node', [bridgeCli, 'wait', planPath, '--brief', '--timeout', '5']);
      await new Promise((r) => setTimeout(r, 150));

      // Verify state shows agentConnected=true while waiter is attached
      const stRes = await fetch(srv.baseUrl + '/__smyw/api/state', { headers: { 'X-SMYW-Token': srv.token } });
      const stJson = await stRes.json();
      assert.equal(stJson.agentConnected, true);

      // Simulate user sending chat message with picked element context
      const chatRes = await fetch(srv.baseUrl + '/__smyw/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': srv.token },
        body: JSON.stringify({
          text: '把「确认拦截并加黑」改成「确认拦截」',
          context: { page: 'risk-orders', selector: '#btn-block', label: 'button「确认拦截并加黑」' }
        })
      });
      const chatJson = await chatRes.json();
      assert.equal(chatJson.ok, true);

      const { stdout: waitOut } = await waitPromise;
      const brief = JSON.parse(waitOut);
      assert.equal(brief.ok, true);
      assert.equal(brief.kind, 'chat');
      assert.equal(brief.context.selector, '#btn-block');

      // Agent pushes status, updates plan version to 2, and replies
      await execFileAsync('node', [bridgeCli, 'status', planPath, '正在更新按钮文案…']);
      const sp = JSON.parse(readFileSync(planPath, 'utf8'));
      sp.version = 2;
      writeFileSync(planPath, JSON.stringify(sp, null, 2));

      const { stdout: replyOut } = await execFileAsync('node', [bridgeCli, 'reply', planPath, '--text', '已更新为 v2']);
      const replyJson = JSON.parse(replyOut);
      assert.equal(replyJson.ok, true);
      assert.equal(replyJson.message.versionFrom, 1);
      assert.equal(replyJson.message.versionTo, 2);

      // Verify disk-persisted edits API + empty-text chat with edits + --absorbed reply
      const saveEdRes = await fetch(srv.baseUrl + '/__smyw/api/edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': srv.token },
        body: JSON.stringify({ ops: [{ id: 'u1', page: 'risk-orders', op: 'text', from: '拦截', to: '确认拦截' }] })
      });
      assert.equal((await saveEdRes.json()).ok, true);
      const getEdRes = await fetch(srv.baseUrl + '/__smyw/api/edits', { headers: { 'X-SMYW-Token': srv.token } });
      assert.equal((await getEdRes.json()).ops.length, 1);

      const waitEditsPromise = execFileAsync('node', [bridgeCli, 'wait', planPath, '--brief', '--timeout', '5']);
      await new Promise((r) => setTimeout(r, 120));
      const emptyChatRes = await fetch(srv.baseUrl + '/__smyw/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': srv.token },
        body: JSON.stringify({ text: '', edits: [{ id: 'u1', page: 'risk-orders', op: 'text', from: '拦截', to: '确认拦截' }] })
      });
      const emptyChatJson = await emptyChatRes.json();
      assert.equal(emptyChatJson.ok, true);
      assert.ok(emptyChatJson.editsFile);

      const { stdout: waitEdOut } = await waitEditsPromise;
      const edBrief = JSON.parse(waitEdOut);
      assert.equal(edBrief.editCount, 1);
      assert.ok(edBrief.editsFile);

      const { stdout: absOut } = await execFileAsync('node', [bridgeCli, 'reply', planPath, '--text', '已吸收编辑', '--absorbed', 'u1', '--no-reload']);
      assert.deepEqual(JSON.parse(absOut).absorbed, ['u1']);
      const afterAbs = await (await fetch(srv.baseUrl + '/__smyw/api/edits', { headers: { 'X-SMYW-Token': srv.token } })).json();
      assert.equal(afterAbs.ops.length, 0);
      assert.equal(afterAbs.exists, true);

      const api = async (path, body) => {
        const headers = { 'X-SMYW-Token': srv.token };
        const request = body === undefined ? { headers } : {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        };
        const res = await fetch(srv.baseUrl + '/__smyw/api' + path, request);
        assert.equal(res.status, 200);
        return res.json();
      };
      const ops = [{ id: 'u2-conv', page: 'risk-orders', panel: 'panel-rules', op: 'convert', kind: 'modal' }];
      const planEdits = { flows: [] };
      const readDraft = () => JSON.parse(readFileSync(join(work, '.smyw-edits.json'), 'utf8'));
      const reply = async (text) => {
        const { stdout } = await execFileAsync('node', [bridgeCli, 'reply', planPath, '--text', text]);
        return JSON.parse(stdout);
      };
      await api('/edits', { ops, planEdits });
      await api('/chat', { text: '为什么这里用弹窗？', edits: ops, planEdits });
      assert.deepEqual((await api('/agent/next')).item.editIds, ['u2-conv']);
      assert.deepEqual((await reply('这里需要用户确认')).absorbed, []);
      assert.deepEqual(readDraft().ops, ops);
      assert.deepEqual(readDraft().planEdits, planEdits);

      await api('/chat', { text: '单独更新方案标题' });
      assert.deepEqual((await api('/agent/next')).item.editIds, []);
      sp.version = 3;
      writeFileSync(planPath, JSON.stringify(sp));
      assert.deepEqual((await reply('已更新标题')).absorbed, []);
      assert.deepEqual(readDraft().ops, ops);
      assert.deepEqual(readDraft().planEdits, planEdits);

      await api('/chat', { text: '优化弹窗', edits: ops, planEdits });
      assert.deepEqual((await api('/agent/next')).item.editIds, ['u2-conv']);
      const events = await fetch(srv.baseUrl + '/__smyw/api/events', {
        headers: { 'X-SMYW-Token': srv.token },
        signal: AbortSignal.timeout(5000)
      });
      const reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
      let eventBuffer = '';
      const nextEvent = async () => {
        while (!eventBuffer.includes('\n\n')) {
          const { done, value } = await reader.read();
          assert.equal(done, false, 'SSE stream ended');
          eventBuffer += value;
        }
        const end = eventBuffer.indexOf('\n\n');
        const [event, data] = eventBuffer.slice(0, end).split('\n');
        eventBuffer = eventBuffer.slice(end + 2);
        return { type: event.slice(7), data: JSON.parse(data.slice(6)) };
      };
      const atomicReload = async (version) => {
        sp.version = version;
        writeFileSync(planPath + '.tmp', JSON.stringify(sp));
        renameSync(planPath + '.tmp', planPath);
        while (true) {
          const event = await nextEvent();
          if (event.type === 'plan_updated' && event.data.version === version) return event.data;
        }
      };
      try {
        const watchedUpdate = await atomicReload(4);
        assert.match(watchedUpdate.reason, /^file:/);
        assert.deepEqual(watchedUpdate.inflightEditIds, ['u2-conv']);
        const autoReply = await reply('已转为正式弹窗');
        assert.deepEqual(autoReply.absorbed, ['u2-conv']);
        assert.equal(autoReply.message.versionFrom, 3);
        assert.equal(autoReply.message.versionTo, 4);
        assert.deepEqual(readDraft().ops, []);
        assert.equal(readDraft().planEdits, null);
        assert.deepEqual(await nextEvent(), {
          type: 'edits_absorbed',
          data: { ids: ['u2-conv'], clearPlanEdits: true }
        });
        const replyUpdate = await nextEvent();
        assert.equal(replyUpdate.type, 'plan_updated');
        assert.equal(replyUpdate.data.reason, 'reply');
        assert.deepEqual(replyUpdate.data.inflightEditIds, []);
        assert.deepEqual((await atomicReload(5)).inflightEditIds, []);
      } finally {
        await reader.cancel();
      }

      // User approves plan
      const aprRes = await fetch(srv.baseUrl + '/__smyw/api/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SMYW-Token': srv.token },
        body: JSON.stringify({ feedbackMarkdown: '# OK' })
      });
      assert.equal((await aprRes.json()).approved, true);

      // bridge.mjs stop shuts down cleanly
      const { stdout: stopOut } = await execFileAsync('node', [bridgeCli, 'stop', planPath]);
      assert.equal(JSON.parse(stopOut).ok, true);
    } finally {
      await srv.close();
    }
  });

  // 5. Framework-agnostic static CSS dead-class audit (AntD-style, Tailwind escaped classes, CSS Modules)
  await test('Generic CSS dead-class audit catches typos across AntD, Tailwind, and CSS Modules', async () => {
    const dir = join(work, 'style-audit-test');
    mkdirSync(join(dir, 'app'), { recursive: true });
    mkdirSync(join(dir, 'patches'), { recursive: true });
    writeFileSync(join(dir, 'app/styles.css'), `
      .ant-drawer-header { display: flex; justify-content: space-between; }
      .justify-between { justify-content: space-between; }
      .px-4 { padding-left: 16px; padding-right: 16px; }
      .hover\\:bg-blue-500:hover { background: #3b82f6; }
      @media (min-width: 768px) { .Drawer_modalHeader__3kA9z { padding: 16px; } }
    `);
    writeFileSync(join(dir, 'app/index.html'), '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><div id="root"></div></body></html>');
    writeFileSync(join(dir, 'patches/main.js'), `
      const a = '<div class="ant-drawer-head px-4 hover:bg-blue-500 justfy-between modalHeader"></div>';
    `);
    writeFileSync(join(dir, 'plan.json'), JSON.stringify({
      id: 'audit-test',
      title: 'Audit Test',
      target: './app',
      pages: [{ id: 'p1', name: 'P1', path: '/index.html', patch: 'patches/main.js' }]
    }));

    const { stdout } = await execFileAsync('node', [serveCli, join(dir, 'plan.json'), '--check']);
    assert.match(stdout, /\.ant-drawer-head.*ant-drawer-header/);
    assert.match(stdout, /\.justfy-between.*justify-between/);
    assert.match(stdout, /\.modalHeader.*Drawer_modalHeader__3kA9z/);
    assert.doesNotMatch(stdout, /\.px-4\b/);
    assert.doesNotMatch(stdout, /\.hover:bg-blue-500/);

    for (const configDir of [join(dir, 'app'), work]) {
      const config = join(configDir, 'tailwind.config.js');
      writeFileSync(config, 'module.exports = {};\n');
      try {
        const { stdout } = await execFileAsync('node', [serveCli, join(dir, 'plan.json'), '--check']);
        assert.match(stdout, /校验通过/);
        assert.doesNotMatch(stdout, /样式自检/);
      } finally {
        rmSync(config);
      }
    }

    // Verify zero framework hardcoding in inject.js
    const injectSrc = readFileSync(join(root, 'assets/inject.js'), 'utf8');
    assert.doesNotMatch(injectSrc, /ant-btn|el-button|ant-card|el-card|ant-tag|el-tag|ant-input|el-input/);
  });

  // 6. Symlink CLI invocation executes instead of silently exiting 0
  await test('Symlinked serve.mjs CLI runs --check without requiring realpath', async () => {
    const linkDir = join(work, 'smyw-link');
    symlinkSync(root, linkDir);
    const linkedServe = join(linkDir, 'scripts/serve.mjs');
    const { stdout } = await execFileAsync('node', [linkedServe, planPath, '--check']);
    assert.match(stdout, /校验通过/);
  });

  // 7. --daemon detaches from caller process group, recovers stale .live.json, probes HTTP, and reuses idempotently
  await test('CLI --daemon survives caller exit, recovers stale .live.json, and reuses idempotently', async () => {
    const daemonDir = join(work, 'daemon-test');
    cpSync(exampleDir, daemonDir, { recursive: true });
    const daemonPlan = join(daemonDir, 'plan.json');
    const liveFile = join(daemonDir, '.live.json');

    // Seed stale .live.json pointing to an unreachable port
    writeFileSync(liveFile, JSON.stringify({
      url: 'http://127.0.0.1:1',
      reviewUrl: 'http://127.0.0.1:1/__smyw/',
      port: 1,
      host: '127.0.0.1',
      token: 'stale-token',
      planPath: daemonPlan,
      pid: 999999,
      target: '',
      driver: 'manual'
    }, null, 2) + '\n');

    let daemonPid = null;
    try {
      // Run --daemon from a disposable child process group, then terminate that group
      const runInDisposableGroup = (extraArgs = []) => new Promise((res, rej) => {
        const child = spawn(process.execPath, [serveCli, daemonPlan, '--daemon', ...extraArgs], {
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          try { process.kill(-child.pid, 'SIGKILL'); } catch {}
          rej(new Error(`--daemon timed out (still blocking foreground): ${stdout || stderr}`));
        }, 8000);
        child.stdout.on('data', (c) => { stdout += c; });
        child.stderr.on('data', (c) => { stderr += c; });
        child.on('error', (err) => { clearTimeout(timer); rej(err); });
        child.on('close', (code) => {
          clearTimeout(timer);
          try { process.kill(-child.pid, 'SIGKILL'); } catch {}
          if (code !== 0) rej(new Error(`exit ${code}: ${stderr || stdout}`));
          else res({ stdout, stderr });
        });
      });

      const first = await runInDisposableGroup();
      const urlMatch = first.stdout.match(/评审地址:\s*(http:\/\/127\.0\.0\.1:\d+\/__smyw\/)/);
      assert.ok(urlMatch, `expected review URL in stdout, got:\n${first.stdout}`);
      const reviewUrl = urlMatch[1];

      const live1 = JSON.parse(readFileSync(liveFile, 'utf8'));
      daemonPid = live1.pid;
      assert.equal(live1.reviewUrl, reviewUrl);

      // Immediately reachable after caller process group was killed
      const shellRes = await fetch(reviewUrl);
      assert.equal(shellRes.status, 200);

      // Idempotent second call reuses the same live daemon
      const second = await runInDisposableGroup();
      const urlMatch2 = second.stdout.match(/评审地址:\s*(http:\/\/127\.0\.0\.1:\d+\/__smyw\/)/);
      assert.equal(urlMatch2?.[1], reviewUrl);
      const live2 = JSON.parse(readFileSync(liveFile, 'utf8'));
      assert.equal(live2.pid, daemonPid);

      // Clean stop via bridge.mjs
      const { stdout: stopOut } = await execFileAsync('node', [bridgeCli, 'stop', daemonPlan]);
      assert.equal(JSON.parse(stopOut).ok, true);
      daemonPid = null;
    } finally {
      if (daemonPid) { try { process.kill(daemonPid, 'SIGTERM'); } catch {} }
    }
  });
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\nPassed ${passed}/7 integration tests.`);
