## Problem Statement

开发者改完 Skill 后要逐个手跑各 Skill 的测试文件和浏览器回归。仓库没有统一的项目验证入口，检查只能串行等待，第一条能指导修复的失败常排在最后才出现。手工把命令丢进后台并发可以更快，但结果不可信：作业可能漏跑、零执行、被跳过，或者共用 HOME、临时目录、缓存和 Git 全局配置而互相污染；中途取消后也说不清这一批算不算过。浏览器回归在找不到 Chromium 时以 0 退出并打印「已跳过」，缺环境会被当成通过。失败了还要自己拼出当初的环境才能重放。

## Solution

仓根提供一个项目验证入口。开发者一次调用，入口先冻结本批作业清单，再按指定执行位并行实跑每个作业。每个作业在私有的 HOME、临时目录、缓存和 Git 全局配置下运行，共享源码只读；需要浏览器的作业另用自取的端口和独立浏览器上下文。

无论串行、并行还是换输入次序，同一组作业按作业名对齐后得到相同的作业集合与逐项结论；每批报告按本批输入顺序排列。结论分两类：检查已实跑且断言失败，判「本批失败」；入口拿不到有效证据（缺环境未验、取消、漏项、零执行、跳过、超时、启动失败或污染），判「本批无效」。只有每个作业恰好实跑一次、断言数大于零，且仓库工作树在批前后一致，本批才算通过。失败作业附单独重放命令。报告记录首个有效失败耗时和整批耗时。

Epic 要求的一组 UI 状态序列（smyw 检查器展开、收起、刷新、重开）作为单独集成验收：用同一入口把它作为一个隔离作业与八作业共跑，并与串行逐项对照；它不进默认清单，也不进计时对照。

本入口不复用任何以往结果，每次调用都实跑。整体验收仍由 `implement` 核收：其「full」门禁的 detail 引用本入口的报告，不改它的裁决结构。

## Business Flow

```mermaid
stateDiagram-v2
  state "清单已冻结" as planned
  state "运行中" as running
  state "本批通过" as passed
  state "本批失败" as failed
  state "本批无效" as invalid
  [*] --> planned: T1 冻结作业清单 [非空且名称唯一]
  [*] --> invalid: T2 清单非法或环境不足 [为空、重名、未知作业，或作业声明的环境缺失而未验]
  planned --> running: T3 开始执行 [执行位 ≥ 1]
  running --> passed: T4 全部作业有效通过 [每项恰好一次、断言数 > 0、工作树未变]
  running --> failed: T5 至少一项检查断言失败 [其余作业跑完、无无效项]
  running --> invalid: T6 出现无效作业 [漏项、重复、零执行、跳过、待办、超时、启动失败或计数行缺失]
  running --> invalid: T7 开发者取消本批
  running --> invalid: T8 检出共享资源污染 [仓库工作树批前后不同]
```

- R1：同一组作业在任意执行位数与任意输入次序下，按作业名对齐后作业集合与逐项结论（结论、断言数、失败用例名）相同；每批报告按本批输入顺序排列，不按完成先后。跨批比较只按作业名对齐，不比位置。
- R2：只有「本批通过」让入口以 0 退出；「本批失败」以 1 退出，「本批无效」以 2 退出。无效原因逐项点名作业与原因类别，缺环境写「未验」，不得算成检查失败或通过。
- R3：每个作业使用独占的 HOME、临时目录、缓存目录和空 Git 全局配置；需要浏览器的作业自取空闲端口、使用自己的浏览器进程与上下文；作业结束后删除其私有目录；仓库工作树只读。
- R4：每个失败作业附单独重放命令，按同一隔离只跑该作业，得到同一失败断言。
- R5：报告记录首个有效失败耗时与整批耗时。首个有效失败只认测试运行器报告的断言失败，且带失败用例名；启动错误、超时和零执行不算检出。
- R6：入口不读取、不写入任何以往结果，每次调用都实跑清单里的全部作业。

