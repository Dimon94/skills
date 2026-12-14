"""Rebuild the Chinese and English README workflow SVGs from one layout."""

# L3: The layout and translations live here. PNGs are exported with Fireworks.
# L6: The routes summarize dimon-mode and ADR 0026. Skill contracts own the gates.

from pathlib import Path
from xml.etree import ElementTree as ET


ASSETS = Path(__file__).parent
WIDTH, HEIGHT = 1440, 1900
INK = '#17223b'
MUTED = '#40516b'
ARROW = '#6d43bc'
PALETTES = {
    'neutral': ('#ffffff', '#cbd5e1', '#34445e'),
    'mmf': ('#faf5ff', '#d8bff7', '#5b21a8'),
    'bug': ('#fff4f3', '#f2bfbd', '#a3242a'),
    'small': ('#f0fdf4', '#ade0be', '#17603a'),
    'optional': ('#fff8eb', '#ead2a6', '#804a0d'),
    'gate': ('#eff6ff', '#bacef3', '#194794'),
}

# Each card has one box and one text block per language, with line breaks shared
# by the SVG and PNG outputs for that language.
CARDS = [
    ('intake', (484, 154, 472, 96), 'neutral',
     ('dimon-mode · 需求分流', '按 Bug → 小改动 → MMF 顺序判断'),
     ('dimon-mode · scope triage', 'Check bug, then small change, then MMF')),
    ('bug', (72, 311, 380, 140), 'bug',
     ('Bug · scope:bug', '独立工作树复现原问题', '定位根因 · 同一入口先红后绿', '改动确认后按授权收口'),
     ('Bug · scope:bug', 'Reproduce in a task worktree', 'Fix the cause · same entry, red to green', 'Confirm the change before landing')),
    ('mmf', (484, 311, 472, 140), 'mmf',
     ('需求 · scope:mmf', '多个可独立上线成果先做 Epic', '单个 MMF 直接写 Elastic Spec', '一个 MMF 对应一份 Spec 和一个 MR'),
     ('Feature · scope:mmf', 'Multiple shippable outcomes → Epic', 'One MMF → Elastic Spec', 'Each MMF maps to one Spec and one MR')),
    ('small', (988, 311, 380, 140), 'small',
     ('小改动 · scope:small', '一个可检验结果 · Issue 即 ticket', '独立工作树 · implement + bdd', '合入前确认改动预览'),
     ('Small change · scope:small', 'One outcome · Issue is the ticket', 'Task worktree · implement + bdd', 'Confirm the change before landing')),
    ('epic', (72, 570, 380, 148), 'mmf',
     ('to-epic · 切出 MMF', '每个 MMF 都可独立上线', '在 Linear 记录 MMF 与依赖', '跨会话决策卡住时用 wayfinder'),
     ('to-epic · split into MMFs', 'Each MMF can ship on its own', 'Track MMFs and dependencies in Linear', 'Use wayfinder for cross-session blockers')),
    ('spec', (484, 570, 472, 148), 'mmf',
     ('to-spec · Elastic Spec', '问题与目标 · 可执行的 Done Means', '公开入口的 BDD Scenarios · 依赖', '按授权发布 Spec 并读回'),
     ('to-spec · Elastic Spec', 'Problem and goal · executable Done Means', 'Public-entry BDD Scenarios · dependencies', 'Publish with authority and read back')),
    ('attachments', (988, 570, 380, 148), 'optional',
     ('按需附加', 'UI 参考图 → 并排原型 → smyw', '跨步状态用 /statechart', '多维规则用 Decision Table'),
     ('Attach when needed', 'UI references → variants → smyw', '/statechart for state across steps', 'Decision Table for multi-input rules')),
    ('hosts', (72, 857, 380, 132), 'neutral',
     ('按需启用交付编排', 'delivery-pipeline / herdr-autopilot', 'T3 Code Autopilot 按宿主合同确认', 'Spec 与合入分别取证'),
     ('Optional orchestration', 'delivery-pipeline / herdr-autopilot', 'T3 Code Autopilot keeps host gates', 'for Spec and merge signoff')),
    ('skeleton', (484, 857, 472, 132), 'mmf',
     ('architect · Walking Skeleton', '在独立工作树定接口、边界和骨架', '用最小可运行原型核实真实写入范围'),
     ('architect · Walking Skeleton', 'Settle Interfaces in a task worktree', 'Use a runnable skeleton to identify write sets')),
    ('topology', (988, 857, 380, 132), 'neutral',
     ('MMF 之间的调度', '独立且写入互斥 · Autopilot-full', '依赖或写入重叠 · Autopilot-stack', '堆叠 PR 从底向上验真合入'),
     ('Scheduling across MMFs', 'Disjoint & independent · Autopilot-full', 'Dependent / overlap · Autopilot-stack', 'Merge verified stacks from the bottom')),
    ('direct', (72, 1043, 380, 126), 'mmf',
     ('单 lane 串行交付', '直接 implement，免建 Linear 子票', '在同一 MR 分支提交可验证切片'),
     ('One lane · serial delivery', 'Implement without Linear child tickets', 'Verifiable slices on one MR branch')),
    ('split', (988, 1043, 380, 126), 'mmf',
     ('Coordinator → to-tickets', '写入互斥且能并行提速', '或需跨周期接力', '获准发布并读回后，按 Wave 派发'),
     ('Coordinator → to-tickets', 'Disjoint writes with parallel speedup', 'or a cross-cycle handoff', 'Publish + read back → Wave dispatch')),
    ('implement', (484, 1226, 472, 146), 'gate',
     ('切片门禁 · implement + bdd', '公开入口先红后绿 · 脚本 E2E · lint', 'Required Check · 切片内不派模型审查', '用 decisions.tsv 记录决策和证据'),
     ('Slice gate · implement + bdd', 'Public-entry red to green · scripted E2E · lint', 'Required Checks · no LLM review', 'Record decisions and evidence in decisions.tsv')),
    ('verifier', (484, 1480, 472, 158), 'gate',
     ('MMF 门禁 · Independent Verifier', '当前 head 必须通过 Required Check', '真实环境 parent vs head 或公开 API 实证', '一轮独立验真 · 把关 P0/P1', '增量复审 · 连续两轮 block 停审'),
     ('MMF gate · Independent Verifier', 'Required Checks pass on the current head', 'Real-runtime parent vs head or public API proof', 'One independent round · screen for P0/P1', 'Interdiff Review · halt after two blocks')),
    ('audit', (988, 1480, 380, 158), 'gate',
     ('人工复核 · 晨间审计', '从 decisions.tsv 提取 Attention.md', '汇总独立验真结论与异常证据', '用 smyw --adapter audit 批注'),
     ('Human gate · morning audit', 'Extract Attention.md from decisions.tsv', 'Include verifier findings and evidence', 'Annotate in smyw --adapter audit')),
    ('merge', (72, 1721, 380, 143), 'neutral',
     ('确认当前改动并合入', '有 Preview 锁做 compare，无锁做 delta', '确认当前 head 的预览后按授权合入', '本地 Git 和远程 PR 各走对应入口'),
     ('Confirm the change and land', 'Locked Preview → compare · else delta', 'Confirm the current-head preview', 'Land via authorized local Git or PR')),
    ('release', (484, 1721, 472, 143), 'neutral',
     ('部署与业务验收', '按项目需要和授权部署', '在目标环境验证真实业务流程', '分别记录部署与验收证据'),
     ('Deploy and validate the outcome', 'Deploy when required and authorized', 'Verify the user flow in the target environment', 'Record deployment and acceptance evidence')),
    ('closeout', (988, 1721, 380, 143), 'neutral',
     ('收尾与推进', '读回合入状态 · 核验预览附件', '关闭符合条件的直接 Issue · 回收树', '推进下一项已解阻的 MMF'),
     ('Close out and continue', 'Read back merge · verify attachments', 'Close eligible issues · reclaim worktree', 'Advance the next unblocked MMF')),
]

