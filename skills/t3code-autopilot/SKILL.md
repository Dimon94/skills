---
name: t3code-autopilot
description: 在 T3 Code 里按 Map / Epic / Fix 分组调度。遵循 principle-never-block-on-the-human 与 Escalation Policy：Type 2 可逆决策由总控自解并多轮对齐 MMF Spec，仅 Type 1 不可逆决策、Spec 终审放行与合入对比经 smyw 人工确认后落地收尾，全体 MMF 落地后直接收口 Epic。
disable-model-invocation: true
---

# T3Code Autopilot

脚本 `node scripts/autopilot.js <命令>`，下文简写为 `ap <命令>`；决策账本脚本 `scripts/decisions.js`，拓扑映射脚本 `scripts/topology.js`。输出为 JSON，失败返回非零退出码。多 PR 门禁、主干判定与停机零写入见 [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md)（堆叠与只验证走 [`autopilot-stack.md`](../dimon-mode/playbooks/autopilot-stack.md)）。

## 三层门禁与交付拓扑（ADR 0026）

- **切片内（确定性门禁，零 LLM 审查）**：子切片内只跑测试、脚本 E2E、lint 与必需检查，不派 LLM 审查。每步用 `node scripts/decisions.js append --file <decisions.tsv> --slice <id> --decision "<摘要>" --status <pass|warn|block|escalate|fail|unknown|info> --reason "<理由>" --evidence "<路径或URL>"` 追加 1 行决策与证据指针。
- **MMF 收口（独立验真门）**：收敛为「**必需检查** + **1 轮作者/裁判分离的独立验真者**（真实运行环境执行 `parent vs head` 探索式验收，纯库/无交互项目降级为真实公开 API 实证 + P0/P1 缺陷把关）」，保留 ADR 0025 增量复审与连续 2 轮 `block` 停审，不再围绕散文 Spec 反复跑重型双轴审查。
- **人类复核（晨间审计）**：后台运行 `node scripts/decisions.js attention --file <decisions.tsv> --out <Attention.md>` 从 `decisions.tsv` 提炼异常清单，与独立验真摘要合并直挂 `smyw <dir> --adapter audit` 供人类点选批注回流，不再额外起第三波跨模型审查。
- **MMF 间拓扑映射（保持 `1 MMF = 1 MR`）**：用 `node scripts/topology.js plan --input <mmfs.json>` 按 `Blocked by` 与 `writeSet` 自动路由——无依赖且写入互斥的 MMF 进 `Autopilot-full`（独立并行）；有依赖链或共享写入的 MMF 进 `Autopilot-stack`（Stacked PRs），合入时用 `topology.js merge-prefix` 执行自底向上连续已验真合入，rebase 后用 `topology.js patch-id --repo <dir> --base <ref> --head <ref>` 判定既有独立验真结论是否沿用。MMF 内部串行切片落在同一 MR 分支内，不拆成多个 PR。

## 模型路由

每次启动顶层会话、叶子 SubAgent 或跨 Harness task，先按该次工作的职责选配置项。Spec 会话切到拆票、实施、测试或审查时，为每次派发重新选。配置由 `delivery-pipeline-setup` 维护，读取入口位于 `scripts/model-routing.js`。

- **登记 lane**用 `ap plan`，启动调用原样展开 `...plan.launch_args`，登记传回 `plan.plan_id`。`ap register` 核对目标线程启动时的 provider 和 model，匹配后才推进 Issue。已登记 lane 按原账本接续。
- **临时 task 或跨项目总控**用 `ap model --launch <top|subagent> --task <类型>`。审查将 `--task` 换成 `--review-scope <implementation|whole-change> --axis <standards|spec>`。把输出的 `launch_args` 原样展开到对应工具。独立换 Harness 用 `delegate_task` 的 `target`。
- `top` 调 `t3_thread_launch`，使用 `modelSelection`。`subagent` 调 `delegate_task`，使用 `target`。工具只支持继承时停止该次派发。T3 provider、精确 model 或 effort 不可用时报告配置项和工具错误。
- `model_route` 给出配置项、Harness、model 和 effort。`skill_prefix` 给出 `<P>`（Codex 为 `$`，其余为 `/`）。

## 拓扑与命名合同

每个 **Map**、**Epic**、独立 **Fix** 各占一个独立会话分组，只绑定一个顶层总控线程；全局最大深度为 **1**（顶层会话 → 叶子 SubAgent）。分组名与标题全部取 `ap plan` 输出，登记时脚本回读校验。

