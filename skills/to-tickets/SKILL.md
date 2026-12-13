---
name: to-tickets
description: 把一个 MMF 的 Spec 切成 MR 分支内可并发开发的 ticket：合同票先冻结 Interface，行为票按 T/R 唯一归属切分，脚本核对覆盖与依赖图后经用户裁决发布；也用于审查现有拆票。用于用户显式调用 /to-tickets 或 $to-tickets。
disable-model-invocation: true
---

# To Tickets

输入是一个 MMF 的 Spec（`to-spec` 产物）与已定形的骨架原型/架构边界。输出是一组按真实文件与 Module 边界切出的 ticket：合起来恰好实现 Spec，能按波次并发开发，每张大小相近。ticket 是 MMF 的 MR 分支内的工作边界；整个 MMF 维持 `1 MMF = 1 MR`（repo://docs/adr/0015-mmf-delivery-unit.md），一次独立验真、一次合入、一次上线。

**即时拆票与改树权限（repo://docs/adr/0026-control-execution-plane-and-gates.md）**：
- **先骨架、后拆票（Just-in-Time Decomposition）**：MMF 进入执行面后，先由 `architect` 与骨架原型定形；**单 lane 串行可在上下文内完成的 MMF 免拆子 ticket**，直接在该 MMF 的 MR 分支内用可验证小提交交付。
- **何时才拆票**：仅在骨架定形后确认存在多个 **Write-Set Disjoint** 的并行片，或需要跨长周期接力时，才运行本 Skill 按真实文件/Module 边界即时拆子 ticket 并写回 Linear，避免开工前按猜想拆出过期票。
- **改 Linear 树权限收口**：只有**父总控（Coordinator）或人类**有权在 Linear 创建、重切或调整 Epic/MMF/ticket 树。子执行者无权擅自改写 Linear 树；发现 MMF 边界错误或需要重切时必须停下，交父总控（可逆重切）或人类（范围变更）。

**例外模式**：用户看过本 MMF 的票数与拆分信号合计后，确认它切不开、又要逐票合入时，完整读取 [例外模式](references/release-per-ticket.md)，它在本文件之上叠加增补。

## 词汇

- **合同票**：第 1 波唯一的票。只冻结消除跨票假依赖所需的最小签名、共享写入目标及其变体（枚举、注册表、路由表、配置键、迁移序号）、场景索引，以及公开 Seam 上证明签名可调用的桩与最小夹具，遵守的 R 写入 `Respects`。控制合同票体积，不把单票私有细节塞进第 1 波。
- **行为票**：负责一组 T/R，沿深 Module 与公开 Seam 交付一个可检查结果「谁 · 从哪个入口 · 做什么 · 看到什么」。
- **结构票**：只改结构、行为不变（如先加深既有浅 Module），服务紧随其后的行为票。**spike**：产出答案而非生产代码。
- **Owns / Respects**：Spec 每条 T 和 R 恰好由实现该行为的一张 `behavior` 票 `Owns`；票只需遵守、不负责实现的 R 写 `Respects`，不算覆盖。R 的 owner 是实现它机制的那张票（对照 Spec 中 Module 的 `Owns:` 行）。
- **波次 / 关键路径**：依赖图的层与最长链。同一波满足 Write-Set Disjointness 可并发；关键路径决定 MMF 最短交付时间。

## 切分

先判输入与是否需要拆票：
- 输入切成两半、每半都能单独上线且单独有人用，它不止一个 MMF：停下，以 `NEXT: to-epic <理由>` 交回调用方（独立调用时请用户运行 `/to-epic`），列出 MMF 候选。
- 骨架已定形且**单 lane 串行可在上下文内完成、无并行加速或跨长周期接力需求**：免拆子 ticket，记录一句理由直接回 MMF 实施（`implement`），不在 Linear 建单张冗余子票。
- 确认需要多片并发或跨周期接力时，按以下步骤基于骨架定形后的真实边界即时拆票：