# Branches use separate ports. Dashed connectors carry optional attachments or
# audit evidence without putting those outputs on the delivery path.
EDGES = [
    ('intake', 'bug', 'M604 250 V279 H262 V311'),
    ('intake', 'mmf', 'M720 250 V311'),
    ('intake', 'small', 'M836 250 V279 H1178 V311'),
    ('mmf', 'epic', 'M596 451 V471 H262 V570'),
    ('mmf', 'spec', 'M720 451 V570'),
    ('epic', 'spec', 'M452 644 H484'),
    ('spec', 'attachments', 'M956 644 H988', '7 6'),
    ('spec', 'skeleton', 'M720 718 V857'),
    ('skeleton', 'direct', 'M614 989 V1016 H262 V1043'),
    ('skeleton', 'split', 'M826 989 V1016 H1178 V1043'),
    ('direct', 'implement', 'M262 1169 V1198 H614 V1226'),
    ('split', 'implement', 'M1178 1169 V1198 H826 V1226'),
    ('implement', 'verifier', 'M720 1372 V1480'),
    ('verifier', 'audit', 'M956 1559 H988', '7 6'),
    ('verifier', 'merge', 'M720 1638 V1678 H262 V1721'),
    ('merge', 'release', 'M452 1792 H484'),
    ('release', 'closeout', 'M956 1792 H988'),
]


