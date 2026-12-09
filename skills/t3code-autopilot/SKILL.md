---
name: t3code-autopilot
description: 在 T3 Code 里用原生子线程推进多需求与缺陷修复，一个 Epic 一个会话分组，靠账本白名单与完成唤醒无人值守交付。
disable-model-invocation: true
---

# T3Code Autopilot

当前 T3 线程是总控。每条 lane 是总控经 `delegate_task` 派出的子线程，落进所属 Epic 的会话分组。多 PR 门禁、合入前主干判定、复签与停机零写入合同以 [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md) 为主（只验证不合并或有依赖栈时以 [`autopilot-stack.md`](../dimon-mode/playbooks/autopilot-stack.md) 为主）。本 Skill 只承载 T3 侧的派发、分组、唤醒、Issue 同步与回收。

脚本：`node scripts/autopilot.js <命令>`，以下简写为 `ap <命令>`。输出都是 JSON；失败即非零退出，账本不前进。

## 原生能力映射

| 需要 | T3 原生做法 |
| --- | --- |
| 起 lane | `delegate_task`，写任务 `isolation: "worktree"`，只读任务 `isolation: "shared"` |
| 收起侧边栏 | `t3_thread_group`：一个 Epic 一个分组，分组 id 由 `ap plan` 按 Epic key 算出 |
| lane 完成 | 子线程结束自动唤醒总控：`Delegated task … [completed]: <摘要>` |
| 卡死兜底 | `schedule_task` 心跳，绑定本线程，每 20 分钟一拍 |
| 回复 lane | `t3_thread_send` 发到子线程；完成后同样唤醒总控 |
| 回答提问 | `t3_pending_request`（`list` / `respond`）；权限审批它批不了 |
| 叫停 | `task_cancel` 原 `taskId`，连同该子线程后续各轮 |
| 收尾 | `ap set-stage --stage done` 回收工作树，再 `t3_thread_organize` 归档子线程 |

## 总控边界

- **总控只写账本与调度**：不改产品代码、不解冲突、不代输确认门（含 spec-preview confirm）。工具链 bug 开 `bugfix` lane 去修。
- **账本白名单**：只读取、回复、操作账本里登记过的子线程。用户手开的线程一律忽略。
- **lane 归登记它的总控**：`poll` 只报本线程的 lane，别的线程只给 `other_threads` 计数；对别人的 lane 写操作直接失败。
- **模型按配置**：target 只取 `ap plan` 的输出（来自 `~/.config/delivery-pipeline/model-roles.json`）。provider 不可用时停下报给用户，不换模型绕过。
- **Issue 状态强同步**：`register` → In Progress，`awaiting_merge` → In Review，`done` → Done；脚本每次写后回读，不符即失败。进展只靠这三步落到 tracker，不口头汇报代替。

## 主循环

每次被唤醒（子线程完成、心跳、用户发话）按顺序执行：

### 1. 巡检

```bash
ap poll            # 用户发话、新线程、上下文接力后的第一次用 ap poll --full
```

- `quiet` 且没有新任务：回复一行活跃 lane 计数，结束本轮。
- `needs_attention`：子线程已停（完成、失败、中断）或在等人回答。`tail` 是最后一条消息的尾部；不够判断时用 `t3_thread_read` 读该子线程最近 3 条。进第 3 步。
- `stalled`：子线程 20 分钟无更新却仍在跑。按 [pause-triage.md](../herdr-autopilot/references/pause-triage.md) 自动推进第 8 条处理，不等用户催。
- `missing`：读不到子线程。escalate。
- `heartbeat_needed: true`：建心跳并记下 id：
  `schedule_task({ title: "autopilot 心跳", schedule: { type: "interval", everyMs: 1200000 }, bindToCurrentThread: true, prompt: "[t3code-autopilot HEARTBEAT] 按 t3code-autopilot 主循环跑 ap poll" })`，然后 `ap heartbeat --set <scheduledTaskId>`。
- `heartbeat_idle: true`：`delete_scheduled_task` 删掉记录的心跳，再 `ap heartbeat --clear`。

### 2. 新任务入队（用户给出新任务时）

| 任务类型 | stage | 首条命令 |
| --- | --- | --- |
| 大需求 / Epic | `epic` | `<P>to-epic <目标与上下文>` |
| 明确单个 MMF | `spec` | `<P>to-spec <Epic URL> <MMF 标识与上下文>` |
| 已有 Spec 待拆票 | `tickets` | `<P>to-tickets <Spec 坐标>` |
| 已有票或交付 map | `pipeline` | `<P>delivery-pipeline-t3code <map 或 Epic 坐标>` |
| Wayfinder 地图前沿票 | `wayfinder` | `<P>wayfinder <地图 URL> <票 URL>` |
| Bug 修复 | `bugfix` | `<P>dimon-mode 按 playbooks/bug-fix.md 复现并修复：<现象与坐标>` |
| `small` | `bugfix` | `<P>dimon-mode 按「判定规模」一节确认 scope:small，再按 playbooks/small-change.md 实现：<现象与坐标>` |

