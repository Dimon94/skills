import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePlan, projectSpecDraft } from '../scripts/lib.mjs';
import { startLiveServer } from '../scripts/serve.mjs';

test('S2 Wireflow 校验：多页或弹层缺 flows[]、悬空引用或 parent 成环均报错', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-wf-'));
  try {
    writeFileSync(join(dir, 'a.html'), '<div>a</div>');
    writeFileSync(join(dir, 'b.html'), '<div>b</div>');

    // 1. 多页缺 flows[]
    const multiMissing = validatePlan({
      version: 1,
      pages: [
        { id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }] },
        { id: 'p2', name: 'P2', html: 'b.html', changes: [{ id: 'c2', type: 'added', title: 't' }] },
      ],
      flows: [],
    }, dir);
    assert.ok(multiMissing.errors.some((e) => e.includes('Wireflow 缺失')), multiMissing.errors.join('\n'));

    // 2. 弹层 from 悬空 + parent 悬空 + parent 成环
    const badPanels = validatePlan({
      version: 1,
      pages: [{
        id: 'p1',
        name: 'P1',
        html: 'a.html',
        changes: [{ id: 'c1', type: 'added', title: 't' }],
        panels: [
          { id: 'pn1', from: 'missing-chg' },
          { id: 'pn2', parent: 'pn3' },
          { id: 'pn3', parent: 'pn2' },
          { id: 'pn4', parent: 'missing-pn' },
        ],
      }],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'x', page: 'p1', target: 'c1' }] }],
    }, dir);
    assert.ok(badPanels.errors.some((e) => e.includes('missing-chg')));
    assert.ok(badPanels.errors.some((e) => e.includes('循环')));
    assert.ok(badPanels.errors.some((e) => e.includes('missing-pn')));

    // 3. flows[].steps[] 的 page 或 target 悬空
    const badFlow = validatePlan({
      version: 1,
      pages: [{ id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }] }],
      flows: [{
        id: 'f1',
        name: 'F1',
        steps: [
          { id: 's1', text: 'bad page', page: 'no-page' },
          { id: 's2', text: 'bad target', page: 'p1', target: 'no-target' },
        ],
      }],
    }, dir);
    assert.ok(badFlow.errors.some((e) => e.includes('no-page')));
    assert.ok(badFlow.errors.some((e) => e.includes('no-target')));

    // 4. 合法多页 Wireflow 通过
    const ok = validatePlan({
      version: 1,
      pages: [
        { id: 'p1', name: 'P1', html: 'a.html', changes: [{ id: 'c1', type: 'added', title: 't' }], panels: [{ id: 'pn1', from: 'c1' }] },
        { id: 'p2', name: 'P2', html: 'b.html', changes: [{ id: 'c2', type: 'added', title: 't' }] },
      ],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'go', page: 'p1', target: 'pn1' }] }],
    }, dir);
    assert.deepEqual(ok.errors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('S1 只读 Spec 合同投影：经 /__smyw/api/state 返回投影且不改写 spec-draft.md', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'smyw-spec-'));
  let live;
  try {
    writeFileSync(join(dir, 'page.html'), '<div>ok</div>');
    const specText = [
      '## Problem Statement',
      '问题',
      '## Solution',
      '方案',
      '## Business Flow',
      '```mermaid',
      'stateDiagram-v2',
      '  draft --> locked: T1 锁定',
      '```',
      '- R1：只读投影不改写原稿',
      '## Testing Decisions',
      '| id | covers | given | when | then | source | seam |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| S1 | T1, R1 | 草稿就绪 | 启动服务 | 返回只读投影 | DD-789 | /__smyw/api/state |',
      '## Dependencies',
      '- Epic: DD-789',
      '- Blocked by: 无',
      '- Blocks: 无',
    ].join('\n');
    const specPath = join(dir, 'spec-draft.md');
    writeFileSync(specPath, specText);
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify({
      id: 'spec-proj',
      title: '投影测试',
      version: 1,
      pages: [{ id: 'p1', name: 'P1', html: 'page.html', changes: [{ id: 'c1', type: 'added', title: 't' }] }],
      flows: [{ id: 'f1', name: 'F1', steps: [{ id: 's1', text: 'x', page: 'p1', target: 'c1' }] }],
    }));

    const proj = projectSpecDraft(dir);
    assert.equal(proj.available, true);
    assert.equal(proj.transitions.length, 1);
    assert.equal(proj.rules.length, 1);
    assert.equal(proj.scenarios.length, 1);
    assert.equal(proj.scenarios[0].id, 'S1');

    live = await startLiveServer({ planPath, target: dir, port: 0, host: '127.0.0.1' });
    const res = await fetch(`${live.baseUrl}/__smyw/api/state?token=${live.token}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.spec.available, true);
    assert.equal(data.spec.scenarios[0].id, 'S1');
    assert.equal(readFileSync(specPath, 'utf8'), specText);
  } finally {
    if (live) await live.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
