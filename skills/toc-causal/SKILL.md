---
name: toc-causal
description: 用高德拉特约束理论（TOC）顾问式引导、画布内可视化追问、因果树、冲突云与 POOGI 约束闭环拆解商业/业务瓶颈，提供 Agent 专用 CLI、零交叉白话交互画布与仓外按项目分区版本化知识库。用于用户显式调用 /toc-causal 或 $toc-causal。
disable-model-invocation: true
---

# toc-causal — 高德拉特顾问式 TOC 因果诊断与 POOGI 工作台

只在用户显式调用时执行。

**先核对目标、原件和授权。** 初诊、定稿前和复诊共用[独立分析与交叉证伪](references/toc-rules.md#独立分析与交叉证伪)规则。只查事实就按出处和适用范围直接答。只读问答不启动下方建图、发题、冻结或复诊写入。需要取舍时，主顾问依据反证修正本次建议，白话给出一份可选建议或暂缓说明，经营者不用审稿或投票。见[隔离验收](references/verification.md#独立分析与交叉证伪隔离验收)。

底层按高德拉特 TOC 完整链路（全貌与 Throughput 测绘 → 3-Cloud 隐含假设收敛 → CRT ≥70% 痛点覆盖验真 → 5FS 榨干/迁就/破局与 NBR 修剪 → POOGI 纪元闭环）推进；**表层把用户当纯业务人员，全程用白话与可视化画布沟通，不要求用户懂 TOC 阶段或术语**。

## 入口分流：最小证伪验证与行动建议

面对一般经营分歧（核对旧账只是其中一例），经营者需要决定**值不值得验证、先做哪项可停止的最小比较、停掉或降速什么工作、何时停止以及不同结果怎么做**时——包括首问同时要求「先核实主张 + 再设计验证/行动」的情形——**直接走本分流，不要因“尚未先拿到核对结论”落入下方建图写流程**，不新增命令、实验台、独立报告或图谱状态字段，**不代作决定，不执行投放、调钱、调人或停业务**：

- **先只读核查再给行动**：先查已有材料、图谱、可用空档与约束，给出止损边界与下一步；复用原始材料核对产出而不重做其完整溯源流程，也不写入或污染原案例与图谱。结果不改变行动或已有合格结论时直接说明并停止。
- **聚焦能改变选择的最小比较**：只有限定为「该批/该做法本身是否回本」时才排除仅反映方案间相对差的信号；若原命题是两方案择优则可比较相对差。优先少花钱、少占瓶颈时间、随时可停的办法；到期、达到已批时间/资源/经费上限（不等新增开支）、触及业务底线或对照失效中最早一项即停，缺失依据或授权的条件保持 `Unknown`。
- **问答与合同指针**：未收悉的新回答走 `inbox` / `ack`，复诊重查已 `ack` 回答须读 `question list`；事实题不给推荐与预选（无中立展示能力时不发画布事实题），取舍题给互斥选项并解释推荐理由。完整状态流转、推演规则（R1–R5）与更正撤回细则见 [references/toc-rules.md](references/toc-rules.md)「最小证伪验证与行动建议」节；隔离验收场景（S1–S8）见 [references/verification.md](references/verification.md)「最小证伪验证与行动建议隔离验收」节。

**铁律（保护上下文、仓库隔离与可视化优先）**：
- 全程通过 `node <skill_dir>/scripts/cli.mjs` 读写图谱与知识库，不读取全量 JSON，不修改前端代码；完整命令以 `cli.mjs --help` 为唯一真相源。
- **润物细无声地运用 `grill-with-docs` 能力**：凡是仓库、文档、数据或历史纪元里查得到的事实，Agent 自己查证并标 `verified`；只把“隐含政策假设、底线取舍、未说出口的业务现状”按 `grilling` Frontier 轮次做成**画布追问卡片（`cli.mjs question add`）**交给用户在 HTML 里点选确认，避免纯文本空对空。仅在需要沉淀跨团队实体/边界时按需配合 `domain-modeling`。
- 历史现状图与过程版本全部存放在**仓外按项目分区知识库**，不污染业务代码仓。TOC 推演细则、3-Cloud 收敛与 5FS 追问见 [references/toc-rules.md](references/toc-rules.md)。

## 入口分流：原始材料核对（只读）

当经营者要求依据原始材料核对图内或外部的关键因果/盈利主张（如判断竞品买量能否证明盈利或能否照搬）时，**直接走本只读路径，不进入下方「工作流」写流程**（不执行 `kb init`、不落 `verified`、不执行 `question add` / `ack` / 改图或写知识库）：

- **一次完整白话回答**：即使经营者首次只问能否照搬或是否可信，**第一次回答**就必须按序交付全部要点，不留到二次追问：
  1. **决策边界**：先给当前能做什么、暂缓什么；
  2. **溯源与分层判断**：列明出处、原话、适用范围，保留材料原有成本口径，区分事实、盈利、归因与可复制性；
  3. **竞争解释比较**：给出同一事实兼容的有根据竞争解释、已出现的实际反证（无则如实说尚未发现）、各自相反预测与推翻条件；竞争解释、预测、推翻条件与补证更新必须沿用同一命题口径（区分「是否覆盖成本」的 `≥ 0` 对 `< 0` 与「有无正贡献」的 `> 0` 对 `≤ 0`，`0` 同时反驳未回本与有正贡献，不混用两个问题的互补条件）；
  4. **首选区分性观测**：优先指出一项与原命题比较基准一致、最能区分解释的现有可比观测及原因（核对某批投放/做法自身能否回本看其相对无该投放的新增净回款减该批全部对应新增成本，获客、履约等只扣一次，仅有与另一方案的相对差时保持 `Unknown`；仅当原问题比较两个方案时才用方案间相对差；说明为何现有信号办不到，不借此设计试验流程或预算编排）。
  若连可靠对象、出处或材料都缺失，仍按命题写 `Unknown`，不臆造解释或观测；不向用户输出内部状态名、转移箭头或 `T/R` 编号。
- **纯外部材料**：直接基于原始材料核对，无需初始化知识库或建图。
- **图内材料取证**：仅运行只读命令（`cli.mjs status`、`cli.mjs inspect`、`cli.mjs inbox`、`cli.mjs question list`，后者用于取回已关闭追问的已有回答）并**优先读取已有导出文件**；**禁止**无 `--out` 的默认 `cli.mjs export`，仓外显式 `--out` 与只读保全细则见 [references/toc-rules.md](references/toc-rules.md) 第 6 节 R5。
- **交互与边界**：沿用原版「顾问追问」布局与操作，直接沿用已有回答和原卡片接收补充材料，不因重读新增问题，不改现有建图、追问与复诊流程。
- **规则与验收**：判断状态、溯源与竞争假设审查细则见 [references/toc-rules.md](references/toc-rules.md) 第 6 节；隔离验收案例 S1–S6 见 [references/verification.md](references/verification.md) 第 5 节。

## 工作流

1. **检查仓外知识库配置与项目现状（首次必问、一次配置终身复用）**：
   - 运行 `cli.mjs kb config`。若返回 `UNCONFIGURED`，先问用户的知识库目录，拿到后执行 `cli.mjs kb config --set <路径>`。
   - 运行 `cli.mjs kb status <project>`；项目不存在则 `cli.mjs kb init <project> --title <标题> --goal <终局目标>`。用 `cli.mjs kb draft-path <project>` 拿到活跃草稿 `<file>`；已有草稿先跑 `cli.mjs status <file>` 与 `cli.mjs inbox <file>`。
   - 复诊时用 `cli.mjs kb list <project> --epoch <id>` 按提交顺序查看该纪元每次验真的时间、结论、证据和备注。旧纪元只读。对当前纪元运行 `cli.mjs kb verify <project> --epoch <id> --outcome <resolved|unresolved> --evidence <真实结果>`。同一结论和证据再次出现时，用 `--note <观察期>` 区分新一轮。
   - 保存中断、写入竞争或回执丢失时，按原纪元和原参数重试。结论、证据和备注相同的观察只记一次，比较时忽略证据和备注的首尾空白。旧资料只能查到当时留下的记录，缺失的观察标为 Unknown。
   - 只补录标题可继续验真。所有纪元的冻结图均只读，补证用 `kb draft-path` 返回的草稿。遇到草稿冲突，保留现场，用 `status`、`inspect` 和 `inbox` 核对新增材料，先向用户说明差异。不要用冻结图覆盖草稿或删除提交凭据。
2. **先铺全貌草图 + 挂出画布追问，让瓶颈自然现形**（详见 [references/toc-rules.md](references/toc-rules.md)）：
   - 先自查已有资料，用 `node add` / `edge add` 搭出已知痛点（`ude`）与因果草图。只把查不到且会改变下一步的 1–3 个问题按[出题规则与示例](references/toc-rules.md#2-画布追问)挂到画布上。核实事实时不暗示答案，经营取舍时在题干说明建议和理由。两类题都不预选、不代选。用户从原顶栏「顾问追问」打开右侧卡片作答。
   - 联合关系前提失效影响行动时，按 [references/toc-rules.md](references/toc-rules.md) §2.1–2.4 先查证与合问，仅在确有行动取舍时挂入原追问卡片。
   - 随多轮问答逐步收敛出核心冲突云（`cloud set` + `cloud add-assumption`）、唯一核心卡点（标注 `--constraint-type policy|physical`）与破局动作（`injection`，写明 `--subordinate` 停做/降速清单）及潜在风险（`nbr`）。
   - 仅附带真实来源的节点标 `--status verified`；被证伪路径标 `--status refuted` 折叠留痕；无争议子链用 `group add ... --collapsed` 收起。
   - 草稿期用 `check <file>` 检查格式，用 `status <file>` 或画布图例「看依据」核对痛点。格式通过仍可能缺少定稿条件。按[痛点依据与定稿](references/toc-rules.md#痛点依据与定稿)区分节点材料和因果证据，确认材料能支持这段解释后，才在目标节点上用 `evidence add` 的 `--supports-edge` 标明边号。
3. **自动打开画布并发图到会话**：
   - 每次更新后执行：
     1. `cli.mjs serve <file> --daemon --open`（自动打开网页，默认居中适应；有未答追问时顶栏亮起「顾问追问」按钮，用户点选后可一键复制回答发回）；
     2. `cli.mjs snapshot <file>`（生成零交叉高清 PNG），用 Markdown `![因果图](<绝对路径>)` 发到会话。
4. **消费回答与批注并热更新迭代**：
   - 用 `cli.mjs inbox <file>` 读回本人保存的回答、补充和未读批注。推荐不能当作回答或核实依据。原答可用 `cli.mjs question list <file>` 回查。
     - **未读批注与常规追问**：逐条更新图谱后再执行 `cli.mjs ack <file> <annId|qId>`；
     - **联合前提失效后的行动取舍题**：按 [references/toc-rules.md](references/toc-rules.md) §2.3 核对最新有效回答（含改选、补充或自填），查证并向用户反馈结果、数据缺口或下一步后再执行 `cli.mjs ack <file> <qId>`（过时题先解释变化再关闭）。
   - 更新后重跑 `serve --daemon --open` 与 `snapshot` 发新版本截图。
5. **锁定约束、冻结现状基线（Reality Epoch）并收尾**：
   - 先和用户确认核心卡点、破局动作、停做或降速安排与验收标准。没有痛点先补录。有痛点但结构覆盖低于 70% 时，确属独立问题才用 `--force-reason` 写明理由。
   - 运行 `cli.mjs kb freeze <project> --solution <方案> --criteria <验收标准>`。拒绝时按提示修正草稿再试。成功后核对基线编号和待核项，再运行 `cli.mjs stop <file>`。定稿只保存当时判断，经营结果留待复诊。
6. **定稿复盘与 Skill 自进化闭环**：
   - 冻结完成后，自动按 `retro` 复盘本次原始沟通、追问质量、被推翻假设与编排失误，提炼可沉淀进 `toc-causal` 的改进提案等用户批准；若发现需固化为硬检查的重复失误，收口点名请用户运行 `/correct`。

## 验真检查

[验证清单](references/verification.md)列出[按图判定](scripts/lib.mjs)、[纪元读写](scripts/kb.mjs)与[项目文件写入](scripts/project-files.mjs)的隔离回归入口。
