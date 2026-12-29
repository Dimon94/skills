# dverity Glossary

本文件保存项目统一语言：已经确认的概念、边界和避免使用的同义词。

当前项目是个人 skill 库。业务目标、用户角色、外部系统和关键状态为 Unknown 的项目字段不存在；本文件只承载 skill 库自身的 canonical term。套件各 Skill 共用的交付词汇（Epic、MMF、Spec、ticket、垂直切片）属于此范围。

## 使用规则

- 本文件按两遍读。开工只读「使用规则」与「词汇索引」；当前任务涉及的词条，按索引锚点或 `grep -n '^\*\*'` 定位后单独读入。
- 代码、测试、issue、ADR 和文档使用本文件的 canonical term。
- 一个概念只保留一个 canonical term。
- 新概念入门依次判断：代码和运行状态是否已表达该概念；需求或 accepted ADR 是否确认边界；它是否只是现有概念的同义词。前两项有证据且第三项为否时，才新增词条。
- 需要区分近义词时，写清边界和 Avoid 列表。
- 不确定的定义标为 Unknown。
- 工程词汇（Module、Interface、Seam、Adapter、Ownership 等）的 canonical 定义归 repo://docs/agents/architecture-standards.md 第 2 节。

## 词汇索引

每个已确认词条一行：canonical term + 一句话定义。完整定义、边界和 Avoid 列表见「词条详情」同名锚点。

- **Skill**：一个 `skills/<name>/` 目录，以 SKILL.md 为公开合同，可能携带 scripts/、references/、agents/ 等支持文件。
- **SKILL.md**：skill 的唯一公开合同与入口；frontmatter 的 name/description 决定发现与触发。
- **Canonical source**：agent 运行时读取的本仓 `skills/` 树；包含本仓自有 Skill 与经来源清单锁定的上游快照。
- **Upstream Snapshot**：从第三方套件选取单个 Skill 后写入 `skills/` 的锁定版本，由 repo://skills/sync-upstream-skills/references/sources.json 记录来源、commit 与内容 hash。
- **Linked Dependency**：agent 目录中指向本仓 Skill 或独立单-Skill 项目 clone 的 symlink。
- **Third-Party Skill**：行为所有权在外部项目的 Skill；套件成员使用上游快照，独立单-Skill 项目使用链接依赖。
- **Contract Script**：skill 内被 SKILL.md 显式引用、承担确定性判定或写入的脚本（如 postmortem-contract.js）。
- **ADR**：已弃用的独立文档形态（历史归档留在 git 历史）；难回退取舍与被否决方案改由 **Design Rationale** 随变更写入 commit 正文，可机械化约束下沉为 **Architectural Fitness Function**。
- **Low-Value Test**：保护价值抵不过运行、误报与维护成本的测试；含假绿测试、镜像测试与错配测试。
- **Mismatched Test**：规模、环境或设施与项目当前阶段或真实运行条件不符，结论回答不了项目当前问题的测试。
- **Independent Oracle**：检查期望值的来历，不看实现也能写出的值；由输入或动作、期望结果、来源三项组成。
- **Mutant**：会让用户拿到错误结果的一个设想实现；检查能失败于它，才算能区分对错。
- **Test Spec Index**：目标项目根 AGENTS.md 中以 `测试规范：` 开头的一行，列出该项目测试规范的仓内路径。
- **Baseline Test Spec**：项目没有测试规范时，按其语言建档生成的最小测试规范。
- **Epic**：一个 MMF 装不下的目标，由多个 MMF 组成。
- **MMF**：Minimal Marketable Feature，最小可上线功能；验收、合入与上线的唯一单位，同时承载其薄合同（AEL `.ael/` 或弹性合同）、一个 MR、零到多张 ticket。
- **Spec**：已退役的历史称谓（原指 MMF 的重散文合同文档）；新链路统一以 **MMF** 合同与 `mmf_signoff` / `mmf-align` 表达，不再作为活跃编排词。
- **ticket**：MR 分支内的执行单位；能独立检查，不要求能单独上线。
- **Vertical Slice**：一种切法，不是层级；MMF 是 Epic 的垂直切片，ticket 是 MMF 的垂直切片。
- **Contract Ticket**：MMF 拆票时第 1 波唯一的票，冻结 Interface 与共享写入目标，不实现行为。

