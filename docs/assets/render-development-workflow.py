"""在最早的双语全链路图上补入当前 Skill 链路。"""

# --- L3 文件合同 ---
# INPUT: workflow-source/original.*.svg（cb72fdc 的原始布局）；GLOSSARY.md；
# dimon-mode、to-epic、to-spec、spec-preview、to-tickets、delegate-ticket、implement、bdd、
# code-review、herdr-autopilot 与 Git Skill 的 SKILL.md；
# delivery-pipeline 的 gate-state-machine、test-decision-and-rebase。
# OUTPUT: development-workflow.{en,zh-CN}.svg；PNG 由 fireworks-tech-graph 校验后经 Chromium 导出。
# TEST: fireworks-tech-graph 五项结构检查、Chromium 渲染与 PNG 目视检查。
# PROTOCOL: 保留原图入口、三路分流、自动调度、Herdr Autopilot 闭环与 PR Review；流程合同仍归各 Skill。

from copy import deepcopy
from pathlib import Path
import xml.etree.ElementTree as ET

NS = '{http://www.w3.org/2000/svg}'
ET.register_namespace('', NS[1:-1])
ROOT = Path(__file__).parent
COLORS = {'control': '#7c3aed', 'choice': '#f97316', 'bug': '#16a34a', 'feedback': '#ef4444'}

# 每条为 (id, kind, title_zh, title_en, desc_zh, desc_en)。
LARGE = [
    ('large-clarify', 'OPTIONAL', 'reframe · sharpen · prototype', 'reframe · sharpen · prototype', '缺术语先 reframe；可运行判定的分歧先用 prototype 实证', 'reframe missing terms; prove runnable tradeoffs with prototype'),
    ('to-epic', 'EPIC', 'to-epic', 'to-epic', 'Epic → 可独立上线的 MMF；共用使能归首个 MMF；排开工/上线边', 'Epic → shippable MMFs; enabling work in first MMF; blocking edges'),
    ('mmf', 'DELIVERY UNIT', 'MMF（1 Spec · 1 MR · N Tickets）', 'MMF (1 Spec · 1 MR · N Tickets)', '单 MMF 直进 to-spec；跨 session 迷雾按需用 wayfinder 建 Map', 'Single MMF enters to-spec; use wayfinder Map for cross-session fog'),
    ('to-spec', 'SPEC', 'to-spec · architect · check-spec.js', 'to-spec · architect · check-spec.js', 'Business Flow · Module/Interface/Ensures · 场景表 · 状态唯一 owner', 'Business Flow · Module/Interface/Ensures · scenarios · unique owner'),
    ('spec-preview', 'PREVIEW LOCK', 'spec-preview · smyw', 'spec-preview · smyw', 'build（GLOSSARY 校验）→ 实时反代确认 → Preview: vN sha256 锁定', 'build (GLOSSARY lint) → live smyw review → lock Preview: vN sha256'),
    ('to-spec-publish', 'SPEC PUBLISH', 'to-spec · publish', 'to-spec · publish', '原生挂父 Epic → rekey → check-spec --require-preview --parent', 'Attach native Epic parent → rekey → check-spec --require-preview'),
    ('to-tickets', 'SLICES', 'to-tickets · cut', 'to-tickets · cut', '分配锁定 Preview 改动项 · 合同票冻结 Interface → 行为票并发', 'Assign locked Preview items · contract ticket → concurrent behavior'),
    ('ticket-sizing', 'SIZING', 'ticket-sizing', 'ticket-sizing', '逐票拆分信号与 MMF 合计；超 100k 拆分线沿验收边界拆', 'Per-ticket signals + MMF total; split past the 100k line'),
    ('check-tickets', 'CHECK', 'check-tickets.js', 'check-tickets.js', '预览改动项归属 · 场景覆盖 · 无环依赖图 · 波次与关键路径', 'Preview item ownership · coverage · acyclic graph · waves / path'),
    ('ticket-decision', 'USER DECISION', 'Proceed / Re-cut / Release Mode', 'Proceed / Re-cut / Release Mode', '照此执行；回 to-epic 重切；或确认逐票发布例外模式', 'Proceed; return to to-epic; or approve per-ticket release mode'),
    ('to-tickets-publish', 'PUBLISH', 'to-tickets · publish', 'to-tickets · publish', '发子 Issue / blocking 边 → 读回并重跑脚本与语义对账', 'Publish child issues / blockers → readback and recheck'),
]