| 场景 | stage | 启动方式 | 分组名（≤24 列） | 会话标题（≤28 列） | 首条命令 |
| --- | --- | --- | --- | --- | --- |
| Map 总控 | `map` | 顶层 `t3_thread_launch` | `Map <Key> <简写>` | `[Map] <Key> <简写>` | `<P>wayfinder <地图 URL>` |
| Map 搜索/调研 | `search` | 叶子 `delegate_task` | 同 Map 分组 | `[Search] <Key> <简写>` | `<P>wayfinder <地图 URL> <票 URL>` |
| Map 非搜索票 | `grill` / `proto` | 顶层 `t3_thread_launch` | 同 Map 分组 | `[Grill\|Proto] <Key> <简写>` | `<P>wayfinder <地图 URL> <票 URL>` |
| Epic 总控 | `epic` | 顶层 `t3_thread_launch` | `Epic <Key> <简写>` | `[Epic] <Key> <简写>` | `<P>to-epic <目标与坐标>` |
| Epic 下 MMF | `mmf`（带 `--seq N`） | 顶层 `t3_thread_launch` | 同 Epic 分组 | `[M<N>] <SpecKey> <简写>` | `<P>to-spec` → `<P>to-tickets` → 按波次派发开发者 → `<P>dimon-mode` 推远程 PR |
| MMF 内子票 | `dev` / `merge` / `test` / `review` / `repair` | 叶子 `delegate_task` | 同 Epic 分组 | `[Dev\|Merge\|Test\|Review\|Repair] <Key> <简写>` | 按票面合同执行单一职责 |
| 独立 Bugfix | `fix`（带 `--task`） | 顶层 `t3_thread_launch` | `Fix <Key> <简写>` | `[Fix] <Key> <简写>` | `<P>dimon-mode` 按 `bug-fix.md` / `small-change.md` |

- **顶层先入组并改名**：总控线程发起调度前先对自己执行 `t3_thread_group` 进入本分组；若自身标题已有 `[Map] ` / `[Epic] ` / `[Fix] `（或已登记 MMF 的 `[M<N>] `）前缀则保留原名，其余纯调度会话调 `t3_thread_update({ action: "rename", title: plan.owner_title })` 改名为 `[Coord] <Key> <简写>`；叶子 SubAgent 自动继承分组。
- **跨项目路由**：目标仓不是当前 T3 项目时，按模型路由取 `ap model --launch top --task planning`，用 `t3_thread_launch({ projectId, ...selection.launch_args, title, message })` 在目标仓启动该分组的顶层总控，归入分组并回复其 `link` 后结束本轮（`delegate_task` 不做本机跨项目派发）。
- **总控边界**：总控只写账本与调度，不改产品代码、不代输确认门、只操作账本白名单内归属本线程的 lane。

## 向父总控交接

在 lane 对应线程内运行：

```bash
ap handoff --reason coordinator-review --summary "草稿待审"
```

按任务用 `coordinator-review`、`spec_signoff`、`awaiting_merge`、`done` 或 `blocked`。有预览时加 `--preview <smyw URL>`。同一线程有多个活跃 lane 时加 `--id <lane_id>`。调用身份由 T3 注入的 `T3CODE_THREAD_ID` 提供。等待自己的下级或只有内部进展时保持静默。

账本保留最新交接，返回 `lane_id`、`event_seq` 和 `reason`。共享哨兵在父总控忙时暂存变化，空闲后合成一条唤醒。父总控执行 `record-reply`、`escalate`、`set-stage` 或从人工升级状态执行 `resolve` 时确认账本当前序号，已确认的序号退出巡检。重复 `resolve` 保持当前状态和交接水位。

## 主循环

每次被唤醒（原生叶子结果、哨兵 `[t3code-autopilot WAKE]`、心跳或用户发话）按序执行：

### 1. 巡检

```bash
ap poll            # --full 也列出静默 lane 的身份；收到哨兵消息可直接用消息内快照分诊
```

