// INPUT: 案例的三维判断（参与方、局面、结构）与 Lens 记录。OUTPUT: 框架选择、校验错误与 Markdown 视图。
// POS: system-lens 的纯判定层：判定表、Checklist Model 与按 lens 分派，CLI 负责读写。TEST: ../tests/lens.test.mjs。
import { checkCld, findLoops, renderCld, MAX_LOOPS } from './cld.mjs';
import { checkSsm, renderSsm } from './ssm.mjs';
import { text } from './shared.mjs';

export { findLoops, MAX_LOOPS };
export const PARTICIPANTS = ['unitary', 'pluralist', 'coercive', 'unknown'];
export const DOMAINS = ['clear', 'complicated', 'complex', 'chaotic', 'confused'];
export const STRUCTURES = ['single-constraint', 'feedback', 'both', 'unknown'];
export const LENSES = ['toc', 'cld', 'ssm'];

// Checklist Model：任何 Lens 跑完后逐项证伪主结论（conclusion）。
export const CHECKLIST = {
  inversion: '反演：怎样做能保证失败？主结论有没有踩中其中一条？',
  incentives: '激励：谁会因这个方案得益或受损，从而扭曲执行？',
  'second-order': '二阶效应：干预之后，下一步会发生什么？',
  'base-rate': '基础比率：同类尝试历史上的成功率是多少？',
  'margin-of-safety': '安全边际：判断错了，损失能不能承受？'
};

const SWITCH = {
  toc: [
    '问题随干预自我加剧、或出现明显延迟反噬：以 structure=feedback 或 both 重选',
    '出现目标互相冲突的参与方：重判 participants'
  ],
  cld: [
    '模型里找不到闭合回路、只剩单一产能或资源瓶颈：以 structure=single-constraint 重选',
    '出现目标互相冲突的参与方：重判 participants'
  ],
  ssm: [
    '各方本人确认了某个 Accommodation：以 participants=unitary 重选，新记录用 reroutedFrom 指回本 SSM 版本',
    '分歧被一方压住、不能摆上台面：以 participants=coercive 重选'
  ]
};

// Decision Table：自上而下首条命中。拒绝行在前，保证不适用的案例不会落入任何框架。
const TABLE = [
  { id: 'R1', when: s => s.participants === 'coercive', reject: '一方压着另一方，分歧摆不上台面；复杂 + coercive 在 SOSM 中没有可用方法', next: '先让被压住的一方能表达分歧（权力问题不是分析能解决的），再回来重选' },
  { id: 'R2', when: s => s.participants === 'unknown', reject: '各方对问题说法不一，但没有证据表明愿意协商', next: '先拿到一条各方愿意坐下来谈的证据（如约定会议、授权谈判），再以 pluralist 重选' },
  { id: 'R3', when: s => s.domain === 'chaotic', reject: '局面失控，先止损再分析', next: '先做能立刻稳住局面的动作，局面稳定后重选' },
  { id: 'R4', when: s => s.domain === 'confused', reject: '还判断不出局面类型', next: '把案例拆成能单独判断的子问题，逐个重选' },
  { id: 'R5', when: s => s.domain === 'clear', reject: '因果已明确，照既有做法执行即可', next: '直接执行既有做法，不需要系统分析' },
  { id: 'R6', when: s => s.participants === 'pluralist', lenses: ['ssm'] },
  { id: 'R7', when: s => s.structure === 'unknown', reject: '缺少判断问题结构的证据', next: '先补一条能区分“单一瓶颈”与“反馈回路”的观察，再重选' },
  { id: 'R8', when: s => s.structure === 'single-constraint', lenses: ['toc'] },
  { id: 'R9', when: s => s.structure === 'feedback', lenses: ['cld'] },
  { id: 'R10', when: s => s.structure === 'both', lenses: ['cld', 'toc'] }
];

function requireOneOf(field, value, allowed) {
  if (!allowed.includes(value)) {
    throw new Error(`${field} 取值非法：${value}。允许：${allowed.join(' | ')}`);
  }
}

export function route(selection) {
  requireOneOf('participants', selection?.participants, PARTICIPANTS);
  requireOneOf('domain', selection?.domain, DOMAINS);
  requireOneOf('structure', selection?.structure, STRUCTURES);
  const row = TABLE.find(r => r.when(selection));
  if (row.reject) return { verdict: 'reject', row: row.id, reason: row.reject, next: row.next };
  return {
    verdict: 'route',
    row: row.id,
    lenses: row.lenses,
    probeOnly: selection.domain === 'complex',
    switchTriggers: Object.fromEntries(row.lenses.map(l => [l, SWITCH[l]]))
  };
}