SMALL = [
    ('small-grill', 'PLAYBOOK', 'small-change · git-worktree', 'small-change · git-worktree', 'Issue 即票，不写 Spec/事前预览；建独立树 + 4 项吞吐检查点', 'Issue is ticket; no Spec/pre-preview; worktree + 4 checkpoints'),
    ('implement', 'IMPLEMENT', 'implement · 减法先行', 'implement · Subtract First', '固定基线与独立预期；先删无关复杂度，再按切片推进', 'Pin baseline & expectations; subtract complexity first, then build'),
    ('bdd', 'SLICE CHECK', 'bdd · 公开入口先红后绿', 'bdd · Public Seam Red → Green', '公开 Seam 观察场景结果，杀变异体；越界即升 scope:mmf', 'Observe public seam outcomes, kill mutants; escalate to scope:mmf'),
    ('verify', 'REAL EXECUTION', '入口清单 · E2E · verify-* · formal-verify-*', 'Callers · E2E · verify-* · formal-verify-*', '逐个核对调用方；命中有界形式验证必跑；跑完整测试与 CI', 'Check all callers; run covered formal checks; full test suite & CI'),
    ('reconcile', 'RECONCILE', '消融与验收对账', 'Ablation & Acceptance Reconcile', '移除不必要抽象；逐条核对验收与 Preview 改动项真实产物', 'Ablate unneeded layers; reconcile acceptance & Preview artifacts'),
    ('local-review', 'MMF REVIEW', 'code-review · 一 MMF 一轮', 'code-review · One Round / MMF', '仅整 MMF 审一轮（Spec 含 ItemVerdict；风险触发 Standards/OCR）', 'One round per MMF (Spec + ItemVerdict; risk-triggered Standards/OCR)'),
    ('preview-gate', 'PREVIEW GATE', 'spec-preview · compare / delta', 'spec-preview · compare / delta', '有锁走 compare，无锁走 delta；smyw 实时确认后方可合入', 'Locked: compare; unlocked: delta; confirm in smyw before landing'),
    ('small-commit', 'COMMIT', 'git-commit', 'git-commit', 'P0/P1 反例变绿免复审；窄范围提交；允许本地集成时自动收尾', 'P0/P1 counterexample green closes finding; narrow verified commit'),
    ('small-land', 'LOCAL LAND', 'git-rebase-main', 'git-rebase-main', 'Rebase → main 快进；推送远程按项目取证选主分支或 PR 路线', 'Rebase → fast-forward main; remote push picks main or PR by evidence'),
    ('small-close', 'CLOSEOUT', 'closeout-preview · Issue · worktree gc', 'closeout-preview · Issue · worktree gc', '上传核验预览附件并清缓存；关闭直接 Issue；gc --apply 回收树', 'Upload/verify preview attachments; close issue; gc --apply worktree'),
]

BUG = [
    ('bug-worktree', 'ISOLATE', 'git-worktree · scope:bug', 'git-worktree · scope:bug', '一项 Bug · 一个写者；性能回归分流 perf-issue / forensics', 'One bug / writer; perf regressions route to perf-issue / forensics'),
    ('diagnosing-bugs', 'DEBUG', 'diagnosing-bugs · how · why', 'diagnosing-bugs · how · why', '真实界面建反馈回路；运行证据排假设；定位根因与回归史', 'Feedback loop on real surface; eliminate hypotheses with runtime data'),
    ('bug-fix', 'RED → FIX', 'bdd · architect · 根因修复', 'bdd · architect · Root-cause Fix', '同输入先红后绿并修同类；跨边界先 architect；两败先验前提', 'Red→green + peer cases; architect cross-boundary; check premise on 2x fail'),
    ('bug-verify', 'REPRODUCE AGAIN', '原默认界面复现 → PASS', 'Original Default Surface → PASS', '原截图默认态复验且保留行为有效；单元测试不可替代', 'Recheck original default state & preserved behavior; unit test insufficient'),
    ('bug-no-review', 'GATE', '免单独 code-review · 越界升级', 'No Standalone Review · Escalate', '先红后绿复现即验证；若须改已承诺预期则升 scope:mmf → to-spec', 'Red→green repro suffices; if changing promised spec, escalate to to-spec'),
    ('bug-preview', 'PREVIEW GATE', 'spec-preview · delta', 'spec-preview · delta', '附改前失败/改后通过输出与截图；smyw 确认后合入', 'Attach red→green output & screenshots; confirm in smyw before land'),
    ('git-commit', 'LOCAL', 'git-commit', 'git-commit', '只提交本缺陷代码、检查与文档；允许本地集成时自动收尾', 'Commit only this fix, checks & docs; auto local closeout if allowed'),
    ('git-rebase-main', 'LAND', 'git-rebase-main', 'git-rebase-main', 'Rebase + Fast-forward；推送远程按项目取证选主分支或 PR', 'Rebase + fast-forward; remote push routes to main or PR by evidence'),
    ('bug-close', 'CLOSEOUT', '附件核验 · 关 Issue · worktree gc', 'Preview Verify · Issue · worktree gc', '上传预览附件、关闭直接 Issue 并读回；汇报四段复现证据', 'Verify preview attachment, close issue with readback; 4-part report'),
]


