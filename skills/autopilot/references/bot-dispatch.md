# Refresh Bot Dispatch

The Bot dispatches, reviews results, and asks the Chairman for decisions when needed. The project thread owns the ticket, its worktree, Autopilot gates, and child dispatch. This keeps project operations with the thread that can read and modify the repository, even after the Bot changes conversation.

## Launch

1. Check the Bot's recorded ticket-to-thread association with `t3_thread_read`. If there is already a responsible thread, continue there. Use the same `clientRequestId` when retrying a launch call. Store the returned thread link with the ticket for later wakes.
2. Resolve the installed delivery-pipeline work profile before launching. Use the same profile in the launch and the first message. `ap model --launch top --task <profile>` can produce read-only routing arguments on the dispatch host when the project permits that command. A Bot that does not run Autopilot uses its existing model resolver against the live delivery-pipeline configuration. Use the configured primary and fallbacks in order, typically `planning` for Epic.
3. Call `t3_thread_launch` with the target `projectId`, resolved `modelSelection`, a short title, `notifyOnCompletion: true`, and the message below. For MMF and Fix use `workspaceStrategy: {type: "worktree", baseRef: "<base>"}`. Epic planning may use the project root. Choose an authorized runtime mode that can send to the Bot. If the project's limits prevent it, the native wake still lets the Bot read the responsible thread and the notice remains pending.

### First Message

Fill the placeholders before submitting the text to `t3_thread_launch`. Supply the complete `ap plan` line from the examples. A plugin that generates a handoff can emit the same text for the Bot to send verbatim.

```text
在本会话负责 <票号或 URL>。目标与验收：<范围、证据、停止条件>。
先读 Autopilot Skill 并执行：<本票的 ap plan 命令>。
看到 launch: self 后，执行 thread_actions 并沿返回的 lane.id 继续。需要裁决、签核或收口时按 Autopilot 的 Bot 交接回报；保留人工批准。登记冲突时回报已有负责会话并结束本次重复派工。
```

Use one of these lines:

```text
ap plan --stage epic --issue DD-1200
ap plan --stage mmf --issue DD-1201 --epic DD-1200 --task backend --base main
ap plan --stage fix --issue DD-1202 --task backend --base main
```

Here `ap` stands for `node <Autopilot Skill 路径>/scripts/autopilot.js`. For a standalone MMF use its own key as `--epic`. Both labels default to `任务交付`. Add `--label` and `--group-label` to set more specific names. The script derives the lane ID, task ID, and Git repository from the launch. Use the target repository's own worktree and pass its intended merge branch explicitly. Apply regrouping and rename actions to the current thread, then continue. For an Epic proceed with `to-epic`. For a Fix use the applicable `dimon-mode` bug-fix workflow after registration. Expand the project Skill prefix if the host requires it. If `execution.mode` is `delegate`, follow config-strict execution forwarding.

Refresh writes the launcher into `launchedFrom` and `senderThreadId` on the first run. Autopilot joins the two and verifies Bot membership in the local Refresh registry. A same-machine launch can claim its ticket before Refresh finishes linking the launched thread back to the Bot. A regular agent launch must be registered by its Coordinator before planning top-level work. Cross-machine launches need a verified cross-environment Bot identity path from the host. Use a local Bot dispatch for this workflow.

## Decisions and Delivery