未列出的转移一律禁止。每个 T 和 R 都是这个 MMF 的 MR 验收项。

## User Stories

1. As a 开发者, I want 一条命令并行跑完项目检查, so that 我更快拿到第一条能指导修复的失败。
2. As a 开发者, I want 并行结果与串行逐项一致且不受彼此污染, so that 我可以把并行的通过当真。
3. As a 开发者, I want 失败作业带上可单独重放的命令, so that 我不用自己拼环境就能复现。
4. As a 技术负责人, I want 取消、漏项、零执行、跳过都不算通过, so that 集成验收的「full」门禁不会把没跑完的批次当成证据。
5. As a 技术负责人, I want 试点前后同口径的耗时数字和明确判据, so that 我能决定默认开几个执行位，而不是凭感觉。

## Implementation Decisions

### 选定形状

由 `architect` 比较两种形状：

- **A（选定）**：仓根新增一个独立的项目验证入口 Module「验证批次」。它独占作业清单、执行位调度、作业隔离、结论判定与报告。
- **B（落选）**：把实跑测试塞进现有的仓库结构检查入口。落选理由：结构检查只读文件、毫秒级，实跑测试有子进程、取消和隔离状态，两类状态会共处一个 owner，调用方也无法只跑其中一类。

该形状服务 Epic 目标：Epic 禁止新增全局验证 Skill，M5 限定在项目本地验证入口；`entropy-governance` 要求一个测试入口，仓库当前缺这一项。删除测试：删掉「验证批次」后，隔离、判定与计时会散回每个开发者的临时脚本与研究原型，复杂度重新出现在 N 个调用处，故它不是透传层。

### Module：验证批次（新建）

Owns: T1, T2, T3, T4, T5, T6, T7, T8, R1, R2, R3, R4, R5, R6, planned, running, passed, failed, invalid

Interface（JavaScript，CommonJS，函数体留空）：

```js
/** @typedef {{
 *   name: string,                      稳定身份，跨批对齐只用它
 *   kind: 'node-test' | 'script',      node-test 由入口追加 TAP 报告器；script 直接以 node 运行
 *   args: string[],
 *   requires?: Array<'chromium'>,      入口在派发前于父环境解析，缺失即未验
 *   countLine?: string                 script 必填：形如 "Passed (\d+)/(\d+)" 的计数行模式
 * }} Job */
/** @typedef {'passed'|'failed'|'invalid'} Verdict */
/** @typedef {'manifest'|'missing-env'|'spawn'|'timeout'|'zero'|'skipped'|'todo'|'no-count'|'cancelled'|'polluted'} InvalidReason */
/** @typedef {{
 *   name: string, verdict: Verdict, tests: number, passed: number,
 *   failures: string[], reason: InvalidReason | null, detail: string,
 *   startMs: number, endMs: number, replay: string[]
 * }} JobResult */
/** @typedef {{
 *   verdict: Verdict, workers: number, jobs: JobResult[],
 *   firstFailureMs: number | null, totalMs: number,
 *   reasons: Array<{ job: string | null, reason: InvalidReason }>
 * }} BatchReport */

/** 默认清单：仓库内每个 *.test.{js,cjs,mjs} 一项，名称为相对路径，按名称排序。 */
function discoverJobs(root) {}

/**
 * @param {Job[]} jobs
 * @param {{ root: string, workers: number, timeoutMs: number, signal?: AbortSignal }} options
 * @returns {Promise<BatchReport>}
 */
async function runBatch(jobs, options) {}
```

Ensures（`runBatch`）：