def element(tag, **attrs):
    return ET.Element(NS + tag, {key.replace('_', '-'): str(value) for key, value in attrs.items()})


def node(item, x, y, language, width=500, height=86, fill='#f8fafc', stroke='#94a3b8'):
    key, kind, title_zh, title_en, zh, en = item
    title = title_zh if language == 'zh-CN' else title_en
    desc = zh if language == 'zh-CN' else en
    group = element('g', data_graph_role='node', data_node_id=key, id=key)
    group.append(element('rect', x=x, y=y, width=width, height=height, rx=10, fill=fill, stroke=stroke, stroke_width=1.6))
    for value, offset, css in [(kind, 18, 'type'), (title, 42, 'node-title'), (desc, 65, 'node-sub')]:
        label = element('text', x=x + width / 2, y=y + offset, text_anchor='middle', **{'class': css})
        label.text = value
        group.append(label)
    return group


def diamond(key, kind, title, sub, cx, cy, rx, ry, fill='#fff7ed', stroke='#f97316'):
    group = element('g', data_graph_role='node', data_node_id=key, id=key)
    pts = f'{cx},{cy - ry} {cx + rx},{cy} {cx},{cy + ry} {cx - rx},{cy}'
    group.append(element('polygon', points=pts, fill=fill, stroke=stroke, stroke_width=2))
    for value, offset, css in [(kind, -24, 'type'), (title, -2, 'node-title'), (sub, 18, 'node-sub')]:
        label = element('text', x=cx, y=cy + offset, text_anchor='middle', **{'class': css})
        label.text = value
        group.append(label)
    return group


def edge(key, source, target, path, kind='control', dashed=None):
    is_dashed = (kind == 'choice') if dashed is None else dashed
    return element(
        'path',
        id=key,
        data_graph_role='edge',
        data_source=source,
        data_target=target,
        d=path,
        fill='none',
        stroke=COLORS[kind],
        stroke_width=2.2,
        marker_end=f'url(#arrow-{kind})',
        **({'stroke-dasharray': '7 5'} if is_dashed else {}),
    )


def junction(root, key, x, y, fill='#7c3aed'):
    group = element('g', data_graph_role='node', data_node_id=key)
    group.append(element('circle', cx=x, cy=y, r=3, fill=fill))
    root.append(group)


def note(root, x, y, text, width=500):
    label = element('text', x=x + width / 2, y=y, text_anchor='middle', **{'class': 'node-sub'})
    label.text = text
    root.append(label)


def translate(group, dy):
    group.set('transform', f'translate(0 {dy})')


def lane(root, items, x, language, kind):
    for index, item in enumerate(items):
        y = 430 + index * 122
        root.append(node(item, x, y, language))
        if index:
            root.append(edge(f'{items[0][0]}-{index}', items[index - 1][0], item[0], f'M{x + 250} {y - 36} V{y}', kind))