- **Scenario**：Spec 中有独立预期和公开验收入口的业务实例。
- **Implementation Contract**：ticket 中持久记录的场景、责任、接口承诺与完成边界。
- **Dispatch Contract**：技术负责人为一个执行片补齐基线、范围、先例和验收命令的工作约定。
- **Wave**：依赖图中可同时开始的一组工作，由技术负责人协调共享写入。
- **Working Set**：一张 ticket 执行期间必须同时加载进上下文的规格、代码与测试最小集合；用于衡量局部性与上下文性价比。
- **Write-Set Disjointness**：同一波次多张并发 ticket 的写入目标互不相交，可无冲突并行开发。
- **Tech Lead**：分配合同、核收各片证据并组织 MMF 验收的人。
- **Developer**：按派发合同实现并交回本片证据的人。
- **As-Built UI Baseline**：目标项目 `DESIGN.md` 中以真实源码、组件与 Design Tokens 为唯一真相源的描述性现状半区，由 `spec-preview` 托管刷新与零悬空校验（多应用仓经仓根 `AGENTS.md` 的 `设计基线：` 指针索引）。
- **Design Intent**：目标项目 `DESIGN.md` 中的规范性设计意图半区，记录目标平台、信息密度、风格原型、语义 Token 意图与反模式护栏，由 `ui` 初始化并在 `spec-preview refresh-design` 时逐字节保留。
- **Craft Floor**：跨平台不可妥协的通用界面手艺与交互底线（如操作区零 Layout Shift、可中断动画、单一视觉主角、光学对齐与反 AI 模板默认态），区别于随产品定位变化的风格原型。
- **The UI Stack**：任一交互视图须一等建模的五态全集（Ideal、Blank/Empty、Loading、Partial、Error），区别于只画理想态的静态界面与仅用于审阅的 **Fixture State**。
- **Wireflow**：描述多页面、弹层（`panels[]`）与流程步骤（`flows[]`）之间真实产品控件触发与跳转关系的机械可校验交互连线。
- **Preview Chrome**：原型 HTML 中用于压测、演练或切态的辅助调试外壳（不属于产品设计面），须与被审阅设计面隔离，不进入 `smyw` 设计画布。
- **Fixture State**：由预设数据或全局环境维度（规模压测、空态、降级态等）直接驱动的静态审阅场景，区别于由真实产品控件点击触发的 **Wireflow** 跳转。
- **Harness Engineering**：把约束 agent 的机制分为前馈引导（Guides）与反馈传感器（Sensors），并优先将推理型规则下沉为确定性计算型检查的工程实践。
- **Context File Ablation Study**：通过系统性移除或缩减仓库指令与 Skill 文本，在隔离条件下实测其对任务结果与推理成本净影响的消融实验。
- **Outcome vs. Transcript Grading**：把 agent 评测拆为结果判分（验证环境最终状态、diff 与产物）与轨迹审计（核查完整工具调用与实际读取文件）两层。
- **Harness**：作为被评测对象的 my-skills 套件，即包在模型外面的 Skill、契约脚本、门禁与会话编排。
- **Eval Task**：冻结在某个历史提交上、带可运行成功标准的一道题，用来比较 Harness 改动前后的表现。
- **Regression Eval**：检查以前能做到的事现在仍能做到的评测任务集合，通过率应接近 100%。
- **Capability Eval**：检查 Harness 新增能力的评测任务集合，起步通过率可以很低。
- **Cost per Task**：一次 Trial 完成一道评测任务消耗的 token，按固定口径从 Transcript 实测。
- **Type 1 / Type 2 Decisions**：单向门（不可逆、须人类显式确认的决定）与双向门（可逆、由 Coordinator 或执行者直接拍板并留痕的决定）。
- **Escalation Policy**：自动调度中按决策可逆性与终审门禁区分「Coordinator 自解」「有界收敛/重试」与「强制升级人类」的确定性规则集合。
- **Review Invalidation**：head 变化后哪些审查结论仍有效、哪些必须重审的规则。
- **Interdiff Review**：只审上轮已审 head 到新 head 的改动，逐轮接回整段审查。
- **Regression Corpus**：审查与修复中复现过的反例集合，作为回归检查长期回放。
- **Decision Table**：把影响结果的有限维度取值组合逐行映射到预期输出与违反级别的表。
- **Test Oracle**：只按判定表写成、可与实现对拍的独立程序。
- **Invariant**：在声明的初始条件和动作下，每个可达状态都必须满足的性质。
- **Model Checking**：在给定模型和假设下，系统地检查可达状态或执行路径是否满足指定性质。
- **Property-Based Testing**：针对一类输入声明应成立的性质，用生成的实例检查实现。
- **Model-Based Testing**：以行为模型推导测试动作或预期结果，检查真实实现是否符合模型。
- **Mutation Testing**：引入受控的 **Mutant**，检查现有验证能否发现行为错误。
- **Runtime Verification**：根据实际执行中观测到的事件或状态，判定该次执行是否违反明确的行为规则。
- **Bounded Exhaustive Checking**：在声明的维度与取值范围内跑完全部组合或执行轨迹，逐个对照可执行规格或性质。
- **Exhaustiveness Checking**：由类型系统保证有限状态的每个取值都有处理分支。
- **Out-of-Table Finding**：审查发现的输入不在判定表任何一行内，属于规格缺口而非实现偏差。
- **Required Check**：合入前必须在当前 head 上亲自执行并通过的检查，由改动命中的覆盖记录决定。
- **Coverage Record**：验证 Skill 声明自己覆盖的文件、函数、性质，以及最近一次确认时的覆盖代码内容。
- **Stale Check**：覆盖代码在最近一次确认后改过而验证未重新确认，结果不再证明当前代码。
- **Traceability Matrix**：Spec 的转移、规则与场景到检查（journey、property、测试）的对照表。
- **Counterexample Trace**：模型检查器给出的从初始状态到违约状态的最短步骤序列。
- **Violation Overlay**：状态图上区分必违约（`breaks`）、部分违约（`mayBreak`）与活锁循环（`repeats`）的状态级标记。
- **Wake Gating**：由账本和线程快照决定何时需要父总控分诊。
- **Event Coalescing**：父总控忙时暂存信号，空闲后合并送达各 lane 的最新未消费状态。
- **Living Documentation**：直接从代码、测试、状态机或运行账本只读投影出的审阅视图，不维护独立于源码的平行副本。
- **Walking Skeleton**：用真实生产代码打通一条最瘦的端到端通路，验证架构连通后再填肉或按真实边界即时拆票。
- **Differential Verification**：由独立验真者在真实运行环境对比 `parent` 与 `head` 的行为差异（纯库降级为公开 API 实证），以此替代散文对拍。
- **Decision Ledger**：切片执行期间只追加不覆写的 `decisions.tsv` 记录及由此确定性提炼的晨间 `Attention` 异常清单。
- **Termbase**：以概念为主键的结构化术语表，记录规范英文词、定义、Upstream Provenance 与禁用变体（`avoid`），作为术语替换与静态检查的单一真相源。
- **Linked Worktree Isolation**：共享 `.git` 对象库但拥有独立目录与分支的轻量工作树隔离，在无 Cloud VM 时承担并发写任务沙箱。
- **Hermetic Workspace**：显式声明共享只读输入、并将所有可写输出（构建、缓存、日志、数据根）严格限制在当前工作树内且不回写主树的密封工作区。
- **Serialized Merge Queue**：并发就绪分支按序逐个基于最新主干重基、通过检查后再推进主分支的串行集成机制（覆盖本地直合与远端 PR 两条轨道）。
- **Atomic Commit-or-Discard Hygiene**：每个可验证切片与进程退出前，有效改动立即提交至任务分支、无效尝试与临时文件立即丢弃或外置的零遗留洁净契约。
- **Tracked WIP vs. Untracked Scratch Triage**：将工作树脏文件按已跟踪在途改动（`wip`，须人工或迁移处置）与未跟踪临时杂物（`scratch`，列清单可清理）分桶的审计与回收机制。
- **Verifiable Attestation**：由验真或门禁执行过程产出的结构化凭证，将待检提交、执行范围与原始证据产物摘要绑定，供准入点机械核验而非采信口头结论。
- **Version Skew Policy**：长期运行进程与磁盘代码、数据格式、读取方之间允许的新旧组合及每格的放行、拦截或重启规则。
- **Parallel Change**：先让新旧格式并存、迁移读写方、再删旧格式的三步演进（expand / migrate / contract）。
- **Ephemeral Environment**：为单次验证或差分对比按需拉起、持有独立端口、进程与数据根、用完即毁的运行态隔离实例。
- **Execution Trace Artifact**：记录真实产品操作全过程（动作序列、前后可见状态、副作用读回与运行日志）的机器可读证据产物。
- **Session Charter**：划定单次探索式验真边界的任务章程，记录必走路径、风险探测重点、实际覆盖与未覆盖原因。
- **Context Poisoning**：过时、错误或与源码脱节的静态文档进入模型上下文后被当成真值持续推演的失效模式。
- **Context Clash**：上下文中多份文档、指令或代码事实彼此矛盾，导致模型在冲突陈述间摇摆的失效模式。
- **Context Continuity**：同一会话持有一个 MMF 的需求、隐含决定和代码现场直到交付，不经摘要交接。
- **Handoff Cost**：把工作交给新会话时多付的重读、冷启动、合入和决定丢失返工。
- **Context Rot**：输入越长模型越不可靠的退化；拆会话的合法理由之一，需实测而非按固定阈值假设。
- **Executable Specification**：以类型、测试、契约脚本或 BDD 场景表达的机器可运行规格，实现偏离即自动失败。
- **Architectural Fitness Function**：把架构与边界约束编码为 CI 或检查脚本中的确定性客观校验，以代码门禁替代散文规范。
- **Design Rationale**：记录为什么选当前方案、否决了哪些替代方案以及受制于何种外部硬约束的元信息，随变更存于 commit 正文或远端 Issue。
- **Evergreen Note**：以单一概念为单位、去项目语境且跨项目持续演进的永久原子笔记，是统一 Obsidian 知识库的唯一准入形态。
- **Proof-Carrying Change**：仅存活于分支/PR 变更期的临时可执行契约，通过静态锚定与动态验收绑定校验改动，合入后溶解，主干只留代码与测试。
- **Contract Crystallization**：变更期临时契约溶解前的必经门禁，将跨 PR 长期生效的不变量与行为验收 100% 下沉为代码内类型、BDD 测试或 Architectural Fitness Function。
- **Architect / Editor Split**：单会话内由强模型完成上下文阅读、架构判断与计划编排，将零自由度机械落盘交给低成本执行模型并经确定性门禁验收的双角色分工模式。
- **Low-Freedom Brief**：面向弱执行模型的零自由度切片合同，锁定基线、最小 Working Set、精确 `writable` 文件白名单、逐文件步骤、显式禁止项与确定性 `check` 命令，越界文件按 fail-close 硬拦截。
- **LLM Cascade**：按成本与能力阶梯调度模型的策略；满足盈亏平衡门槛时优先派低成本执行模型，有界重试或切换 `fallbacks` 仍失败时熔断升级回强模型接管。
- **Model Pool**：封装一组物理模型三元组（`agent/model/effort`）及其选型、回退或异源路由策略的逻辑资源池，作为模型变更与容灾的单一维护点。
- **Execution Profile**：按工作能力意图命名的逻辑路由入口，指向底层 **Model Pool**，供调度拓扑显式声明而不耦合具体物理模型。
- **Straggler**：同一并行 **Wave** 中耗时显著高于其余切片、迫使整波在批合入栅栏前原地等待的拖尾慢切片。
- **Local Action Check vs. Integration Gate**：将叶执行单元的局部校验（只验证当前切片声明的输入与行为，不依赖外层分支名或整仓状态）与集成边界的仓库级门禁（分支规范、治理、结构与全量构建）显式分层。
- **Methodology Selection**：分析复杂局面前，按参与方、局面类型和问题结构选定一个 **Lens**（TOC、CLD、两者或 SSM），不适用时直接拒绝；由 `system-lens` 的判定表执行。
- **Demand Chain**：南添的有序商业分析链（`三现主义` → … → `网络/规模效应`），由 `demand-chain` 执行，止于首个断环。
- **Lens**：`system-lens` 里搭建案例结构的主框架（TOC、CLD、SSM），每案只选一个（`both` 时 CLD 后接 TOC）。
- **Checklist Model**：Lens 产出主结论后逐项拿来证伪它的跨学科模型（反演、激励、二阶效应、基础比率、安全边际）。
- **Accommodation**：SSM 产出的候选变更，几方世界观都能接受；只能由各方本人确认，模型产出时一律待确认。
- **Intervention Point**：CLD 模型里选定的干预目标（变量或回路），带 Meadows 杠杆等级、证伪条件与停止条件。
- **Model-Based Testing (MBT)**：用极简参考模型驱动随机动作序列对拍真实系统，并将失败轨迹自动缩减（shrink）为最小反例的测试方法。
- **Mutation Testing**：向源码自动注入微小缺陷（**Mutant**）并重跑测试，以杀伤率（Mutation Score）度量测试套件真实检错力的方法。
- **Deterministic Simulation Testing (DST)**：将时钟、网络、并发调度与故障注入收敛到单一随机种子，在单进程内确定性重演异步与分布式边界故障的验证方法。
- **Metamorphic Testing (MT)**：在缺乏廉价精确真值（Oracle Problem）时，通过检验输入变换与输出之间的蜕变关系（Metamorphic Relations）做确定性判定的方法。
- **Deterministic Replay**：开发期允许 agent 探索并缓存交互轨迹，CI 期严格按缓存零 LLM 确定性回放的 E2E 验证模式。
- **Coverage-Guided Fuzzing (CGF)**：借助代码覆盖率插桩反馈持续变异输入语料，自动探索深层边界与崩溃路径的零 LLM 动态验证方法。