- 先校验清单再启动任何子进程：空清单、重名或 `workers < 1` 直接返回 `invalid`（`manifest`），`jobs` 为空数组（T1、T2）。
- 再解析每个作业的 `requires`：Chromium 取 `SMYW_CHROME` 或父环境中的已知安装位置；任一缺失则整批不启动，返回 `invalid`，该作业 `reason=missing-env`，`detail` 写「未验：缺 Chromium」（T2、R2）。解析到的路径经 `SMYW_CHROME` 传入隔离环境，因为隔离 HOME 下按用户目录找不到浏览器缓存。
- 每个作业只启动一次；`jobs` 与本批输入清单一一对应、顺序相同（R1）。
- `node-test` 作业结论：退出码 0 且 TAP 汇总 `tests = pass > 0`、`fail = skipped = todo = cancelled = 0` 为 `passed`；有断言失败且 `failures` 非空为 `failed`；其余为 `invalid` 并写 `reason`（T4、T5、T6、R5）。
- `script` 作业结论：输出须含唯一匹配 `countLine` 的行，得到 `passed/total`。退出码 0 且 `passed = total > 0` 为 `passed`；退出码非 0 且 `passed < total`、输出含失败用例名为 `failed`；计数行缺失（如打印「已跳过」后 0 退出）为 `invalid`（`no-count`）。
- 批结论：任一作业 `invalid`、批前后工作树指纹不同或收到取消信号即为 `invalid`；否则有 `failed` 即 `failed`；否则 `passed`（T4–T8、R2）。
- 取消时停止派发新作业，向在跑子进程发终止信号并等待退出，再删除全部私有目录后返回（T7、R3）。
- 每个作业的环境只含 `PATH`、`LANG`、独占的 `HOME` / `TMPDIR` / `XDG_CACHE_HOME`，以及 `GIT_CONFIG_GLOBAL` 指向空配置、`GIT_CONFIG_NOSYSTEM=1`；声明 `requires` 的作业另加解析出的 `SMYW_CHROME`。端口由作业自取空闲端口，入口不分配固定端口（R3）。
- `firstFailureMs` 为批开始到首个 `failed` 作业返回的毫秒数，无失败为 `null`；`totalMs` 为批开始到报告生成（R5）。
- `replay` 是在仓根可直接执行的命令数组，只跑该作业、单执行位、同样隔离（R4）。
- 不读写任何结果缓存（R6）。

CLI 是唯一的公开 Seam，`runBatch` 只供该 CLI 与测试调用：

```text
verify [--jobs N] [--manifest <json>] [--only <name>...] [--timeout <秒>] [--json]
```

- 仓库随入口附一份「UI 集成清单」：研究固定的八作业加一个 `script` 作业，运行 smyw 浏览器回归（含检查器展开、收起、刷新、重开序列），`requires: ['chromium']`，`countLine` 取其汇总行。它不进缺省清单。

- 缺省清单取 `discoverJobs`，`--manifest` 读 `Job[]`，`--only` 从清单里挑子集；名称不存在属 T2。
- 缺省执行位与试点判据挂钩：试点达标取 2，未达标取 1（判据见 S8，属提议）。缺省超时 120 秒。
- 退出码：`passed` 为 0，`failed` 为 1，`invalid` 为 2。`--json` 输出 `BatchReport`，否则输出每项一行和汇总行。
- SIGINT / SIGTERM 触发 `signal`，进入 T7。

Seam：新建 CLI 入口。它是开发者手跑与 `implement` 整体验收第 3 步「全量测试」共用的同一入口。测试用真实子进程跑仓外临时夹具，不注入假执行器；内部按 `Job` 拉起子进程的位置是内部 Seam，不对外暴露。

数据形状决定：结论只用一个三值 `Verdict` 加枚举 `InvalidReason`，不另设 `cancelled`、`polluted`、`skipped`、`missingEnv` 等平行布尔标志。`failed` 只表示检查已实跑且断言失败；缺环境、取消、污染、跳过都是「无效」的不同原因。作业种类只有 `node-test` 与 `script` 两支，用 `kind` 分派计数解析，不为浏览器另开分支。