def element(parent, tag, **attributes):
    svg_attributes = {key.replace('_', '-'): str(value) for key, value in attributes.items()}
    return ET.SubElement(parent, tag, svg_attributes)


def text(parent, x, y, value, size, color=INK, weight=400):
    label = element(parent, 'text', x=x, y=y, font_size=size, fill=color, font_weight=weight)
    label.text = value


def card(parent, node_id, box, palette, lines):
    x, y, width, height = box
    fill, border, heading = PALETTES[palette]
    node = element(parent, 'g', id=node_id, data_graph_role='node', data_node_id=node_id)
    element(node, 'rect', x=x, y=y, width=width, height=height,
            rx=14, fill=fill, stroke=border, stroke_width=1.5)
    text(node, x + 19, y + 36, lines[0], 25, heading, 700)
    for index, line in enumerate(lines[1:]):
        text(node, x + 19, y + 66 + index * 24, line, 19, MUTED)


def band(root, y, height, label):
    element(root, 'rect', x=40, y=y, width=1360, height=height,
            rx=22, fill='#f4f6fb', data_graph_role='decoration')
    text(root, 72, y + 44, label, 27, weight=700)


def render(language):
    chinese = language == 'zh-CN'
    title = 'Agent 开发链路' if chinese else 'Agent Development Workflow'
    summary = ('按范围选路径。MMF 从 Elastic Spec 进入执行，验真后按授权交付。' if chinese
               else 'Route by scope. Take an MMF from its Elastic Spec through proof and authorized delivery.')
    root = ET.Element('svg', xmlns='http://www.w3.org/2000/svg', width=str(WIDTH),
                      height=str(HEIGHT), viewBox=f'0 0 {WIDTH} {HEIGHT}', role='img',
                      attrib={'data-language': language, 'aria-labelledby': 'title summary'})
    element(root, 'title', id='title').text = title
    element(root, 'desc', id='summary').text = summary
    element(root, 'style').text = (
        "text { font-family: 'Helvetica Neue', Helvetica, Arial, 'PingFang SC', "
        "'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif; }"
    )
    definitions = element(root, 'defs')
    arrow = element(definitions, 'marker', id='arrow', markerWidth=10, markerHeight=8,
                    refX=9, refY=4, orient='auto', markerUnits='userSpaceOnUse')
    element(arrow, 'path', d='M0 0 L10 4 L0 8 Z', fill=ARROW)
    element(root, 'rect', width=WIDTH, height=HEIGHT, fill='#ffffff', data_graph_role='background')
    text(root, 72, 76, title, 50, weight=700)
    text(root, 74, 114, summary, 23, MUTED)

    band(root, 490, 267, '控制面' if chinese else 'Control plane')
    band(root, 789, 606, '执行面' if chinese else 'Execution plane')
    band(root, 1416, 246, '验真与审计' if chinese else 'Verification and audit')
    text(root, 72, 1699, '合入与交付' if chinese else 'Delivery', 25, weight=700)

    for source, target, path, *dash in EDGES:
        link = element(root, 'path', id=f'{source}-to-{target}', data_graph_role='edge',
                       data_source=source, data_target=target, d=path,
                       fill='none', stroke=ARROW, stroke_width=2.6, marker_end='url(#arrow)')
        if dash:
            link.set('stroke-dasharray', dash[0])

    for node_id, box, palette, chinese_lines, english_lines in CARDS:
        card(root, node_id, box, palette, chinese_lines if chinese else english_lines)
    ET.indent(root, space='  ')
    return ET.tostring(root, encoding='unicode') + '\n'


if __name__ == '__main__':
    for locale in ('zh-CN', 'en'):
        target = ASSETS / f'development-workflow.{locale}.svg'
        target.write_text(render(locale), encoding='utf-8')
        print(target)