- `quiet` 且无新任务：汇报一行活跃计数，结束本轮。
- `dispatch_diagnostics` 提供缺派诊断。看到 `dispatch_needed` 时，原 MMF 在进入实施后执行 `ap dispatch`。看到 `missing_dev` 时，原 MMF 接续派发所列子票。缺派诊断可随巡检读回。
- `needs_attention` 中，交接按 `reason`、`summary` 和 `preview` 分诊。未决提问走 `t3_pending_request` 查看正文和回答。哨兵以 T3 未决请求 ID 区分提问，缺 ID 的旧快照用尾段指纹，唤醒正文仅提供分诊字段。
- `stalled` 表示线程自身空闲、没有活跃运行、活跃下级或待分诊信号且静止至少 20 分钟，附 `tail`。手动巡检记录已展示的超时。哨兵只发当前仍满足条件的超时，成功后记下投递回执供重启去重。出现 `missing` 时核对登记线程能否读回。
- `sentinel_needed: true`：跑 `ap watch` 拉起或恢复 15 秒零 token 代码哨兵（`register` 登记顶层会话时已自动拉起；活跃 lane 归零后由 `--managed` 自动注销）。
- `heartbeat_needed: true`（可选兜底）：`schedule_task({ title: "autopilot 心跳", schedule: { type: "interval", everyMs: 1200000 }, bindToCurrentThread: true, prompt: "[t3code-autopilot HEARTBEAT] 按 t3code-autopilot 主循环跑 ap poll" })`，再 `ap heartbeat --set <id>`。
- `heartbeat_idle: true`：`delete_scheduled_task` 删掉旧心跳，再 `ap heartbeat --clear`。

完成条件：本轮巡检状态与心跳状态均已落账。

### 2. 入队（四步顺序，任一步失败即停在当前步）

Map 地图先跑 `ap frontier --map <地图>`，仅派 `frontier` 中未派发的票：`research` 走 `search`（SubAgent），其余票走 `grill` / `proto`（顶层新会话），产出的新 Epic 走独立 `Epic` 分组。

MMF 顶层会话负责拆票、派发、集成和验收。开发者负责产品代码、测试夹具和审查修复。

独立 MMF 登记时 `--epic` 与 `--issue` 填同一坐标。开工和送审须读回该 Spec 的原生父项为空。Epic 下的 MMF 核对登记分组与父 Epic 一致，集成分支名须避开父 Epic 的票号。

1. 原生子票发布并读回后，在已登记的 MMF 线程执行 `ap dispatch --spec <直接 Spec> --waves '[["DD-101"],["DD-102","DD-103"]]'`。波次取 `to-tickets` 发布结果。GitHub 用完整 issue URL。当前版有独立免拆确认时传 `[[Spec坐标]]`，Spec 签版和免拆依据分别核对。按当前依赖与授权派发返回的 `missing_dev`。
2. 对当前波次每个可开工 ticket 走下方四步，使用 `--stage dev`、票面任务类型、`isolation: "worktree"` 和 `role: "implementation"`。叶子基于 MMF 已提交的集成基线，登记时 `--base` 指向 MMF 集成分支。单张票也执行此步。登记后等待原生叶子结果。
3. 开发者交回提交与聚焦验证。MMF 集成后将该 Dev lane 调到 `done`，继续下一波。审查发现交原开发者或独立 `repair` 叶子。恢复时先对照账本与原生线程，已有写者先核实归属；历史自写的提交保留，派发缺口如实上报。

1. **计划**：
   ```bash
   ap plan --stage <stage> --issue <issue> [--map <Map> | --epic <Epic>] [--seq <N>] \
     --label "<中文简写>" [--group-label "<分组简写>"] \
     [--task <任务类型> | --review-scope <implementation|whole-change> --axis <standards|spec>]
   ```
   `dev`、`repair`、`fix` 显式传票面任务类型。`review` 显式传审查范围和轴。`test` 默认 `testing`，`search` 默认 `research`，`grill` / `proto` 默认 `design`。
2. **总控入组并改名**：若本线程尚未在 `plan.group` 内，先调 `t3_thread_group({ action: "group", group: plan.group })`；若 `plan.owner_title` 非空且本线程标题既不以本分组角色前缀（`[Map] ` / `[Epic] ` / `[Fix] `）开头、也不以 `[Coord] ` 开头，同步调 `t3_thread_update({ action: "rename", title: plan.owner_title })`。
3. **启动并入组**：
   - `plan.launch === "top"`：调 `t3_thread_launch({ title: plan.title, ...plan.launch_args, workspaceStrategy, message })`，再对返回的新线程调 `t3_thread_group({ action: "group", threadId, group: plan.group })`。
   - `plan.launch === "subagent"`：调 `delegate_task({ title: plan.title, ...plan.launch_args, isolation, role, task })`（自动继承分组）。
   - 审查任务贴入 `plan.review_prompt`，将 `<lane_id>` 替换为即将登记的 ID，将 `<head>` 替换为被审集成提交的完整 SHA。
   - `message` / `task` 写明首条命令与 issue 坐标。写任务声明「已在独立工作树里就地工作，不另建工作树或分支」。叶子 SubAgent 声明「你是叶子执行者，在当前线程独立完成，不再派生 SubAgent」。顶层会话原样贴入 `plan.callback_prompt`。