### 与相邻 Module 的关系

- `implement`：不改 `implement` 的契约脚本、`MmfVerdict` 与门禁名单。整体验收沿用 `record.gates` 中的 `full` 门禁，`status` 取本入口退出码对应的 pass / 非 pass，`detail` 写命令、批结论与 `totalMs`。
- M6 复用：本 MMF 不提供任何复用。M6 若与并行路径联验，消费 `runBatch` 与 `BatchReport`。

## Testing Decisions

| id | covers | given | when | then | source | seam |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | T1, T3, T4, R1, R6 | 研究固定的八作业清单（规格、归属、改动项、UI 计划、恢复、同步、审查、预览，共 57 个选定测试），工作树干净 | 以执行位 1、2、4 各跑一次，再把输入清单换成两种不同次序、执行位 2 各跑一次 | 每批 `verdict=passed`、退出 0；每批 `jobs` 的顺序等于该批自己的输入顺序；五批按作业名对齐后，作业集合、`tests`、`passed` 逐项相同且等于串行基线；每个作业 `endMs > startMs`，无任何结果来自以往调用 | Epic M5 用户结果「串行、乱序和并行的任务清单、逐项结论一致且无漏项」；研究八作业对照 | `verify --manifest <八作业> --jobs N --json`，按作业名对齐比较 |
| S2 | T5, R4, R5 | 八作业清单再加一个受控失败作业：停止回合集成版丢弃已显示结果，其测试断言「停止后详情仍可读到第一段」 | 以执行位 2 运行 | `verdict=failed`、退出 1；八个原作业仍为 `passed` 且跑完；失败作业 `reason=null`、`failures` 含该断言用例名；`firstFailureMs` 非空且 ≤ `totalMs`；在仓根执行其 `replay` 得到同一失败用例且退出非 0 | Epic 贯穿案例 S1；研究「首个能指导修复的失败」对照 | `verify --manifest <八加一> --jobs 2 --json`；读回再执行 `replay` |
| S3 | T7, R2, R3 | 清单含两个各自运行数秒的作业 | 批开始后发送 SIGINT | 退出 2、`verdict=invalid`、`reasons` 含 `cancelled`；返回前所有子进程（含浏览器子进程）已退出；本批创建的私有目录全部不存在 | Epic M5「取消不能算本批通过」 | `verify --manifest <长作业> --json` 外加信号；读回进程表与临时目录 |
| S4 | T6, R2, R5 | 五份夹具：含 `skip` 用例、含 `todo` 用例、零测试文件、超时作业、打印「已跳过」后 0 退出且无计数行的 `script` 作业 | 各自与一个正常作业同批运行 | 每批退出 2、`verdict=invalid`；`reasons` 点名对应作业及原因（`skipped`、`todo`、`zero`、`timeout`、`no-count`）；`firstFailureMs` 为 `null` | Epic M5「跳过或零执行不能算本批通过」；研究「不能把启动错误、超时或零条执行算成检出」；smyw 浏览器回归缺浏览器时 0 退出的现状 | `verify --manifest <夹具> --json` |
| S5 | T2 | 清单为空、两个作业同名、或 `--only` 指定清单中不存在的名称 | 调用入口 | 退出 2、`verdict=invalid`、`reasons` 为 `manifest`、`jobs` 为空数组、未启动任何子进程，原因点名非法项 | Epic M5「无漏项」；清单必须先冻结再运行 | `verify --manifest <非法> --json`、`verify --only <未知> --json` |
| S6 | T4, R1, R3 | 作业 A 在自己的 HOME、临时目录和缓存目录写标记文件；作业 B 断言这三处都不存在该标记；两者都读写 Git 全局配置 | 以执行位 2 按 A 先、B 先两种次序各跑一次 | 两次都 `verdict=passed`；B 在任何次序下都看不到 A 的标记；用户真实 HOME 与全局 Git 配置不变 | Epic M5「隔离临时目录、缓存与可写资源」 | `verify --manifest <A,B> --jobs 2 --json`；读回用户 HOME 与 Git 配置 |
| S7 | T8, R2, R3 | 一个作业会在仓库工作树里新建文件 | 运行入口 | 退出 2、`verdict=invalid`、`reasons` 为 `polluted` 并点名工作树；该作业自身断言通过也不改变批结论 | Epic M5「污染不能算本批通过」 | `verify --manifest <污染作业> --json`；读回工作树状态 |
| S8 | R1, R5 | 集成提交上，S1 的八作业清单与 S2 的「八加一」清单，机器不独占时记录负载 | 执行位 1、2、4 的六种排列各跑一轮，每种配置六批；S2 清单同样六批 | 所有批按作业名对齐后逐项结论与 S1、S2 一致；记录各配置整批中位耗时与范围、首个有效失败中位耗时。提议的试点判据：执行位 2 的整批中位 ≤ 串行中位 × 0.9，且首个有效失败中位 ≤ 串行中位 × 0.6；达标则缺省执行位取 2，否则取 1 并保留数字。阈值待用户在本预览确认 | Epic「M5 记录第一次能定位错误的耗时与整批完成耗时」；研究同量对照：串行 3.19 秒、二执行位 2.76 秒（0.86 倍）、四执行位 2.51 秒（0.79 倍），首个失败 225 → 101 → 29 毫秒（二执行位 0.45 倍）。0.9 让研究值留出负载余量，少于一成收益不值得承担并行风险；0.6 低于研究值 0.45 留出余量 | 同一 `verify --json` 入口的试点脚本，结果写进交付说明 |
| S9 | T3, T4, R1, R3 | 「UI 集成清单」：八作业加 smyw 浏览器回归作业（检查器初始展开，含收起 → 刷新 → 重开序列），Chromium 可用 | 先以执行位 1 跑串行基线，再以执行位 2、4 各跑一次；另以执行位 2 同批放两个浏览器回归作业副本（不同作业名） | 每批 `verdict=passed`；按作业名对齐后九个作业的集合、断言数与结论与串行基线逐项相同；浏览器作业计数行为全数通过；两个副本同时运行也都通过，说明端口自取、浏览器上下文与缓存目录互不干扰；用户真实 HOME 下的浏览器配置不变。耗时只记录，不计入 S8 判据 | Epic M5 下一动作「加入一组 UI 状态序列」；研究 UI 操作序列：收起后刷新应能点到重开 | `verify --manifest <UI 集成清单> --jobs N --json` |
| S10 | T2, T5, R2, R4 | 同一 UI 集成清单两种变体：一，`SMYW_CHROME` 未设且父环境无 Chromium；二，浏览器回归跑在一个仓外副本上，副本把保存的检查器收起状态恒置为未收起 | 分别以执行位 2 运行 | 变体一：退出 2、`verdict=invalid`、浏览器作业 `reason=missing-env`、`detail` 为「未验：缺 Chromium」，整批未启动任何子进程，不能显示为通过或检查失败。变体二：退出 1、`verdict=failed`，浏览器作业 `failures` 含检查器折叠持久化用例名，其余八作业 `passed`；执行其 `replay` 得到同一失败 | Epic「缺环境不能静默放过」；研究变异：`rightCollapsed` 恒为假时收起后刷新面板意外展开 | `verify --manifest <变体> --jobs 2 --json`；读回再执行 `replay` |

