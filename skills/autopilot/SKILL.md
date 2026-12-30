---
name: autopilot
description: 在 T3 Code 或 Refresh 里按 Map / Epic / Fix 分组调度。遵循 principle-never-block-on-the-human 与 Escalation Policy：Type 2 可逆决策由总控自解并多轮对齐 MMF 合同（AEL 薄合同或弹性 Spec），仅 Type 1 不可逆决策、MMF 终审放行与合入确认经人工签核后落地收尾，全体 MMF 落地后直接收口 Epic。
disable-model-invocation: true
---

# Autopilot

Main script: `node scripts/autopilot.js <cmd>` (abbreviated `ap <cmd>`); Decision Ledger: `scripts/decisions.js`; topology mapping: `scripts/topology.js`. All scripts output JSON and exit non-zero on failure. Multi-PR gates, mainline checks, and zero-write halts live in [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md) (stacked and verify-only runs use [`autopilot-stack.md`](../dimon-mode/playbooks/autopilot-stack.md)).

## Reference Pointers

- **MMF submission, Required Check, Interdiff Review, `merge_confirmed`, or S11 gate regressions** → [`references/submission-and-gates.md`](references/submission-and-gates.md)
- **Failure triage (`Suspect state before code`), retention exceptions, Epic Closeout, or Coordinator `ap adopt` handoff** → [`references/closeout-and-recovery.md`](references/closeout-and-recovery.md)
- **Refresh Bot dispatch** → [first message, delivery receipts and replacement](references/bot-dispatch.md)

## Refresh Bot Dispatch