def preserve_original(root, language):
    zh = language == 'zh-CN'
    keep = []
    for child in root:
        role = child.get('data-graph-role')
        if role not in {'background', 'node', 'edge', 'container', 'label'} and child.tag not in {NS + 'style', NS + 'defs', NS + 'text'}:
            continue
        if role == 'node' and child.get('data-node-id') not in {'request', 'kind', 'analysis', 'route'}:
            continue
        if role == 'edge' and child.get('id') not in {'start', 'kind-analysis', 'analysis-route', 'kind-direct', 'route-0', 'route-1', 'route-2'}:
            continue
        if role == 'label' and float(next(iter(child)).get('y', '0')) > 390:
            continue
        if child.tag == NS + 'text' and float(child.get('y', '0')) > 390:
            continue
        if child.tag == NS + 'text' and child.get('class') == 'subtitle':
            child.text = (
                '前置澄清与规模分流 · MMF 规划与 Spec 预览 · Delivery Pipeline · Herdr Autopilot 闭环 · 一 MMF 一轮审查'
                if zh else
                'Clarify & scale triage · MMF planning & Spec preview · Delivery Pipeline · Herdr Autopilot loop · one-round review'
            )
        if role == 'node':
            nid = child.get('data-node-id')
            labels = [item for item in child if item.tag == NS + 'text']
            if nid == 'request':
                rect = next(item for item in child if item.tag == NS + 'rect')
                rect.set('y', '172')
                rect.set('height', '78')
                labels[0].set('y', '192')
                labels[1].set('y', '215')
                labels[2].set('y', '236')
                labels[2].text = 'reframe → sharpen → dimon-mode'
            elif nid == 'route':
                labels[-2].text = '规模分流 ①→②→③' if zh else 'Scale Triage ①→②→③'
                labels[-1].text = 'scope:mmf · small · bug'
        if role == 'label':
            text_el = [item for item in child if item.tag == NS + 'text'][0]
            if text_el.text in {'大型', 'Large'}:
                text_el.text = 'scope:mmf'
            elif text_el.text in {'小型', 'Small'}:
                text_el.text = 'scope:small'
            elif text_el.text == 'Bug':
                text_el.text = 'scope:bug'
        if role == 'container':
            rect = next(iter(child))
            y = int(rect.get('y'))
            if y == 390:
                rect.set('height', '1380')
                sec = [item for item in child if item.tag == NS + 'text'][0]
                x = int(rect.get('x'))
                if x == 40:
                    sec.text = '02A · 大型需求 / MMF' if zh else '02A · LARGE / MMF'
                elif x == 730:
                    sec.text = '02B · 小需求与本地实施' if zh else '02B · SMALL CHANGE'
                elif x == 1420:
                    sec.text = '02C · Bug 修复链' if zh else '02C · BUG FIX'
            elif y >= 790:
                continue
        keep.append(child)
    root[:] = keep


def repair_entry_ports(root):
    paths = {child.get('id'): child for child in root if child.get('data-graph-role') == 'edge'}
    paths['kind-analysis'].set('d', 'M640 210 H760')
    paths['kind-direct'].set('d', 'M520 260 V300 H1400 V213')
    paths['kind-direct'].set('data-target', 'entry-junction')
    paths['analysis-route'].set('d', 'M1260 210 H1397')
    paths['analysis-route'].set('data-target', 'entry-junction')
    root.append(edge('entry-route', 'entry-junction', 'route', 'M1403 210 H1500'))
    root.append(edge('route-trunk', 'route', 'route-junction', 'M1630 260 V337', 'choice'))
    for index, path in enumerate(['M1627 340 H350 V430', 'M1630 343 V370 H1040 V430', 'M1633 340 H1730 V430']):
        paths[f'route-{index}'].set('d', path)
        paths[f'route-{index}'].set('data-source', 'route-junction')
    for key, x, y in [('entry-junction', 1400, 210), ('route-junction', 1630, 340)]:
        junction(root, key, x, y, '#f97316')


