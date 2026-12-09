# B · 按派发合同执行 ticket（delivery-pipeline）

本 Spec 接在 [A · 用行为场景拆票、按合同开发](2026-11-20-skill-delivery-spec.md) 的验收之后。

## Problem Statement

交付负责人在 Spec 里定了行为和验收条件，执行模型接到 ticket 时却要重新读整份设计，自己决定改哪些文件、参考哪个实现、做到什么程度。两名执行者可能对同一张票作出相反判断：一个顺手重构相邻模块、补一套测试，另一个只改正常路径就报完成。Coordinator 到回收时才发现差异。操作者也缺少一个能在 MyGo 调整并发数和单次轮数的入口。

## Solution

将上游 `delegate-ticket` 接入现有 Driver。用户从 MyGo 或 setup 设定执行预算，Coordinator 按已就绪 ticket 和当前代码准备派发合同。执行者在独立 Execution Worktree 里读取指定先例，只承担合同列出的行为。Coordinator 能看到哪些提交通过验收、哪些越界、哪次重派已耗尽，并沿现有 Integration 入口收取合格提交。

发布判断：单独交付时，操作者可以从设置预算走到收取第一份经过检查的提交。拆开发布，只有配置的一半没有执行者消费，只有执行的一半缺少本需求约定的用户配置入口。两部分可以分支验证，共用一次 MMF 验收和合入。

## Business Flow

图中的运行状态属于一次派发合同。配置拥有独立生命周期，保存时无需等现有工作结束。

```mermaid
stateDiagram-v2
    state "等待派发" as queued
    state "合同已就绪" as ready
    state "执行中" as running
    state "待检查提交" as submitted
    state "可进入集成" as accepted
    state "交回负责人" as returned
    state "可用配置" as settings
    [*] --> queued
    queued --> ready: T1 合同完整且基线可定位
    queued --> returned: T2 合同缺少必要证据
    ready --> running: T3 获得执行名额并固定预算
    running --> submitted: T4 执行结束且分支有新提交
    running --> ready: T5 首次无提交，保留现场再派一次
    running --> returned: T6 重派仍无提交
    submitted --> accepted: T7 范围和验收命令均通过
    submitted --> returned: T8 提交越界或验收失败
    [*] --> settings: T9 读取已有配置或迁移旧版
    settings --> settings: T10 保存合法修改并读回
    settings --> settings: T11 拒绝非法修改并保留原值
```

- R1 每份合同绑定一个 ticket、一份基线、明确的写入范围和一条验收命令。同波并行合同的写入范围互斥。
- R2 进入集成须有可验证的新提交、非空且合规的净变更和成功的验收。执行者的自述不能使上述任一检查通过。
- R3 同一合同最多自动重派一次。重复结束信号、Coordinator 重启和重复回收不能多启动执行者或重复交付。
- R4 同一交付运行中的活跃执行者数受并发上限约束。每次启动均执行轮次上限，同时沿用所选任务角色的模型、effort 与回退约定。
- R5 MyGo 与 setup 共用一份 Worker Task Configuration。迁移只补执行预算，保留已有角色、模式与审查配置。

## User Stories

1. 作为 Coordinator，我要从 ticket 找到它负责的 T/R 和当前基线上的先例，以便写出执行者能直接照做的合同。
2. 作为执行者，我要知道可改文件、可参考文件和完成条件，以便在短上下文中交付这一票。
3. 作为交付负责人，我要缺少范围或验收依据的票在启动前退回，以便补齐设计。
4. 作为操作者，我要同时运行多张互不干扰的票，并控制每次执行的轮数。
5. 作为维护者，我要看到真实提交、实际改动与验收结果，以便决定哪份提交可进入集成。
6. 作为 Coordinator，我要第一次无提交时沿用原工作树续做，第二次仍无提交时接手现场。
7. 作为恢复运行的操作者，我要重复信号得到同一结果，以免重复派发或合入。
8. 作为已有用户，我要旧配置继续可用，并在保存新版时保留自己的模型选择。
9. 作为 MyGo 用户，我要在当前配置界面看到并改动两个执行预算，重新打开后仍看到保存值。
10. 作为 setup 用户，我要知道两个值的单位、默认值与生效时点，错误输入有可定位的原因。

## Implementation Decisions

**Coordinator 与 Dispatch Handoff**

Owns: queued, ready, T1, T2, R1