function checkSelection(model, errors) {
  const selection = model?.selection;
  for (const field of ['participants', 'domain', 'structure']) {
    if (!text(selection?.evidence?.[field])) errors.push(`selection.evidence.${field} 缺失：选择依据必须在分析前写下`);
  }
  try {
    const result = route(selection ?? {});
    if (result.verdict !== 'route' || !result.lenses.includes(model.lens)) {
      errors.push(`selection 按判定表落在 ${result.row}，不归 ${model.lens.toUpperCase()}`);
    }
  } catch (err) {
    errors.push(`selection 非法：${err.message}`);
  }
}

// 回流：只有各方本人确认了 Accommodation，才能以 unitary 重选；确认记录由人写，模型不能自行推断。
function checkReroute(model, errors) {
  const from = model.reroutedFrom;
  if (from === undefined) return;
  if (!/^epoch-\d{3,}$/.test(from?.epoch ?? '')) errors.push('reroutedFrom.epoch 必须是 SSM 冻结版本号（epoch-NNN）');
  if (!text(from?.confirmation)) errors.push('reroutedFrom.confirmation 缺失：写明谁在何时确认了哪个 Accommodation');
  if (model.selection?.participants !== 'unitary') errors.push('reroutedFrom 只用于 Accommodation 确认后的 unitary 重选');
}

function checkChecklist(model, errors) {
  if (!text(model.conclusion)) errors.push('缺少 conclusion：一句话主结论，Checklist Model 逐项针对它');
  const items = Array.isArray(model.checklist) ? model.checklist : [];
  if (!Array.isArray(model.checklist)) errors.push('缺少 checklist 数组');
  const seen = new Set();
  for (const item of items) {
    const name = item?.model;
    if (!(name in CHECKLIST)) { errors.push(`未知的 Checklist Model：${name}。允许：${Object.keys(CHECKLIST).join(' | ')}`); continue; }
    if (seen.has(name)) errors.push(`Checklist Model ${name} 重复`);
    seen.add(name);
    if (!text(item.finding)) errors.push(`Checklist Model ${name} 缺少 finding`);
    if (typeof item.changesConclusion !== 'boolean') errors.push(`Checklist Model ${name} 的 changesConclusion 必须是 true 或 false`);
    if (item.changesConclusion === true && !text(item.revision)) errors.push(`Checklist Model ${name} 改变了结论，需在 revision 写明主结论怎么改`);
  }
  for (const name of Object.keys(CHECKLIST)) if (!seen.has(name)) errors.push(`Checklist Model ${name} 未执行`);
}

function checkToc(model, errors) {
  if (!/^epoch-\d{3,}$/.test(model.tocEpoch ?? '')) errors.push('tocEpoch 必须是 toc-causal 已冻结的纪元号（epoch-NNN）');
  return {};
}

const LENS = {
  toc: { check: checkToc, render: () => [] },
  cld: { check: checkCld, render: renderCld },
  ssm: { check: checkSsm, render: renderSsm }
};

export function checkModel(model) {
  const errors = [];
  if (!LENSES.includes(model?.lens)) return { errors: [`lens 取值非法：${model?.lens}。允许：${LENSES.join(' | ')}`] };
  checkSelection(model, errors);
  checkReroute(model, errors);
  const extra = LENS[model.lens].check(model, errors);
  checkChecklist(model, errors);
  return { errors, ...extra };
}

export function renderMarkdown(model) {
  const lines = [`# ${model.title ?? model.lens.toUpperCase()}`, '', `- **Lens**：${model.lens.toUpperCase()}`, `- **目标**：${model.goal ?? 'Unknown'}`, `- **主结论**：${model.conclusion ?? 'Unknown'}`];
  if (model.tocEpoch) lines.push(`- **TOC 纪元**：\`${model.tocEpoch}\`（见 toc-causal 知识库）`);
  if (model.reroutedFrom) lines.push(`- **回流自 SSM**：\`${model.reroutedFrom.epoch}\`｜${model.reroutedFrom.confirmation}`);
  lines.push('', ...LENS[model.lens].render(model), '', '## 清单证伪', '');
  for (const item of model.checklist ?? []) {
    const mark = item.changesConclusion ? `**改变结论** → ${item.revision}` : '不改变结论';
    lines.push(`- **${item.model}**：${item.finding}（${mark}）`);
  }
  return lines.join('\n') + '\n';
}