## 词条详情

**Skill**
: 一个 `skills/<name>/` 目录，是本仓的最小交付单元。Skill 拥有且只拥有自己目录下的内容；跨 skill 复用通过指针，不复制内容。
: _Avoid_: workflow entry、plugin、command、子模块。

**SKILL.md**
: skill 目录下的唯一公开合同。frontmatter 的 `name` 与 `description` 决定 agent 能否发现并触发它；正文承载触发条件、步骤和边界。L2 模块地图的职责由它承担。
: _Avoid_: README.md（skill 内不写第二份说明）。

**Canonical source**
: 本仓 `skills/` 树是 agent 运行时的唯一真相源。自有 Skill 由本仓拥有；上游快照由来源清单锁定。agent 目录里的同名条目只允许是指向对应 Canonical source 的 symlink。
: _Avoid_: 运行时副本、未登记副本、第二真相。

**Upstream Snapshot**
: 第三方套件中被本仓 Skill 实际依赖的单个 Skill 目录。上游项目拥有原始行为；本仓来源清单拥有选取路径、锁定 commit 和内容 hash。快照只经 repo://skills/sync-upstream-skills/SKILL.md 检查和更新；仓内漂移会阻断覆盖。
: _Avoid_: 上游快照、整套安装、隐式 fork、手工同步副本。

**Linked Dependency**
: `~/.agents/skills/<name>`、`~/.claude/skills/<name>` 与 `~/.gemini/config/skills/<name>` 是指向本仓 `skills/<name>` 或独立单-Skill 项目 clone 的 symlink。新增本仓 Skill 后重跑 repo://scripts/link-skills.sh（覆盖三个目录）；完整开发链路使用 repo://scripts/install-development-workflow.sh（当前覆盖前两个目录）。
: _Avoid_: 链接依赖、运行时副本、目录覆盖。

**Third-Party Skill**
: 不归本仓所有行为的 Skill。第三方套件只选取真实依赖的成员作为上游快照；独立单-Skill 项目保留上游 clone，并用链接依赖接入。两类来源不能同时拥有同一个运行时名称。
: _Avoid_: 第三方 skill、第三方 Skill、整套复制、来源不明副本、同名双轨。

**Contract Script**
: 被 SKILL.md 显式引用、承担确定性判定或写入的脚本。它是 skill 的实现细节，变更按 repo://docs/agents/layer-contracts.md 的 L4 对待。
: _Avoid_: 契约脚本、工具脚本、辅助脚本（泛指）。

**ADR**
: 本仓已弃用的独立 `docs/adr/` 文档形态（历史决定留在 git 历史供 `why` 考古）。新的架构与边界约束一律先编码为 **Architectural Fitness Function**；代码无法反推的 **Design Rationale**（被否决的替代方案与外部硬约束）随变更写入 commit 正文（Commit-Level Rationale）或远端 Linear Issue。
: _Avoid_: 设计文档、决策日志、备忘。

**Low-Value Test**
: 净保护价值为负的测试：它保护的需求、拒绝的错误实现或独有覆盖，抵不过运行、误报、阅读与维护成本。三类常见形态：**假绿测试**（相关错误实现仍能通过）、**镜像测试**（复制被测实现、字面量或映射充当预期）与**错配测试**。判断依据归目标项目测试规范与 repo://skills/test-review/references/test-heuristics.md；覆盖率或测试数量不单独决定价值。
: _Avoid_: 低价值测试、无意义测试、垃圾测试、多余测试（泛指）。

**Mismatched Test**
: 低价值测试的一种：测试的规模、环境或设施与项目当前阶段或真实运行条件不符，结论回答不了项目当前的问题。子情况有三：**时机错配**（问题尚无证据需要回答，如刚启动就做 30 万点击压测）、**环境失真**（环境产出的结论无法预测真实运行，如本地单机模拟分布式）、**设施超配**（新增的测试设施无人维护或无人看结果）。环境失真与阶段无关，任何阶段都成立。项目阶段由目标项目自己声明和记忆，本词条不定义阶段。
: _Avoid_: 过度测试、超前测试、阶段错配测试（范围过窄）。

**Independent Oracle**
: 一条验收或检查的期望值及其来历：输入或动作、期望结果、来源。合格来源包括用户确认的例子、spec 原文、外部标准或真实系统响应、历史缺陷的复现输入、手算结果，纯重构可用旧版本行为（特征测试，characterization test）；跑当前实现得到的值、从实现复制的常量和同一模型的第二次判断不算。spec 是规则，独立预期是规则在某个输入下的具体值。执行规则归 repo://skills/bdd/SKILL.md。
: _Avoid_: 独立预期、oracle（泛指）、预期值来源、预登记。

**Mutant**
: 对被测实现做一处会让用户拿到错误结果的设想改动（mutant）。检查在变异体上失败称为杀死它；杀不死的变异体就是检查的缺口。只断言调用发生的交互断言杀不死「调用了但结果错」的变异体，需要补状态读回。与正确实现行为等价的变异体不算缺口。执行规则归 repo://skills/bdd/SKILL.md。
: _Avoid_: 变异体、错误实现（泛指）、坏实现、反例实现。

**Test Spec Index**
: 目标项目根 AGENTS.md 中以 `测试规范：` 开头的单行，值为一个或多个以顿号分隔的 `repo://` 仓内路径。它是定位项目测试规范的首选入口；缺失时才回退到常见落点。路径必须落在仓内且文件存在，否则视为索引失效。
: _Avoid_: 测试规范索引、测试规范指针（泛指）、规范配置文件。

**Baseline Test Spec**
: 项目没有任何测试规范、且用户明确要求建档时生成的 `docs/agents/testing-standards.md`：一份与语言无关的通用正文，加上按项目语言识别出的语言节。它是项目自己的规范，生成后由该项目拥有和修改。
: _Avoid_: 基线测试规范、默认规范、通用规范、测试模板（指生成结果时）。

**Epic**
: 一个 MMF 装不下的目标。边界测试：把需求切成两半，每半都能单独上线且单独有人愿意用，它就是多个 MMF 组成的 Epic。owner 是 repo://skills/to-epic/SKILL.md。
: _Avoid_: 大 Spec、史诗、阶段。

**MMF**
: Minimal Marketable Feature，最小可上线功能。它是验收、合入与上线的唯一单位，其契约以 AEL 薄合同（`.ael/changes/<mmf>.k`）或弹性合同直接承载于对应 Issue：一个 MMF 对应一个 MR、N 张 ticket；一个上下文装得下时 N 为 0，不拆票。上限只由切分测试决定：存在一种切法让每半都能单独上线且单独有人用，它就是多个 MMF，回 `to-epic` 重切，不拆 MR；切不开就是一个 MMF，不论大小。规模用 token 尺看：MMF 的票数与拆分信号合计是重切信号，不设阈值。下限：整体自己都上不了线的需求不足一个 MMF，它是某个 MMF 里的 ticket。多个 MMF 共用的使能工作（如一次数据库迁移）单独上线没人用，作为结构票放进第一个用到它的 MMF。逐票合入 main 仅在显式获批的例外条件下允许。owner 是 repo://skills/to-mmf/SKILL.md。
: _Avoid_: Increment、Feature、Spec（含 `spec_signoff`、`spec-align`、`spec-preview`）、垂直切片（指单位时）、MVP。

