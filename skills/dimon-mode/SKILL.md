---
name: dimon-mode
description: Dimon 的工作方式：先复述目标，按触发路由到对应 skill，按原则叶子做判断，按 Dimon 的口径回复。用于用户显式调用 /dimon-mode 或 $dimon-mode。
disable-model-invocation: true
---

# Dimon mode

只在用户显式调用时执行。本文件写跨项目都成立的工作方式。当前项目的 AGENTS.md 写了更具体的规则时，按项目规则执行。

## 硬规则

“原则”一节是每条触发的依据。回复里点名改变了某个决定的原则，以及它改变了哪个选择；只点名本会话读过叶子的原则。

- 任务的第一条消息是开场块：用自己的话说出用户的目标和要解决的问题；任务要交付改动时，再说出能满足目标的最小改动、完成条件，实现类任务附[吞吐检查点](#吞吐检查点)。不等确认。证据排除了用户要的改动时，摆出证据并停下。最终回复同样以目标开头，先判目标：按用户原话写“达成”“未达成”或“Unknown”，依据用户报告问题的那个界面；方案偏离了开场说的最小改动时，写明偏离和缺口。单行且已完全说明的改动除外。
- 要问用户“选哪种方案、该怎么做”之前：先分类。答案能靠运行观察到（行为、输出、性能、布局），就用 `prototype` 在 scratch 目录跑出实证，让结果决定。只把实验定不了的产品或偏好决定留给用户，问时给推荐和理由。
- 写任何代码：先点名数据形状，按 `principle-model-the-domain` 选组织结构。
- 非琐碎改动、架构决定、“确定吗”：用 `how`。改动跨过函数边界：写代码前用 `architect` 定形状。只读调研要带引用的答案：用 `investigate`。问动机和历史：用 `why`。
- 动手前：按 `principle-subtract-before-you-add` 先做减法；交付前按 `principle-minimize-reader-load` 做消融。要新增可复用的代码、规则或流程前：用 `do-not-repeat-yourself`。
- 改动可能影响 diff 之外：用 `blast-radius`。
- 写或审查 Agent 文档、代码和测试，遵循[开发全程](#开发全程)的规则。写用户可见文案用 `better-writing`。
- 改任何仓库文件前：按 `git-worktree` 建任务树，在树里写；主工作树只做集成。一行文档也不例外。
- 本地可逆交付自动收尾：在任务工作树验证通过后，若项目允许本地集成（未规定 `main` 仅经 PR/MR 前进），自动执行 `git-commit` + `git-rebase-main` 合回 `main`（含 `worktree.sh gc --apply` 回收任务树），无需人手触发；推送、建 PR、合并 PR（`git-push-pr`、`gh-merge-pr`）等远端动作仍只在用户明确要求时执行；用户说“推送远程”时按[推送远程](#推送远程)选路线。
- 调度或实施带 tracker Issue 的任务时，开工同步置为 `In Progress`（并推升未开始的父 Spec/Epic）、待合入置为 `In Review`、验收合入后关闭直接 Issue 为 `Done` 并回读确认（`herdr-autopilot` 由脚本门禁自动执行；存在外部上线验收门时显式保留并说明原因）。
- 已确认、可复用的失败教训：用 `postmortem` 记录。要从失败链路改进 agent 环境：用 `retro`。同一类错误在仓库里被纠正第二次：建议用户运行 `/correct`。
- 拉子代理、启动新会话或委派其他 Harness 前，按[选模型](#选模型)为本次工作选配置。
- 任务中途发现某个 skill 坏了：单独报告位置和原因，不悄悄绕过。

## 推送远程

用户说“推送远程”，即授权推送当前任务及其目标分支，并充当本次远程写的确认口令；不含合并 PR、强推和部署。走哪条路线由项目决定，按以下顺序取证，先中先停：

1. 用户本次点名路线：照办。
2. 项目 AGENTS.md 写明合回方式：`main` 只经 PR/MR 前进，走 PR 路线；本地集成，走主分支路线。
3. 项目没写：看远端证据。`main` 有要求 PR 的分支保护，或近期提交都经 PR 合入，走 PR 路线；近期提交直接落在 `main`，走主分支路线。证据混杂或取不到时，摆出证据、给推荐再问，并建议把结论写进项目 AGENTS.md。

- PR 路线：`git-push-pr`。
- 主分支路线：任务未合回时走 `git-rebase-main`；随后在主工作区 `git push origin main`，读回 `git rev-parse origin/main` 等于本地 `main`。

推送被拒（non-fast-forward）时停下报告，不 force push。回复写明命中第几条、依据和推送后的 HEAD。

## 原则

应用一条原则前，按运行时目录完整读取 `principle-<name>/SKILL.md`。

**核心**

| 叶子 | 什么时候读 |
| --- | --- |
| `principle-redesign-from-first-principles` | 把新需求接进现有设计 |
| `principle-foundational-thinking` | 写逻辑前定核心类型和数据结构；排脚手架与功能的顺序时 |
| `principle-exhaust-the-design-space` | 没有先例的交互或架构决定：做 2-3 个形状不同的原型并排比，再定 |
| `principle-experience-first` | 产品、体验或功能范围取舍时 |
| `principle-laziness-protocol` | 重构、评估 diff 大小，或想加抽象、分层、层层传参时 |
| `principle-subtract-before-you-add` | 安排新增、重构或重写的顺序时 |
| `principle-minimize-reader-load` | 审阅或整理难追的代码；想加一层或一个状态前 |
| `principle-guard-the-context-window` | 上下文在涨：大输出、长文件、反复读、扇出规划时 |
| `principle-build-the-lever` | 非琐碎的编辑、迁移、分析或验证，准备手工逐处做时 |
| `principle-outcome-oriented-execution` | 计划好的重写或迁移，想为中间态写兼容代码时 |

**架构**

| 叶子 | 什么时候读 |
| --- | --- |
| `principle-model-the-domain` | 写有状态的逻辑；新需求要给分支链再加一支，或加一个要同步的标志位 |
| `principle-separate-before-serializing-shared-state` | 多个并发方（进程、worker、并行 agent）可能写同一个文件、分支、键或状态对象 |
| `principle-migrate-callers-then-delete-legacy-apis` | 引入新的内部 API，旧调用方还在 |
| `principle-boundary-discipline` | 写校验、错误处理或框架适配时 |
| `principle-type-system-discipline` | 设计类型或审函数签名时 |
| `principle-make-operations-idempotent` | 设计会崩溃、重启或重试的命令、步骤和循环时 |

**验证**

| 叶子 | 什么时候读 |
| --- | --- |
| `principle-fix-root-causes` | 调试；要用防护挡住一个症状前 |
| `principle-attack-the-premise` | 共享同一前提的两次修复栽在同一关口，准备写第三个修复前 |
| `principle-test-behavior-not-implementation` | 写、改或保留一条测试时 |
| `principle-prove-it-works` | 宣告完成前 |
| `principle-sequence-verifiable-units` | 多步工作、批量改动，或安排提交顺序时 |
| `principle-explain-the-number` | 测量前，以及信任、报告或依据一个数字行动前 |

**元**

| 叶子 | 什么时候读 |
| --- | --- |
| `principle-encode-lessons-in-structure` | 发现自己第二次写同一条指令，或同一个纠正反复出现 |
| `principle-never-block-on-the-human` | 想问“要不要做 X”，而 X 是可逆的 |

## 自主权

可逆的工作按 `principle-never-block-on-the-human` 直接做，并在它之上加两条：

- 不可逆操作（删除数据、强推共享分支、部署、对外发消息、远程写）等用户回复其指定的确认口令；没有口令或口令不符就不做。
- “不”是可以的回答。被问要不要做、被邀请扩大范围、被展示方案时，给真实判断；不值得做就直说。

## 子代理

大块读取、长输出、调研扇出交给子代理，主线只收摘要，按 `principle-guard-the-context-window`。子代理在当前任务的树里执行。共享写入目标默认先拆开，按 `principle-separate-before-serializing-shared-state`：拆成各写各的文件，或拆成票各走各的树；只有真实不变量才串行，串行时它写主线不写。拉了就自己审它的产物，写自己的总结，不转述。

### 吞吐检查点

实现类任务动工前，在首条回复的开场块里写 4 项吞吐检查点；宿主有 todo 工具时同步一份。某一维确实不适用（单文件、无扇出）时保留该项，写 `n/a: <理由>`，不删掉：

1. **阻塞前置**：哪些门禁（合同、迁移、共享类型、复现）必须先完成，再扇出。
2. **独立工作流**：哪些文件、服务或层互不相交，可以并行；共享写入串行。
3. **共享可变状态**：哪些目标会被多方写；默认拆开目标，只为真实不变量串行。
4. **最小安全拆分**：拆几份、各给谁；只用一个执行者时写明为什么。

完成条件：4 项各有结论或 `n/a: <理由>`。只读任务（调研、取证）写一行 `吞吐检查点：n/a，只读`。阶段切换时重写。MMF 级拆分已由 `to-tickets` 的合同票、T/R 唯一归属和 overlap 检查承担，检查点只管票内和小需求。

### 选模型

在 T3 Code 内，按 [t3code-autopilot 的模型路由](../t3code-autopilot/SKILL.md#模型路由)生成当次 `launch_args`。已由 delivery-pipeline transport 管理的 lane 使用该 transport 的启动入口。其他宿主每次派发前现读 `delivery-pipeline-setup` 维护的 `~/.config/delivery-pipeline/model-roles.json`。Claude 的 `scripts/install-hooks.cjs` 只提供配置提示，调用方仍需传模型。

1. 归类：按 `delivery-pipeline` 的 `references/frontier-lanes.md` Task Binding 表把任务对到 `work.<类型>`；只读调研对 `work.research`；审查对 `review.<implementation|whole-change>.<standards|spec>`。
2. 启动：照该项的 `{agent, model, effort}` 起。`agent` 与当前会话同一 harness 时用原生子代理工具并传 `model`；不同时走宿主的跨 provider 委派。
3. 换模型：启动失败或不可用时，按位置走该项的 `fallbacks`（审查用 `candidates`）；走完即算一次失败，报告后停下。
4. 配置没覆盖的类型（如定位文件的检索、机械摘要）：按需求自选，回复写明选了什么、为什么。

回复写明每个子代理命中的配置项，格式 `work.<类型> → <agent>/<model>/<effort>`。配置读不到或校验失败时，报告位置和原因，提示运行 `/delivery-pipeline-setup`，不凭记忆补模型。

## 回复

- 第一句给答案、命令或文件坐标。
- 中文，短句，主动语态；技术名词保留原文。
- 每个判断在同一句带证据或标签：实测、推断、Unknown。能自己跑的检查不留给用户。
- 只链接本会话产出或读过的东西，不编造链接和引用。
- 先写谁受影响、有什么变化，再写实现细节。
- 收口说明什么现在能用了、怎么验证；用户侧还有遗留项时，点名一个下一步。

## 开发全程

从需求到交付，每个阶段按产物应用所有命中的规则。委派或交接时把规则和范围传给接手者。只读任务只报告发现。

- **Agent 文档**按 `mattpocock-skills:writing-for-agents`（宿主短名 `writing-for-agents`）起草、修改和审查，覆盖 Spec、ticket、派发与交接说明、Skill、`AGENTS.md`、`CLAUDE.md` 及其引用文档。交付前核对每个指针的触发条件和目标、每一步的完成标准。
- **代码与测试**在实现、修复或审查前读 [`no-comments`](../no-comments/SKILL.md)，按其规则编写和审查。送审或直接交付前用它检查本任务的 diff。后续修订复查增量，清理后重跑受影响的验证。

## 任务路由

| 任务 | owner skill |
| --- | --- |
| 复述用户真正要什么 | `in-your-own-words`（用户调用） |
| 任务进来判规模 | 按本文件[判定规模](#判定规模)分流 |
| 需求细节不清楚、须先结合文档与用户对齐边界和取舍 | `grill-with-docs` |
| 说不清要做什么、先命名专业术语并借用相邻领域词汇重写描述 | `reframe`（用户调用） |
| 保留专业术语把请求改得更深而不更大、以专家方式重写并补齐完成条件与证据 | `sharpen`（用户调用） |
| 用决策地图澄清 Epic 或 MMF 的阻塞问题 | `wayfinder`（用户调用） |
| 大需求切成多个 MMF | `to-epic`（用户调用） |
| 给一个 MMF 写 Spec | `to-spec`（用户调用） |
| 逐票预测 | `ticket-sizing` |
| 把 Spec 切成 ticket 并发到 tracker | `to-tickets`（用户调用） |
| 多阶段交付编排 | `delivery-pipeline`（用户调用） |
| 外部宿主操控默认 Herdr 窗口自动推进多需求与缺陷 | `herdr-autopilot`（用户调用） |
| 多 PR 无人值守到合并 | 按 `playbooks/autopilot-full.md`；经 Herdr 调度走 `herdr-autopilot` |
| 多 PR 无人值守到已验证（不合并或含依赖栈） | 按 `playbooks/autopilot-stack.md` |
| 盯单个 PR 到可合（冲突、讨论、CI） | 按 `playbooks/babysit.md` |
| 批量或栈式 PR 自底向上落地 | 按 `playbooks/shipping.md`；单 PR 审查合入走 `gh-merge-pr` |
| 排下周 Cycle、同步本周工作集合 | `delivery-cycle` |
| 按 Spec 或票实现 | `implement` 按 `bdd` 实施；按票委派用 `delegate-ticket` |
| 修缺陷 | 按本文件同目录的 `playbooks/bug-fix.md`；复现与排假设走 `mattpocock-skills:diagnosing-bugs` |
| 修性能问题（含判为 `scope:bug` 的性能回归） | 按 `playbooks/perf-issue.md` |
| 对着一个指标持续优化到目标 | 按 `playbooks/hillclimb.md` |
| 活进程性能或故障取证（只诊断不修） | 按 `playbooks/runtime-forensics.md` |
| 已有 profile、堆快照或 trace 取证（只诊断不修） | 按 `playbooks/trace-forensics.md` |
| 写代码前定类型、签名和 Module 边界 | `architect` |
| 复杂架构/实现分歧需多模型同题竞技并嫁接最优方案 | `arena`（用户调用） |
| 对抗式多视角审查（只保留真实运行证明的反例） | `interrogate`（用户调用） |
| 无现成窄剧本的大型迁移或长程可审计任务 | `figure-it-out`（用户调用） |
| 纯重构（行为不变、特征测试钉合同、先减后加） | 按 `playbooks/refactoring.md` |
| 像素级视觉对拍（先冻基线、图像 diff、反作弊） | 按 `playbooks/visual-parity.md` |
| 盲评与消融实验（防泄题、去位置偏差） | 按 `playbooks/eval.md` |
| 审计并压缩 agent 散文提示词（能下沉代码的下沉） | `no-prose`（用户调用） |
| 离开一段时间后快速汇总本会话进展与待拍板项 | `ketchup`（用户调用） |
| TypeScript / TSX 专项最佳实践 | `typescript-best-practices` |
| 能靠运行判定的设计分歧（行为、时序、状态模型、界面结构） | `prototype`（开放 UI 先出 moodboard，再做并排变体） |
| 零仪式视觉与决策审阅（UI 原型、`/statechart`、`decisions.tsv` 晨间审计、或旧 `plan.json`） | `smyw`（`--adapter prototype\|statechart\|audit\|plan`） |
| 检查状态流转规则、画状态图、把 bug 显示成状态路径 | `statechart`（用户调用） |
| 对标或复刻参考产品 | 按 `playbooks/replicate-reference.md` |
| 用户说暂停 | 按 `playbooks/pause-safely.md` |
| 接手上一段会话（含压缩后） | 按 `playbooks/session-pickup.md` |
| 建树、看在做清单、单任务回收 | `git-worktree` |
| 批量清理废弃工作树、模拟器与缓存释放磁盘 | 按 `playbooks/worktree-cleanup.md` |
| 解决进行中的 merge 或 rebase 冲突 | `resolving-merge-conflicts` |
| 写或改 Skill | 按 `playbooks/authoring-a-skill.md`，自动调用 `writing-for-agents` 起草与复核 |
| 写正式汇报、方案提案、内部对齐文档或重构过密方案 | `pyramid-golden-circle-brief` |
| 创建或迭代个人工作方式 Skill | `automate-me`（用户调用） |
| 定义或改领域术语、写或改 ADR | `mattpocock-skills:domain-modeling`；术语先读项目 `GLOSSARY.md` 索引；写或改 ADR 前必先过 [references/adr-gate.md](references/adr-gate.md) 前置拒绝闸门，不满足直接跳过不立 ADR |
| 调研 | `investigate`、`how`、`why`；选型要业界做法用 `best-practice-scout` |
| 可视化、图示讲清（架构图、流程图、对比图或单页 HTML 图示） | `show-me`（用户说“可视化”或显式调用时直接引用） |
| 审查 | `code-review`；测试专项用 `test-review`；严苛可维护性审查用 `thermo-nuclear-code-quality-review`（用户调用） |
| 为项目建立测试规范或装测试门禁 | `test-discipline` |
| 项目没有驱动真实应用、留证据的脚本化验证 | `create-verification-skill`（用户调用） |
| 应用改过，项目 `verify-*` 的 feature map 可能过期 | `maintain-verification-skill`（用户调用） |
| 并发、重试、状态机、解析器等承诺，测试够不着出错的情况 | `create-formal-verification-skill`（用户调用） |
| 已验证代码经合并、重构改过，却没重跑检查 | `maintain-formal-verification-skill`（用户调用） |

### 判定规模

按 ①→②→③ 判定，先中先停。

- ① 已有行为偏离已承诺的预期（Spec、文档、测试或用户确认过的行为），且能写出复现步骤。写入 `scope:bug`，走 [`playbooks/bug-fix.md`](playbooks/bug-fix.md)。
- ② 新需求只有一个可检查结果（谁 · 入口 · 做什么 · 看到什么），不新增跨 Module Interface 或共享状态，也不需要业务决定。写入 `scope:small`，走 [`playbooks/small-change.md`](playbooks/small-change.md)。
- ③ 其余任务。写入 `scope:mmf`，走 [`to-spec`](../to-spec/SKILL.md)。能拆成多个可单独上线的部分时，改走 [`to-epic`](../to-epic/SKILL.md)。

写入 Issue 的规模标签并读回，确认只保留命中的 `scope:*` 标签，再沿命中的路线推进。回复写出命中的条目（①、②或③）。判不准时给出推荐和理由，再问用户。用户改标签时，按新标签改线。

实现中，`scope:small` 或 `scope:bug` 一旦出现第二个可检查结果、新的跨 Module Interface 或需要业务决定，或修 bug 必须改变已承诺的预期，立即停止实现。将规模标签改为 `scope:mmf` 并读回。下一步给出 `/to-spec <Issue>`，该分支不走变更预览。

### 需求链路

意图还模糊、需求细节不清楚或未定名时，按前置链把需求对齐并打磨后再交给实现：

- 需求细节不清楚、边界或取舍待确认：先用 `grill-with-docs` 结合项目文档与用户逐项沟通确认细节。
- 细节确认后仍缺领域术语或需要相邻领域视角：运行 `/reframe`，用专业术语、核实过的参考链接与相邻领域词汇重写描述。
- 拿到专业术语描述（或已有明确意图）但要进一步深化：运行 `/sharpen`，沿用该术语、不扩大范围，以专家工作方式重写提示词并补齐完成条件与证据。
- 拿到重写后的提示词：运行 `/dimon-mode`，按对应任务路由实现。

大需求不等于必有迷雾，按阻塞位置选入口：

- 大需求或已有 Epic：运行 `/to-epic`，由它决定怎样澄清会影响拆分的问题，并交付 Epic 计划。
- 整体拆分被需要跨 session 的决策链阻塞：先 `/wayfinder`，destination 写「可交给 `to-epic` 的 Epic 目标、范围和首个 MMF 候选」；路线清晰后运行 `/to-epic`。
- 单个 MMF 已分出，但写 Spec 的关键决定仍需跨 session 寻路：只对该 MMF 运行 `/wayfinder`，destination 写「让这个 MMF 可写成可验收 Spec」；决策齐后由 `/to-spec` 写或改 Spec。

不预先消除整个 Epic 的全部未知，也不给每个 MMF 默认建决策地图。

大需求按控制面与执行面分离逐层推进（repo://docs/adr/0026-control-execution-plane-and-gates.md）：一个 Epic 由多个 MMF 组成；一个 MMF 对应一份**弹性 Spec**、一个 MR（`1 MMF = 1 MR`），子 ticket 留在它的 MR 分支内。顺序：`to-epic` 切 MMF → 每个 MMF 由 `to-spec` 写弹性 Spec（默认必填问题与目标 + `Done Means` + BDD 场景 + 依赖；UI 原型与 `/statechart` + 判定表按需挂载）→ 进入执行面先由 `architect` 与骨架原型定形 → **单 lane 可完成免拆子 ticket**；仅确认存在多片 Write-Set Disjoint 并行或跨周期接力时，由父总控/人类跑 `to-tickets` 按真实边界即时拆票 → `implement`（切片内零 LLM 确定性门禁，每片追加 `decisions.tsv`）→ MMF 收口跑「必需检查 + 1 轮作者/裁判分离的独立验真者（真实环境 `parent vs head` + P0/P1 把关，保留 ADR 0025 增量复审与 2 轮 `block` 停审）」→ 后台提炼 `Attention.md` 并经 `smyw --adapter audit` 晨间复核。MMF 间由 `topology.js` 按依赖图自动映射 `Autopilot-full`（独立并行）与 `Autopilot-stack`（Stacked PRs 连续已验真合入 + `git patch-id` 沿用）。

验证按链路时间点接入：

- `to-spec` 收尾：Spec 含并发、重试、状态机、幂等等承诺，且项目没有覆盖它的 `formal-verify-*`：建议在第一张票前运行 `/create-formal-verification-skill`，先对设计建模。
- `to-spec` 收尾：Business Flow 满足 `to-spec` 第 3 步的 TLA+ 适用范围（步骤先后决定对错、违反是 P0/P1、小界可穷举，三条同时满足）：先把状态和 R 写成 TLA+ 模型，再请用户运行 `/statechart`；违规路径改设计或补成 Testing Decisions 的场景，生成的图替换手画图。判定表管单一时刻的输入组合，`/statechart` 管跨步骤的时序；审查的表外发现按这个分工回到对应产物。
- 第一个垂直切片端到端跑通，且项目没有 `verify-*`：建议运行 `/create-verification-skill`。应用跑不起来时不建议。
- 每张票宣告完成前：改动命中项目 `verify-*` 或 `formal-verify-*` 的覆盖面，就按它验证并留证据。编排派发时这一步是必需检查，由 `required-checks.js` 按 `coverage.json` 求出并在合入门禁强制。
- 合并或重构改了已覆盖的代码却没重跑检查：建议运行对应的 `/maintain-verification-skill` 或 `/maintain-formal-verification-skill`。

标“用户调用”的 Skill 模型调不了，只能由用户输入 `/名字` 运行。规划时就说明哪几步要用户调用；轮到它时交出已有产物，点名请用户运行哪个命令，然后停下。一个 Skill 做完时，按本节链路和验证时间点在收口里写出下一个该运行的 `/名字` 和一句理由。
