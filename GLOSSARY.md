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
- **上游快照**：从第三方套件选取单个 Skill 后写入 `skills/` 的锁定版本，由 repo://skills/sync-upstream-skills/references/sources.json 记录来源、commit 与内容 hash。
- **链接依赖**：agent 目录中指向本仓 Skill 或独立单-Skill 项目 clone 的 symlink。
- **第三方 skill**：行为所有权在外部项目的 Skill；套件成员使用上游快照，独立单-Skill 项目使用链接依赖。
- **契约脚本**：skill 内被 SKILL.md 显式引用、承担确定性判定或写入的脚本（如 postmortem-contract.js）。
- **ADR**：难回退或有真实取舍的决定记录，归 repo://docs/adr/。
- **低价值测试**：保护价值抵不过运行、误报与维护成本的测试；含假绿测试、镜像测试与错配测试。
- **错配测试**：规模、环境或设施与项目当前阶段或真实运行条件不符，结论回答不了项目当前问题的测试。
- **独立预期**：检查期望值的来历，不看实现也能写出的值；由输入或动作、期望结果、来源三项组成。
- **变异体**：会让用户拿到错误结果的一个设想实现；检查能失败于它，才算能区分对错。
- **测试规范索引**：目标项目根 AGENTS.md 中以 `测试规范：` 开头的一行，列出该项目测试规范的仓内路径。
- **基线测试规范**：项目没有测试规范时，按其语言建档生成的最小测试规范。
- **Epic**：一个 MMF 装不下的目标，由多个 MMF 组成。
- **MMF**：Minimal Marketable Feature，最小可上线功能；验收、合入与上线的单位，对应一份 Spec、一个 MR、零到多张 ticket。
- **Spec**：描述一个 MMF 的合同文档，写行为、状态与验收；它不是单位。
- **ticket**：MR 分支内的执行单位；能独立检查，不要求能单独上线。
- **垂直切片**：一种切法，不是层级；MMF 是 Epic 的垂直切片，ticket 是 MMF 的垂直切片。
- **合同票**：MMF 拆票时第 1 波唯一的票，冻结 Interface 与共享写入目标，不实现行为。

- **场景**：Spec 中有独立预期和公开验收入口的业务实例。
- **实施合同**：ticket 中持久记录的场景、责任、接口承诺与完成边界。
- **派发合同**：技术负责人为一个执行片补齐基线、范围、先例和验收命令的工作约定。
- **波次**：依赖图中可同时开始的一组工作，由技术负责人协调共享写入。
- **Working Set**：一张 ticket 执行期间必须同时加载进上下文的规格、代码与测试最小集合；用于衡量局部性与上下文性价比。
- **Write-Set Disjointness**：同一波次多张并发 ticket 的写入目标互不相交，可无冲突并行开发。
- **技术负责人**：分配合同、核收各片证据并组织 MMF 验收的人。
- **开发者**：按派发合同实现并交回本片证据的人。
- **As-Built UI Baseline**：目标项目以真实源码、组件与 Design Tokens 为唯一真相源的 UI 现状基线，落点为 `DESIGN.md`（多应用仓经仓根 `AGENTS.md` 的 `设计基线：` 指针索引）。
- **Wireflow**：描述多页面、弹层（`panels[]`）与流程步骤（`flows[]`）之间触发与跳转关系的机械可校验交互连线。
- **Harness Engineering**：把约束 agent 的机制分为前馈引导（Guides）与反馈传感器（Sensors），并优先将推理型规则下沉为确定性计算型检查的工程实践。
- **Context File Ablation Study**：通过系统性移除或缩减仓库指令与 Skill 文本，在隔离条件下实测其对任务结果与推理成本净影响的消融实验。
- **Outcome vs. Transcript Grading**：把 agent 评测拆为结果判分（验证环境最终状态、diff 与产物）与轨迹审计（核查完整工具调用与实际读取文件）两层。
- **Type 1 / Type 2 Decisions**：单向门（不可逆、须人类显式确认的决定）与双向门（可逆、由 Coordinator 或执行者直接拍板并留痕的决定）。
- **Escalation Policy**：自动调度中按决策可逆性与终审门禁区分「Coordinator 自解」「有界收敛/重试」与「强制升级人类」的确定性规则集合。
- **Wake Gating**：由账本和线程快照决定何时需要父总控分诊。
- **Event Coalescing**：父总控忙时暂存信号，空闲后合并送达各 lane 的最新未消费状态。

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