**Spec**
: 已退役的历史称谓（原指重散文 9 节合同文档及 `spec-preview` 双锁流程）。保留词条仅用于读懂历史提交与存量 Issue；活跃编排、门禁与新 Skill 统一使用 **MMF** 合同与 `mmf_signoff` / `mmf-align`。
: _Avoid_: `spec_signoff`、`spec-align`、`spec-preview`、Spec 候选、一 Spec 一 MR。

**ticket**
: MR 分支内的执行单位。它能独立检查，不要求能单独上线，默认不单独合入 main。拆票时每票的 token 估算叫拆分信号：超过拆分线（如 100k）就去找验收边界拆票，它不约束执行。
: _Avoid_: 一票一 MR（把 ticket 当合入单位）；token 预算、token 上限（指估算时）。

**Vertical Slice**
: 一种切法，不是层级。每片穿过实现一个行为所需的各层，交付一个可检查的结果，不按层或技术组件切。两层都适用：MMF 是 Epic 的垂直切片，ticket 是 MMF 的垂直切片。
: _Avoid_: 把垂直切片当成一张票或一个层级；小模块（与 Module 撞名）。

**Contract Ticket**
: MMF 拆票时第 1 波唯一的票：落地 Spec 的 Interface 签名、共享写入目标的全部变体、桩与验收夹具，不实现行为。行为票对着它冻结的签名并发开发。owner 是 repo://skills/to-tickets/SKILL.md。
: _Avoid_: 合同票、walking skeleton、骨架票（指实现了核心行为、让其余票串行等待的第一张票）。

**Scenario**
: 需求作者通过 `to-mmf` 在 Spec 的 Testing Decisions 写定前提、动作、可观察结果、独立预期来源及公开入口。同一场景可同时覆盖一个转移和相关规则，沿票与执行片保持同一标识。
: _Avoid_: 场景、Story（动机）、T/R（转移或规则）。

**Implementation Contract**
: `to-tickets` 写入 ticket 的执行约定。它引用原场景与 Interface，写清本票负责什么、须遵守什么、怎样验收。技术负责人沿同一票号补入现场信息。
: _Avoid_: 实施合同、合同票（ticket 的一种）。

**Dispatch Contract**
: `delegate-ticket` 的输出。每份绑定一张父票、一个片标识和一份基线，点明范围、先例和带预期的验收命令。同票可有多片；收齐各片证据后按原票整体结果验收。
: _Avoid_: 派发合同、子票、lane（运行时调度身份）。

**Wave**
: `to-tickets` 按票的依赖边排出波次。技术负责人在票内按可独立验证的结果和写入范围安排各片；执行并发数由宿主决定。
: _Avoid_: 波次、并发数、轮次（审查或重试次数）。

**Working Set**
: 一张 ticket 执行期间必须同时驻留在上下文中的规格、相关源码、测试与验证证据的最小集合。`to-tickets` 与 `ticket-sizing` 用它权衡拆分与合并：共享同一深 Module 上下文且无关键路径加速收益的细行为合并，避免多票重复加载造成上下文抖动；超出拆分线时沿公开 Seam 切开。
: _Avoid_: 上下文大小（泛指）、token 预算、token 上限。

**Write-Set Disjointness**
: 同一波次多张并发 ticket 各自修改的文件、注册表、枚举、路由、配置键与迁移序号等写入目标互不相交。不满足时把共享部分作为最小撕裂点前移进合同票，或因真实单一写者不变量显式串行。
: _Avoid_: 文件不冲突、无重叠（泛指）。

**Tech Lead**
: 结合票面与现场分派工作，处理依赖、收齐证据。业务期望有缺口时交回原决定的 owner。项目对外文档使用此称呼；Coordinator 指宿主中的协调职责。
: _Avoid_: 技术负责人、Coordinator（指人时）。

**Developer**
: 接收一份派发合同，按其范围实现、运行聚焦检查并交回提交、结果和缺口。worker 指宿主启动的执行者，lane 指一次运行通道。
: _Avoid_: 开发者、worker、lane（指人时）。

**As-Built UI Baseline**
: 目标项目 `DESIGN.md` 中以真实源码、组件与 Design Tokens 为唯一真相源的描述性现状半区（单应用放仓根，多应用仓按应用目录放置并在仓根 `AGENTS.md` 以 `设计基线：repo://...` 单行指针索引），由 `spec-preview` 负责托管三节的合入后刷新与零悬空引用校验（`repo://` 与本地链接全文校验，反引号路径限于三个托管节）。改版预览以此取材，不在代码外维护脱离源码的高保真母稿。
: _Avoid_: UI 母稿、Figma 母稿、静态设计稿、设计基线副本。

**Design Intent**
: 目标项目 `DESIGN.md` 中与 **As-Built UI Baseline** 共存的规范性设计意图半区，承载产品使用瞬间、目标平台惯例、信息密度、风格原型、平台无关语义 Token 意图与显式排除项；由 `ui` 初始化与演进，`spec-preview refresh-design` 逐字节保留。
: _Avoid_: 风格备忘录、纯口头审美要求、脱离 `DESIGN.md` 的第二份设计规范。

**Craft Floor**
: 适用于所有平台与风格原型的通用界面手艺与可用性底线，包括操作区位置连续性（零 Layout Shift）、可中断动画（Interruptible Animation：动画中途收到新指令时从当前位置与速度无缝转向，不跳回起点、不锁死用户输入）、单一视觉主角与主操作、材质克制、光学对齐与去 AI 模板反模式。它是默认生效的卫生底线，不把个人风格偏好硬化为唯一模板。
: _Avoid_: 固定模板风、个人审美硬编码、主观形容词规范。

**The UI Stack**
: 任一交互视图在设计与实现阶段必须一等覆盖的五种状态全集：Ideal（理想态）、Blank/Empty（空态，含首次无数据、筛选无结果与清空完成）、Loading（加载态，含防闪烁延迟）、Partial（部分数据态）与 Error（异常态，含就近报错、现场保留与恢复出口）。它属于产品界面的动态生命周期规范（落于 **Design Intent**），区别于仅用于原型压测与静态审阅的数据夹具 **Fixture State**。
: _Avoid_: 五态（泛指）、边界态、空态异常态（零散罗列）、Happy Path 补丁。

**Wireflow**
: 预览方案中描述页面、弹层（`panels[]` 的 `from` / `fromSelector` / `parent`）与流程步骤（`flows[].steps[]` 的 `page` / `target`）之间由真实产品控件触发与联动关系的机械可校验交互连线。多页面或含弹层方案由 `smyw --check` 与 `spec-preview build` 强制校验无悬空、无环且不可省略；不用于承载由 **Preview Chrome** 驱动的压测或切态。
: _Avoid_: 线框图、页面跳转草图、手绘连线。

**Preview Chrome**
: 原型 HTML 中仅服务于本地调试、规模压测、无障碍降级或生命周期演练的外围控制条与诊断徽标，不属于待审阅的产品界面（SUT）。在 `smyw` 设计画布模式下应与设计面剥离，改由宿主工具栏或声明式控制契约驱动，不得成为 **Wireflow** 的触发源或污染 DOM 批注。
: _Avoid_: 测试 Harness（与本仓 `Harness` 词条冲突）、调试条（泛指）、原型工具栏（指混入画布的 DOM 时）。

**Fixture State**
: 通过声明式数据夹具或全局环境维度（如规模密度、空态、错误态、`prefers-reduced-motion`）直接初始化渲染的审阅态，用于观察与压测设计面在不同边界条件下的表现。它与 **Wireflow** 正交：后者只表达真实用户在产品界面内点击触发的弹层或页面跳转。
: _Avoid_: 压测点击态、模拟按钮状态、伪跳转页面。

**Harness Engineering**
: 围绕编码 agent 构建外层约束与反馈系统的工程实践：区分事前引导的前馈控制（Guides）与事后纠偏的反馈传感器（Sensors），并尽量将依赖模型自觉的推理型（Inferential）规则下沉为由代码确定性执行的计算型（Computational）检查（类型、lint、契约脚本、hook 与测试）。
: _Avoid_: Prompt 工程（泛指）、规则堆砌、外挂脚本（泛指）。

