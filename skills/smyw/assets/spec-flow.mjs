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
  const sections = [];
  const visited = new Set();
  const path = [];

  function modeOf(from, to) {
    if (to === null) return 'end';
    if (to === from) return 'self';
    if (path.includes(to)) return 'back';
    if (!outgoing.has(to)) return 'terminal';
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
  // 不可达分量只从根展开：先取分量内无入边的状态，剩下的纯环按原文顺序取首个状态。
  const entered = new Set(flow.transitions.filter((e) => e.from !== e.to && unreachable.includes(e.from)).map((e) => e.to));
  const roots = [];
  for (const id of [...unreachable.filter((id) => !entered.has(id)), ...unreachable]) {
    if (visited.has(id)) continue;
    roots.push(id);
    visit(id);
  }
  return { sections, unreachable, roots };
}

export function coverageOf(flow, drawnKeys) {
  const drawn = new Set(drawnKeys);
  return { missing: flow.transitions.filter(({ key }) => !drawn.has(key)), issues: [...flow.issues] };
}

// 整图锚在状态图首行；没有可读行时退回 Business Flow 标题行；都没有就是 0，不可选。
function flowLine(flow) {
  const lines = [...flow.states, ...flow.transitions, ...flow.issues].map(({ line }) => line).filter((line) => line > 0);
  return lines.length ? Math.min(...lines) : flow.sectionLine > 0 ? flow.sectionLine : 0;
}

const VIOLATION_LABEL = {
  breaks: '必违约',
  mayBreak: '部分违约',
  repeats: '活锁循环',
};

// 目标的 key 与 line 必须指向同一行原文；对不上就拒绝，不猜。入口只认起始转移行，没有起始转移就不可选。
export function resolveTarget(flow, { kind, key, line }, decisionTables = []) {
  if (!(line > 0)) return false;
  if (kind === 'decision-row') {
    return (decisionTables || []).some((dt) => dt.rows.some((r) => r.key === key && r.line === line));
  }
  if (!flow) return false;
  const at = (edges) => edges.some((edge) => edge.line === line);
  const starts = flow.transitions.filter((edge) => edge.from === null);
  if (kind === 'flow') return key === 'flow' && line === flowLine(flow);
  if (kind === 'transition') return flow.transitions.some((edge) => edge.key === key && edge.line === line);
  if (kind === 'state') return flow.states.some((state) => state.id === key && state.line === line);
  if (kind === 'entry') return key === '[*]' && at(starts);
  if (kind === 'end') return key === '[*]' && at(flow.transitions.filter((edge) => edge.to === null));
  return false;
}

const outcomeTone = (code) => (code === 0 ? 'ok' : code === 1 ? 'bad' : 'warn');

