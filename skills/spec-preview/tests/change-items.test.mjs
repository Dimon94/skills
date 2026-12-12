import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeItems } from '../lib/change-items.cjs';
import { judgeItems } from '../../code-review/scripts/item-verdicts.js';

test('DD-849 旧锁中的 add 仍需逐项验收，keep 不产生改动，不能用空结论通过', () => {
  const plan = {
    flows: [{ id: 'F1', change: 'add', steps: [{ id: 'F1-1', change: 'add' }] }],
    backend: [{ id: 'B1', change: 'add' }, { id: 'B3', change: 'keep', items: [] }],
  };
  const original = JSON.stringify(plan);
  assert.throws(() => judgeItems(plan, []), { rule: 'verdict-missing' });
  assert.deepEqual(changeItems(plan), [
    { id: 'F1', kind: 'step', change: 'added' },
    { id: 'B1', kind: 'backend', change: 'added' },
  ]);
  assert.equal(JSON.stringify(plan), original);
});

test('混在有效项中的未知标记、缺少或重复的改动 id 都不能悄悄消失', () => {
  for (const entry of [{ id: 'bad', change: 'typo' }, { change: 'added' }, { id: 'F1', change: 'removed' }]) {
    const plan = { flows: [{ id: 'F1', change: 'added' }], backend: [{ items: [entry] }] };
    assert.throws(() => changeItems(plan), { code: 'BLOCKED' });
    assert.throws(() => judgeItems(plan, [{ id: 'F1', verdict: 'match' }]), { rule: 'spec-invalid' });
  }
});

test('整页增删及页面 changes 与 panels 按页面顺序返回，整页增删时跳过子项', () => {
  const plan = { pages: [
    { id: 'added-page', change: 'added', changes: [{ id: 'hidden', type: 'added' }] },
    { id: 'edited-page', change: 'modified', changes: [
      { id: 'keep', type: 'unchanged' },
      { id: 'field', type: 'modified' },
      { id: 'button', type: 'removed' },
    ], panels: [
      { id: 'dialog', change: 'added' },
      { id: 'unchanged-drawer', change: 'unchanged' },
      { id: 'popover', change: 'removed' },
    ] },
    { id: 'removed-page', change: 'removed' },
  ] };
  assert.deepEqual(changeItems(plan), [
    { id: 'added-page', kind: 'page', change: 'added' },
    { id: 'field', kind: 'node', change: 'modified' },
    { id: 'button', kind: 'node', change: 'removed' },
    { id: 'dialog', kind: 'node', change: 'added' },
    { id: 'popover', kind: 'node', change: 'removed' },
    { id: 'removed-page', kind: 'page', change: 'removed' },
  ]);
});

test('整条流程增删和后端模块改动各算一项，其余流程和模块按子项返回', () => {
  const plan = {
    flows: [
      { id: 'new-flow', change: 'added', steps: [{ id: 'hidden-step', change: 'added' }] },
      { id: 'edited-flow', change: 'modified', steps: [{ id: 'edit-step', change: 'modified' }, { id: 'keep-step', change: 'unchanged' }] },
      { id: 'removed-flow', change: 'removed', steps: [{ id: 'hidden-removed-step', change: 'removed' }] },
      { id: 'flow', steps: [{ id: 'append-step', change: 'added' }] },
    ],
    backend: [
      { id: 'module', change: 'modified', items: [{ id: 'hidden-field', change: 'added' }] },
      { id: 'other-module', change: 'unchanged', items: [{ id: 'endpoint', change: 'removed' }, { id: 'keep-item', change: 'unchanged' }] },
      { id: 'last-module', items: [{ id: 'append-field', change: 'added' }] },
    ],
  };
  assert.deepEqual(changeItems(plan), [
    { id: 'new-flow', kind: 'step', change: 'added' },
    { id: 'edit-step', kind: 'step', change: 'modified' },
    { id: 'removed-flow', kind: 'step', change: 'removed' },
    { id: 'append-step', kind: 'step', change: 'added' },
    { id: 'module', kind: 'backend', change: 'modified' },
    { id: 'endpoint', kind: 'backend', change: 'removed' },
    { id: 'append-field', kind: 'backend', change: 'added' },
  ]);
});

test('没有改动时返回空数组', () => {
  assert.deepEqual(changeItems({}), []);
  assert.deepEqual(changeItems({
    pages: [{ id: 'page', change: 'unchanged', changes: [{ id: 'node', type: 'unchanged' }] }],
    flows: [{ id: 'flow', change: 'modified', steps: [{ id: 'step', change: 'unchanged' }] }],
    backend: [{ id: 'module', items: [{ id: 'field' }] }],
  }), []);
});
