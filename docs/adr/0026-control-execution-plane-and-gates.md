# 控制面与执行面分离，按三层门禁与视觉审阅壳收口交付

Status: accepted

Related: repo://docs/adr/0015-mmf-delivery-unit.md；repo://docs/adr/0020-owned-to-tickets-contract-first.md；repo://docs/adr/0024-prototype-and-throughput-checkpoint.md；repo://docs/adr/0025-incremental-re-review-chain.md；repo://skills/to-spec/SKILL.md；repo://skills/smyw/SKILL.md；repo://skills/prototype/SKILL.md；repo://skills/t3code-autopilot/SKILL.md

## Context

现行交付链路将「需求拆分与进度追踪（Linear 上的 Epic → MMF → Spec → ticket）」与「代码实现与验证方式」强绑定：所有 MMF 默认先写 9 节 Markdown Spec、走 `smyw` 预览双锁、再在写代码前按猜想一次性拆完子 ticket，并经历多轮围绕散文 Spec 的重型双轴审查。

对比 `pstack` 的原型先行（`prototype`）、堆叠/并行无人值守队列（`Autopilot-stack` / `Autopilot-full`）、独立验真合入（`Shipping`）与 `decisions.tsv` 晨间审计，问题不在 Issue 分层本身，而在三点错位：
1. 纯工程、重构、迁移或客观完成谓词明确的 MMF 被迫支付完整的 Spec 文档与 `smyw` 双锁税；
2. 开工前按猜想拆出的子 ticket 在骨架原型定形后极易过时；
3. `smyw` 的点选批注与留痕能力被绑死在重型 Spec 流程里，无法直接服务 `prototype` UI 原型与 `decisions.tsv` 晨间审计。

## Decision

### 1. 控制面与执行面分离，保留弹性 Spec
- **控制面**：继续以 Linear 上的 **Epic → MMF → ticket** 与 `Blocked by / Blocks` 依赖图作为需求范围与进度的唯一真相。
- **弹性 Spec**：**Spec** 作为挂在 **MMF** 上的轻量合同附件，默认必填项收口为：问题与目标、可执行完成谓词（`done means ...`）、公开入口 **BDD 场景**。仅在命中条件时按需挂载重型附件——存在 UI 改动时挂 UI 原型与品味确认，命中 TLA+ 适用条件或多维度组合分类时挂 `/statechart` 与 **判定表**。
- 被否决的替代：废除 Epic/MMF/Spec 树全量改回纯口头 prompt 驱动（丢失跨多会话、多 lane 并行的依赖图与进度真相）；保留全量 9 节 Spec + 强制 `smyw` 双锁（对客观可判任务造成持续流程税）。

### 2. 即时拆票（Just-in-Time Decomposition）与改树权限收口
- MMF 进入执行面后，先由 `/architect` 与骨架原型定形；单 lane 串行可在上下文内完成的 MMF 免拆子 ticket。
- 仅在骨架定形后确认存在多个 **Write-Set Disjoint** 的并行片或跨长周期接力时，由父总控按真实文件边界即时拆子 ticket 并写回 Linear。
- 执行者无权擅自改写 Epic/MMF 树；发现 MMF 边界错误时必须停下，交父总控（可逆重切）或人类（范围变更）。
- 被否决的替代：写代码前一次性猜完所有子 ticket（骨架一变，下游票据成批失效）；允许子执行者直接改 Linear 树（多 lane 并发写导致进度图失真）。

### 3. 交付拓扑分层映射（保持 `1 MMF = 1 MR`）
- **MMF 之间**：无依赖且写入互斥的 MMF 进独立并行队列（`Autopilot-full`）；有 `Blocked by` 依赖链的 MMF 走堆叠 PR（`Autopilot-stack`），合入遵循自底向上的连续已验真合入（Contiguous Verified Merge），rebase 后按 `git patch-id` 判定验真结论是否沿用。
- **MMF 内部**：串行切片落为同一 MR 分支内的可验证小提交，维持 repo://docs/adr/0015-mmf-delivery-unit.md 的 `1 MMF = 1 MR` 根不变量。
- 被否决的替代：将 MMF 内每个切片都拆成独立堆叠 PR（破坏 MMF 作为验收、上线与单轮审查单位的根边界，放大合入与审查开销）。