4. **登记**：
   ```bash
   ap register --id <lane_id> --plan-id <plan.plan_id> --task-id <taskId 或 launchId> --child <threadId> \
     --issue <issue> [--map <Map> | --epic <Epic>] --stage <stage> [--seq <N>] \
     --repo <主仓路径> --base <合入分支>   # 只读用 --read-only
   ```
   `register` 回读计划模型、总控与目标线程的分组、拓扑、标题前缀和顶层回报合同。匹配后将 issue 同步为 In Progress，并为顶层 lane 拉起 15 秒代码哨兵。失败时清理失败线程（`task_cancel` 或 `t3_thread_organize(archive)`）再重试。

完成条件：`ap register` 退出码 `0` 且 issue 回读为 In Progress。

### 3. 分诊

全链路分诊遵循 [principle-never-block-on-the-human](../principle-never-block-on-the-human/SKILL.md) 与 **Escalation Policy**，按 **Type 1 / Type 2 Decisions** 划定授权边界：

- **Type 2（可逆）自动推进**：MMF 规划 Spec 期间的设计取舍、测试 Seam 选择、常规重试与调度异常，默认由总控对照 Epic 意图直接裁决并推进，禁止 `ap escalate` 阻塞人类。普通异常/运维自动回复跑 `ap record-reply --id <lane_id> [--decision "<代决记录>"] --note "<摘要>"`（默认 `ops` 模式，3 轮熔断），退出码 `0` 再发 `t3_thread_send`（待回答提问用 `t3_pending_request`）；退出码 `2` 时以 `circuit_breaker` 上报。
- **Spec 多轮对齐（Evaluator-Optimizer Loop）**：MMF 在 `planning_mode: auto` 下遇到可逆分歧或完成 Spec 草稿时，以 `handoff --reason coordinator-review` 交给 Epic 总控。总控对照 Epic 的目标、范围、Interface 与 `Blocked by` 评估，跑 `ap record-reply --id <lane_id> --mode spec-align --progress <版本或缺口签名> [--decision "<Type 2 代决记录>"] --note "<修订摘要>"` 后发回修订指令。Spec 对齐硬上限 **6 轮**，连续 **2 轮**无实质进展提前触发 `circuit_breaker`（退出码 `2`）升级人类；代决记录只增不覆写。
- **Spec 终审放行（`spec_signoff`）**：总控确认 MMF Spec 已对齐 Epic 后，通知 MMF 按 [to-spec](../to-spec/SKILL.md) 经 `smyw` 打开 Spec 预览，以 `handoff --reason spec_signoff --preview <smyw URL>` 交接已探活地址。总控跑 `ap escalate --id <lane_id> --kind spec_signoff --preview <smyw URL> [--decisions "<摘要>" | --no-proxy-decisions] --reason "<一句话>"` 挂起等待用户授权（已记账的 `--decision` 自动带入）。收到确认后把原文 `t3_thread_send` 给 MMF 并跑 `ap resolve --id <lane_id>`。通过 `spec_signoff` 与 `resolve` 后，MMF 才可执行 `ap dispatch`。
- **阶段边界**：阶段切换只能在同拓扑内进行；Spec 获人工确认并进入实施后，由原 MMF 会话按登记的波次派出叶子。
- **强制升级类别（Type 1 与终审）**：`ap escalate` 必须显式传 `--kind <irreversible|scope_drift|spec_signoff|merge_signoff|circuit_breaker>`，CLI 拒绝无类别或 Type 2 升级。MMF 交付的常规人工门禁只有 `spec_signoff` 与 `merge_signoff` 两处（均复用 `smyw` 审阅壳）；其余仅在 Type 1 不可逆操作（删数据、强推共享分支、外部发布、缺权限或密钥）、`scope_drift`（超出已批 Epic 边界或需改 Epic 意图）、Map 决策票或 `circuit_breaker` 时升级。首次进入强制升级或更换类别时，CLI 落盘后发一次 macOS 通知，`poll.escalated` 提供待办卡片。合入确认按下节执行。其他类别收到用户批复后把原文 `t3_thread_send` 给目标线程，再 `ap resolve --id <lane_id>`。