**上游快照**
: 第三方套件中被本仓 Skill 实际依赖的单个 Skill 目录。上游项目拥有原始行为；本仓来源清单拥有选取路径、锁定 commit 和内容 hash。快照只经 repo://skills/sync-upstream-skills/SKILL.md 检查和更新；仓内漂移会阻断覆盖。
: _Avoid_: 整套安装、隐式 fork、手工同步副本。

**链接依赖**
: `~/.agents/skills/<name>`、`~/.claude/skills/<name>` 与 `~/.gemini/config/skills/<name>` 是指向本仓 `skills/<name>` 或独立单-Skill 项目 clone 的 symlink。新增本仓 Skill 后重跑 repo://scripts/link-skills.sh（覆盖三个目录）；完整开发链路使用 repo://scripts/install-development-workflow.sh（当前覆盖前两个目录）。
: _Avoid_: 运行时副本、目录覆盖。

**第三方 skill**
: 不归本仓所有行为的 Skill。第三方套件只选取真实依赖的成员作为上游快照；独立单-Skill 项目保留上游 clone，并用链接依赖接入。两类来源不能同时拥有同一个运行时名称。
: _Avoid_: 整套复制、来源不明副本、同名双轨。

**契约脚本**
: 被 SKILL.md 显式引用、承担确定性判定或写入的脚本。它是 skill 的实现细节，变更按 repo://docs/agents/layer-contracts.md 的 L4 对待。
: _Avoid_: 工具脚本、辅助脚本（泛指）。

**ADR**
: 难回退或有真实取舍的决定记录，归 repo://docs/adr/。普通实现选择由代码、测试和最近的 AGENTS.md 说明。
: _Avoid_: 设计文档、决策日志、备忘。

**低价值测试**
: 净保护价值为负的测试：它保护的需求、拒绝的错误实现或独有覆盖，抵不过运行、误报、阅读与维护成本。三类常见形态：**假绿测试**（相关错误实现仍能通过）、**镜像测试**（复制被测实现、字面量或映射充当预期）与**错配测试**。判断依据归目标项目测试规范与 repo://skills/test-review/references/test-heuristics.md；覆盖率或测试数量不单独决定价值。
: _Avoid_: 无意义测试、垃圾测试、多余测试（泛指）。

**错配测试**
: 低价值测试的一种：测试的规模、环境或设施与项目当前阶段或真实运行条件不符，结论回答不了项目当前的问题。子情况有三：**时机错配**（问题尚无证据需要回答，如刚启动就做 30 万点击压测）、**环境失真**（环境产出的结论无法预测真实运行，如本地单机模拟分布式）、**设施超配**（新增的测试设施无人维护或无人看结果）。环境失真与阶段无关，任何阶段都成立。项目阶段由目标项目自己声明和记忆，本词条不定义阶段。
: _Avoid_: 过度测试、超前测试、阶段错配测试（范围过窄）。

**独立预期**
: 一条验收或检查的期望值及其来历：输入或动作、期望结果、来源。合格来源包括用户确认的例子、spec 原文、外部标准或真实系统响应、历史缺陷的复现输入、手算结果，纯重构可用旧版本行为（特征测试，characterization test）；跑当前实现得到的值、从实现复制的常量和同一模型的第二次判断不算。spec 是规则，独立预期是规则在某个输入下的具体值。执行规则归 repo://skills/bdd/SKILL.md。
: _Avoid_: oracle（泛指）、预期值来源、预登记。

**变异体**
: 对被测实现做一处会让用户拿到错误结果的设想改动（mutant）。检查在变异体上失败称为杀死它；杀不死的变异体就是检查的缺口。只断言调用发生的交互断言杀不死「调用了但结果错」的变异体，需要补状态读回。与正确实现行为等价的变异体不算缺口。执行规则归 repo://skills/bdd/SKILL.md。
: _Avoid_: 错误实现（泛指）、坏实现、反例实现。

**测试规范索引**
: 目标项目根 AGENTS.md 中以 `测试规范：` 开头的单行，值为一个或多个以顿号分隔的 `repo://` 仓内路径。它是定位项目测试规范的首选入口；缺失时才回退到常见落点。路径必须落在仓内且文件存在，否则视为索引失效。
: _Avoid_: 测试规范指针（泛指）、规范配置文件。

**基线测试规范**
: 项目没有任何测试规范、且用户明确要求建档时生成的 `docs/agents/testing-standards.md`：一份与语言无关的通用正文，加上按项目语言识别出的语言节。它是项目自己的规范，生成后由该项目拥有和修改。
: _Avoid_: 默认规范、通用规范、测试模板（指生成结果时）。

