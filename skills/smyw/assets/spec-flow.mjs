// A 纵向流程视图：只读 businessFlow，从入口往下排；漏画、告警和目标错绑都显式报出。
// IN: projectSpecDraft().businessFlow。OUT: 纯排版、覆盖核对与 DOM 渲染，Node 测试可注入 doc。
// TEST: repo://skills/smyw/tests/spec-flow.test.mjs

const ISSUE_LABEL = {
  unparsed: '无法解析',
  'duplicate-id': '编号重复',
  'missing-id': '缺编号',
  unreachable: '入口不可达',
  'display-orphan': 'specDisplay 无对应转移',
};

export function layoutVerticalFlow(flow) {
  const outgoing = new Map();
  for (const edge of flow.transitions) {
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    outgoing.get(edge.from).push(edge);
  }
  const leavesSelf = (id) => (outgoing.get(id) || []).some((edge) => edge.to !== id);
  const sections = [];
  const visited = new Set();
  const path = [];

  function modeOf(from, to) {
    if (to === null) return 'end';
    if (to === from) return 'self';
    if (path.includes(to)) return 'back';
    if (!leavesSelf(to)) return 'terminal';
    return visited.has(to) ? 'ref' : 'expand';
  }

  function visit(state) {
    visited.add(state);
    path.push(state);
    const groups = new Map();
    for (const edge of outgoing.get(state) || []) {
      if (!groups.has(edge.to)) groups.set(edge.to, []);
      groups.get(edge.to).push(edge);
    }
    const section = { state, branches: [] };
    sections.push(section);
    for (const [to, transitions] of groups) {
      const mode = modeOf(state, to);
      section.branches.push({ to, mode, transitions });
      if (mode === 'expand') visit(to);
      else if (to !== null) visited.add(to);
    }
    path.pop();
  }

  visit(null);
  const unreachable = flow.states.map(({ id }) => id).filter((id) => !visited.has(id));
  for (const id of unreachable) if (!visited.has(id)) visit(id);
  return { sections, unreachable };
}

export function coverageOf(flow, drawnKeys) {
  const drawn = new Set(drawnKeys);
  return { missing: flow.transitions.filter(({ key }) => !drawn.has(key)), issues: [...flow.issues] };
}

function flowLine(flow) {
  const lines = [...flow.states, ...flow.transitions, ...flow.issues].map(({ line }) => line).filter((line) => line > 0);
  return lines.length ? Math.min(...lines) : 0;
}

// 目标的 key 与 line 必须指向同一行原文；对不上就拒绝，不猜。
export function resolveTarget(flow, { kind, key, line }) {
  const at = (edges) => edges.some((edge) => edge.line === line);
  if (kind === 'flow') return key === 'flow' && line === flowLine(flow);
  if (kind === 'transition') return flow.transitions.some((edge) => edge.key === key && edge.line === line);
  if (kind === 'state') return flow.states.some((state) => state.id === key && state.line === line);
  if (kind === 'entry') return key === '[*]' && (at(flow.transitions.filter((edge) => edge.from === null)) || line === flowLine(flow));
  if (kind === 'end') return key === '[*]' && at(flow.transitions.filter((edge) => edge.to === null));
  return false;
}

const outcomeTone = (code) => (code === 0 ? 'ok' : code === 1 ? 'bad' : 'warn');