**Context File Ablation Study**
: 在除待测指令/Skill 文本外其余条件完全一致的隔离环境中，对比多组上下文配置（如全量、仅领域、极简根指令）的任务通过率、盲评质量与推理成本，并按实验前预注册的裁决规则淘汰无效或有害文本的实证实验。
: _Avoid_: 体感评估、单次试跑、事后改门槛。

**Outcome vs. Transcript Grading**
: 将 agent 评测拆分为两个独立层面：Outcome Grading 只检查环境最终状态（git diff、构建产物、确定性探针测试与脱敏盲评），不轻信 agent 口头结论；Transcript Grading 审计完整工具调用与文件读取轨迹，识别未打开文档、泄露通道与失败归因。
: _Avoid_: 只看最终回复打分、把轨迹当结果。

**Harness**
: 包在模型外面、决定 agent 怎样工作的 Skill、契约脚本、门禁与会话编排，在本仓即 my-skills 套件本身。优化 token 或质量时改的是 Harness；被测项目只作评测任务，保持只读。构建 Harness 的工程实践见 **Harness Engineering**。
: _Avoid_: 脚手架、框架（泛指）、工作流（泛指）。

**Eval Task**
: 一道冻结在历史提交上的题，包含输入、成功标准和判分方式，判分优先用代码检查，按 **Outcome vs. Transcript Grading** 分两层。同一道题的一次完整尝试称为 Trial；模型输出有波动，结论取多次 Trial 的中位数。题目来自真实 issue 与修复提交，至少留一道未参与 Harness 设计的题检查过拟合。
: _Avoid_: 评测任务、测试用例（泛指）、试跑、Demo。

**Regression Eval**
: 由已经能做到的评测任务组成，回答 Harness 改动后原有能力是否保住。历史复现过的 P0/P1 仍须全部被拦住；通过率下降即视为回退。与 **能力评测** 分开报告。
: _Avoid_: 回归评测、冒烟测试、回归测试（指单条代码测试时）。

**Capability Eval**
: 由 Harness 尚未稳定做到的评测任务组成，回答新增能力命中多少，起步通过率低属正常。能力稳定后其题目转入 **回归评测**。
: _Avoid_: 能力评测、基准分数、Benchmark（泛指）。

**Cost per Task**
: 一次 Trial 完成一道 **评测任务** 消耗的 token，按阶段从 Transcript 实测，事先固定缓存读取与子线程是否计入。只在 **回归评测** 通过率不降时比较前后倍数才有意义。
: _Avoid_: 单任务成本、token 利用率、估算用量、总花费。

**Type 1 / Type 2 Decisions**
: 按可逆性划分的两类决策。**Type 1（单向门）**指不可逆或高回退成本、须人类显式确认的决定，如删除数据、强推共享分支、修改已批 Epic 意图/边界、外部发布以及 MMF 的 Spec 开发放行与 PR/MR 合入终审；**Type 2（双向门）**指可逆、低成本可事后纠偏的决定，如 MMF 编写 Spec 期间的设计取舍、测试 Seam 选择、常规重试与调度异常，默认由 Coordinator 或执行者直接拍板并留痕，禁止阻塞人类。
: _Avoid_: 高风险/低风险决策（泛指）、重要/不重要决定。

**Review Invalidation**
: head 变化后判定旧审查结论是否仍有效的规则。整段审查结论对已审 head 有效；修复提交默认通过增量复审接续，重新整段审查会开启一条新的审查链；仅因 rebase 改写 SHA 时，可凭稳定 `git patch-id` 比对判定旧验真/审查结论是否延续（Patch-ID Verdict Carryover）。验证结论的失效另见过期检查。
: _Avoid_: 审查失效策略、复审、重新审查（泛指）、stale review。

**Interdiff Review**
: 审查范围限于上轮已审 head 到新 head 的差异：核对上轮 P0/P1 反例及其等价类是否关闭，只对增量引入或暴露的问题定级。同轴各轮须从整段审查起逐轮相连；同一 head 不重复审查。
: _Avoid_: 增量复审、全量复审、第 N 轮审查、Review Round。

**Regression Corpus**
: 审查、修复和验收中复现过的反例输入及预期输出，以测试或命令形式保留并在后续改动中回放。与判定表配合：判定表列等价类，反例语料保存每类的实测样本。
: _Avoid_: 反例语料、测试数据、fixture（泛指）。

**Decision Table**
: Spec 对“结果由多个有限维度组合决定”的需求写出的条件—输出表。每个维度先做等价类划分；每行写预期输出和违反级别（P1 或 P2）；必须含保守兜底行（如证据不完整 → Unknown）。完备指已列维度的全部组合都落到某一行；维度本身是否列全由审表回答，穷举不能证明。场景是判定表的代表行。
: _Avoid_: 判定表、用例清单、检查单（泛指）、等价类表（单列维度时）。

**Test Oracle**
: 按判定表独立写成的程序，输入与实现相同，给出期望输出，供有界穷举检查对拍。只依据判定表编写，不参考实现；与实现同源时两边会同错同对，结论无效。它是独立预期的可运行集合。
: _Avoid_: 可执行规格、参考实现（泛指）、mock、golden file。

**Invariant**
: 在声明的初始条件和动作下，每个可达状态都必须满足的性质。例如“同一任务至多生效一次”是不变量，“任务最终完成”是活性性质。
: _Avoid_: 最终进展、单次调用的后置条件。

**Model Checking**
: 在给定模型和假设下，系统地检查可达状态或执行路径是否满足指定性质。违约时可用 **Counterexample Trace** 定位出错路径，通过时结论只覆盖所检查的模型和范围。
: _Avoid_: 实现测试、穷举输入（泛指）。

**Property-Based Testing**
: 针对一类输入声明应成立的性质，用生成的实例检查实现。例如改变重试次数来检查同一任务至多生效一次，抽样通过不等于完成 **Bounded Exhaustive Checking**。
: _Avoid_: 随机跑一遍、全量证明。

**Model-Based Testing**
: 以行为模型推导测试动作或预期结果，检查真实实现是否符合模型。例如按模型生成取消与重试序列，逐步对照实现的可观察状态，而 **Model Checking** 可以只检查模型本身。
: _Avoid_: 模型自检、模拟依赖。

**Mutation Testing**
: 引入受控的 **Mutant**，检查现有验证能否发现行为错误。例如删掉去重条件导致重复写入，检查却仍通过，就存在验证缺口。
: _Avoid_: 代码覆盖率、输入变异。

**Runtime Verification**
: 根据实际执行中观测到的事件或状态，判定该次执行是否违反明确的行为规则。例如按 **Execution Trace Artifact** 检查取消后是否仍发生写入，证据不足时结论为未知。
: _Avoid_: 日志采集、探索性测试。

**Bounded Exhaustive Checking**
: 在声明的范围内由工具跑完全部组合（笛卡尔积）或全部执行轨迹，逐个与可执行规格或性质对照。结论只覆盖声明的维度、取值和界；须用变异体证明检查能失败。
: _Avoid_: 有界穷举检查、全量测试、形式化证明（指演绎验证时）、随机测试。

**Exhaustiveness Checking**
: 把有限状态建成联合类型或枚举，分支处理遗漏任一取值时在编译或静态检查期失败。它保证实现覆盖已建模的每个状态，不保证状态模型本身完整。
: _Avoid_: 穷尽检查、default 分支兜底、运行时断言（替代时）。

**Out-of-Table Finding**
: 审查或回放中出现、判定表没有任何一行覆盖的输入。它说明规格缺维度或缺取值，处理方式是回 Spec 补表并重跑有界穷举检查，再按补好的行修实现，不只修报告的那一个反例。与之相对，实现违背判定表某一行属于表内发现。
: _Avoid_: 表外发现、Spec 缺口（同义时）、新反例（泛指）、边界情况。

**Required Check**
: 某次改动合入前，必须在当前 head 上由编排者亲自执行并通过的检查集合。由改动文件与各验证 Skill 的覆盖记录确定性算出，不由模型判断；执行失败或检查已过期时阻塞，不采信执行者自报的结果。
: _Avoid_: 必需检查、建议运行、可选验证、CI（泛指）。

**Coverage Record**
: 验证 Skill 声明的覆盖面：覆盖的文件与函数、守护的性质、界与假设，以及最近一次确认验证仍描述代码时的覆盖代码内容。它是判定必需检查与过期检查的唯一输入；同一改动不能削弱它，削弱须由人单独确认。
: _Avoid_: 覆盖记录、测试覆盖率、coverage 报告。

