# formal-verify-delivery-cycle 覆盖记录

Sync commit：`caa6c86d6b35de78f02eaf434c0c14fb7d6ede97`（delivery-cycle 代码在此提交上已核对与本验证一致）。
函数坐标按该提交的 `skills/delivery-cycle/scripts/delivery-cycle.js` 行号。

## 性质

每条性质一句话说明承诺，一句话说明坏了的后果。检查点在 `scripts/verify.js` 与 `scripts/world.js`。

| ID | 性质 | 坏了的后果 | 检查点 | Spec |
| --- | --- | --- | --- | --- |
| R8 | 发送 `patchIssue` 时，若时钟已跨周一，或本轮最后一次前读已在 `cycle-1`，就不写 `cycle-0` | 已滚入新周的工作被拉回已结束的旧周 | `World.checkSend` | DD-540 R8，DD-545 |
| R9 | 每次 `patchIssue` 前，本轮对该 Issue 有一次可读的前读，且前读证明 patch 的每个字段仍需要 | Unknown 或失败后盲重放，或对已符合的 Issue 重复写 | `World.checkSend`、`needed` | DD-540 R9，DD-544 |
| R9V | `write: 'verified'` 的项，在该轮最后一次 `patchIssue` 之后有一次满足 patch 的回读 | 平台只回了 `success: true` 却没写入，结果谎报已同步 | `checkRun` | DD-540 R9 |
| R9S | `status: 'synchronized'` 时没有 `failed`／`unknown` 项，也没有阻断类 problem | 部分成功冒充整批成功，用户不再重跑 | `checkRun` | DD-540 R9、R11 |
| R11 | 环境冻结后的第二次重跑（run3）零 `patchIssue`，`changed = 0` | 稳定状态下重复写入或虚报变更 | `checkIdempotent` | DD-540 R11，DD-544 |
| RP | run2 恢复单周配置并冻结后，可行待办在当周或合法更晚 Cycle，剔除项带标记且不在当周，结果为 `synchronized` | 空实现或停滞仍通过 | `World.restoreConfig`、`World.truth`、`checkProgress` | DD-844 R4 |
| RD | 写入发送时目标当周 Cycle 边界仍合法，观察到漂移时停止后续发送并报告 `configuration_mismatch` | 按过期边界修改周期或误报同步 | `World.checkSend`、`checkRun` | DD-844 R2 |
| RC | 稳定的空轮零发送且同步。可行待办未落地、剔除项最后一次读仍不符合或写后回读未确认、写后回读未知、已观察到配置漂移均不得报同步。列出已观察到的未符合项，包括前读失败。回读超时项标为 `unknown` | 无待办和卡住混淆，或未知写入被当作成功 | `classifyRun`、`checkRun` | DD-844 R6 |

## 覆盖的函数

| 函数 | 坐标 | 关联性质 |
| --- | --- | --- |
| `maintainCurrentWeek` | delivery-cycle.js:176 | 全部（被测入口） |
| `recordBlocked` | :205 | R9S |
| `applyEach` | :213 | R9、R11 |
| `readWeekCycles` | :296 | R8、RD |
| `applyPicks` | :521 | R9、RP（exclude 场景） |
| `record` | :543 | R9V、R11 |
| `patchClaim`、`writePatch` | :551、:558 | R9V |
| `readState` | :567 | R9 |
| `patchFor` | :575 | R9、R11 |
| `classifyReadback` | :588 | R9V、R9S、RC |
| `applyTarget` | :599 | R8、R9、RD |
| `preRead` | :614 | R8、R9 |
| `scheduledLater`、`skipLater` | :626、:634 | R8 |
| `recheckWeek` | :652 | RD |
| `readBack` | :662 | R8、R9V |
| `ensureClock` | :673 | R8 |
| `finish` | :684 | R9S、RP、RC |

环境侧依赖 `skills/delivery-cycle/tests/fake-adapters.js` 的 `FakeLinear`（`nativeRoll`、`applyPatch` 增量语义）。

## 原子步骤与代码 await 点

本有界模型把一次 port 调用抽象成一步，并在其进入前插入环境事件。这是探索边界的假设，不是 JavaScript 对远端平台的原子性保证。真实请求在途期间的任意远端交错、响应快照时点及多进程行为不在本模型内。

| 模型步骤 | 代码 await 点 | 事件与故障 |
| --- | --- | --- |
| 读当周 Cycle | `readWeekCycles` → `linear.listCycles`（入口 `findCurrentCycle` 与 `recheckWeek` :653） | 原生滚动、手动移动、跨周一、配置漂移 |
| 前读 | `preRead` → `readState` :616 | 同上；读超时 |
| 写 | `applyTarget` → `writePatch` :606 | 按发送时刻核对 R8／R9／RD，随后注入在途事件，再选写结果 |
| 回读 | `readBack` → `readState` :663 | 同上；读超时 |

