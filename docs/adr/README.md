# Architecture Decision Records

本目录**不是默认流程产物**。规则约束一律先走机械化（linter、类型、测试、`tools/check-*`），常规实现与分叉决策归代码、测试、`契约脚本`与 git commit 正文。

仅当以下 3 条**全部满足**时才准立极短 ADR（缺一即跳过）：
1. 难回退，或涉及跨模块边界 / 外部合同 / 许可证与安全合规；
2. 存在真实被否决的替代方案，且仅读代码和 `git log` 无法还原「为什么不选它」；
3. 写清推翻前提（Reversal Trigger：什么条件变化时需要新 ADR supersede）。

**禁入 ADR 的 4 类垃圾**：单票实现规格（字段/格式/命令细节）、复述现有代码/目录状态、可逆局部重构、复盘流水账。

**写入前门禁**（由 `node scripts/check-skills.js` 机械强制）：必写合法 `Status: proposed | accepted | superseded (by ADR NNNN) | rejected`；严禁 4 位编号重号；废弃旧决定必回写旧 ADR 的 `superseded (by ADR NNNN)`。历史已存 ADR 仅供 `why` 考古按需检索，不进入常驻上下文。

## 索引

- [精选上游 Skill 快照](0001-curated-upstream-skill-snapshots.md)
- [code-review 转为本仓自有 Skill](0002-owned-code-review.md)（已被 0005 取代）
- [Skill 自带多端 agent hook](0003-skill-owned-agent-hooks.md)
- [Epic 按 Spec 划分交付边界](0004-epic-spec-delivery-boundary.md)（措辞已被 0015 取代）
- [code-review 以上游原版为基础，只加严重度](0005-code-review-upstream-severity.md)
- [tdd 与 implement 转为本仓自有 Skill](0006-owned-tdd-implement.md)
- [to-spec 转为本仓自有 Skill](0007-owned-to-spec.md)（§3 已被 0016 修订）
- [Review 最多三轮，只报具体反例](0008-review-round-limit.md)（阻断线已被 0011 修订）
- [原则以叶子快照进入套件，宿主只放指针](0009-principle-leaves-and-index.md)（§4 已被 0010 取代）
- [dimon-mode 是工作方式入口，原则索引是其中一节](0010-dimon-mode-entry.md)（§2 已被 0012 修订）
- [基线已有的问题不阻断本次](0011-baseline-findings-do-not-block.md)
- [dimon-mode 用剧本串联已有 Skill](0012-dimon-mode-playbooks.md)
- [每个写任务一棵工作树，暂停落成 wip 提交](0013-worktree-per-write-task.md)（“不导入守上下文叶子”已被 0014 取代）
- [大块读取交给子代理，同一棵树同一时刻一个写者](0014-subagents-take-bulk-reads.md)
- [交付单位叫 MMF，Spec 是描述它的文档](0015-mmf-delivery-unit.md)
- [Spec 用代码写 Interface，验证和审查沿 Module 收敛](0016-spec-writes-interface-as-code.md)
- [ticket-sizing 所有权迁入本仓](0017-owned-ticket-sizing.md)
- [automate-me 成为通用的个人工作方式 Skill 生成器](0018-owned-automate-me.md)
- [本仓任务统一由 Linear 管理](0019-linear-issue-tracker.md)
- [to-tickets 迁入本仓，合同先行切票](0020-owned-to-tickets-contract-first.md)
- [设计链接入 architect 与 statechart](0021-architect-statechart-design-chain.md)
- [Review 每个 MMF 一轮，阻断 finding 带可跑反例](0022-one-review-per-mmf.md)（第 2 条已被 0025 取代）
- [OCR 作为 code-review 的专项，复用 Review 模型](0023-ocr-review-specialty.md)
- [修复后只派增量复审，同轴各轮逐轮相连](0025-incremental-re-review-chain.md)
- [控制面与执行面分离，按三层门禁与视觉审阅壳收口交付](0026-control-execution-plane-and-gates.md)

## 命名

使用四位编号和短标题：

    0001-short-decision-title.md

## 模板

    # 决定标题（不带 ADR 编号前缀）

    Status: proposed | accepted | superseded | rejected

    Related: #issue、其他 ADR 编号、repo:// 证据链接

    ## Context

    写已确认事实、约束和问题。未知项写 Unknown，并写清已锁定的事实锚点。

    ## Decision

    用编号小节（### 1. ### 2.）逐条写选择和边界，使用可验证陈述。
    被否决的替代方案及理由写在对应小节内，不单列 Alternatives 节。

    ## Consequences

    ### 正面
    ### 负面 / 成本
    ### 边界

    写收益、成本，以及本 ADR 冻结什么、不裁决什么（归后续票据）、
    什么前提下否决是终审、什么变化需要立新 ADR supersede 本记录。

证据（调研、spike、实测）以 `repo://` 链接内联引用，不单列 Verification 节。

若提案与 accepted ADR 冲突，明确指出冲突、证据和重开决定的理由，不静默覆盖。修改 accepted ADR 时保留历史：新建 ADR 并把旧记录标为 superseded。