检查选择与理由：

- S1–S7 是行为测试，全部走 CLI 公开 Seam，用真实 `node --test` 子进程跑仓外临时夹具和研究固定的八个真实作业，读回退出码、`--json` 报告、进程与文件系统。不 mock 子进程，否则看不到隔离、取消和污染。
- S1 拒绝「按完成次序报告」「漏跑某项仍报通过」「复用上次结果」的实现：每批按自己的输入顺序报告，跨批只按作业名对齐比较，避免把换序误判为不一致；耗时必须来自本次调用。
- S2 拒绝「首个失败即终止整批」和「只报批失败不报用例」的实现；`replay` 再执行一次，证明重放可得同一失败。受控失败沿用停止回合样例的丢结果版本，与 Epic 贯穿案例同源。
- S3、S4、S7 用三类变异体：把取消当完成、把跳过或零执行当通过、忽略工作树写入。任一实现放过它们，测试即失败。
- S6 拒绝共享 HOME、共享临时目录或继承用户全局 Git 配置的实现：两种次序都要过。
- S9 是单独的 UI 集成验收：浏览器作业与八作业同批共跑并与串行逐项对照，两个副本并跑覆盖端口、浏览器上下文与缓存隔离。它需要 Chromium，不进缺省清单与 S8 计时。
- S10 区分「检查失败」与「环境无效」：缺 Chromium 必须报未验而非通过（拒绝沿用浏览器回归自身 0 退出的跳过），受控变异必须报检查失败而非无效。
- S8 是试点度量，不进回归套件：耗时受机器负载影响，作为交付说明的数字证据与缺省执行位的判据，结论一致性部分同样逐批核对。0.9 与 0.6 两个阈值是提议，依据写在表中，需用户确认。
- R1、R3 涉及并发。状态只在单进程的调度循环里，作业之间不共享可写资源；用 S1、S6 的「执行位 × 次序」有限枚举覆盖，不生成 `formal-verify-*` Skill。若后续引入跨进程共享资源，再按 `create-formal-verification-skill` 评估。
- 项目没有 `verify-*` Skill，T 不绑定端到端 journey。
- 回归命令：`node --test` 跑本 Module 的测试文件，再跑仓库结构检查入口。

