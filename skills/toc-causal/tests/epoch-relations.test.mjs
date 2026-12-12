import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url));
const GOLDEN = fileURLToPath(new URL('../examples/overseas-video-selection/graph.json', import.meta.url));

function createProject(t) {
  const home = mkdtempSync(join(tmpdir(), 'toc-epoch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, TOC_KB_ROOT: join(home, 'kb') };
  const cli = (...args) => execFileSync(process.execPath, [CLI, ...args], { env, encoding: 'utf8' }).trim();
  cli('kb', 'init', 'selection', '--from', GOLDEN);
  const draft = cli('kb', 'draft-path', 'selection');
  const frozen = join(env.TOC_KB_ROOT, 'projects', 'selection', 'epochs', 'epoch-001', 'graph.json');
  const freeze = () => cli('kb', 'freeze', 'selection', '--solution', '隔离快测', '--criteria', '模拟验真', '--no-snapshot');
  const verify = (outcome) => cli('kb', 'verify', 'selection', '--outcome', outcome, '--evidence', '隔离测试');
  return { cli, draft, frozen, freeze, verify };
}

for (const outcome of ['resolved', 'unresolved']) {
  test(`v19 ${outcome}: preserve joint premises, original notes and the frozen graph`, (t) => {
    const { draft, frozen, freeze, verify } = createProject(t);
    const original = JSON.parse(readFileSync(draft, 'utf8'));
    assert.equal(original.version, 19);
    freeze();
    const snapshot = readFileSync(frozen, 'utf8');
    assert.deepEqual(JSON.parse(snapshot).edges, original.edges);

    verify(outcome);
    const next = JSON.parse(readFileSync(draft, 'utf8'));
    assert.equal(next.parentEpoch, 'epoch-001');
    assert.equal(next.nodes.find((n) => n.id === 'n1').archived, outcome === 'resolved');
    assert.deepEqual(next.edges, original.edges);
    assert.equal(readFileSync(frozen, 'utf8'), snapshot);
  });
}

test('resolved: remove single edges incident to the archived core without reconstructing old premises', (t) => {
  const { cli, draft, freeze, verify } = createProject(t);
  cli('edge', 'add', draft, '--id', 'incoming', '--from', 'n2', '--to', 'n1');
  cli('edge', 'add', draft, '--id', 'outgoing', '--from', 'n1', '--to', 'n4');
  cli('edge', 'rm', draft, 'e1');
  cli('edge', 'add', draft, '--id', 'e1', '--from', 'n2', '--to', 'n3');
  const single = cli('inspect', draft, 'e1');
  freeze();
  verify('resolved');

  const { edges } = JSON.parse(readFileSync(draft, 'utf8'));
  assert.ok(!edges.some((e) => e.id === 'incoming' || e.id === 'outgoing'));
  assert.equal(cli('inspect', draft, 'e1'), single);
});