**Stale Check**
: 覆盖代码在最近一次确认后被改过、验证却未重新确认。此时检查仍可能通过，但它描述的是已不存在的代码，不构成证明；须先按维护流程把验证拉回与代码一致。
: _Avoid_: 过期检查、检查失败、flaky、stale review（指审查时）。

**Traceability Matrix**
: Spec 中每条转移、规则与场景到具体检查（journey、property、测试）的对照表。某行无检查时须写理由；它用于判断哪些需求缺验证、应在第一张实现票前建立。
: _Avoid_: 追溯矩阵、需求清单、测试计划（泛指）。

**Counterexample Trace**
: 模型检查器（如 TLC）在某条不变量或活性规则被违反时，给出的从初始状态出发到达违约状态的最短步骤序列。它服务于 Spec 终审与复现回放，而非替代最终实现测试。
: _Avoid_: 反例轨迹、报错日志、调用栈、单步反例（指无时序的单次输入）。

**Violation Overlay**
: 叠加在状态图节点上的一等违约语义，区分 `breaks`（该状态标签下所有底层状态必违约）、`mayBreak`（抽象折叠后部分底层状态违约）与 `repeats`（活锁循环违约）及其关联规则名；投影与渲染须保留该语义而非当成纯样式丢弃。
: _Avoid_: 语义违约叠层、红色高亮、报错样式、告警徽章（泛指）。

**Escalation Policy**
: 自动调度中区分「Coordinator 自解」「有界收敛/重试」与「强制升级人类」的确定性规则集合。以 Type 1 / Type 2 Decisions 的可逆性分类与终审门禁为唯一升级依据，拒绝将 Type 2 决策上交阻塞人类；实现上由 `autopilot` 契约脚本与测试守门。
: _Avoid_: 告警规则、人工介入流程（泛指）。

**Wake Gating**
: 父总控的分诊信号来自未消费的显式交接、未决提问或异常兜底。静止超时要求线程自身空闲且没有活跃下级。等待下级和普通进度变更保持静默。
: _Avoid_: 心跳、状态变更通知（泛指）。

**Event Coalescing**
: 父总控忙时由哨兵暂存待发变化，空闲后将各 lane 的最新未消费状态合为一次交付。每条 lane 以单调序号确认交接，新交接覆盖该 lane 旧交接，低于或等于已确认序号的交接退出巡检。
: _Avoid_: 消息队列、批量重放。

**Living Documentation**
: 直接从真实源码、测试、`tla` 状态图产物或 `decisions.tsv` 自动只读投影出的审阅视图（如 `smyw` 三适配器零仪式挂载），不维护独立于源码的平行静态文档副本。Spec 面向人类对齐目标，对 Agent 而言代码与可执行验收才是唯一实现真相。
: _Avoid_: 活文档、设计文档副本、静态 Wiki、离线说明书。

**Walking Skeleton**
: 在 MMF 进入执行面时，先用真实生产代码打通一条穿过核心架构层的最小端到端通路，用于验证接口与文件边界；骨架定形后再决定单 lane 直做还是按真实边界由父总控/人类即时拆票。与 **合同票** 区分：合同票只冻结跨票签名与桩、不实现行为；行走骨架实现最小端到端行为以消除结构未知。
: _Avoid_: 行走骨架、一次性 PoC（扔掉不留生产代码时）、骨架票（指强制阻塞全波次的旧式第 1 波大票）。

**Differential Verification**
: 在 MMF 收口门禁中，由未参与编写代码的独立验真者在真实运行环境并排执行 `parent`（合入前基线）与 `head`（当前提交），通过可观察行为差分与 P0/P1 实证裁决交付质量（纯库/无交互项目降级为真实公开 API 实证）。
: _Avoid_: 差分验真、纯静态通读审查、散文对拍、作者自测。

**Decision Ledger**
: 执行面在每个可验证切片结束时只追加不覆写的 `decisions.tsv`（记录时间、切片、决策、状态、理由与证据指针），以及后台确定性提炼的晨间 `Attention` 异常清单；直挂 `smyw --adapter audit` 供人类快速复核与批注回流。
: _Avoid_: 决策账本、运行日志（泛指）、聊天记录摘要、手工周报。

**Termbase**
: 以概念为主键的机器可读术语库（`docs/terminology/termbase.json`），每条记录包含唯一英文 canonical term、释义、Upstream Provenance（`upstream:<repo>@<commit>` 或 `local`）、禁用中译/同义变体（`avoid`）与歧义标记；它是批量术语归一化脚本与 `scripts/check-skills.js` Terminology Linting 的唯一真相源，与 `GLOSSARY.md` 保持一致。
: _Avoid_: 术语对照表（手工散文）、词表备注、翻译记忆（泛指）。

**Linked Worktree Isolation**
: 基于 `git worktree` 为每个写任务分配独立目录与平行短分支（默认直接从主干切出，仅在存在代码依赖时堆叠）的本地并发隔离方式；在无 Cloud VM 时承担写任务沙箱职责，主工作树降级为只读集成视图。
: _Avoid_: 多分支切换、共享工作区、本地裸写。

**Hermetic Workspace**
: 显式区分共享只读输入与本树私有可写输出的工作区边界：构建产物、缓存、日志、测试数据根与临时脚本不得通过软链或默认路径回写主工作树或其他子树，执行前后主工作树 `git status` 保持不变。
: _Avoid_: 干净目录（泛指）、软链复用（仅指输入共享时）。

**Serialized Merge Queue**
: 多个并发工作树就绪后按序逐个推进主分支的串行集成门禁：每次只合入一个通过 **Required Check** 与 **Differential Verification** 的分支，后一分支在前一分支落地后再重基；本地直合仓走 CAS 快进（`--ff-only` / `update-ref`），PR 仓走远端合入后主树 `ff-only` 同步。
: _Avoid_: 批量强合、并行直推主干。

**Atomic Commit-or-Discard Hygiene**
: 每个可验证切片结束或进程退出前的工作区归零契约：推进目标的语义改动立刻提交到任务分支（暂停时打单条 `wip:` 提交），无效尝试与调试改动立刻 revert/删除，一次性产物一律写往仓外 scratch 目录，禁止留下无人认领的脏文件。
: _Avoid_: 临时留着待会再提交、靠 `git stash` 暂存脏树。

**Tracked WIP vs. Untracked Scratch Triage**
: 通过机器可读状态将主工作树与各子工作树的脏文件分为两桶的审计与回收语义：已跟踪未提交改动（`wip`，存在不可逆丢失风险，必须人工拍板或补丁迁移）与未跟踪临时杂物（`scratch`，列出路径即可安全清理），结合活跃进程与合入状态决定保留或回收。
: _Avoid_: 一把 `git clean -fd`、只看未提交数不分类型。

**Verifiable Attestation**
: 将被测对象（如 `parent` 与 `head` 提交）、验收范围（如 **Session Charter**）及原始证据产物（如 **Execution Trace Artifact** 的路径与摘要）结构化绑定的可核验凭证。与 **Outcome vs. Transcript Grading** 区分：前者是交付门禁校验的准入凭证，后者是评测框架对 Agent 产出的双层判分方法；与 **Required Check** 区分：前者证明独立验真已完成且证据完整，后者是门禁亲自重跑的确定性检查。
: _Avoid_: 口头通过、纯结论回执、自证声明、无证据 PASS。

**Ephemeral Environment**
: 为单次验收或 **Differential Verification** 按需创建、拥有独立端口、进程生命周期与数据目录、结束后自动销毁的短命运行环境；支持多槽位（如 `parent` 与 `head`）并排运行而不冲突。与 **Hermetic Workspace** 区分：后者约束工作树静态文件、构建与缓存不回写主树，前者约束运行态服务实例与外部副作用的隔离与回收。
: _Avoid_: 共享本地实例、手工停启服务、复用开发库。

**Execution Trace Artifact**
: 真实产品操作过程中采集的机器可读运行轨迹产物，包含操作步骤、前后可见状态、下游副作用读回及错误日志，供准入校验与人工审计复核。与 **Traceability Matrix** 区分：前者是一次真实运行留下的过程证据，后者是需求与检查项之间的静态映射表。
: _Avoid_: 单张终态截图、手工操作笔记、日志碎片（泛指）。