## Dependencies

- Epic: https://linear.app/erplus/issue/DD-841
- MMF: M5 独立验证并行执行
- Repo: my-skills
- Blocked by: 无。Epic 确认 M5 无开工与上线依赖：研究已有固定八作业与串行对照，可从项目本地验证入口开始。
- Blocks: 无硬阻塞。M6 不等待 M5；M6 后续与并行路径联验时消费 `runBatch` 与 `BatchReport`，改这两项前先协调 M6。M1 的 `implement` 整体验收经 `full` 门禁引用本入口报告，不改变其接口。

## Out of Scope

- 结果复用与缓存（归 M6）。
- 修改 `implement` 的契约脚本、`MmfVerdict` 或门禁名单（归 M1）。
- 修改调度阶段判定或 `t3code-autopilot`（归 M3）。
- 浏览器作业进入缺省清单或 S8 计时对照；其他浏览器、移动端、真实登录与研究中 21 条序列的通用枚举器（本 MMF 沿用仓内 smyw 浏览器回归的真实序列）。
- 非 `node --test` 的作业（Python、TypeScript 直跑、外部写入检查）。
- 自动学习历史耗时做「长任务优先」排序：那需要以往结果，与 R6 冲突；顺序由清单决定。
- 跨机器或 CI 分片执行。

## Further Notes

- 研究证据：八作业每批 57 个测试，单机 15 个逻辑 CPU、负载约 8，未独占。四并发整批少等约 21%，最慢的预览组约 2.4 秒决定下限；顺序与并发同时变化时不能单独归因。
- Unknown：仓库全部测试文件在缺省清单下当前是否全绿；真实全链路并发上限；外部资源竞争；不同机器负载下的收益；浏览器作业在不同机器上的启动耗时与稳定性。
- 发现结论分歧（同一作业在串行与并行下结论不同）时，按 Epic 规则停用并行，回到串行独立实跑并保留反例。
- 合同命中：L3/L4 新入口的输入输出与退出码，L5 作业清单与隔离参数，L6 并行判定与污染检测；实现时补对应注释头。