export function renderVerticalFlow(flow, { layout, onSelect, onReject, selected, source = '', doc = globalThis.document } = {}) {
  const targets = [];
  const drawn = [];

  function h(tag, attrs, ...kids) {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) if (value !== null && value !== undefined) node.setAttribute(name, String(value));
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      node.appendChild(typeof kid === 'object' ? kid : doc.createTextNode(String(kid)));
    }
    return node;
  }

  function choose(node, event) {
    event?.stopPropagation?.();
    const picked = {
      kind: node.getAttribute('data-spec-target'),
      key: node.getAttribute('data-spec-key'),
      line: Number(node.getAttribute('data-spec-line')),
    };
    if (!resolveTarget(flow, picked)) {
      onReject?.(picked);
      return;
    }
    for (const target of targets) target.setAttribute('aria-pressed', String(target === node));
    onSelect?.(picked);
  }

  function target(kind, key, line, attrs, ...kids) {
    const on = !!selected && selected.kind === kind && selected.key === key && (selected.line === undefined || selected.line === line);
    const node = h('button', { type: 'button', ...attrs, 'data-spec-target': kind, 'data-spec-key': key, 'data-spec-line': line, 'aria-pressed': on }, ...kids);
    node.addEventListener('click', (event) => choose(node, event));
    targets.push(node);
    if (kind === 'transition') drawn.push(key);
    return node;
  }

  const count = h('span', { class: 'vf-count' });
  const root = h('div', { class: 'vflow' },
    h('div', { class: 'vf-head' },
      count,
      target('flow', 'flow', flowLine(flow), { class: 'vf-whole' }, '选中整图')
    )
  );
  const unparsed = flow.issues.filter(({ kind }) => kind === 'unparsed');
  const sourceCount = flow.transitions.length + unparsed.length;

  if (flow.status === 'raw-only') {
    root.setAttribute('data-flow-status', 'raw-only');
    count.appendChild(doc.createTextNode(`0/${sourceCount} 条转移已画出`));
    root.appendChild(h('div', { class: 'vf-alert' },
      h('strong', null, '未能画出业务流程图'),
      unparsed.length
        ? h('ul', null, unparsed.map(({ line, raw }) => h('li', null, h('span', { class: 'vf-line' }, `第 ${line} 行`), h('code', null, raw))))
        : h('p', null, 'Business Flow 小节没有可解析的 stateDiagram 状态图。'),
      source ? h('pre', { class: 'vf-source' }, source) : null
    ));
    root.flowCoverage = { missing: [], issues: [...flow.issues] };
    return root;
  }

  const plan = layout || layoutVerticalFlow(flow);
  const sections = new Map(plan.sections.map((section) => [section.state, section]));
  const states = new Map(flow.states.map((state) => [state.id, state]));
  const outcomes = new Map();
  for (const outcome of flow.outcomes) if (!outcomes.has(outcome.state)) outcomes.set(outcome.state, outcome);
  const columnsOf = (state) => (sections.get(state)?.branches || []).filter(({ mode }) => mode !== 'self' && mode !== 'back');
  const isHub = (state) => columnsOf(state).length > 1;
  const labelOf = (id) => states.get(id)?.label || id;

  function stateBox(id, mode) {
    const state = states.get(id) || { id, label: id, line: 0 };
    const outcome = outcomes.get(id);
    const tone = outcome ? ' out-' + outcomeTone(outcome.exitCode) : isHub(id) ? ' hub' : '';
    return target('state', id, state.line, { class: 'vf-state' + tone + (mode === 'ref' ? ' ref' : ''), title: outcome ? `${outcome.rule}：${outcome.raw}` : null },
      h('span', { class: 'vf-name' }, state.label),
      outcome ? h('span', { class: 'vf-code' }, `退出 ${outcome.exitCode}`) : null,
      outcome ? h('span', { class: 'vf-rule' }, outcome.rule) : null,
      mode === 'ref' ? h('span', { class: 'vf-ref' }, '见上') : null
    );
  }

  function transitionRow(edge, mark = '', back = '') {
    const { title, note } = edge.display || { title: edge.event, note: edge.condition };
    return target('transition', edge.key, edge.line, { class: 'vf-t', title: edge.raw },
      mark ? h('span', { class: 'vf-mark' }, mark) : null,
      h('span', { class: 'vf-id' }, edge.id || edge.key),
      h('span', { class: 'vf-txt' },
        back ? h('span', { class: 'vf-back' }, back) : null,
        h('span', { class: 'vf-ev' }, title),
        note ? h('span', { class: 'vf-cond' }, note) : null
      )
    );
  }

  function block(id, hoist) {
    const loops = (sections.get(id)?.branches || []).filter(({ mode }) => mode === 'self' || mode === 'back');
    const rows = loops.flatMap(({ mode, to, transitions }) => transitions.map((edge) =>
      mode === 'self' ? transitionRow(edge, '↻') : transitionRow(edge, '↩', `回到 ${labelOf(to)}`)));
    return [h('div', { class: 'vf-node' }, stateBox(id, 'expand'), rows.length ? h('div', { class: 'vf-loops' }, rows) : null), ...fork(id, hoist)];
  }

  function destination(branch) {
    if (branch.mode === 'end') return target('end', '[*]', branch.transitions[0].line, { class: 'vf-end' }, '结束');
    return stateBox(branch.to, branch.mode);
  }

  // 多列分叉里遇到的多去向状态提到分叉下方整宽展开，由转弯或汇合连线接入。
  function fork(state, hoist) {
    const columns = columnsOf(state);
    if (!columns.length) return [];
    const n = columns.length;
    const span = n === 2 ? 0.84 : 1;
    const centre = (i) => ((1 - span) / 2 + span * (i + 0.5) / n) * 100;
    const joins = new Map();
    const stubs = [];
    const grid = h('div', { class: `vf-fork n${Math.min(n, 4)}`, style: `--n:${n}` });
    columns.forEach((branch, i) => {
      const own = n > 1 ? (to) => { if (!joins.has(to)) joins.set(to, []); joins.get(to).push(i); } : hoist;
      const cell = (role, ...kids) => h('div', { class: 'vf-' + role, style: `grid-column:${i + 1}` }, ...kids);
      const labels = cell('labels', branch.transitions.map((edge) => transitionRow(edge)));
      if (branch.mode === 'expand' && own && isHub(branch.to)) {
        own(branch.to);
        grid.append(labels, cell('dest', h('span', { class: 'vf-stub' })), cell('cont', h('span', { class: 'vf-stub' })));
      } else if (branch.mode === 'ref' && own && isHub(branch.to)) {
        const dest = cell('dest');
        const cont = cell('cont');
        stubs.push({ branch, own, dest, cont });
        grid.append(labels, dest, cont);
      } else if (branch.mode === 'expand') {
        const [node, ...rest] = block(branch.to, own);
        grid.append(labels, cell('dest', h('span', { class: 'vf-arrow' }), node), cell('cont', rest));
      } else {
        grid.append(labels, cell('dest', h('span', { class: 'vf-arrow' }), destination(branch)), cell('cont'));
      }
    });
    const ticks = columns.map((_, i) => h('span', { class: 'vf-tick', style: `left:${centre(i)}%` }));
    const bar = h('div', { class: 'vf-bar' + (n > 1 ? ' split' : '') },
      n > 1 ? h('span', { class: 'vf-span', style: `left:${centre(0)}%;right:${100 - centre(n - 1)}%` }) : null, ticks);
    const hoisted = new Set(n > 1 ? joins.keys() : []);
    for (const { branch, own, dest, cont } of stubs) {
      if (hoisted.has(branch.to)) {
        own(branch.to);
        dest.appendChild(h('span', { class: 'vf-stub' }));
        cont.appendChild(h('span', { class: 'vf-stub' }));
      } else {
        dest.append(h('span', { class: 'vf-arrow' }), destination(branch));
      }
    }
    const out = [bar, grid];
    for (const [to, sources] of n > 1 ? joins : []) {
      const lines = sources.flatMap((i) => {
        const x = centre(i);
        return [
          h('span', { class: 'vf-j-up', style: `left:${x}%` }),
          h('span', { class: 'vf-j-across', style: `left:${Math.min(x, 50)}%;right:${100 - Math.max(x, 50)}%` }),
        ];
      });
      out.push(h('div', { class: 'vf-join', 'data-sources': sources.length }, lines, h('span', { class: 'vf-j-in' })), ...block(to, hoist));
    }
    return out;
  }

  const starts = flow.transitions.filter((edge) => edge.from === null);
  const figure = h('div', { class: 'vf-fig' },
    h('div', { class: 'vf-node' }, target('entry', '[*]', starts[0]?.line ?? flowLine(flow), { class: 'vf-entry' }, '开始')),
    fork(null, null)
  );
  const unreachable = plan.unreachable.length
    ? h('div', { class: 'vf-unreach' },
      h('div', { class: 'vf-sub' }, '入口不可达的状态'),
      plan.unreachable.map((id) => h('div', { class: 'vf-fig' }, block(id, null))))
    : null;

  const coverage = coverageOf(flow, drawn);
  const { missing, issues } = coverage;
  const complete = !missing.length && !issues.length;
  root.setAttribute('data-flow-status', complete ? 'complete' : 'incomplete');
  const shown = sourceCount - missing.length - unparsed.length;
  count.appendChild(doc.createTextNode(complete ? `${sourceCount} 条转移` : `${shown}/${sourceCount} 条转移已画出`));
  if (!complete) {
    root.appendChild(h('div', { class: 'vf-alert' },
      h('strong', null, '投影不完整'),
      h('ul', null,
        missing.map((edge) => h('li', null, h('span', { class: 'vf-line' }, `${edge.key} 未画出 · 第 ${edge.line} 行`), h('code', null, edge.raw))),
        issues.map(({ kind, line, raw }) => h('li', null, h('span', { class: 'vf-line' }, line ? `${ISSUE_LABEL[kind] || kind} · 第 ${line} 行` : ISSUE_LABEL[kind] || kind), h('code', null, raw)))
      )
    ));
  }
  root.append(figure);
  if (unreachable) root.appendChild(unreachable);
  root.flowCoverage = coverage;
  return root;
}