**Epic**
: 一个 MMF 装不下的目标。边界测试：把需求切成两半，每半都能单独上线且单独有人愿意用，它就是多个 MMF 组成的 Epic。owner 是 repo://skills/to-epic/SKILL.md。
: _Avoid_: 大 Spec、史诗、阶段。

**MMF**
: Minimal Marketable Feature，最小可上线功能。它是验收、合入与上线的单位：一个 MMF 对应一份 Spec、一个 MR、N 张 ticket；一个上下文装得下时 N 为 0，不拆票。上限只由切分测试决定：存在一种切法让每半都能单独上线且单独有人用，它就是多个 MMF，回 `to-epic` 重切，不拆 MR；切不开就是一个 MMF，不论大小。规模用 token 尺看：MMF 的票数与拆分信号合计是重切信号，不设阈值。下限：整体自己都上不了线的需求不足一个 MMF，它是某个 MMF 里的 ticket。多个 MMF 共用的使能工作（如一次数据库迁移）单独上线没人用，作为结构票放进第一个用到它的 MMF。逐票合入 main 是例外，条件见 repo://docs/adr/0015-mmf-delivery-unit.md。
: _Avoid_: Increment、Feature、Spec（指单位时）、垂直切片（指单位时）、MVP。

**Spec**
: 描述一个 MMF 的合同文档，写行为、状态与验收。它不是单位：计数、合入与上线都按 MMF 算。owner 是 repo://skills/to-spec/SKILL.md。
: _Avoid_: Spec 候选、一 Spec 一 MR（都把 Spec 当单位）。

**ticket**
: MR 分支内的执行单位。它能独立检查，不要求能单独上线，默认不单独合入 main。拆票时每票的 token 估算叫拆分信号：超过拆分线（如 100k）就去找验收边界拆票，它不约束执行。
: _Avoid_: 一票一 MR（把 ticket 当合入单位）；token 预算、token 上限（指估算时）。

**垂直切片**
: 一种切法，不是层级。每片穿过实现一个行为所需的各层，交付一个可检查的结果，不按层或技术组件切。两层都适用：MMF 是 Epic 的垂直切片，ticket 是 MMF 的垂直切片。
: _Avoid_: 把垂直切片当成一张票或一个层级；小模块（与 Module 撞名）。

**合同票**
: MMF 拆票时第 1 波唯一的票：落地 Spec 的 Interface 签名、共享写入目标的全部变体、桩与验收夹具，不实现行为。行为票对着它冻结的签名并发开发。owner 是 repo://skills/to-tickets/SKILL.md。
: _Avoid_: walking skeleton、骨架票（指实现了核心行为、让其余票串行等待的第一张票）。

**场景**
: 需求作者通过 `to-spec` 在 Spec 的 Testing Decisions 写定前提、动作、可观察结果、独立预期来源及公开入口。同一场景可同时覆盖一个转移和相关规则，沿票与执行片保持同一标识。
: _Avoid_: Story（动机）、T/R（转移或规则）。

**实施合同**
: `to-tickets` 写入 ticket 的执行约定。它引用原场景与 Interface，写清本票负责什么、须遵守什么、怎样验收。技术负责人沿同一票号补入现场信息。
: _Avoid_: 合同票（ticket 的一种）。

**派发合同**
: `delegate-ticket` 的输出。每份绑定一张父票、一个片标识和一份基线，点明范围、先例和带预期的验收命令。同票可有多片；收齐各片证据后按原票整体结果验收。
: _Avoid_: 子票、lane（运行时调度身份）。

**波次**
: `to-tickets` 按票的依赖边排出波次。技术负责人在票内按可独立验证的结果和写入范围安排各片；执行并发数由宿主决定。
: _Avoid_: 并发数、轮次（审查或重试次数）。

**Working Set**
: 一张 ticket 执行期间必须同时驻留在上下文中的规格、相关源码、测试与验证证据的最小集合。`to-tickets` 与 `ticket-sizing` 用它权衡拆分与合并：共享同一深 Module 上下文且无关键路径加速收益的细行为合并，避免多票重复加载造成上下文抖动；超出拆分线时沿公开 Seam 切开。
: _Avoid_: 上下文大小（泛指）、token 预算、token 上限。

**Write-Set Disjointness**
: 同一波次多张并发 ticket 各自修改的文件、注册表、枚举、路由、配置键与迁移序号等写入目标互不相交。不满足时把共享部分作为最小撕裂点前移进合同票，或因真实单一写者不变量显式串行。
: _Avoid_: 文件不冲突、无重叠（泛指）。

**技术负责人**
: 结合票面与现场分派工作，处理依赖、收齐证据。业务期望有缺口时交回原决定的 owner。项目对外文档使用此称呼；Coordinator 指宿主中的协调职责。
: _Avoid_: Coordinator（指人时）。

