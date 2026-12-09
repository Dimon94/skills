# A · 用行为场景拆票、按合同开发（my-skills）

**整体交付顺序**

| MMF | 实施顺序 | 放行证据 |
| --- | --- | --- |
| A · my-skills | [A01 合同 → A02 场景与票面、A03 执行与验收](2026-11-20-skill-delivery-tickets.md) | 正常 Skill 入口走通同一条用户场景，有合入版本、实施合同、派发合同和 MMF 验收记录 |
| B · delivery-pipeline | [调度 Spec](2026-11-20-dispatch-brief-spec.md) 与 [B01 接口 → B02 执行、B03 配置](2026-11-20-dispatch-brief-tickets.md) | 真实 Driver 和 MyGo 消费 A 的合同；可配置预算，实际收取合格提交，整体行为通过审查 |

下文是 MMF A 的 Spec。两仓分别审查、合入和验收，B 的全部实施在 A 放行后开始。

## Problem Statement

Spec 中已经选定 Interface 和验收入口，一张行为票却可以只写“实现停止”和一个编号。开发者仍要通读整份 Spec，猜测“停止”是否包含保存部分结果、重试、清理数据。当前 implement 又要求每片调用 tdd、结束前全量测试和双轴审查。多张票各自做一次，仍可能漏掉真正的用户结果。即使下游能精确控制并发和轮次，也只会更快地执行一份含糊的票。

## Solution

本 MMF 让维护者只用本仓已安装的 Skill，就能从一份 Spec 拆出可执行的行为票，委派开发者，并在 MMF 层按原场景验收。先以真实样例走通这条链，再交给 B《按派发合同执行 ticket》自动化。MMF A 自身可单独上线，B 的开工证据是 A 已合入且能通过常规 Skill 入口产出下述样例。

拟用 `bdd` 承载行为驱动开发，用自有 Skill `delegate-ticket` 承载票的执行委派。名称随本计划审定。每张行为票写成持久的**实施合同**；委派时补入当前基线、可写路径、只读先例及一条验收命令，得到**派发合同**。这一补全保留原场景和期望。默认一票一份派发合同，大票可按独立结果生成多份，每份仍回指原票。并发数由下游配置单独决定。

## Business Flow

```mermaid
stateDiagram-v2
    state "待举例" as draft
    state "场景已定" as specified
    state "票已就绪" as ticketed
    state "可委派" as prepared
    state "待补决定" as missing
    state "已交回证据" as delivered
    state "整体验收通过" as verified
    [*] --> draft
    draft --> specified: T1 确定场景、独立预期与公开入口
    specified --> ticketed: T2 分配场景与合同责任
    ticketed --> prepared: T3 结合基线生成派发合同
    ticketed --> missing: T4 场景缺失、含糊或有冲突
    missing --> ticketed: T5 按原决定补齐或取得新裁决
    prepared --> delivered: T6 开发者交回局部证据
    delivered --> verified: T7 在集成结果上对账并通过审查
    delivered --> missing: T8 整体结果与场景不符
```

- R1 每个业务场景有可追溯的前提、动作、可观察结果和独立预期来源。一个场景可同时检查一个转移及相关不变量。
- R2 每条 T/R 在规划侧恰有一个 ticket 负责；`Respects` 只表达必须遵守的约束。摘录或拆片均须保持 Spec 中的条件、结果和 Interface 承诺。
- R3 同一票的多份派发合同合在一起覆盖其交付结果。共享写入先协调；合同遗漏、互相矛盾或需要新增业务决定时显式交回。
- R4 执行片只做合同要求的改动与聚焦检查。MMF 负责跨票 E2E、消融、全量验证和 Standards/Spec 审查。同一行为已有有效证据可复用；金额、权限、去重和并发等关键规则仍有能拒绝错误实现的检查。

## User Stories