def add_pipeline(root, original, language):
    zh = language == 'zh-CN'
    for child in original:
        role, key = child.get('data-graph-role'), child.get('data-node-id')
        if role == 'container' and next(iter(child)).get('y') == '790':
            group = deepcopy(child)
            next(iter(group)).set('height', '390')
            sec = [item for item in group if item.tag == NS + 'text'][0]
            sec.set('x', '1040')
            sec.set('text-anchor', 'middle')
            sec.text = (
                '03 · DELIVERY-PIPELINE 单 MMF 自动调度与交付'
                if zh else
                '03 · DELIVERY-PIPELINE SINGLE-MMF AUTOMATION'
            )
            translate(group, 1070)
            root.append(group)
        if role == 'node' and key in {'dp-input', 'gate', 'frontier', 'lanes', 'fanin', 'quality'}:
            group = deepcopy(child)
            labels = [item for item in group if item.tag == NS + 'text']
            if key == 'gate':
                labels[-1].text = 'Discovery / Spec / Preview / Tickets'
            elif key == 'lanes':
                labels[-1].text = 'Owner / model-roles / Execution WT'
            elif key == 'quality':
                labels[-1].text = '集成 MmfVerdict · 一 MMF 一轮审' if zh else 'Integrated MmfVerdict · 1 review/MMF'
            translate(group, 1060)
            root.append(group)
        if role == 'edge' and child.get('id') in {'pipeline-0', 'pipeline-1', 'pipeline-2', 'pipeline-3', 'pipeline-4', 'pipeline-loop'}:
            group = deepcopy(child)
            translate(group, 1060)
            root.append(group)

    gates = [
        ('test-choice', 'GATE', 'Test Decision', 'Test Decision', 300, '手测 / rebase 后手测 / 跳过额外手测', 'Test now / after rebase / skip extra test'),
        ('sync-main', 'GATE', 'Rebase + Recheck', 'Rebase + Recheck', 690, '同步最新 main；冲突后必要复验', 'Sync latest main; recheck after conflicts'),
        ('dp-preview', 'PREVIEW GATE', 'spec-preview · compare', 'spec-preview · compare', 1080, '锁定方案对比页；smyw 确认后放行', 'Locked vs built compare; confirm in smyw'),
        ('remote', 'AUTHORITY', 'Push / PR Gate', 'Push / PR Gate', 1470, '按项目取证选主分支或 PR；无权则停', 'Pick main or PR by project evidence; hold'),
    ]
    for idx, (key, kind, title_zh, title_en, x, detail_zh, detail_en) in enumerate(gates):
        root.append(node((key, kind, title_zh, title_en, detail_zh, detail_en), x, 2100, language, 340, 86))
        if idx:
            prev_key, _, _, _, prev_x, _, _ = gates[idx - 1]
            root.append(edge(f'dp-gate-{idx}', prev_key, key, f'M{prev_x + 340} 2143 H{x}'))

    root.append(edge('quality-test-choice', 'quality', 'test-choice', 'M1540 2000 V2075 H470 V2100'))
    root.append(edge('large-pipeline', 'to-tickets-publish', 'dp-input', 'M350 1736 V1790 H165 V1930'))
    note(root, 785, 2050, '更多 ready 票：重算 frontier' if zh else 'More ready work: recompute frontier', 400)
    note(
        root,
        60,
        2226,
        'delegate-ticket 按基线委派；开发者回交 SliceEvidence，技术负责人在集成提交验收集成 MmfVerdict。'
        if zh else
        'delegate-ticket prepares briefs; developers return SliceEvidence for integrated MmfVerdict review.',
        1920,
    )