#### MMF 送审与合入确认

1. 核对当前 head 的独立审查、目标分支、验证与平台门禁。等 Dev、Test、Repair 和 Review 收口。每个审查者在直属的独立 Review lane 写入 `ap register` 返回的 `result_file`，路径为 `<账本绝对路径>.<lane_id>.json`。通过记录示例

   ```json
   {"lane":"review-spec","axis":"spec","head":"<送审提交完整 SHA>","outcome":"pass","openFindings":0}
   ```

   `axis` 为 `standards` 或 `spec`。`outcome` 为 `pass`、`block` 或 `skipped`，`openFindings` 只计未处理的 P0/P1，P2/P3 写入 `deferred` 数组、不阻断。

   **必需检查**：送审前 `ap` 按集成树改动和各验证 Skill 的 `coverage.json` 求必需检查（`scripts/required-checks.js solve`）。命中的检查由 `ap` 用 `git archive` 导出当前 head 到临时目录亲自执行（脱离工作树脏改动，`run` 只能依赖已提交文件），不采信任何回执；威胁模型面向诚实但会犯错的 lane，主动篡改 `.git` 对象库、本地 hook/filter 或宿主环境归 Out-of-Scope（最高记 P2）。执行失败、覆盖代码与 `fingerprint` 不符（过期检查）或覆盖记录不可读时阻塞，归 implement。同一改动改验证本身（验证 Skill 目录或 `harness` 声明的支撑文件，`coverage.json` 只更新 `fingerprint` 除外）、缩小 `covers` 或 `harness`、改 `run` 或 `pass`、删除验证 Skill 时判覆盖被削弱，归人确认（Type 1），由人在目标分支单独提交。

   **增量复审，不重复审**：同轴首轮审整段改动，一次按等价类报全 P0/P1。同轴已审过当前 head 时 `ap plan` 拒绝再派审：上轮 block 先修复提交，上轮 pass 直接送审。修复后 head 变化时只派增量复审：只审上轮 head 到新 head 的改动并核对上轮反例及同类，结果 JSON 原样带 `ap plan` 给出的 `base` 与 `prior`（上轮结果文件摘要）；这两个值在派审时记进账本，结果文件漏写或改写都按无效结论阻断。同轴审查在途时 `ap plan` 拒绝再派。门禁要求同轴轮次从最近一次整段审查起逐轮相连，跳过阻塞轮、事后改写旧轮或缺结论都阻断。同轴连续 2 轮 `block` 后，`ap plan` 默认拒绝直接派第 3 轮复审：先回 `to-spec` 核对前提、补判定表维度/TLA+ 模型或定清威胁边界，再带 `--premise-reviewed` 放行（或升级人）。仅 Standards 有据免查可记 `skipped`，并在 `reason` 按[门禁回执合同](../to-tickets/references/delivery-contract.md#冻结与交回)给出独立依据。详细报告可另存 Markdown。
2. 按[预览门](../git-rebase-main/references/closeout.md#预览门)生成 `compare/plan.json`，准备 `implement` 的 `{input, record}` 文件。MMF 用 `ap handoff --reason awaiting_merge --summary "$MMF_PLAN $COMPARE"` 交接两个文件路径。总控核对路径后登记送审，当场运行验证并绑定对比页

   ```bash
   ap set-stage --id <lane_id> --stage awaiting_merge --mmf-plan "$MMF_PLAN" --compare "$COMPARE"
   ```

   `MMF_PLAN` 指向冻结的实现验收计划及回执，`COMPARE` 指向已生成的 `compare/plan.json`。送审成功后再用 smyw 打开绑定后的对比页，经 `ap escalate --id <lane_id> --kind merge_signoff --preview <smyw URL> --reason "<一句话>"` 向用户呈现。
3. 收到本次对比页的 smyw 确认后，执行 `ap resolve --id <lane_id>` 并登记合入确认。命令核对当前证据、对比页字节及 `.live-inbox/approved-vN.md` 的确认时间

   ```bash
   ap set-stage --id <lane_id> --stage merge_confirmed
   ```

   读回 `merge_confirmed` 后，才将确认原文交给 MMF owner 合入。旧账本缺送审记录时从第 2 步重走。独立 Fix 继续用原 `awaiting_merge` 等用户确认。

送审被拒时按 `blocks` 修复各关缺口。缺 Review JSON 时，由原独立审查者补登记路径上的文件。旧 Review 只有外部报告、没有 `result_file` 时，登记新 Review lane 取得当前 head 的正式 JSON。读取失败可在来源恢复后重试同一步。证据过期则从送审重做。

### 4. MMF / 非搜索顶层会话收口与归档

1. **MMF 合入读回**。PR/MR 的关闭关系只指向直接 Spec issue。合入后，MMF 会话在本地主干跟进远端，用 `ap handoff --reason done --summary "<合入与验证结果>"` 交接。
2. **MMF 收口**。收到 done 交接后由登记 owner 运行 `ap set-stage --id <lane_id> --stage done`，读回目标分支包含送审提交、直接 Spec 状态已同步及树已回收。写 Issue 后回收失败时保留 `pending`，修复树的问题后重跑同一命令。T3 账本绑定的直接 Spec 走这个入口关闭。`ap sync-issue` 用于 Epic 收口等独立同步，herdr-autopilot 的独立 `sync-issue` 沿用其自己的 tracker 同步合同，该入口直接按参数同步 tracker 状态，读取范围不含 T3 账本。
3. **Epic / Map 总控归档与续推**：收到下属顶层会话（Epic / MMF / Grill / Proto）的回报或哨兵唤醒后，核对账本与 issue 状态，归档已收口顶层会话（`t3_thread_organize({ action: "archive", threadId })`），随即派出下一个解锁的 MMF 或 `frontier` 票。当前 Epic 全部 MMF 落地后执行 [Epic 收口](#epic-收口)。
4. **保留例外**。暂缓关 issue 加 `--keep-issue-open`，留树加 `--keep-tree`，两者可同时指定，均须附 `--reason "<原因>"`。MMF 关闭仍核对合入确认和目标分支。保留项写入 `delivery.kept`，中断后用原选项重试或省略选项沿用账本决定。

完成条件：已合入的工作树/分支已回收，已收口会话已归档，已派出解锁工作或完成 Epic 收口。

### Epic 收口

1. Epic 总控读回 Epic 的 MMF 清单及各项合入、预览附件与验收证据，确认全部 MMF 已 `Done` 且目标主干包含全部落地提交；若有跨 MMF 集成检查则在目标主干运行一次自动验证，发现阻断先修复。
2. 全部通过后直接执行 `ap sync-issue --issue <Epic> --target done`，读回 Epic Done 并按总控归属归档（各 MMF 均已逐次完成人工预览与合入确认，不再增设第二层人工 Review 等待）。已获持续推进授权的路线图随即启动下一个解锁的 Epic。

完成条件：Epic 全部 MMF 已读回 Done、Epic 已读回 Done，总控已按归属归档。

### 5. 汇报

只报本轮 `poll` 的变化项，线程引用一律用原样 `link`：
- 本轮推进或归档的 lane（`lane_id`、`issue`、动作）。
- `escalated` 待办卡片使用 `lane_id`、`kind`、`reason` 和可选 `preview`。说明请人决定的事项与推荐理由。`spec_signoff` 附已探活的 `smyw` 地址和 `decisions`；Spec 带 TLA+ 模型时，卡片列出需用户运行的 `/statechart` 和它的违规路径，用户在同一次终审里处理，不另开升级。
- `awaiting_merge`：PR/MR 坐标、验收状态与 `smyw` 对比页确认进度。

## 交付关口回归

`node --test skills/t3code-autopilot/tests/autopilot.test.js` 使用临时账本。S11 读回用例在临时 `HOME` 与 `XDG_*` 下加归档输入，`HOME/.agents/skills/smyw` 指向待验工作树的 `skills/smyw`。

- `DD851_ARCHIVE` 指向完整 DD-851 v3 快照，含 `readback-v3.md`、当前及 v3 双归档和 v3 确认文件。可用 `--test-name-pattern='S11 DD-851 v3'` 单跑拒绝路径。
- `DD851_V4_ARCHIVE` 指向完整 DD-851 v4 归档，含 `readback-v4.md`、当前及 v4 双归档和 v4 确认文件。`DD851_V4_DISPATCH` 指向同版冻结的 `dispatch-v4.json`。可用 `--test-name-pattern='S11 DD-851 v4'` 单跑开工与送审。

## 交接

总控上下文过大时，新顶层会话对每条活跃 lane 跑 `ap adopt --id <lane_id> --from <原线程 ID>`（同步迁移分组总控绑定），新线程入组后跑 `ap poll --full` 并重建心跳，原线程删旧心跳。