1. The Bot checks its existing ticket-to-thread record, resolves the configured work profile, and calls `t3_thread_launch` in the project with `notifyOnCompletion: true`. Use the [first message template](references/bot-dispatch.md#first-message).
2. The launched thread runs `ap plan --stage <epic|mmf|fix> --issue <ticket>`. For MMF or Fix it also passes `--task <profile> --base <branch>`. Supply `--epic <parent-or-self>` when known. A verified Bot launch returns `launch: "self"` and the registered lane. Apply the returned thread actions before dispatching children.
3. The project thread coordinates approval and closeout. It records handoffs, then sends and verifies them through `ap bot-notify`. For a human approval request, the Bot presents the exact reply in its conversation and passes the original message and thread IDs to the project thread. The project thread verifies the approval as described in [Decisions and Delivery](references/bot-dispatch.md#decisions-and-delivery).

## Three-Layer Gates and Delivery Topology

- **Inside slices (deterministic gates, zero LLM review)**: Run only tests, scripted E2E, lint, and Required Checks inside child slices. After each step, append one decision and evidence pointer via `node scripts/decisions.js append --file <decisions.tsv> --slice <id> --decision "<summary>" --status <pass|warn|block|escalate|fail|unknown|info> [--failure-owner <env|coordinator|worker>] --reason "<reason>" --evidence "<path-or-URL>"`.
- **MMF closeout (Independent Verifier gate)**: Converge to **Required Checks** + **1 round of author/judge-separated Independent Verifier** (`"axis":"verifier"`, `parent vs head` in a real runtime environment; pure library / non-interactive repos fall back to real public API proof + P0/P1 defect gating). Default to `deterministic-only` when deterministic gates are green and no `code-review` §1.6 risk trigger fires.
- **Human review (morning audit)**: Run `node scripts/decisions.js attention --file <decisions.tsv> --out <Attention.md>` to extract exceptions from `decisions.tsv`, merge with the Independent Verifier summary, and mount on `smyw <dir> --adapter audit`.
- **Inter-MMF topology (`1 MMF = 1 MR`)**: Run `node scripts/topology.js plan --input <mmfs.json>` to route independent disjoint MMFs to `Autopilot-full` (parallel) and dependent or write-overlapping MMFs to `Autopilot-stack` (Stacked PRs). Land bottom-up contiguous verified prefixes via `topology.js merge-prefix`, and verify post-rebase carryover with `topology.js patch-id --repo <dir> --base <ref> --head <ref>`. Keep serial slices inside an MMF on the same MR branch.

## Model Routing

Select the **Execution Profile** (`work.<id>`, backed by a **Model Pool** in `groups`) before every top-level session, leaf Subagent, or cross-harness dispatch, and re-select whenever a session transitions between splitting, implementation, testing, or review. Config is read via `scripts/model-routing.js`.

- **Registered lanes**: When `ap plan` returns `launch_args`, spread them verbatim into the launch call and pass `plan.plan_id` to `ap register`. When it returns `launch: "self"`, apply its `thread_actions` and continue in the registered thread. Resume already-registered lanes from their ledger entry.
- **Ad-hoc tasks or cross-repo Coordinators**: Run `ap catalog`, then `ap model --launch <top|subagent> --task <type>` (for reviews: `--review-scope <implementation|whole-change> --axis <verifier|standards|spec>`). Spread `launch_args` verbatim and step through `fallbacks[]` in order on provider unavailability.
- `top` launches via `t3_thread_launch` (`modelSelection`); `subagent` launches via `delegate_task` (`target`). Abort dispatch if the tool supports only inheritance; report the config entry and error if provider, model, or effort is unavailable.
- `model_route` returns config key, harness, model, and effort; `skill_prefix` returns `<P>` (`$` for Codex, `/` for all others).
- **Execution Forwarding (config-strict)**: When `ap plan --stage mmf|fix` returns `execution: { mode: "delegate", task: <executor> }`, the session plans, verifies, and integrates only; route every product-file edit through [`worker-dispatch`](../worker-dispatch/SKILL.md) on `work.<executor>` regardless of breakeven, and `ap escalate` if all executor candidates fail or trip the circuit breaker.

## Topology and Naming Contract

Each **Map**, **Epic**, and standalone **Fix** owns one session group bound to one top-level Coordinator thread; global max depth is **1** (top-level → leaf Subagent). Take all group names and titles from `ap plan`; `ap register` verifies them via Read-Back.

| Scenario | stage | Launch | Group Name (≤24 cols) | Thread Title (≤28 cols) | First Command |
| --- | --- | --- | --- | --- | --- |
| Map Coordinator | `map` | Top `t3_thread_launch` | `Map <Key> <short>` | `[Map] <Key> <short>` | `<P>wayfinder <map URL>` |
| Map search/research | `search` | Leaf `delegate_task` | Same Map group | `[Search] <Key> <short>` | `<P>wayfinder <map URL> <ticket URL>` |
| Map non-search ticket | `grill` / `proto` | Top `t3_thread_launch` | Same Map group | `[Grill\|Proto] <Key> <short>` | `<P>wayfinder <map URL> <ticket URL>` |
| Epic Coordinator | `epic` for Bot self-registration | Coordinator thread itself | `Epic <Key> <short>` | `[Epic] <Key> <short>` or `[Coord] <Key> <short>` | Run `<P>to-epic <goal & ref>` in this thread |
| MMF under Epic | `mmf` (`--seq N --task <profile>`) | Top `t3_thread_launch` | Same Epic group | `[M<N>] <SpecKey> <short>` | `<P>to-mmf` → `<P>to-tickets` → dispatch Waves → `<P>dimon-mode` push PR |
| Sub-ticket in MMF | `dev` / `merge` / `test` / `review` / `repair` | Leaf `delegate_task` | Same Epic group | `[Dev\|Merge\|Test\|Review\|Repair] <Key> <short>` | Execute single responsibility per ticket contract |
| Standalone Bugfix | `fix` (`--task`) | Top `t3_thread_launch` | `Fix <Key> <short>` | `[Fix] <Key> <short>` | `<P>dimon-mode` per `bug-fix.md` / `small-change.md` |
| Epic-scoped Bugfix | `fix` (`--task --epic <EpicKey>`) | Top `t3_thread_launch` | Joins `Epic <Key> <short>` | `[Fix] <Key> <short>` | Planned, registered, and closed by the Epic Coordinator |

- **Group and rename top-level first**: Join `plan.group` via `t3_thread_group` on the Coordinator before dispatching. Keep titles starting with `[Map] `, `[Epic] `, `[Fix] `, or `[M<N>] `; rename pure coordinator threads to `plan.owner_title` (`[Coord] <Key> <short>`). Leaf Subagents inherit the group automatically.
- **Cross-project routing**: When the target repo differs from the current T3 project, resolve `ap model --launch top --task planning`, launch the Coordinator in the target repo via `t3_thread_launch({ projectId, ...selection.launch_args, title, message })`, add it to the group, reply with its `link`, and end the turn.
- **Coordinator boundary**: Write only ledger and dispatch state; operate strictly on allowlisted lanes owned by this thread.

## Handoff to Coordinator

**Explicit Yield**: Process exit or thread idleness is never a completion signal—a lane hands off work solely by calling `ap handoff` inside its own thread:

```bash
ap handoff --reason coordinator-review --summary "draft ready for review"
```

- **Blocking handoffs (default fail-close)**: `coordinator-review`, `mmf_signoff`, `awaiting_merge`, and `blocked` pause lane progression until the Coordinator acknowledges via `record-reply`, `escalate`, `set-stage`, or `resolve`. Add `--preview <smyw URL>` when a preview exists. For MMF `awaiting_merge`, pass `--mmf-plan <abs-path>` (validated fail-close; add `--compare <abs-path>` for UI changes).
- **Non-blocking progression**: Keep internal slice progress and deterministic green checks silent inside the lane without waking the Coordinator; emit `done` only after merge and mainline sync so the Coordinator settles and advances the next unblocked unit immediately.
- Pass `--id <lane_id>` when a thread owns multiple active lanes. Caller identity comes from T3-injected `T3CODE_THREAD_ID`. The shared sentinel coalesces pending changes while the Coordinator is busy and delivers one wakeup once idle.

## Main Loop

On every wakeup (native leaf result, sentinel `[autopilot WAKE]`, heartbeat, or user message), execute in order:

### 1. Poll

```bash
ap poll            # --full also lists silent lane identities; on sentinel wake, triage directly from its snapshot
```

- `quiet` with no new tasks: report a single-line active count and end the turn (explicit no-op prevents hot-loop churn).
- `dispatch_diagnostics`: on `dispatch_needed`, the owning MMF runs `ap dispatch`; on `missing_dev`, continue dispatching the listed sub-tickets.
- `needs_attention`: triage handoffs by `reason`, `summary`, and `preview`; answer pending prompts via `t3_pending_request`.
- `unsettled_done`: execute each item's `action` (`t3_thread_organize` settle).
- `stalled` (idle ≥20m with no active runs, children, or pending signals) or `missing`: apply **Suspect state before code** per [`references/closeout-and-recovery.md`](references/closeout-and-recovery.md) before retrying or replacing.
- `sentinel_needed: true`: run `ap watch` to restore the 15s zero-token sentinel (`--managed` unloads when active lanes hit zero).
- `heartbeat_needed: true` (optional fallback): create a 20m `schedule_task` bound to this thread and record via `ap heartbeat --set <id>`; when `heartbeat_idle: true`, delete it and run `ap heartbeat --clear`.

Done when: poll state and heartbeat state are recorded.

### 2. Enqueue (four sequential steps; stop on failure)

**Finish-Before-Start (`One Plan at a Time`)**: Focus capacity on completing and landing the highest-priority active Epic / MMF end to end. When the active Epic or MMF is blocked, keep capacity idle and converge the blocker instead of starting a new lower-priority Epic (exception: shared infrastructure unblocking multiple plans).

For Map work, run `ap frontier --map <map>` first and dispatch only undispatched `frontier` tickets (`research` → `search` Subagent; other tickets → `grill` / `proto` top-level; new Epics get their own `Epic` group).

An MMF top-level session owns implementation, review fixes, integration, and acceptance in one context by default. Split only when the Spec carries `拆票依据: parallel|relay <reason>` and native child tickets exist. For standalone MMFs, pass the same coordinate to `--epic` and `--issue` and read back no native parent; for Epic MMFs, verify group match and keep the integration branch free of the Epic key.

1. **Register Waves (`ap dispatch`)**: Inside the MMF thread, run `ap dispatch --spec <direct MMF> --waves '[["DD-101"],["DD-102","DD-103"]]'` (pass `[[MMF ref]]` for an unsplit MMF; pass `--linear-transport mcp` for Magpie MCP projects; pass `--completed '<JSON map of ref to SHA>'` on recovery). Dispatch returned `missing_dev` items per dependencies.
2. **Dispatch Wave slices (split MMFs only)**: For each runnable ticket in the current Wave, launch `--stage dev` with `isolation: "worktree"` and `role: "implementation"` off the committed MMF integration baseline. When `plan.json` `breakeven` favors parallel multi-file / Straggler execution, bridge through [`worker-dispatch`](../worker-dispatch/SKILL.md) (`gate validate-plan --start-base <mmf_start_base>` → `gate render-prompt` → `ap plan --stage dev` → `delegate_task` → `ap register --id <slice_id>`).
3. **Integrate finished Waves**: Collect commits and focused verification (Mandatory Handback JSON for `worker-dispatch`), merge via `gate merge-wave --decisions <decisions.tsv>` (with real `duration_ms`), run repository-wide **Integration Gates** centrally on the MMF integration branch, transition merged Dev lanes to `done`, and advance. Route review findings back to the original code author (use `repair` only when that writer is gone).

For each dispatched lane, execute these 4 steps:

1. **Plan**:
   ```bash
   ap plan --stage <stage> --issue <issue> [--map <Map> | --epic <Epic>] [--seq <N>] \
     --label "<short-label>" [--group-label "<group-short>"] \
     [--task <task_type> | --review-scope <implementation|whole-change> --axis <verifier|standards|spec>]
   ```
   Pass `--task` explicitly for `mmf`, `dev`, `repair`, and `fix`. Defaults for non-coding stages: `map`/`epic` → `planning`, `test` → `testing`, `search` → `research`, `grill`/`proto` → `design`.
2. **Group and rename Coordinator**: Join `plan.group` via `t3_thread_group`; rename pure coordinator threads to `plan.owner_title`.
3. **Launch and group**:
   - `top`: `t3_thread_launch({ title: plan.title, ...plan.launch_args, workspaceStrategy, message })` + `t3_thread_group`.
   - `subagent`: `delegate_task({ title: plan.title, ...plan.launch_args, isolation, role, task })`.
   - Include first command, issue coordinate, and for top-level lanes paste `plan.callback_prompt` verbatim; for reviews paste `plan.review_prompt` with `<lane_id>` and `<head>`.
   - For write tasks, state: "You are already in an isolated worktree; work in place without creating another worktree or branch." For leaf Subagents, state: "You are a leaf executor; finish independently without spawning Subagents. Run only slice-scoped Local Action Checks inside your temporary `t3/*` worktree; leave repo-wide branch/governance hooks to the Integration Gate."
4. **Register**:
   ```bash
   ap register --id <lane_id> --plan-id <plan.plan_id> --task-id <taskId or launchId> --child <threadId> \
     --issue <issue> [--map <Map> | --epic <Epic>] --stage <stage> [--seq <N>] \
     --repo <main-repo-path> --base <merge-branch>   # --read-only for read-only lanes
   ```
   On failure, clean up the failed thread (`task_cancel` or `t3_thread_organize(archive)`) before retrying.

Done when: `ap register` exits `0` and issue Read-Back is In Progress.

### 3. Triage

All Triage follows [principle-never-block-on-the-human](../principle-never-block-on-the-human/SKILL.md) and **Escalation Policy** (**Type 1 / Type 2 Decisions**):

- **Type 2 (reversible) auto-advance**: Decide MMF design trade-offs, test seams, routine retries, and scheduling hiccups directly against Epic intent. Run `ap record-reply --id <lane_id> [--decision "<proxy-decision>"] --note "<summary>"` (3-round circuit breaker), then reply via `t3_thread_send` or `t3_pending_request` on exit `0`; escalate as `circuit_breaker` on exit `2`.
- **Multi-round Spec alignment**: On `coordinator-review` under `planning_mode: auto`, evaluate against Epic goals/scope/Interface/`Blocked by`, run `ap record-reply --id <lane_id> --mode mmf-align --progress <version-or-gap-sig> [--decision "<Type 2 proxy decision>"] --note "<revision-summary>"`, and send revision instructions (hard cap 6 rounds; early `circuit_breaker` after 2 consecutive no-progress rounds).
- **MMF contract final signoff (`mmf_signoff`)**: Escalate via `ap escalate --id <lane_id> --kind mmf_signoff [--preview <smyw URL> | --no-preview] [--decisions "<summary>" | --no-proxy-decisions] --reason "<one-liner>"`. Upon approval, forward verbatim via `t3_thread_send` and run `ap resolve --id <lane_id>` (if confirmed directly in the MMF thread or `smyw`, the MMF wakes the Coordinator via `ap handoff --reason mmf_signoff` for the Coordinator to verify and `resolve`). Run `ap dispatch` only after `resolve`.
- **Mandatory escalation kinds (Type 1 and final signoff)**: `ap escalate` requires `--kind <irreversible|scope_drift|mmf_signoff|merge_signoff|circuit_breaker>`. Routine MMF gates are `mmf_signoff` and `merge_signoff`; escalate otherwise only for Type 1 irreversible actions, `scope_drift`, Map decision tickets, or `circuit_breaker`.
- **MMF submission and `merge_signoff`**: Follow [`references/submission-and-gates.md`](references/submission-and-gates.md) for `Required Check`, `Interdiff Review`, `awaiting_merge`, and `merge_confirmed`.

### 4. Closeout and Settle

1. **MMF merge Read-Back**: PR/MR closing references point only to the direct Spec issue. After merge, sync local mainline to remote and emit `ap handoff --reason done --summary "<merge & verification results>"`.
2. **MMF closeout**: Run `ap set-stage --id <lane_id> --stage done` (verifies target-branch containment, issue status sync, worktree reclamation, and archives closed Epic/Fix issue trees). Execute all returned `thread_actions` (`t3_thread_organize` settle) in the same turn. For retention exceptions (`--keep-issue-open` / `--keep-tree`), Epic Closeout, or Coordinator context handoff (`ap adopt`), follow [`references/closeout-and-recovery.md`](references/closeout-and-recovery.md).
3. **Continue**: Dispatch the next unblocked MMF or `frontier` ticket; once all MMFs in an Epic land, complete Epic Closeout.

Done when: merged worktrees/branches are reclaimed, `ap poll` returns empty `unsettled_done`, and unblocked work is dispatched or Epic closeout is complete.

### 5. Report

Report only changes from this turn's `poll`, using verbatim thread `link`s:
- Lanes advanced or archived this turn (`lane_id`, `issue`, action).
- `escalated` cards (`lane_id`, `kind`, `reason`, optional `preview`) with recommendation rationale; for `mmf_signoff`, attach live `smyw` URL, `decisions`, and any `tla` check result.
- `awaiting_merge`: PR/MR coordinates, acceptance status, and `smyw` confirmation progress.