Coordinator 在收到 Driver 的 dispatch Action 时按已安装的 owner Skill 解析 `delegate-ticket`，带入上游 Spec 场景、票面实施合同和当前基线，消费它返回的派发合同或缺项清单。合同模板和场景解释归 my-skills；本仓负责验证输入、冻结运行身份及预算。缺项沿现有 judge 或 Halt 原因交回。执行者取得合同和必要先例；规划侧保留完整 Spec。合同是原派发包的执行内容，工作树、分支、基线沿用原派发身份。与额外维护子票队列相比，每份可重放合同都保留父票、片标识与场景引用。单片走既有路径；同一票出现多份时，Driver 按已审核的集合认领名额、逐片检查并串行 fan-in，所有必需片及票级检查通过才解除下游依赖。恢复时按原集合对账。删除合同，执行者就要自行重做范围和验收决定。

```python
@dataclass(frozen=True)
class Brief:  # 上游合同的只读视图
    ticket: str
    slice_id: str
    scenarios: tuple[str, ...]
    base: str
    title: str
    goal: str
    owns: tuple[str, ...]
    writable: tuple[str, ...]
    read_first: tuple[str, ...]
    check: tuple[str, ...]
    exclusions: tuple[str, ...]

def validate_brief(brief: Brief, active: Sequence[Brief]) -> None: ...
```

Ensures: 文件使用相对仓库根的精确路径。新建文件可以列入 writable。拒绝空集合、越出工作树的路径和无法定位的先例。合同票可用冻结的 Interface 作为目标，允许没有行为编号。验收取项目已经定义的命令及参数。单条命令可以是现有测试入口。基线失效或合同不完整时返回缺项；与活跃票争写时排队。Seam 为现有派发包和派发入口。

**Driver、执行者与 Lane Terminal Signal**

Owns: running, submitted, accepted, returned, T3–T8, R2–R4

Participants: Worker Task Configuration 提供已校验的执行预算。执行者启动入口落实轮次限制，Driver 持有执行名额和回收决定。

```python
@dataclass(frozen=True)
class Attempt:
    handoff_id: str
    number: Literal[1, 2]
    base: str
    branch: str
    worktree: str

def launch(brief: Brief, attempt: Attempt, plan: DispatchModel, limits: DispatchLimits) -> None: ...
def collect(brief: Brief, attempt: Attempt, head: str) -> Literal['accept', 'retry', 'return']: ...
```

Ensures: 启动前在现有 lane registry 认领名额和 attempt。一个活跃合同只有一个写者。采用受限 pi 执行者定义，关闭技能继承，仅开放读、定位、定点编辑、运行验收与本地 Git 所需工具。工具白名单限制工具种类，回收检查实际改动范围。启动适配器必须能落实轮限并报告结束；能力不足交回 Coordinator。基础指令要求先读先例，只改指定文件，按合同要求增补测试，运行验收，显式暂存并提交，最后十行内汇报变更、未完成项和风险。模型选择复用 Dispatch Model。摘要写入交付工件；transport 的终态回执保持现有单行 Lane Terminal Signal。人工 Plan Review 与 Merge Review 仍由 Driver 触发。whole-change testing 与 review 消费 A 的行为场景及局部证据，在 MMF 集成基线上做消融、E2E、全量门禁和双轴审查。

回收按固定顺序读取原基线、目标分支和工作树。分支不可验证或已偏离基线时保留现场并退回。首次无新提交释放名额，记录重派次数，提示执行者先运行 `git status`，在同一工作树续做。第二次无提交终止。存在新提交时检查基线至 HEAD 的净变更，包括新增、删除和改名前后的路径；空变更、额外的未提交改动或越界均交回。对确定的提交运行合同验收，记录退出状态及 HEAD，仅将通过的 SHA 交给 Integration。重复信号按合同、attempt 与 SHA 读取既有结果。Seam 为 Driver 的派发与回收入口；真实临时 Git 仓库提供提交证据。

**Worker Task Configuration、MyGo 与 setup**

Owns: settings, T9–T11, R5

Participants: Driver 在新派发时消费同一配置的快照。

```python
class DispatchLimits(TypedDict):
    parallel: int
    max_turns: int

def read_limits(config: WorkerTaskConfiguration) -> DispatchLimits: ...
def apply_limits(config: WorkerTaskConfiguration, limits: DispatchLimits) -> WorkerTaskConfiguration: ...
```