**开发者**
: 接收一份派发合同，按其范围实现、运行聚焦检查并交回提交、结果和缺口。worker 指宿主启动的执行者，lane 指一次运行通道。
: _Avoid_: worker、lane（指人时）。

**As-Built UI Baseline**
: 目标项目以真实源码、组件与 Design Tokens 为唯一真相源的 UI 现状基线，记录在 `DESIGN.md`（单应用放仓根，多应用仓按应用目录放置并在仓根 `AGENTS.md` 以 `设计基线：repo://...` 单行指针索引）。其中引用的组件路径、Token 源文件与页面路由必须在目标仓库内可解析（零悬空引用）；改版预览以此取材，不在代码外维护脱离源码的高保真母稿。
: _Avoid_: UI 母稿、Figma 母稿、静态设计稿、设计基线副本。

**Wireflow**
: 预览方案中描述页面、弹层（`panels[]` 的 `from` / `fromSelector` / `parent`）与流程步骤（`flows[].steps[]` 的 `page` / `target`）之间触发与联动关系的机械可校验交互连线。多页面或含弹层方案由 `smyw --check` 与 `spec-preview build` 强制校验无悬空、无环且不可省略。
: _Avoid_: 线框图、页面跳转草图、手绘连线。

**Harness Engineering**
: 围绕编码 agent 构建外层约束与反馈系统的工程实践：区分事前引导的前馈控制（Guides）与事后纠偏的反馈传感器（Sensors），并尽量将依赖模型自觉的推理型（Inferential）规则下沉为由代码确定性执行的计算型（Computational）检查（类型、lint、契约脚本、hook 与测试）。
: _Avoid_: Prompt 工程（泛指）、规则堆砌、外挂脚本（泛指）。

**Context File Ablation Study**
: 在除待测指令/Skill 文本外其余条件完全一致的隔离环境中，对比多组上下文配置（如全量、仅领域、极简根指令）的任务通过率、盲评质量与推理成本，并按实验前预注册的裁决规则淘汰无效或有害文本的实证实验。
: _Avoid_: 体感评估、单次试跑、事后改门槛。

**Outcome vs. Transcript Grading**
: 将 agent 评测拆分为两个独立层面：Outcome Grading 只检查环境最终状态（git diff、构建产物、确定性探针测试与脱敏盲评），不轻信 agent 口头结论；Transcript Grading 审计完整工具调用与文件读取轨迹，识别未打开文档、泄露通道与失败归因。
: _Avoid_: 只看最终回复打分、把轨迹当结果。

**Type 1 / Type 2 Decisions**
: 按可逆性划分的两类决策。**Type 1（单向门）**指不可逆或高回退成本、须人类显式确认的决定，如删除数据、强推共享分支、修改已批 Epic 意图/边界、外部发布以及 MMF 的 Spec 开发放行与 PR/MR 合入终审；**Type 2（双向门）**指可逆、低成本可事后纠偏的决定，如 MMF 编写 Spec 期间的设计取舍、测试 Seam 选择、常规重试与调度异常，默认由 Coordinator 或执行者直接拍板并留痕，禁止阻塞人类。
: _Avoid_: 高风险/低风险决策（泛指）、重要/不重要决定。

**Escalation Policy**
: 自动调度中区分「Coordinator 自解」「有界收敛/重试」与「强制升级人类」的确定性规则集合。以 Type 1 / Type 2 Decisions 的可逆性分类与终审门禁为唯一升级依据，拒绝将 Type 2 决策上交阻塞人类；实现上由 `t3code-autopilot` 契约脚本与测试守门。
: _Avoid_: 告警规则、人工介入流程（泛指）。

**Wake Gating**
: 父总控的分诊信号来自未消费的显式交接、未决提问或异常兜底。静止超时要求线程自身空闲且没有活跃下级。等待下级和普通进度变更保持静默。
: _Avoid_: 心跳、状态变更通知（泛指）。

**Event Coalescing**
: 父总控忙时由哨兵暂存待发变化，空闲后将各 lane 的最新未消费状态合为一次交付。每条 lane 以单调序号确认交接，新交接覆盖该 lane 旧交接，低于或等于已确认序号的交接退出巡检。
: _Avoid_: 消息队列、批量重放。

## 待确认词汇

以下内容为 Unknown。项目形成真实需求时再补充：

- 本仓是否拆分为多个 skill 仓库。
- skill 的跨机器分发方式（除 symlink 外是否需要打包）。
- skill 的对外发布边界（是否公开、是否进 marketplace）。