- For a Bot root use `ap handoff --id <lane> --reason coordinator-review|mmf_signoff|awaiting_merge|blocked --summary "<summary>"` with gate artifacts as applicable. Follow the usual MMF checks in the project Coordinator. Type 2 decisions stay with the Coordinator. Send a handoff when the Bot needs to review or help unblock the ticket.
- Use `ap escalate` for `mmf_signoff`, `merge_signoff` and other mandatory human decisions. In the escalation notice, `approval_request.reply` is the reply for that request. Show its ticket, approval type, reason, and PR URL and full head when present. Present the exact reply as a standalone line, for example `批准 DD-1234 合并 9fc8a71bd0`. If the Chairman says only `同意`, present the exact line for the relevant request. Each reply names one ticket, one approval type and one request. A decision change or new PR head produces a new reply. Repeating the same pending request keeps its reply.
- Once the Chairman's message reaches a run, pass its original thread ID and message ID to the responsible project thread. That thread runs `ap resolve --id <lane_id> --approval-thread <threadId> --approval-message <messageId>`. The original Bot conversation and later conversations registered to that same Bot qualify. Autopilot verifies a fresh, direct web or mobile user dispatch, the full message text and the current run. Quotes, relays, guest messages and queued edits creating an approval fail the check. When the original dispatch is unavailable, ask for a fresh message in the open Bot conversation. The Coordinator-thread command `批准 <kind> <lane_id>` also works with `ap resolve --id <lane_id> --approval-message <messageId>`.
- For Bot-managed `merge_signoff`, open the PR from the registered branch to its target before escalating. Autopilot reads the open PR and verifies its full head against the registered worktree. It rechecks the PR at `resolve`, and MMF rechecks it again at `merge_confirmed`. If the PR or head changes, sync the intended checkout, rerun any affected gates and reissue `merge_signoff`. Pending merge requests created before PR binding need a new escalation. Pass the approved SHA to the merge tool as `expectedHeadSha` (or `gh pr merge --match-head-commit <SHA>`). The existing head-bound smyw confirmation remains available.
- After verified landing, record the final summary via `ap handoff --reason done --summary "<evidence>"`, then run `ap set-stage --id <lane_id> --stage done`. Epic closeout checks all lanes and the ticket tree. Keep the same T3 thread and use the returned `bot_notify_cwd` as the shell working directory if its task worktree was retired. Send and record the completion receipt before running the returned settle action.
- For each pending notice, run `ap bot-notify --id <lane_id>`, call the returned `t3_thread_send` action with its parameters verbatim, then run `ap bot-notify --id <lane_id> --message-id <returned messageId>`. A queued message wakes the Bot and contains the issue, responsible thread and evidence. While the Bot turn is queued or running, the notice stays pending and the command returns `delivery.run_status`. Check the same receipt after the Bot's turn completes. On a send error or rotation, rerun without `--message-id` and retry the returned action. A terminal failure returns `retry: true`. Check the Bot error, then rerun without `--message-id` to obtain a fresh send action. Follow the Bot's decision or reply in the project thread. `ap list` shows pending notices, failed attempts and verified receipts. If there is no current conversation, open the Bot in Refresh and retry. `notifyOnCompletion` provides a native turn-end notice to the original caller.

## Recover a Dispatch

- A failed registration read-back leaves the original claim visible in `ap list`. Rerun the same `ap plan` in the same project thread. For a missing worktree use `t3_worktree_handoff` from the project thread and retry. For a model outside the configured primary and fallbacks, the Bot checks the live profile before retrying a launch. If grouping is missing, resume the same claim and apply its thread actions. A duplicate returns `existing.thread_id`, `existing.owner_thread`, `existing.lane_id` and `existing.status` in stderr JSON. The Bot follows its linked thread, or a user hands that thread to the Bot in Refresh when there is no existing Bot link.
- The project Coordinator's sentinel still watches ordinary child lanes. Run `ap watch` if `ap poll` reports a missing sentinel. A Bot generation change is handled by `ap bot-notify`, so the Bot does not need to inherit a sentinel or run `ap adopt`. A user-authorized project Coordinator takeover still uses `ap adopt` for each active lane, followed by grouping and `ap poll --full`. Every active Bot-managed lane carries its group’s approval requirement through takeover and into newly registered lanes, including after the originating lane closes. If the Bot also needs to contact the new Coordinator, give it that thread through Refresh.
- If an old executor truly cannot continue, have its original Coordinator reconcile its branch and PR, close or retain its child work, and settle its execution thread. In the new Bot-launched project thread the Chairman sends `批准替换 <old_lane_id>`. Rerun the same-stage plan with `--replace <old_lane_id> --approval-message <messageId>`. The old thread must be settled or archived with no active runs, child lanes or outstanding group work. An already confirmed merge must follow normal closeout. A successful replacement records `superseded` on the old lane and preserves its worktree, branch and evidence. The new lane gets its own gates and approval.