`readCycleConfiguration`、`readLabel`、`listIssues` 不注入（含 44158e1 新增的配置读不全时观察 Cycle 长度分支 `observedNonWeekly`，它在任何写入之前、只追加 problem）：它们在第一次 `listCycles` 之前或之后紧邻，注入点已被相邻的 `listCycles` 覆盖。`evidence.read` 恒为 `not_met`，不注入。

写结果（`world.js` 的 `PATCH_OUTCOMES`）：`ok`、写入后超时、写入前超时、写入后空响应体、`errors` 拒绝、`permission_denied`、回 `success: true` 但未写入。

## 有界与假设

- 场景 `carry`：P1（无 cycle）、P2（在 `cycle-0`）、P3（无 cycle），都是进行中 MMF 父项，证据 `not_met`。时钟从上海周日 23:59:59（`cycle-0` 周）开始。
- 场景 `exclude`：P1 在 `cycle-0` 且被 `exclude`，P2 无 cycle 待纳入。
- 场景 `idle`：P1 已在当周，四轮均禁用扰动和故障。
- 每条轨迹在同一模拟 Linear 上连跑 4 次。run0、run1 共享预算：环境事件 ≤ 2（原生滚动、他人把 P1 手动移入 `cycle-1`、跨周一、当周 Cycle 的 `endsAt` 后移七天，各至多一次），故障 ≤ 2（读超时或非 `ok` 写结果）。run2 模拟 owner 恢复初始单周边界并冻结环境与故障，检查可行待办与剔除项的最终世界真值。run3 继续冻结并检查 R11。
- 规模：`carry` 213580 条轨迹，最多 39 个选择点，14062 条有前读后的未观察覆盖。`exclude` 113113 条轨迹，最多 30 个选择点。`idle` 1 条轨迹。全量约 1 分钟。
- 环境假设：每次 port 调用抽象为一步，写入对单个 Issue 原子生效，增量语义同 `applyPatch`。原生滚动每周期一次，`readIssue` 返回读取时刻的最新值，时钟单调。配置变化在读 Cycle 时可见。漂移发生在发送后时，该次在途请求超出判定边界。
- 分类使用运行前后世界真值与本轮发送、回读记录。原生滚动等扰动可让已符合的计划过期。若他人在排除已确认后重新排期，逐轮分类保留最后一次可观察状态，run2 核对并清除当前周残留。

## 不覆盖

- 无 CAS：前读之后、写入到达之前的他人写入会被覆盖（`unobservedRaceTraces`）。本验证只计数，不当作违反；Spec R8 也只承诺已观察到的不回移。
- 子项 ticket、结转、正式交付判断（`assessFormalDelivery`、`placement`、`groupMMFs`）、`restore` 选择、分页异常、Cycle 边界之外的配置异常、scope／身份漂移。
- 超过 3 个 Issue、超过 2 次环境事件或故障、并发的两个 `maintainCurrentWeek` 进程。
- 真实 Adapter（`linear-graphql.js`、`linear-mcp.js`、`evidence.js`、`run.js`）和真实 Linear 平台行为。验证只调用模拟 Linear，零网络。PASS 不代替 DD-540 真实 Linear 验收，也不承诺任意并发下外部写入恰好一次。

## 工具选择

本机无 JVM，TLC／Apalache 不能直接运行；JS 没有已安装的代码级验证器。手写 TLA+ 模型还要再复刻一遍业务规则，存在模型与代码漂移的风险。所以选有界穷举调度探索：直接运行真实 `maintainCurrentWeek`，在每个 port `await` 前用 DFS 枚举全部环境与故障选择。代价是只覆盖上表的界，不是无界证明。

## 失败证明

`scripts/mutants.js` 逐个写入 11 个变体，约耗时 11 分钟。每个变体运行 `verify.js` 并核对违反代码和退出码，最后恢复原字节并比对 SHA-256。

| 变体 | 破坏 | 被捕获的性质 |
| --- | --- | --- |
| `drop-observed-expiry` | `scheduledLater` 直接返回 false | R8 |
| `drop-clock-check` | `ensureClock` 直接返回 | R8 |
| `skip-pre-read` | `applyTarget` 用计划时的 Issue 代替前读 | R9 |
| `send-when-conforming` | 删掉空 patch 的 `unchanged` 早退 | R9、R11 |
| `trust-claim-without-readback` | `classifyReadback` 见 `accepted` 即 verified | R9V |
| `count-unchanged-as-changed` | `record` 把 `unchanged` 计入 `changed` | R11 |
| `partial-as-synchronized` | `finish` 把 partial 记为 synchronized | RC、R9S |
| `noop` | `maintainCurrentWeek` 直接返回 unsynchronized | RP、RC（idle） |
| `omit-week-check` | `applyTarget` 跳过写前 Cycle 重读 | RD |
| `hide-unreadable-target` | 前读失败只阻断整轮，省略失败 Issue | RC |
| `exclude-failure-as-unchanged` | 剔除写入被端口拒绝却记录为 unchanged | RC |

DD-844 S4 在隔离副本中把 `writePatch` 改为捕获超时后直接重发。运行 `verify.js carry` 会报 `VIOLATION R9`，轨迹显示同一 Issue 的两次发送之间没有前读。