1. **读 Spec 与骨架定形结果。** 参数是 Issue 时读全文与评论。列出全部 `Done Means`、T、R、User Story 编号（如有）和场景 id。读每个场景的前提、动作、全部预期与公开入口，按运行时目录定位 `codebase-design/SKILL.md` 并继承 Spec 与骨架原型确定的深 Module、小 Interface、Seam 与状态 owner（`Owns:`、`Interface`、`Ensures`）。按目标项目词汇读相关代码，核实每个 Interface 与共享写入目标的真实坐标。完成条件：每个编号、Module、Interface、Seam 都有坐标或标 Unknown。

   仅当 Spec 的 Dependencies 含 `Preview:` 双锁行时，按 [spec-preview 的 changes](../spec-preview/SKILL.md#changes) 用 GraphQL 读回的 Spec 正文核对确认版双锁，将返回的每个改动项分给一张票；无双锁行的弹性 Spec 跳过此步。

2. **切合同票。** 只把消除跨票假依赖所需的最小 Interface、共享写入目标、场景索引与公开 Seam 最小夹具前移进合同票，具体业务断言由负责该结果的行为票在 Seam 上承接。控制合同票体积，防止第 1 波串行膨胀。验收是：编译通过、桩可调用、夹具能跑且对未实现的行为报红。没有跨票共享形状时直接切行为票。Interface 形状或技术可行性答不上来时，先切 spike。完成条件：后续每张行为票要用的跨票 Interface 与共享目标都在合同票里，或写明它为什么不进合同票。
3. **切行为票。** 沿 Spec 基于项目目标确定的深 Module 与公开 Seam 按高内聚、低耦合把 T 分组，每组一张票：单票封装所在深 Module 的实现决策，不为凑并发拆穿深 Module 内部；共享同一深 Module Working Set、合并后仍在拆分线内且不拉长关键路径的细行为合并成一张票。每条 R 分给实现其机制的票，其他票写 `Respects`；每条 User Story 至少落到一张票。拆法见 [拆法库](references/splitting-patterns.md)，先做强制规则和价值最大的路径。某票需要先加深一个既有 Module 才能把改动变小时，在它前面放结构票；被替换的是没有外部调用方的内部 Interface 时，按运行时目录完整读取 `principle-migrate-callers-then-delete-legacy-apis/SKILL.md`，迁移与删除都放进本 MMF。不设「集成」「联调」「回归」票：整体验收是 MR 的 code-review Spec 轴。需要人工签核的 R 由一张行为票负责。完成条件：每张行为票通过下方切片检查。
4. **连依赖边。** 只连两种边：依赖合同票；或本票的验收必须先有另一张票交付的行为（例如没有会话就无法验证回合）。调用 Interface 不连边，签名已在合同票冻结；同 Module、同文件不连边。同一波次必须满足 Write-Set Disjointness：两张票仍要写同一个共享目标时，先把该共享部分前移到合同票；单一写者是真不变量时，按运行时目录完整读取 `principle-separate-before-serializing-shared-state/SKILL.md` 再决定连边或合票，并写明不变量。排波次以压短关键路径为目标，不为非关键路径切碎片票。完成条件：每条边写明它依赖的行为或合同，同波次满足 Write-Set Disjointness。
5. **定粒度。** 调用 `ticket-sizing`，结合单票 Working Set 取每票拆分信号与本 MMF 的票数、合计；超过拆分线的票沿公开 Seam 与独立验收边界切开，共享同一深 Module Working Set 且无关键路径加速收益的相邻细票合并。一张行为票不负责任何 T/R，就并入相邻票。拆分信号只留在规划侧。完成条件：每票有拆分信号；没有空的行为票。
6. **核对。** 按下方票面格式写票草稿，保存到执行 agent 读不到的规划位置（目标项目仓库之外，或约定的规划产物位置且不被票引用）。

   ```bash
   # 弹性 Spec（无 Preview 双锁）：
   node <本 Skill 目录>/scripts/check-tickets.js --require-scenarios <spec.md> <tickets.md>
   # 带 Preview 双锁的 Spec（同时核对锁定版方案与确认版原文）：
   node <本 Skill 目录>/scripts/check-tickets.js --require-scenarios --preview <plan-vN.json> --confirmed <spec-draft-vN.md> <spec.md> <tickets.md>
   ```

   `error` 全部修完再继续。`overlap` 警告逐条处理：把共享部分前移到合同票，或写明为何接受合并冲突风险。接着逐场景做语义对账。并排读 Spec 的 Given / When / Then、相关 Ensures 和本票验收句，逐项指出票中哪句话能拒绝丢失该结果的实现。漏项或弱化的票按原票号退回；改变期望交需求作者裁决。完成条件是零 `error`、每项原结果在责任票可验收，且已记录 `waves` 与 `critical-path`。
7. **交回计划。** 汇总切片表、波次、关键路径、`ticket-sizing` 结果与草稿坐标。`planning_mode: auto` 时，在原 Spec 范围内先重切不合格的票，再过第 6 步。回执附决策的理由、改动和证据坐标。多个独立可交付 MMF 以 `NEXT: to-epic` 交回，附候选及各自用户结果。独立调用或沿人工计划审核合同时，交用户审阅切片推荐。需要改变业务预期、进入授权外例外模式或缺少业务决定时，交回 `NEXT: blocked-human`。收到发布 Action 或独立调用的用户发布授权后再执行第 8 步。

| 票 | 波次 | Kind | Owns | Respects | Stories | 可检查结果 | Blocked by（依赖的行为或合同） |
| --- | --- | --- | --- | --- | --- | --- | --- |

8. **发布并读回（仅父总控/人类可执行）。** 由父总控（获批后）或人类发到目标项目配置的 tracker；子执行者禁止直接写 Linear 树。按波次顺序先发被依赖的票，把草稿里的本地 id 换成 tracker id。每票设为 Spec 的子 Issue，并用原生 blocking 关系；票面的 `Blocked by:` 行同时保留（派发方从这一行读依赖）。默认打 `ready-for-agent` 标签。不关闭、不修改 Spec Issue。发布后读回每票的父子关系、阻塞关系与正文，对读回正文重做第 6 步的脚本与语义对账。远程写操作需要用户明确授权。完成条件：读回结果与获批切片表一致，脚本零 `error`。

### 切片检查

每张行为票逐项过；任一项答不上来就重切。

1. **删除测试**：删掉这张票，会有一个人能观察到的结果跟着消失。
2. **可检查**：结果写成「谁 · 入口 · 做什么 · 看到什么」，能在分支上单独检查。
3. **一种变更**：结构变更和行为变更分开。
4. **有归属**：`Owns` 至少一条 T 或 R。
5. **架构与局部性**：不拆穿 Spec 确定的深 Module 内部，验收穿过公开 Seam，且不造成同 Module 内的无收益重复 Working Set 加载。

## 票面格式

需要交接场景、实施合同或局部证据时，读取[交接合同与停止回合样例](references/delivery-contract.md)。

草稿每票一个 `## <本地 id>: <标题>` 块；块内正文就是发布正文，只用 `###` 小节。tracker 字段只放在首个 `###` 之前。`Scenarios`、`Interface` 和 `Ensures` 写在 `### What to build`，每项一行。结构票、合同票或 spike 没有行为场景时，写 `Scenarios: N/A（具体理由）` 并给出结构保持或合同可调用的检查入口。字段名可写成 `**Blocked by**: 02` 或 `**Blocked by:** 02`。

`Blocked by` 无依赖写 `None` 或 `无`；依赖票尚未创建时写 `Unknown（原因）`。后者产生警告，本票及下游不可派发，不计入波次与关键路径；创建依赖票后填入票 id，再运行核对。

`Parent` 写父 Issue 的引用和标题，读者不打开父 Issue 也知道本票属于哪个需求。源头不是已有 Issue 时省略该行。

`Preview` 写本票认领的改动项 id，用逗号、顿号或空白分隔。没有认领时可省略该行。

```markdown
## 03: 用户停止正在运行的回合并保留部分结果
- Parent: <Spec Issue>（<Spec 标题>）
- Repo: tiktok-ad-automation
- Kind: behavior
- Owns: T9
- Respects: R11
- Stories: 12, 13
- Modules: PiTurnRunner
- Preview: <改动项 id 列表>
- Blocked by: 02

### What to build
- Scenarios: S1
- Interface: 回合详情的 `stop(turn: Turn): Turn`（Spec / Implementation Decisions）。
- Ensures: 返回已停止的回合，原结果仍可读。
- 范围：只处理正在生成的回合。重复停止由相邻票负责。

### Acceptance criteria
- [ ] S1（T9, R11）：给定详情已显示「第一段」，用户在回合详情点击停止。读回同一详情，状态显示已停止，结果仍含「第一段」。

### Prereq check
依赖上游能力时写可执行检查与期望证据；没有就删掉本节。
```

`Repo` 照抄 Spec Dependencies 节的 `Repo:`，派发方据此选择仓库。

规则：不复制 Spec 正文，不写固定样板段落，不写文件路径，不写 token 数字。原型产出的状态机、schema 或类型形状比文字更准时，可内联最关键的部分并注明来源。

## 审查现有拆票

保留原票号、归属、依赖和认领状态。读历史输入时用 `check-tickets.js <spec.md> <tickets.md>`，读回原依赖图和归属诊断，已认领票按原实施合同续接。重新规划或派发前，把非行为票认领的 T/R 移到实现它的行为票，原票需要遵守的规则写入 `Respects`。新委派需要的场景、来源或接口缺失时，向技术负责人交回原票号、缺项和决定者；业务预期由需求作者补齐。对已经有场景的票，仍逐票做第 6 步的语义对账和切片检查。重点信号：第 1 波只有一张实现行为的骨架票，其余全挂在它下面；合同票塞入单票私有细节导致串行膨胀；R 写在多张票上而无唯一 owner；同一波次违反 Write-Set Disjointness（多票改同一枚举、注册表或入口）；拆穿深 Module 内部或把加深工作混进行为票；把共享同一 Working Set 的细行为拆成无关键路径收益的碎片票；「联调」「集成」「上线」票；票正文大段复制 Spec。每条 finding 指向票号与未过的检查项或脚本规则。已派发或已被 claim 的票只提建议，不改写。