### 4. 三层门禁分工（零 LLM 切片自证 + 独立验真者 + 晨间审计）
- **切片内（确定性门禁，零 LLM 审查）**：只运行测试、脚本 E2E、lint 与 **必需检查**，每步向 `decisions.tsv` 追加 1 行决策与证据指针。
- **MMF 收口（独立验真门）**：由不写代码的独立验真者（Independent Verifier）在真实运行环境执行探索式用户验收（`parent vs head` 差分实证，纯库/无交互项目降级为真实公开 API 实证）+ 1 轮 P0/P1 缺陷把关；沿用 repo://docs/adr/0025-incremental-re-review-chain.md 的增量复审与连续 2 轮 `block` 停审，淘汰围绕散文 Spec 抠字眼的重型双轴审查。
- **人类复核（晨间审计）**：后台先从 `decisions.tsv` 与运行轨迹提炼 `Attention` 异常清单，与独立验真摘要合并呈现，不再额外起第三波跨模型审查。
- 被否决的替代：彻底取消独立于作者的评审员（作者自测易放松完成谓词导致假绿）；在双轴审查之外再叠加完整跨模型晨间重审（重复消耗 token）。

### 5. `smyw` 定位为三适配器视觉与决策审阅壳，`prototype` 补齐开放方向探索
- `smyw` 解耦对重型 `plan.json` 与双锁的强绑定，演进为支持零仪式挂载的统一审阅与点选批注壳，仅承载三类需要人类视觉/决策核验的输入源（共用一套元素/行级批注与留痕导出协议）：
  1. **UI 原型**（对接 `prototype/UI.md`）：并排变体对比、DOM 点选批注、确认后冻结视觉对拍基线，作为 UI 品味门禁（成熟后支持渐进自治免确认）；
  2. **`/statechart` 状态图与判定表**：语义违约叠层、反例轨迹与判定表行级批注；
  3. **晨间决策审计**：渲染 `Attention` + `decisions.tsv`，支持展开证据指针（截图/diff/状态图）并按行批注回流。
- 其余纯 CLI、后端脚本、性能对比等非视觉产物不进 `smyw`。
- `prototype/UI.md` 吸收 `pstack` 原版第 2 步：开放 UI 设计空间先出轻量参考/moodboard 定大方向，再做并排变体原型。
- 被否决的替代：让 `smyw` 继续强制绑定 `spec-preview` 双锁（阻碍原型快速迭代）；为 UI 原型、状态图和 `decisions.tsv` 各造一套互不兼容的浏览器壳（重复维护批注与留痕链路）。

## Consequences

### 正面
- 保留清晰的 Linear 需求树与依赖追踪，同时把纯工程/确定性 MMF 从重型文档与预览仪式中解放出来。
- 消除“写代码前猜文件边界拆过期票”和“围绕 Markdown 散文反复辩论”的 token 浪费。
- `smyw` 收敛为高复用视觉与决策批注壳，直接服务 UI 迭代、状态机校准与无人值守晨间审计。

### 负面 / 成本
- 需要分片改造 `to-spec`、`to-tickets`、`prototype`、`smyw`、`code-review` 与 `t3code-autopilot`，过渡期需保持旧 `spec-preview` 兼容。
- 独立验真者在真实环境跑 `parent vs head` 依赖目标项目具备可驱动验证入口（浏览器、模拟器或 CLI）。

### 边界
- 本 ADR 冻结控制面/执行面边界、弹性 Spec 门槛、即时拆票权限、`1 MMF = 1 MR` + MMF 间堆叠拓扑、三层门禁分工与 `smyw` 三适配器定位。
- 本 ADR 不裁决单个 Skill 的命令行参数、JSON schema 与 UI 样式细节，也不强制引入外部 AEL 工具链（跨模块机器校验代码锚定留待后续独立评估）。

Reversal Trigger：以下任一条件成立时需新 ADR supersede 本记录——（1）弹性 Spec 下无人值守 MMF 频繁出现产品/业务规则跑偏，证明完成谓词 + BDD 场景不足以对齐意图；（2）MMF 间 Stacked PRs 带来的 rebase 与 `patch-id` 失效成本高于单 MMF 独立合入；（3）外部机器校验规格语言（如 AEL）成熟并成为本仓 L1–L6 合同的唯一真相源。