export function renderVerticalFlow(flow, { layout, onSelect, onReject, selected, source = flow?.source ?? '', doc = globalThis.document } = {}) {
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
      flowLine(flow) > 0 ? target('flow', 'flow', flowLine(flow), { class: 'vf-whole' }, '选中整图') : null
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
    const viol = state.violation || null;
    const tone = viol ? ` viol-${viol.kind}` : outcome ? ' out-' + outcomeTone(outcome.exitCode) : isHub(id) ? ' hub' : '';
    const violLabel = viol ? [VIOLATION_LABEL[viol.kind] || viol.kind, ...(viol.rules || [])].join(' ') : null;
    const parentLabel = state.parent ? (state.region ? `${state.parent} · 区域 ${state.region}` : state.parent) : null;
    const ruleIds = viol?.rules?.length ? viol.rules.join(',') : outcome?.rule || null;
    return target('state', id, state.line, {
      class: 'vf-state' + tone + (mode === 'ref' ? ' ref' : ''),
      'data-spec-violation': viol ? viol.kind : null,
      'data-spec-rules': ruleIds,
      title: viol ? `${violLabel}（第 ${viol.line} 行）` : outcome ? `${outcome.rule}：${outcome.raw}` : null,
    },
      parentLabel ? h('span', { class: 'vf-parent' }, parentLabel) : null,
      h('span', { class: 'vf-name' }, state.label),
      viol ? h('span', { class: `vf-viol vf-viol-${viol.kind}` }, violLabel) : null,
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

  // 沿单列链找会被提到分叉下方的多去向状态；「见上」的引用只在分叉本层直接出现时算。
  function hubOf(branch, top) {
    if (branch.to === null) return null;
    if ((branch.mode === 'expand' || (top && branch.mode === 'ref')) && isHub(branch.to)) return branch.to;
    if (branch.mode !== 'expand') return null;
    const next = columnsOf(branch.to);
    return next.length === 1 ? hubOf(next[0], false) : null;
  }

  // 多列分叉只在各列展开链汇向同一个多去向状态时，把它提到分叉下方整宽展开并画汇合线；
  // 同层有两个以上不同的多去向状态时各自留在本列展开，避免串在别的分支后面。
  function fork(state, hoist) {
    const columns = columnsOf(state);
    if (!columns.length) return [];
    const n = columns.length;
    // 列宽、间距和列心只在 shell.css 的 --vf-* 里算一次，刻度、横梁和汇合线按列号 --i 取同一列心。
    const shape = { class: `n${Math.min(n, 4)}`, style: `--n:${n}` };
    const hubs = columns.map((branch) => hubOf(branch, true));
    const expanded = new Set(hubs.filter((hub, i) => hub && columns[i].mode === 'expand'));
    const joinTo = n > 1 && expanded.size === 1 ? [...expanded][0] : null;
    const sources = [];
    const grid = h('div', { class: `vf-fork ${shape.class}`, style: shape.style });
    columns.forEach((branch, i) => {
      const own = n === 1 ? hoist : hubs[i] && hubs[i] === joinTo ? () => sources.push(i) : null;
      const cell = (role, ...kids) => h('div', { class: 'vf-' + role, style: `grid-column:${i + 1}` }, ...kids);
      const labels = cell('labels', branch.transitions.map((edge) => transitionRow(edge)));
      const joins = own && isHub(branch.to) && (branch.mode === 'expand' || (n > 1 && branch.mode === 'ref'));
      if (joins) {
        own(branch.to);
        grid.append(labels, cell('dest', h('span', { class: 'vf-stub' })), cell('cont', h('span', { class: 'vf-stub' })));
      } else if (branch.mode === 'expand') {
        const [node, ...rest] = block(branch.to, own);
        grid.append(labels, cell('dest', h('span', { class: 'vf-arrow' }), node), cell('cont', rest));
      } else {
        grid.append(labels, cell('dest', h('span', { class: 'vf-arrow' }), destination(branch)), cell('cont'));
      }
    });
    const ticks = columns.map((_, i) => h('span', { class: 'vf-tick', style: `--i:${i}` }));
    const bar = h('div', { class: `vf-bar ${shape.class}` + (n > 1 ? ' split' : ''), style: shape.style },
      n > 1 ? h('span', { class: 'vf-span' }) : null, ticks);
    const out = [bar, grid];
    if (joinTo && sources.length) {
      const side = (i) => (i * 2 < n - 1 ? 'l' : i * 2 > n - 1 ? 'r' : 'c');
      const turns = sources.map((i) => h('span', { class: `vf-j-turn ${side(i)}`, style: `--i:${i}` }));
      out.push(h('div', { class: `vf-join ${shape.class}`, style: shape.style, 'data-sources': sources.length }, turns, h('span', { class: 'vf-j-in' })), ...block(joinTo, hoist));
    }
    return out;
  }

  const starts = flow.transitions.filter((edge) => edge.from === null);
  const figure = h('div', { class: 'vf-fig' },
    h('div', { class: 'vf-node' }, starts.length
      ? target('entry', '[*]', starts[0].line, { class: 'vf-entry' }, '开始')
      : h('span', { class: 'vf-entry', 'data-entry': 'none', title: '没有起始转移' }, '开始')),
    fork(null, null)
  );
  const unreachable = plan.unreachable.length
    ? h('div', { class: 'vf-unreach' },
      h('div', { class: 'vf-sub' }, '入口不可达的状态'),
      (plan.roots || plan.unreachable).map((id) => h('div', { class: 'vf-fig' }, block(id, null))))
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
  if (flow.counterexamples?.length) {
    root.appendChild(h('div', { class: 'vf-traces', 'data-spec-traces': flow.counterexamples.length },
      h('div', { class: 'vf-sub' }, `反例轨迹（${flow.counterexamples.length}）`),
      flow.counterexamples.map((tr) => h('div', { class: 'vf-trace', 'data-spec-rules': tr.rule, 'data-spec-line': tr.line },
        h('div', { class: 'vf-trace-h' },
          h('span', { class: 'vf-viol vf-viol-breaks' }, tr.rule),
          tr.state ? h('span', { class: 'vf-trace-st' }, tr.state) : null,
          h('span', { class: 'vf-line' }, `第 ${tr.line} 行`)
        ),
        h('ol', { class: 'vf-trace-steps' }, tr.steps.map((step) => h('li', null, step)))
      ))
    ));
  }
  root.flowCoverage = coverage;
  return root;
}