`<P>` 取 `ap plan` 返回的 `skill_prefix`（Codex 为 `$`，其余为 `/`）。规模判定见 [`dimon-mode` 的「判定规模」](../dimon-mode/SKILL.md#判定规模)。Wayfinder 地图先跑 `ap frontier --map <地图>`，`frontier` 里每张票起一条 lane；`dispatched`、`claimed`、`blocked` 不派；四个列表都空时地图走完，向用户汇报终点。`grilling`、`prototype` 票停下等人时 escalate。

每条 lane 按四步入队，任一步失败就停在该步修好再继续：

1. **plan**：
   ```bash
   ap plan --stage <stage> --issue <本 lane 的 issue> [--epic <所属 Epic>] \
     --label "<中文简写[ 英文]>" [--group-label "<Epic 中文简写>"] [--task <backend|frontend|…>]
   ```
   lane 本身是 Epic 或无 Epic 的 Bug 时省略 `--epic`。Epic 第一条 lane 必带 `--group-label`。`bugfix` 必带 `--task`。输出给出 `title`、`group`、`target`、`skill_prefix`。
2. **派发**：`delegate_task({ title, target, isolation, role, task })`。目标仓不是本项目时在 `target.projectId` 填该仓的 T3 项目（`t3_project_list` 查）。子线程看不到总控历史，`task` 要自足，依次写：
   - 首条命令（按上表）与 issue 坐标；
   - 写任务加一句「你已在独立任务工作树里，就地在当前分支工作，不另建工作树或分支；交付到 PR/MR 待合入为止」；
   - 收尾要求：「结束时最后一条消息写：结果、PR/MR 坐标、未决问题」。
3. **分组**：`t3_thread_group({ action: "group", threadId: <childThreadId>, group })`，`group` 原样取 plan 输出。
4. **登记**：
   ```bash
   ap register --id <lane_id> --task-id <taskId> --child <childThreadId> \
     --issue <issue> [--epic <Epic>] --stage <stage> --repo <主工作树路径> --base <合入分支>
   ```
   只读任务用 `--read-only` 代替 `--repo` / `--base`。`register` 回读子线程，核对它在本 Epic 分组里、父线程是本总控、工作树归属合法，再把 issue 及未开始的父链置为 In Progress。登记失败时先 `task_cancel` 该 `taskId`，修好再从第 1 步重来。

lane 新建的 Spec 和 ticket 必须是该 issue 的原生子项：Spec 由 to-spec 读回 `--parent` 核对，ticket 由 to-tickets 读回父子关系。

### 3. 暂停分诊（`needs_attention` 或 `stalled` 非空时）

读 [pause-triage.md](../herdr-autopilot/references/pause-triage.md)，逐条判定。其中「send」一律指 `t3_thread_send` 发到 lane 的 `thread_id`；「pane 尾部」指 `poll` 的 `tail`。

- **自动推进**：先过熔断 `ap record-reply --id <lane_id> --note "<摘要>"`。退出码 `0` 才发回复：子线程在等提问时用 `t3_pending_request` 的 `respond`，否则 `t3_thread_send`。阶段切换（如 to-epic 完成转 to-spec）时同步 `ap set-stage --id <lane_id> --stage <next>`。退出码 `2` 表示熔断，lane 已转 escalated，列入本轮上报。
- **升级人类**：缺权限或凭证、等权限审批、不可逆操作、熔断、同类失败连续两次未定位根因时 `ap escalate --id <lane_id> --reason "<一句话>"`，不向子线程发输入。to-epic / to-spec / to-tickets / dimon-mode 链路内的常规规划与拆票裁决由总控拍板推进。
- **PR/MR 就绪待合入**：`ap set-stage --id <lane_id> --stage awaiting_merge`。
- **流水线内子票**：`pipeline` lane 里 Spec 与各票状态由 delivery-pipeline Driver 推进，总控不手工同步。Driver 报同步失败时 escalate；修好后补一次 `ap sync-issue --issue <key> --target <started|review|done>`。
- **用户批复已升级项**：把拍板原文 `t3_thread_send` 给对应子线程，再 `ap resolve --id <lane_id>`。

### 4. 验收和清理

用户发话的回合也检查 `awaiting_merge`。PR/MR 已合入、本地合入分支已更新后：

```bash
ap set-stage --id <lane_id> --stage done
```

脚本核对工作树归属、洁净状态和「任务分支已是合入分支祖先」，回收工作树与本地任务分支，再把直接 issue 置为 Done 并回读（父项只读）。只读 lane 没有工作树，只关 issue。issue 因外部部署或线上验收暂不能关时加 `--keep-issue-open --reason "<原因>"`（保持 In Review）；工作树要留作证据或 squash 后证明不了已合入时加 `--keep-tree --reason "<原因>"`。失败时 lane 进 escalated，排除原因后重跑同一命令即可续跑。成功后 `t3_thread_organize({ action: "archive", threadId })` 归档子线程。lane 收口后重跑 `ap frontier` 或检查 Epic 下一个 Milestone，派出新解锁的工作，不等用户催。

洁净检查只放过两类可再生条目：指向主工作树同一路径的 `node_modules` / `.venv` 软链，和 `__pycache__`。

### 5. 汇报收口

只报本轮 `poll` 报出的项，`unchanged` 里等人的 lane 只在 `poll --full` 的回合重列：

- 本轮自动推进的 lane（`lane_id`、`issue`、动作、当前 stage），子线程用其 `link` 指代。
- `escalated`：每条给「卡点 + 推荐选项 + 理由」，方便用户一句话批复。
- `awaiting_merge`：PR/MR 坐标与验收状态。

## 交接

总控上下文已很大时交接到新线程：交接摘要写活跃 lane、原线程 ID 和待办。新线程对每条活跃 lane 跑 `ap adopt --id <lane_id> --from <原线程 ID>`，然后 `ap poll --full`。完成唤醒仍发往原父线程，所以新总控靠自己的心跳巡检：原线程删掉它的心跳并 `ap heartbeat --clear`，新线程按 `heartbeat_needed` 重建。

## 上下文预算

- 总控不读源码和完整 diff，只读 lane 的交付摘要与账本。
- 读子线程只取最近几条消息，不整段翻历史。
- `ap list` 只在核对账本时用。