**Session Charter**
: 为探索式验收设定的有界任务章程与对应覆盖回执，明确本次验真的入口、必走主路径、重点探测的风险边界，以及最终实际覆盖项与未覆盖原因；使探索式验真可审计且防“走过场”，同时保留探索自由度。
: _Avoid_: 自由乱点、僵化脚本清单、口头说明“已测”。

**Context Poisoning**
: 过时、错误或与当前源码脱节的静态文档（如仓内 `docs/research/` 副本）进入 LLM 上下文窗口后，被模型当作真值持续推演并放大偏差的失效模式。
: _Avoid_: 上下文投毒、文档误导（泛指）。

**Context Clash**
: 同一任务上下文中存在彼此矛盾的静态文档、旧品牌/旧切片名称或与代码冲突的陈述，导致模型在相互打架的事实间摇摆的失效模式。
: _Avoid_: 上下文冲突、文档打架（泛指）。

**Context Continuity**
: 同一会话从签版到交付持有一个 MMF 的需求、隐含决定和代码现场，不经摘要交接给新会话。autopilot 的默认：不拆票的 MMF 由 MMF 线程自己实现并修复审查意见。
: _Avoid_: 把独立审查也并进同一会话（审查仍须作者/裁判分离）。

**Handoff Cost**
: 把工作交给新会话时额外付出的重读、冷启动、合入和隐含决定丢失导致的返工。拆票或并行只有在节省的墙钟大于它时才划算，worker-dispatch 的 `breakeven` 记录这笔账。
: _Avoid_: 交接开销只算 token（墙钟和返工同样计入）。

**Context Rot**
: 输入变长时模型可靠性下降的退化（Chroma 2025）。它是拆会话的合法理由之一，但退化点需在当前模型上实测，不按固定 token 阈值假设；当前模型的退化点为 Unknown。
: _Avoid_: 上下文腐烂、把 100k 预测线当成运行上限。

**Executable Specification**
: 用机器可运行形式（类型系统、自动化测试、契约脚本、BDD 场景）表达的行为与边界规格；只要实现偏离规格就会自动失败，而非静默过期。与 **Spec** 区分：Spec 是面向人类在远端 Linear 对齐范围与验收的轻量合同，**Executable Specification** 是代码仓内面向机器与 agent 的唯一实时实现真相；与 **Living Documentation** 区分：后者是从源码或运行态投影的只读审阅视图。
: _Avoid_: 可执行规格、静态设计文档、离线说明书。

**Architectural Fitness Function**
: 将架构与边界约束（如目录禁忌、依赖方向、契约校验）编码为 CI 或静态检查脚本中的确定性客观检验，属于 **Harness Engineering** 的计算型反馈传感器，用于替代散文式架构文档与独立 ADR。
: _Avoid_: 架构适应度函数、口头架构规范、散文守则。

**Design Rationale**
: 记录“为什么选择当前方案、否决了哪些真实替代方案、以及受制于哪些外部硬约束与推翻前提”的决策理由。代码表达 *what* 与 *how*，**Design Rationale** 补齐代码无法反推的 *why not*；本仓将其绑定在对应 git commit 正文（Commit-Level Rationale）或远端 Linear Issue，不再维护独立 `docs/adr/` 文件。
: _Avoid_: 设计理由、独立 ADR 文档、会议流水账。

**Evergreen Note**
: 以单一概念为单位、去项目语境、跨项目持续演进并密集互联的永久原子笔记（Permanent Note）。它是统一 Obsidian 知识库的唯一准入形态；绑定单一项目的调研摘录、排期、决策和易过期的外部报价/API 快照不得写入 Obsidian。
: _Avoid_: 常青笔记、永久原子笔记、项目调研日志、会议纪要副本。

**Proof-Carrying Change**
: 仅存活于单次变更（分支 / PR / MMF）生命周期内的机器可校验契约，同时承载 **Static Anchor**（绑定改动符号、原型入口与真实 BDD 测试函数）与 **Dynamic Execution Binding**（可执行 `Done Means` 命令）。变更合入主干前必须先通过 **Contract Crystallization** 再溶解该临时契约，使长期主干只保留可执行代码与测试，避免常驻平行规格的双写税。
: _Avoid_: 携证明变更、常驻规格副本、临时草稿文档（泛指）。

**Contract Crystallization**
: **Proof-Carrying Change** 溶解前的确定性门禁动作：将变更中所有需要跨 PR 长期生效的约束（依赖禁忌、状态不变量、业务验收场景）100% 下沉为代码内的类型、BDD 自动化测试或 **Architectural Fitness Function**，并经变异体校验有效后，才允许移除变更期临时规格文件。
: _Avoid_: 契约结晶、裸溶解、直接删规格。

**Architect / Editor Split**
: 单会话内将“代码推理与规划（Architect）”与“按计划机械落盘（Editor）”拆分给不同能力/成本模型执行的双角色模式：强模型负责读上下文、判定盈亏平衡门槛、编写切片计划与合入验真，低成本执行模型只按计划落盘。与 **Tech Lead** / **Developer** 区分：后者默认双方均为全能开发模型并按完整 Ticket 流程协作，前者服务于单会话降本增效。
: _Avoid_: 大小模型拆分、主副模型分工（泛指）。

**Low-Freedom Brief**
: 面向低自由度弱执行模型的精确切片执行合同：锁定 `base` 提交、最小 **Working Set**、精确文件级 `writable` 白名单（禁止通配符与目录模糊匹配）、先例锚点、逐文件修改步骤、显式禁止项与单条确定性 `check` 命令；合入前由脚本对越界修改执行 fail-close 硬拦截。与 **Dispatch Contract** 区分：后者面向全能 Developer 且允许中等自由度实现落地。
: _Avoid_: 超细提示词、弱模型 brief、执行说明书（泛指）。

**LLM Cascade**
: 按模型成本与能力阶梯逐级调度的机制：满足盈亏平衡门槛时优先派低成本执行模型，单切片校验失败后最多允许 1 次定向重派或沿 `fallbacks` 切换，再次失败立即熔断丢弃并升级回强模型接管。与 **Escalation Policy** 区分：后者裁决人机与总控决策权限，不负责模型成本阶梯。
: _Avoid_: 模型降级、便宜模型兜底（泛指）。

**Model Pool**
: 封装一组可互换物理模型三元组（`agent/model/effort`）及组内路由策略（顺位回退、轮换或作者/裁判异源 `different_family`）的逻辑资源池，是增删改物理模型与容灾链的唯一维护点。与 **Execution Profile** 区分：前者回答“手里有哪些档位的模型以及如何回退/异源”，后者回答“某类工作应该落到哪个能力池”；与 T3 会话分组（`group`）区分：本词条专指模型配置层的资源池，避免与会话拓扑分组撞词。
: _Avoid_: 模型分组（与 T3 会话分组撞词时）、硬编码模型列表。

**Execution Profile**
: 面向调度与派发方的逻辑能力路由入口，按正交的工作能力意图命名（如端到端工种、纯编排、低自由度执行、只读调研、二意见），底层引用 **Model Pool** 而非内联重复抄写物理模型。与调度拓扑阶段（如 `map`/`epic`/`mmf`/`dev`/`fix`）区分：拓扑阶段只管会话层级、分组与门禁，写代码的阶段须显式声明 **Execution Profile**，不得由阶段名隐式强绑规划模型。
: _Avoid_: 任务类型（混装工种、阶段与业务专题时）、角色配置（泛指）。

**Straggler**
: 在采用批合入栅栏同步的并行 **Wave** 中，因职责打包过重、复杂度倾斜或误报重试导致完工时间显著长于同波其余切片、从而主导整波总完工时长（Makespan）的拖尾切片。与 **Working Set** 互补：后者界定单切片必须同时装入上下文的最小依赖集合，**Straggler** 识别需要沿稳定 Seam 拆解的负载倾斜单元。
: _Avoid_: 慢切片、拖尾任务、巨型切片（泛指）。

**Local Action Check vs. Integration Gate**
: 并行执行中的两层验证边界：**Local Action Check** 运行于叶执行单元的隔离工作树内，只校验该切片显式声明的行为与白名单改动，不依赖正式分支名或整仓策略；**Integration Gate** 运行于集成轨道（如主任务分支批合入之后），统一承担分支命名、治理、结构与全量构建等仓库级 **Required Check**。与 **Hermetic Workspace** 互补：后者隔离可写输出目录，本词条隔离两层门禁职责，防止临时工作树触发仓库级策略误报或跳过集成兜底。
: _Avoid_: 工蜂检查、本地钩子、合入检查（混指两层时）。