def add_herdr_autopilot(root, language):
    zh = language == 'zh-CN'
    section = element('g', data_graph_role='container')
    section.append(element('rect', data_graph_role='container', x=40, y=2290, width=2000, height=400, rx=12, fill='#f8fafc', fill_opacity='0.58', stroke='#cbd5e1', stroke_width=1.4, stroke_dasharray='7 6'))
    title = element('text', x=1040, y=2318, text_anchor='middle', **{'class': 'section'})
    title.text = (
        '04 · HERDR-AUTOPILOT 多任务无人值守总控循环（外部宿主 / T3 Code）'
        if zh else
        '04 · HERDR-AUTOPILOT MULTI-TASK AUTOPILOT LOOP (EXTERNAL HOST / T3 CODE)'
    )
    section.append(title)
    root.append(section)

    row1 = [
        ('ha-place', 'ENQUEUE · LAYOUT', 'place · launch', 'place · launch', '1 Epic=1 WS · 2×2 四格 · 按 model-roles 启动', '1 Epic=1 WS · 2×2 grid · launch via model-roles', 80, 410, '#faf5ff', '#8b5cf6'),
        ('ha-register', 'LEDGER · SYNC', 'register · Issue 强同步', 'register · Issue Sync', '账本白名单+线程归属；置 In Progress（推父链）读回', 'Allowlist ledger + thread owner; sync In Progress', 550, 410, '#eff6ff', '#2563eb'),
        ('ha-watch', 'SENTINEL', 'watch · 事件唤醒', 'watch · Event Wake', '15s 本机哨兵；状态变发 WAKE，无变化 quiet', '15s local sentinel; WAKE on change, quiet if unchanged', 1020, 410, '#f0fdfa', '#0d9488'),
    ]
    for key, kind, tzh, ten, dzh, den, x, w, fill, stroke in row1:
        root.append(node((key, kind, tzh, ten, dzh, den), x, 2355, language, w, 86, fill, stroke))
    root.append(
        diamond(
            'ha-triage',
            'TRIAGE',
            '三档暂停分诊' if zh else '3-Tier Pause Triage',
            '自动推进 · 升级人类 · 硬拦截' if zh else 'Auto-reply · Escalate · Hard Stop',
            1725,
            2398,
            225,
            50,
        )
    )
    root.append(edge('ha-r1-0', 'ha-place', 'ha-register', 'M490 2398 H550'))
    root.append(edge('ha-r1-1', 'ha-register', 'ha-watch', 'M960 2398 H1020'))
    root.append(edge('ha-r1-2', 'ha-watch', 'ha-triage', 'M1430 2398 H1500'))

    row2 = [
        ('ha-auto', 'AUTO-REPLY', 'record-reply → prompt → set-stage', 'record-reply → prompt → set-stage', '过熔断推进 epic→spec→tickets→pipeline；卡死重派', 'Pass breaker → advance stage; respawn stuck lane', 80, 410, '#faf5ff', '#8b5cf6'),
        ('ha-escalate', 'ESCALATE', 'escalate → 批复 → resolve', 'escalate → Human → resolve', '缺权限 / 熔断 / 两败：汇报卡点+推荐，批复后恢复', 'Missing auth / breaker / 2x fail → human reply → resume', 550, 410, '#fff7ed', '#f97316'),
        ('ha-merge-wait', 'HARD STOP', 'awaiting_merge · 不代输确认门', 'awaiting_merge · Never Auto-Confirm', 'preview / 合并 / 部署等人类；Issue 置 In Review 读回', 'Human owns preview / merge / deploy; sync In Review', 1020, 430, '#fef2f2', '#dc2626'),
        ('ha-done', 'RECLAIM', 'set-stage done · 回收与续派', 'set-stage done · Reclaim & Next', '验合入→收 WT/分支/pane→关 Issue 读回→下个 Milestone', 'Verify merge → reclaim WT/pane → close Issue → next', 1510, 440, '#f0fdf4', '#16a34a'),
    ]
    for key, kind, tzh, ten, dzh, den, x, w, fill, stroke in row2:
        root.append(node((key, kind, tzh, ten, dzh, den), x, 2520, language, w, 86, fill, stroke))

    # Triage 分布总线（零重叠段）
    root.append(edge('ha-triage-bus', 'ha-triage', 'ha-j1', 'M1725 2448 V2484 H1238', 'choice'))
    junction(root, 'ha-j1', 1235, 2484, '#f97316')
    root.append(edge('ha-triage-hardstop', 'ha-j1', 'ha-merge-wait', 'M1235 2487 V2520', 'feedback', dashed=True))
    root.append(edge('ha-triage-bus2', 'ha-j1', 'ha-j2', 'M1232 2484 H758', 'choice'))
    junction(root, 'ha-j2', 755, 2484, '#f97316')
    root.append(edge('ha-triage-escalate', 'ha-j2', 'ha-escalate', 'M755 2487 V2520', 'choice'))
    root.append(edge('ha-triage-auto', 'ha-j2', 'ha-auto', 'M752 2484 H285 V2520', 'control'))
    root.append(edge('ha-merge-done', 'ha-merge-wait', 'ha-done', 'M1450 2563 H1510', 'control'))

    # 自动推进 / 升级恢复 → 回到 watch 持续巡检闭环（走左侧 40..80 走廊 + 顶部 2336，零交叉）
    root.append(edge('ha-esc-join', 'ha-escalate', 'ha-loop-j', 'M755 2606 V2636 H288', 'feedback', dashed=True))
    root.append(edge('ha-auto-join', 'ha-auto', 'ha-loop-j', 'M285 2606 V2633', 'feedback', dashed=True))
    junction(root, 'ha-loop-j', 285, 2636, '#ef4444')
    root.append(edge('ha-loop-back', 'ha-loop-j', 'ha-watch', 'M282 2636 H58 V2336 H1225 V2355', 'feedback', dashed=True))

    note(
        root,
        80,
        2668,
        '总控只写账本与调度，不改产品代码、不解冲突；驱动 02/03 各阶段（epic / spec / tickets / pipeline / bugfix）；上下文大时经 adopt + watch 交接新总控线程。'
        if zh else
        'Controller only schedules & updates ledger (never edits code); drives 02/03 stages (epic/spec/tickets/pipeline/bugfix); hand off via adopt + watch when context grows.',
        1880,
    )