1. 作为需求作者，我要说明用户的前提、动作和看到的结果，让开发者无需从实现猜期望。
2. 作为拆票者，我要从已批准的场景生成详细的票，保留状态转移、失败条件和需遵守的规则。
3. 作为交付负责人，我要用同一张票指挥一个或多个开发者，知道每份工作覆盖什么、还缺什么。
4. 作为开发者，我只需读本片的合同和指定先例即可开工；越出业务边界时能向负责人指出具体缺项。
5. 作为维护者，我要从常用入口找到 BDD 流程，保留缺陷复现与风险检查，同时消掉每片重复的整体验收。
6. 作为审查者，我要在同一集成基线上看到全部场景的证据，能发现被两张局部绿票共同漏掉的行为。
7. 作为自动化接入方，我要读取本仓发布的合同格式和用例，避免重新解释业务要求。

## Implementation Decisions

下列 TypeScript 签名描述文档及工具之间必须遵守的 Interface。实现优先沿用 Markdown 和现有 Node 检查器；签名不要求引入新服务。

**BDD 与 to-spec。** 场景写入 Spec 的 Testing Decisions，Business Flow 继续拥有 T/R 定义；Stories 解释用户动机。用同一个场景标识连接它们。新 `bdd` 取代 `tdd` 的运行时职责，独立预期、最小缺陷复现和按风险选测试层继续适用。既有测试已经区分两种业务结果时，直接引用该测试。结构改动可由同一公开入口证明行为保持。

Owns: draft, specified, T1, R1

```ts
type Scenario = { id: string; covers: string[]; given: string; when: string; then: string; source: string; seam: string };
declare function checkSpec(text: string): Finding[];
```

Seam 为正式 Spec 检查入口和可读的场景表。删除 `bdd` 后，规划和实施要分别解释什么叫独立预期、何时增加测试，故用一个自有入口维护该约定。

**to-tickets。** 实施合同归 ticket。原有 Parent、Repo、Kind、Owns、Respects、Stories、Modules、Blocked by 字段继续服务 tracker 与检查器。正文新增本票场景、涉及的 Interface/Ensures、动作与期望、允许的业务增量和完成边界。已有合同票只冻结共享形状和场景入口；只为证明合同可调用保留最小夹具。对行为的检查由其唯一负责人承接。

Owns: ticketed, T2, R2

```ts
declare function checkTickets(spec: string, tickets: string): Finding[];
```

Seam 为现有票检查器与发布后读回正文。用编号、覆盖、引用和字段核对防止丢项；同一编号下自然语言改变了业务含义，通过对照原场景的人审或 Spec 轴确认。旧票原标识和依赖继续可读，已认领票沿原合同交付，新派发遇到输入缺口明确返回缺项。

**delegate-ticket（执行委派）。** 自有 Skill 将 bees 的按合同拆分、逐份 brief、波次和回收方法适配为本项目工作语言。主责称“技术负责人”，承担已有 Coordinator 的设计与委派职责；实施者称“开发者”，对应执行 worker；工作产物沿用 ticket、派发合同、波次。这是项目用语，Scrum 本身没有定义这两种上下级角色。`GLOSSARY` 记录概念和边界；历史来源保留 bees 名称。继承项目约定用既有指针，不复制第三方手册、CLI 或 provider 配置。独立使用时可根据用户的委派授权调用宿主执行者；自动化时响应 Driver 给出的 Action，由 transport 执行启动与回收。

Owns: prepared, missing, T3–T5, R3

```ts
declare function prepare(ticket: Ticket, scenarios: Scenario[], base: Revision): Brief[] | MissingDecision;
```

Ensures: 每片有父票、片标识、场景引用、目标、基线、可写文件、先读先例、一条带预期结果的验收命令、明确的范围。需要拆时先找能独立验证且可隔离写入的结果；依赖的部分放在后续波次。各片回执归同一张票，保留 T/R 的票级唯一归属。缺少用户语义时写出待裁决项。若删除这个 Skill，每个宿主都要独立设计同一份 brief，故它有独立 owner。公开 Seam 是调用该 Skill 后取得的一组合同或一份缺项清单。