**Version Skew Policy**
: 规定写入方、读取方与长期运行进程处于不同代码或格式版本时，每种组合是放行、拦截还是换新进程。本仓用于 smyw：daemon 复用前比较 `codeVersion`，落后即按原端口换新；确认文件无 `smyw-binding` 或绑定其他字节时页面与 autopilot 合入门禁同样不认。与 **Parallel Change** 区分：本词条定义共存期的规则，后者是消除共存的迁移步骤。
: _Avoid_: 兼容处理、热更新（不说清组合矩阵时）。

**Parallel Change**
: 接口或数据格式不能一次切换时，按 expand（新旧并存）、migrate（迁移所有读写方）、contract（删旧格式）三步推进，每步都可单独验证与回退。参见 https://martinfowler.com/bliki/ParallelChange.html。与 **Version Skew Policy** 区分：前者是迁移顺序，后者是迁移期间的组合规则。
: _Avoid_: 双写一阵子、过渡兼容（无删除终点时）。

**Methodology Selection**
: 分析复杂局面前先判定用哪种思维框架。`system-lens` 按三个维度（参与方 unitary/pluralist/coercive 取自 Jackson & Keys SOSM，另加 unknown 表示有分歧但无协商证据；局面 clear/complicated/complex/chaotic/confused，取自 Cynefin；问题结构 single-constraint/feedback/both/unknown）查 **Decision Table**，拒绝行在前、首条命中：一方压制分歧（coercive）、局面失控、局面不明或因果已明确时直接拒绝；参与方对问题认识不同且有愿意协商的证据（pluralist）分到 SSM，没有该证据（unknown）拒绝；其余在结构证据不足时拒绝，否则分到 TOC（`toc-causal`）、CLD 或两者。选定结果连同切换条件一起报告；它只决定用哪个框架，不替代框架本身的分析。
: _Avoid_: 框架路由（口语可用，不作术语）、元方法、多维模型思考。

**Demand Chain**
: 南添（望岳投资）讲的有序商业分析链：`三现主义 + 找差异` → `需求` → `单位比值/主要矛盾` → `三容量` → SPW → `产品力三角形` → `用户漏斗` → `定位` → `万能公式` → MVP/MHP → PMF → `有效区域/竞争优势` → `网络效应/规模效应`，估值在链后。从前往后走，首个证据确凿的断环即结论候选，后面的环不评估；由 `demand-chain` 执行，结果作为 `system-lens` 第 1 步的 structure 证据。与 **Checklist Model** 区分：Demand Chain 找断环，Checklist Model 证伪结论。
: _Avoid_: 商业模型（泛指）、需求分析（泛指）、全链路。

**Intervention Point**
: CLD 模型中 `interventions[]` 的一项：`target` 指向一个变量或回路，`leverage` 取 Meadows 杠杆列表 12（参数）到 1（超越范式）的位置，必带 `falsifiedIf`（时间窗内能推翻回路推理的可观察结果）与 `stopWhen`。10–12 级必须写 `leverageWhy`。与 TOC 的 Injection 区分：Injection 打破冲突云的假设，Intervention Point 改变回路的强度、延迟、信息流或规则。
: _Avoid_: 杠杆点（指 Meadows 列表本身时用 Leverage Points）、抓手、发力点。

**Lens**
: `system-lens` 中负责搭建案例结构的主框架，当前为 TOC（委托 `toc-causal`）、CLD 与 SSM。每案由 **Methodology Selection** 选定一个（`both` 为 CLD 后接 TOC 的固定组合），产出一句主结论 `conclusion` 供 **Checklist Model** 证伪。与 **Checklist Model** 区分：Lens 决定案例怎么建模，Checklist Model 只检查结论，不建模。
: _Avoid_: 思维框架（泛指，会把 TOC 与反演混为一谈）、视角、方法论（泛指）。

**Checklist Model**
: 来自芒格“多元思维模型格栅”的启发，在 `system-lens` 中落地为固定清单：`inversion`、`incentives`、`second-order`、`base-rate`、`margin-of-safety`。每个 Lens 记录必须逐项给出 `finding` 与 `changesConclusion`，改变结论时写 `revision`；缺项、重复或未知项由 `check` 拒绝。清单形式是本仓的落地选择，不是芒格原话。
: _Avoid_: 思维模型（泛指）、栅栏、心智模型。

**Accommodation**
: SSM（Checkland）中让持不同世界观的参与方都能接受并行动的变更，不要求达成共识。`system-lens` 中记录接受方、反对方与 `status: pending-confirmation`；模型不能把候选写成已确认。用户报告各方确认后，才能以 unitary 重新做 **Methodology Selection**，新记录用 `reroutedFrom` 指回该 SSM 版本。
: _Avoid_: 共识、方案（泛指）、妥协。

**Model-Based Testing (MBT)**
: 用极简参考模型生成合法动作序列并同步作用于模型与真实系统，在每个承诺检查点对比可观测状态，并将失败路径自动缩减（shrink）为最小可复现序列的验证方法（如 `fast-check`、Hypothesis、TanStack Oracles 领域）。与 **Bounded Exhaustive Checking** 区分：后者在声明的小边界内穷举全部状态与时序，MBT 面向状态空间更大的代码逻辑做受控随机探索与对拍。
: _Avoid_: 基于模型测试（中译混用）、手写状态机单测。

**Mutation Testing**
: 向目标源码自动注入微小语法/逻辑缺陷（**Mutant**）并重跑测试套件，以杀伤率（Mutation Score）客观衡量断言有效性的元验证方法（如 Stryker、Oracle `gaps` 检查）。与 **Mutant** 区分：**Mutant** 是单个设想缺陷实例，**Mutation Testing** 是套件级的自动化变异度量体系，用于拦截“高覆盖率但无有效断言”的假绿测试。
: _Avoid_: 变异测试（仅作口语解释）、代码覆盖率（混同）。

**Deterministic Simulation Testing (DST)**
: 将时钟、网络、并发调度、IO 与故障注入全部虚拟化并绑定单一随机种子，使整个异步或分布式系统在单进程内以确定性顺序执行并可按种子精确复现故障的验证方法（如 FoundationDB、TigerBeetle、Antithesis）。与 **Ephemeral Environment** 区分：后者隔离真实进程与端口，DST 消除运行环境的非确定性本身。
: _Avoid_: 混沌测试（泛指不可复现随机故障）、压测。

**Metamorphic Testing (MT)**
: 面向缺乏廉价精确期望输出（Oracle Problem，如复杂 UI、排序/检索、AI 输出）的场景，不直接断言单次输出的绝对值，而是验证“输入按给定规则变换后，多次输出之间是否满足必然关系（Metamorphic Relations）”的确定性判定方法。与 **Independent Oracle** 互补：有精确独立真值时用 **Independent Oracle**，无精确真值时用 **Metamorphic Testing** 替代高成本非确定性的 LLM-as-a-Judge。
: _Avoid_: 蜕变测试（仅作中文解释）、主观打分、LLM 裁判。

**Deterministic Replay**
: 将 E2E 验证拆分为“录制/修复期（允许 agent 探索交互并写入缓存）”与“验证/CI 期（严格按缓存零 LLM 确定性回放，如 `--strict-cache`）”两阶段，消除 CI 阶段大模型调用成本与非确定性波动。与 **Execution Trace Artifact** 区分：后者是单次运行留下的取证产物，**Deterministic Replay** 是把探索轨迹沉淀为可重复执行门禁的机制。
: _Avoid_: 录制回放（泛指脆弱坐标脚本）、每次跑 Agent E2E。

**Coverage-Guided Fuzzing (CGF)**
: 借助代码覆盖率插桩实时收集新触发的分支与路径，驱动语料库持续变异以钻入深层边界、解析漏洞与未处理异常的零 LLM 动态验证方法（如 libFuzzer、AFL++）。与 **Model-Based Testing (MBT)** 区分：MBT 依赖显式参考模型与动作前置条件，CGF 面向解析器、协议与边界输入以覆盖率反馈驱动无模型探索。
: _Avoid_: 模糊测试（泛指盲目随机输入）、红队测试（泛指 LLM 对抗）。

## 待确认词汇

以下内容为 Unknown。项目形成真实需求时再补充：

- 本仓是否拆分为多个 skill 仓库。
- skill 的跨机器分发方式（除 symlink 外是否需要打包）。
- skill 的对外发布边界（是否公开、是否进 marketplace）。