def add_review(root, original, language):
    zh = language == 'zh-CN'
    review_ids = {'review-packet', 'code-review', 'specialist-gate', 'specialists', 'verdict', 'merge', 'parity'}
    for child in original:
        role = child.get('data-graph-role')
        if role == 'container' and next(iter(child)).get('y') == '1110':
            group = deepcopy(child)
            next(iter(group)).set('height', '320')
            sec = [item for item in group if item.tag == NS + 'text'][0]
            sec.set('x', '1040')
            sec.set('text-anchor', 'middle')
            sec.text = (
                '05 · GH-MERGE-PR CURRENT-HEAD REVIEW（PR 路线 · 独立授权）'
                if zh else
                '05 · GH-MERGE-PR CURRENT-HEAD REVIEW (PR ROUTE · SEPARATE AUTHORITY)'
            )
            translate(group, 1610)
            root.append(group)
        if role == 'node' and child.get('data-node-id') in review_ids:
            group = deepcopy(child)
            nid = child.get('data-node-id')
            labels = [item for item in group if item.tag == NS + 'text']
            if nid == 'code-review':
                labels[-1].text = '一 PR 一轮 · ItemVerdict · OCR' if zh else '1 round/PR · ItemVerdict · OCR'
            elif nid == 'specialists':
                labels[-1].text = 'React · Postgres · blast-radius'
            elif nid == 'merge':
                labels[-2].text = '点名 PR 与目标分支的明确授权' if zh else 'Explicit PR / target authority'
                labels[-1].text = '已有授权继续有效' if zh else 'Existing authority remains valid'
            translate(group, 1610)
            root.append(group)
        if role == 'edge' and child.get('id') in {'packet-main', 'main-specialist-gate', 'specialist-yes', 'specialist-verdict', 'specialist-no', 'verdict-merge', 'merge-parity'}:
            group = deepcopy(child)
            translate(group, 1610)
            root.append(group)
    root.append(edge('remote-review', 'remote', 'review-packet', 'M1810 2143 H2002 V2706 H175 V2790'))