**implement 与 code-review。** 收到派发合同时，按场景实现并交回基线、提交、命令、结果和缺口。以 Spec/MMF 为入口时，汇总每个场景的独立预期和证据，针对新接线跑 E2E、对新增抽象做消融、运行全量门禁，再调用 code-review 做一次整体双轴审查。缺陷允许先红后绿；每新增一条测试都要能说明它能拒绝哪个已有证据拒绝不了的错误。

Owns: delivered, verified, T6–T8, R4

```ts
declare function implement(input: Brief | MmfPlan): SliceEvidence | MmfVerdict;
```

Seam 为已有 implement 入口及 code-review 的 fixed point。形状取舍：若每个 ticket 另写一套完整测试设计，Spec 改一条例外就要多处同步。选用 Spec 场景为权威、票继承、派发时补现场，业务变更只回到原决定修改。

## Testing Decisions

贯穿样例：给定一个已产生部分结果的回合，用户请求停止后，能看到回合已停止且先前结果仍可读。实际受支持的失败分支由 Spec 给定。对“重复停止”是否另有业务承诺，开发者不能自行补写。下列用例从正式 Skill 入口产出文档并检查产物。

| 验收 | 输入与可观察证据 |
| --- | --- |
| T1、R1 | 从该需求生成场景，检查“先前结果仍可读”及其来源。删掉此期望或改为“停止函数返回成功”应在场景审核失败。 |
| T2、R2 | 拆票后读回 tracker 格式正文，同时核对 `Owns` 和场景引用。构造漏归属、双归属、仅 `Respects` 的反例，检查器报错；去掉部分结果条件的票在语义对账中被拒绝。 |
| T3、R3 | 单票先走一份合同，再用含两条独立结果的样例产生两份。检查先例、可写范围、验收命令和合计覆盖；两个片都缺同一结果时整票不可完成。 |
| T4、T5 | 给出缺失先例或冲突期望的输入，得到带票号和缺项的回执；补齐同一票后重新生成，仍引用原场景。 |
| T6、R4 | 在任务分支完成单片，只交回相应证据。已有检查足以证明结果时，交回中新增测试为零。缺陷用同一输入展示复现与修复；高风险 R 的证据应拒绝相应错误。 |
| T7、T8、R4 | 在一次 MMF 审查中把局部已绿但集成后丢失部分结果的实现判为失败；修复后通过。核对整票无需重复触发同一套消融、E2E 和双轴审查。 |

发布验收以同一份样例穿过 `to-spec → to-tickets → delegate-ticket → implement → code-review` 为 Seam。自动化调度、资源限额及重放的并发性质由 B 验收。此处为草稿验收设计，运行证据随实施产生。

## Dependencies

Repo: my-skills

Blocked by: 无。使用既有 Skill 入口和样例工作树即可独立验收。

Blocks: B《按派发合同执行 ticket》（开工）。解除证据为本 MMF 的合入版本、可发现的 `bdd` 与 `delegate-ticket`、一份可核验的 Spec/票/派发合同及局部和整体验收回执。

## Out of Scope

模型路由、MyGo 设置、持久 registry、自动名额控制与重派归 MMF B。真实技能发布、代码实施和远程建票属于后续执行。

## Further Notes

草稿验收基线是 my-skills 的 f73d200。本仓现有 tdd、implement、dimon-mode 缺陷流程、术语表、上游改编清单、模块地图与开发工作流安装入口都涉及迁移。检查器需要覆盖新旧输入；历史 ADR 和上游引用按历史事实保留。专属 Skill 的 canonical source 归 my-skills，运行时通过现有链接安装。两仓各有自己的 Spec、MR 和验收，整项目在 B 实际消费 A 的交付物后完成。