Ensures: R4、R5。CLI schema v8 增加顶层 `dispatch`。两项均为正整数，拒绝布尔、零、负数、小数及不合法的未知键。v7 读取时提供默认并发 4、每次 100 轮；显式保存时迁为 v8。既有兼容旧版本沿原迁移链处理。v8 显式缺键或损坏要报告字段，不能静默恢复默认。MyGo 复用配置 CLI 的读取、校验、保存和回读；setup 初次配置留空取默认，编辑已有配置留空保留原值。写配置沿现有持久化边界。运行中的 attempt 沿用已固定轮限；调低并发后等待活跃数低于新值再派。Seam 为配置 CLI 和 MyGo 宿主桥，UI 仅维护尚未保存的表单值。

## Testing Decisions

以操作者可见的入口验证。沿用 Driver 决策测试、临时 Git 工作树、配置 CLI 和 MyGo 的现有测试入口。轻量执行适配器可模拟终止与轮次，Git 提交和配置回读使用真实边界。建议的发布验收 Seam 为“保存预算 → 派发一票 → 回收指定 SHA”。该 Seam 的用户确认待审。

| 行为或规则 | 场景与可观察结果 |
| --- | --- |
| T1、T2、R1 | 同一 ticket 提供完整合同可等待派发；删除验收命令后得到缺项且启动计数为零。两个票声明同一写入目标时只启动一个。 |
| T3、R4 | 并发设一、轮限设二，排入两票。首票超过轮限时适配器终止，第二票在名额释放后启动；启动记录的模型与 effort 等于配置解析结果。 |
| T4、T7、R2 | 独立工作树只改一个获准文件并提交，验收返回成功，回收读回相同 SHA。只留下“已完成”自述或制造空提交都不能通过。 |
| T8、R2 | 分别制造改名移出范围、删除范围外文件、验收命令退出非零三种情况。均返回原因及现场，集成端未收到 SHA。 |
| T5、T6、R3 | 第一次只留下未提交修改；第二次启动看到相同修改和续做提示。第二次仍无提交则退回，启动总数为二。 |
| R3、R4 | 对同一结束信号重放，并在领取重派与回收结果之间恢复 Driver。记录最多一次重派、一次可集成结果，并发上限成立。实施时检查目标仓是否有适用的 formal-verify 技能；若无，按现有形式验证流程为这两条并发性质建立有界检查。 |
| T9、R5 | 载入带自定义模型、effort、回退和审查矩阵的 v7 样例，两端读到 4 和 100，纯读取不写盘。迁移后逐项比对原配置字段。 |
| T10、T11、R5 | MyGo 保存 2 和 12，重开并从 CLI 读回相同值；从 setup 修改一个值，另一项保留。非法输入标出具体字段，持久内容逐字节不变。 |

跨仓验收使用 A 已发布的样例：先在安装后的正常入口生成票面和派发合同，再驱动 dispatch、收取真实 Lane Terminal Signal、fan-in 和 whole-change review。用同一票的两个片重放一次：其中一片缺失时父票保持未完成，补齐后按票验收并放行一次。再将两个局部均绿但集成结果违反场景的版本送审，预期由 MMF 审查退回。

整体验收再组合一次两条行为票：从 MyGo 保存并发一与短轮限，通过真实派发入口运行一份获准合同，检查轮限生效、指定提交通过后被收取。与已存在的 verify journey 编号的映射待核实；以上是拟实施的验收，不是本次草稿的运行结果。

## Dependencies

Repo: delivery-pipeline

Blocked by: A《用行为场景拆票、按合同开发》（开工，包括配置票）。解除证据为 my-skills 已合入的版本、可发现的 bdd 与 delegate-ticket，以及同一样例的场景、票面、派发合同和验收回执。Coordinator 启动前核对版本和样例；未知版本或输入不符时返回缺项。

Blocks: 无已确认的下游 MMF。后续修改合同字段、回收结果或预算单位须协调其已接入的消费者。

## Out of Scope

本 MMF 范围止于合格提交进入既有 Integration。模型基准测试、替换审查模型、增加 tracker 层级、改变现有合入与上线授权均另行决定。

## Further Notes

草稿供审，目标实现集中在 delivery-pipeline。当前本地 bees 样本使用同一个模型，小模型遵循合同的实际效果仍是 Unknown。4 和 100 是拟定的可调初值；上限表示同时在跑的执行数与单次 attempt 的轮数。端到端用例证明入口行为，模型质量与高并发资源用量需要真实运行样本另行衡量。