def finish(root, language):
    zh = language == 'zh-CN'
    note(
        root,
        80,
        3008,
        '一 PR 一轮；P0/P1 反例变绿 + 全量测试通过即关闭（不开复审）；修不绿 → BLOCKED + postmortem / retro；单 PR 迭代走 babysit，多/栈式 PR 走 shipping。'
        if zh else
        'One round/PR; P0/P1 counterexample green + full tests closes finding (no re-review); unfixable → BLOCKED + postmortem/retro; babysit / shipping playbooks.',
        1920,
    )
    items = [
        ('deploy', 'RELEASE', 'Release / Deploy', 'Release / Deploy', '按目标项目发布合同与授权执行', 'Use target project release contract and authority'),
        ('acceptance', 'ACCEPTANCE', 'Business Acceptance', 'Business Acceptance', '目标环境真实业务主线；不适用明确记录', 'Real user flow in target environment; record N/A'),
        ('closeout', 'CLOSEOUT', '附件核验 · Issue · Branch · WT', 'Preview Verify · Issue · Branch · WT', 'closeout-preview 核验清缓存；关直接 Issue；gc 回收并读回', 'closeout-preview verify/clean; close direct issues; gc readback'),
        ('report', 'DONE / NEXT MMF', 'Evidence → Next MMF / Cycle', 'Evidence → Next MMF / Cycle', '汇报证据与遗留 gate；推进下一 MMF 或 delivery-cycle', 'Report evidence / remaining gates; next MMF or delivery-cycle'),
    ]
    section = element('g', data_graph_role='container')
    section.append(element('rect', data_graph_role='container', x=40, y=3080, width=2000, height=200, rx=12, fill='#f8fafc', stroke='#cbd5e1', stroke_dasharray='7 6'))
    label = element('text', x=1040, y=3110, text_anchor='middle', **{'class': 'section'})
    label.text = '06 · 发布部署 → 业务验收 → 收尾 → 下一 MMF' if zh else '06 · RELEASE → ACCEPTANCE → CLOSEOUT → NEXT MMF'
    section.append(label)
    root.append(section)
    for index, item in enumerate(items):
        x = 80 + index * 500
        root.append(node(item, x, 3150, language, 420, 88))
        if index:
            root.append(edge(f'finish-{index}', items[index - 1][0], item[0], f'M{x - 80} 3194 H{x}'))
    root.append(edge('parity-deploy', 'parity', 'deploy', 'M1940 2868 V3060 H290 V3150'))
    note(root, 40, 3328, '紫：主交付链　橙：按需 / 用户裁决　绿：Bug 本地链　红：反馈 / 巡检闭环' if zh else 'Purple: delivery · Orange: choices · Green: bug closeout · Red: feedback / sentinel loop', 2000)
    note(root, 40, 3368, '实现、预览确认、合入、部署、验收分别取证。无远端授权停在已验证本地状态；Unknown 不算通过。' if zh else 'Prove implementation, preview confirm, merge, deploy & acceptance separately. Hold locally without remote authority; Unknown is not passed.', 2000)


def render(language):
    zh = language == 'zh-CN'
    original = ET.parse(ROOT / 'workflow-source' / f'original.{language}.svg').getroot()
    root = deepcopy(original)
    preserve_original(root, language)
    repair_entry_ports(root)
    root.set('height', '3400')
    root.set('viewBox', '0 0 2080 3400')
    next(child for child in root if child.get('data-graph-role') == 'background').set('height', '3400')
    lane(root, LARGE, 100, language, 'control')
    lane(root, SMALL, 790, language, 'control')
    lane(root, BUG, 1480, language, 'bug')
    root.append(edge('re-cut-mmf', 'ticket-decision', 'to-epic', 'M100 1571 H72 V595 H100', 'feedback'))
    note(root, 790, 1664, '缺行为验收：create-verification-skill；漂移：maintain-verification-skill' if zh else 'No behavior checks: create-verification-skill; drift: maintain-verification-skill')
    note(root, 790, 1696, '状态流转：/statechart；形式验证缺口：create-formal-verification-skill' if zh else 'State transitions: /statechart; formal gap: create-formal-verification-skill')
    note(root, 790, 1728, 'scope:small 越界（第二结果 / 跨 Module Interface）→ 升 scope:mmf 转 /to-spec' if zh else 'scope:small out-of-bounds → escalate to scope:mmf & /to-spec')
    note(root, 1480, 1554, '只诊断不修：runtime-forensics / trace-forensics' if zh else 'Diagnose only: runtime-forensics / trace-forensics')
    note(root, 1480, 1586, '指标持续优化：hillclimb；对标参考：replicate-reference' if zh else 'Metric optimization: hillclimb; benchmark: replicate-reference')
    note(root, 1480, 1618, '同前提两败：principle-attack-the-premise 先验证前提' if zh else '2x fail on same premise: verify premise first')
    note(
        root,
        240,
        1818,
        '单票 MMF 也走 to-tickets（一行切片表）；逐票发布见例外模式。本地可逆交付允许本地集成时自动 commit + rebase-main + gc 收尾。'
        if zh else
        'One-ticket MMF still goes through to-tickets (one-row table). Auto local commit + rebase-main + gc when local integration is allowed.',
        1760,
    )
    add_pipeline(root, original, language)
    add_herdr_autopilot(root, language)
    add_review(root, original, language)
    finish(root, language)
    lines = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2080 3400" width="2080" height="3400">']
    lines.extend(ET.tostring(child, encoding='unicode') for child in root)
    lines.append('</svg>')
    return '\n'.join(lines)


if __name__ == '__main__':
    for language in ('zh-CN', 'en'):
        target = ROOT / f'development-workflow.{language}.svg'
        target.write_text(render(language), encoding='utf-8')
        print(target)
