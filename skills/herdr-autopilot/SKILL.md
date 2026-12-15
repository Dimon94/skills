---
name: herdr-autopilot
description: 从 T3 Code 等外部宿主操控默认 Herdr 窗口，靠账本白名单隔离，按 dimon-mode 与 delivery-pipeline-herdr 自动推进多需求与缺陷修复。
disable-model-invocation: true
---

# Herdr Autopilot

Drive the default Herdr session (or `--session <name>`) from an external host such as T3 Code as the Herdr runtime adapter for unattended multi-PR delivery. Unattended multi-PR verification, pre-merge mainline checks, gate re-signing, side-effect-based stall detection, and zero-write halt contracts are owned by [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md) (or [`autopilot-stack.md`](../dimon-mode/playbooks/autopilot-stack.md) for verify-only or dependent stacks); this skill owns only the Herdr-side ledger allowlist, layout naming, model launch, event wakeup, issue sync, and resource reclamation.

## Herdr Runtime Boundaries

- **Coordinator writes only ledger and dispatch**: Never edit product code, resolve conflicts, or enter human confirmation gates (including `smyw` UI/audit approvals or legacy `spec-preview confirm`) on the user's behalf; open a `bugfix` lane to fix toolchain bugs. Follow steps 1, 5, and 6 of [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md) for all other multi-PR gates and re-signing rules.
- **Dual-backend runtime (TUI and Core)**: Supports both legacy TUI (`herdr`) and Mac App / `herdr-core` (`hc`). On `place`, resolve the backend in fixed order: `--backend tui|core` → env `HERDR_AUTOPILOT_BACKEND` → backend of active lanes in the same Epic (cross-backend conflict fails) → per-repo override and global default in `~/.config/herdr-autopilot/config.json` (set via `node scripts/autopilot.js config --backend <tui|core> [--repo <repo_path>]`) → auto-select when exactly one backend is running; if both or neither are running, fail-close. `register` freezes `lane.backend`; all subsequent polling, sending, watching, and reclamation route through the ledger's recorded backend.
- **Single default window**: TUI defaults to the `default` Herdr session; do not split separate sessions per task unless the user passes `--session`. The Core backend groups by `herdr.space` / `herdr.tab` tags; it can be driven purely via `hc` while the Mac App is closed and seamlessly hands over when reopened.
- **Ledger allowlist isolation**: Read, reply to, and operate strictly on `agent` / `pane_id` entries registered in the ledger; ignore all unregistered panes/agents opened manually by the user.
- **Lanes belong to their registering Coordinator thread**: Multiple T3 threads share one ledger. `register` binds the lane to the current thread (from T3-injected `T3CODE_THREAD_ID`); `poll` reports only this thread's lanes and summarizes others as an `other_threads` count; `watch`, `record-reply`, `set-stage`, `escalate`, and `resolve` fail on another thread's lane. Forward user approvals only to this thread's lanes. To switch Coordinator threads, run `adopt --id <lane_id> --from <old_thread_id>` in the new thread, then re-run `watch`.
- **Model from config**: Resolve each lane's harness, model, and effort solely via `launch` from the delivery-pipeline model config; `register` rejects panes not started by `launch`.
- **Zero focus stealing**: Pass `--no-focus` to all workspace / tab / pane operations; never rely on `--current` or the focused pane.
- **One workspace per Epic**: Each Epic owns one exclusive workspace holding its Spec, ticket, and bugfix lanes; `place` reuses the workspace by `--epic` or creates one if missing; `register` rejects cross-Epic sharing or scattering one Epic across workspaces.
- **2×2 grid and visual naming**: Each worker tab holds at most 4 panes split evenly top-left → top-right → bottom-left → bottom-right, rolling over to `-2` when full. Workspaces, tabs, and panes use `<IssueKey> <short-label>[ <tag>]`, validated by the script for display-width limits.
- **Strict issue status sync**: `register`, `set-stage --stage awaiting_merge`, and `set-stage --stage done` automatically sync tracker status and verify via Read-Back, failing closed on mismatch; never report progress verbally while leaving an issue in `Backlog`.

## Layout and Visual Naming

Unified format: **`<IssueKey> <short-label>[ <tag>]`** (lead with the issue key to prevent truncation, followed by a concise action/object label and optional short tag like `M3`, `API`, or `Job`). Wide characters count as 2 columns and ASCII as 1:

| Object | Max Width | Example | Notes |
| --- | --- | --- | --- |
| Workspace (left space) | 20 cols | `JB-512 ZeroDowntime M3` | Short Epic name starting with Epic key; set via `place --workspace-label` |
| Tab (top tab) | 20 cols (prefix ≤ 18) | `JB-512 Impl` / `JB-512 Impl-2` | Coordinator tab takes 1 pane alone; worker tabs hold up to 4 panes, rolling to `-2` |
| Pane (grid title) | 24 cols | `JB-548 ExpandJob`, `JB-546 DualGate` | Per-ticket/role title; script invokes `herdr pane rename` automatically |

Place parallel tickets via `place` (handles 2×2 splitting, naming, and ledger locking against races); when invoking `/delivery-pipeline-herdr` in the `pipeline` stage, pass the same short naming to `--tab-prefix` and `--title`.

## Main Loop

On every WAKE or user message, run these 5 steps in order:

### 1. Poll Snapshot

```bash
node scripts/autopilot.js poll
```

- When `status: "quiet"` and no new task is queued, end the turn with a single-line active lane count.
- Report each lane state once. Unchanged lanes go into `unchanged` (identity only, no tail); if all are unchanged, status is `quiet`. Never re-Triage lanes in `unchanged`.
- Use `poll --full` on user-message turns, fresh sessions, or the first poll after a context handoff to report full state.
- The script captures tail output only for registered lanes whose state changed to `idle`, `done`, or `blocked`, keeping main context lean.
- On receiving a `[herdr-autopilot WAKE]` message, jump straight to step 3 using the poll snapshot in its body.
- If the WAKE body disagrees with live Herdr state, after a context handoff, or upon a sentinel system notification, distrust the WAKE body and run `poll --full`.
- Non-empty `stalled` means a lane's state and tail have not changed for 10 minutes: advance it directly per item 8 of Auto-Reply in [pause-triage.md](references/pause-triage.md) without waiting for the user.
- Non-empty `unwatched` means subscribed lanes lack a launchd sentinel registration: re-run `watch` for each.
- Non-empty `unreleased` means a lane is `done` without closing via `set-stage done` and its pane is still open: re-run the `set-stage` command it prints for each.

### 2. Enqueue New Work or Bugs (only when the user provides a new task)

Select the entrypoint by task type:

| Task Type | Initial Stage | First Dispatch Command |
| --- | --- | --- |
| Large requirement / Epic | `epic` | `/to-epic <goal & context>` |
| Well-defined single MMF (AEL thin or Elastic) | `spec` | `/to-mmf <MMF & context>` |
| Existing MMF needing parallel child tickets (skip when single-lane suffices) | `tickets` | `/to-tickets <MMF ref>` |
| Existing tickets or delivery map | `pipeline` | `/delivery-pipeline-herdr <map or Epic ref>` |
| Wayfinder map (`wayfinder:map`) | `wayfinder`, one lane per frontier ticket | `/wayfinder <map URL> <ticket URL>` |
| Bug fix | `bugfix` | `/dimon-mode reproduce and fix per playbooks/bug-fix.md: <symptom & ref>` |
| `small` | `bugfix` | `/dimon-mode confirm scope:small per sizing section, then implement per playbooks/small-change.md: <symptom & ref>` |

See [sizing in `dimon-mode`](../dimon-mode/SKILL.md#scope-triage) for scope classification.

Wayfinder maps dispatch by frontier, mirroring Epic dispatch:

```bash
node scripts/autopilot.js frontier --map <map key or URL>
```

- `frontier`: open, unclaimed tickets whose `blockedBy` items are all closed and that have no non-done lane in the ledger. Launch one `wayfinder` lane per ticket with `--issue` set to the ticket itself.
- Do not dispatch `dispatched`, `claimed`, or `blocked` tickets. If the issue lacks the `wayfinder:map` label, `frontier` errors; route delivery maps through the `pipeline` row instead.
- Use a worktree when the map writes findings to the repo; use `--pane-only` for tickets that only comment on Linear.
- Re-run `frontier` after a lane closes to dispatch newly unblocked tickets. When all four lists are empty, the map is complete—report completion to the user.
- `grilling` and `prototype` tickets require human answers or review: `escalate` when the lane pauses for human input; never answer for the user. Advance `research` and `task` tickets automatically via pause Triage.

Enqueue steps:

1. Create an isolated worktree in the target repo via [git-worktree](../git-worktree/SKILL.md) (`worktree.sh new <type>/<scope>`) and place it in the Epic's workspace via `place`. If the Epic has no workspace yet, `place` creates one using `--workspace-label`; up to 4 panes per tab in a 2×2 grid with automatic workspace/tab/pane naming:
   ```bash
   node scripts/autopilot.js place \
     [--backend <tui|core>] --epic <Epic key> --cwd <task-worktree-root> --issue <issue key or URL> \
     --tab-prefix "<short-label[ tag]>" --pane-label "<short-label[ tag]>" \
     [--workspace-label "<short-label[ tag]>"] [--exclude-tab <coord_tab_id>]
   ```
2. Launch the agent in the returned `pane_id` from model config (agent name matches `[a-z][a-z0-9_-]{0,31}`). Resolve harness, model, and effort strictly via `launch` from `~/.config/delivery-pipeline/model-roles.json`; never run `herdr agent start` manually:
   ```bash
   node scripts/autopilot.js launch --stage <stage> --agent <agent_name> --pane <pane_id> [--task <task_type>]
   ```
   `epic` / `spec` / `tickets` / `pipeline` / `wayfinder` default to `planning`; `bugfix` requires explicit `--task` (e.g., `backend`, `frontend`). If capability probing cannot find the configured model, `launch` fails—fix the config or escalate instead of switching harnesses.
3. Register the lane (`--pane` accepts only panes launched via `launch`, freezing harness and model in the ledger; `--label` is required and auto-prefixed with `<IssueKey>` and width-checked; pass `--keep-tab-label` when placing into a shared 4-pane worker tab), then attach the event watcher and send the first command:
   ```bash
   node scripts/autopilot.js register \
     --id <lane_id> --issue <issue key or URL> --repo <repo_path> --stage <stage> \
     --agent <agent_name> --pane <pane_id> --workspace <ws_id> --epic <Epic key> \
     --label "<short-label[ tag]>" [--keep-tab-label] \
     --worktree <task-worktree-root> --base <local-merge-branch>
   node scripts/autopilot.js watch --id <lane_id>
   node scripts/autopilot.js send --id <lane_id> --text "<first-command>"
   ```
   (On the Core backend, `launch` returns the live terminal address such as `t7`; pass that address to `register --pane`.)

For read-only tasks, pass `--pane-only` instead of `--worktree` and `--base`. For write tasks, start the pane in the newly created Task Worktree root.

`--issue` names the Epic, Spec, or ticket this lane serves; omitting it fails `register`. `--epic` names its owning Epic; omit when the lane itself is an Epic or a standalone bug, in which case `--issue` becomes the Epic and gets its own workspace. After `register` succeeds, the script moves the issue and any unstarted Linear parent chain (Spec / Epic) to `In Progress` and verifies via Read-Back, rejecting registration on failure or if the issue is already terminal. If a bug has no issue yet, file one per the target repo's debugging loop before registering, or escalate if lacking permission. Include the same coordinate in the first command (for an MMF under an Epic: `/to-mmf <Epic URL> <MMF id>`). New Specs and tickets created by a lane must be native children of that issue: `to-mmf` reads back `--parent` and `to-tickets` reads back parent-child links. Body links count only as related, not parented.

Route both the first command and all follow-up replies through `send`, which delivers using the frozen harness. Leading `/<skill>` is rewritten to `$<skill>` for Codex lanes; other harnesses receive verbatim text.

### 3. Pause Triage (only when `needs_attention` is non-empty)

Read [references/pause-triage.md](references/pause-triage.md) and classify each lane in `needs_attention`:

- **Auto-reply**:
  1. Pass the circuit breaker first:
     ```bash
     node scripts/autopilot.js record-reply --id <lane_id> --note "<reply-summary>"
     ```
  2. Only when exit code is `0` and `allowed: true`, send the reply through the unified entrypoint (routes automatically to `herdr` or `hc` by ledger ownership and backend):
     ```bash
     node scripts/autopilot.js send --id <lane_id> --text "<reply-body>"
     ```
     If the stage transitioned (e.g., `to-epic` finished and moves to `/to-mmf`), also run `node scripts/autopilot.js set-stage --id <lane_id> --stage <next_stage>`.
  3. Exit code `2` indicates the consecutive auto-reply circuit breaker tripped (auto-marked `escalated`); stop auto-replying and include it in this turn's report.
- **Escalate**:
  Escalate only for missing external permissions/credentials, irreversible actions, circuit-breaker trips, or two consecutive failures of the same class without a Root Cause; never send input to the pane. Routine planning and ticket-splitting decisions inside `to-epic` / `to-mmf` / `to-tickets` / `dimon-mode` are decided directly by the Coordinator:
  ```bash
  node scripts/autopilot.js escalate --id <lane_id> --reason "<one-line-reason>"
  ```
- **PR/MR Ready to Merge**:
  When `delivery-pipeline-herdr` or `bugfix` has passed acceptance and awaits human merge (the script advances the direct issue to `In Review` with Read-Back):
  ```bash
  node scripts/autopilot.js set-stage --id <lane_id> --stage awaiting_merge
  ```
- **In-Pipeline Sub-Ticket Status**:
  Linear status for Specs and tickets inside a `pipeline` lane is driven automatically by the delivery-pipeline Driver; do not sync manually. Treat Driver sync failures as escalations; once fixed, backfill with `node scripts/autopilot.js sync-issue --issue <key> --target <started|review|done>`.
- **After User Resolves an Escalation**:
  Forward the user's decision verbatim to the corresponding `agent_name`, then run `node scripts/autopilot.js resolve --id <lane_id>` to resume automated polling.

### 4. Acceptance and Cleanup

Check `awaiting_merge` on user-message turns as well. Once delivery is accepted, the PR/MR is merged, and the corresponding local target branch is updated, run the command below. Run it for read-only tasks once results are delivered. Treat Herdr `idle`/`done` solely as a signal to inspect delivery results.

```bash
node scripts/autopilot.js set-stage --id <lane_id> --stage done
```

The script verifies the registered pane and agent, Task Worktree ownership, worktree cleanliness, and Git ancestry; reclaims the worktree, local task branch, and pane in order; moves the direct issue to `Done` with Read-Back; and marks the lane `done` only when all checks pass (parent Epic/Spec remain read-only and are not auto-closed). Read-only tasks (`--pane-only`) close only the pane and leave the issue open by default. If an issue cannot be closed yet due to external deployment or production acceptance, pass `--keep-issue-open --reason "<reason>"` (keeps it `In Review` and records the reason). If the worktree must be kept as evidence or squash merge prevents ancestry proof, pass `--keep-tree --reason "<reason>"` (keeps tree and branch while closing the pane). Never hand-edit the ledger to mark a lane `done`. Any step failure transitions to `escalated`; fix the cause and rerun the same command idempotently. Preserve state and report if legacy ledger records lack ownership or squash/rebase ancestry cannot be proved.

The cleanliness check permits two regenerable entries to be removed with the worktree: `node_modules` or `.venv` symlinks pointing to the same relative path in the Main Worktree, and `__pycache__` cache directories. Modified tracked files and all other untracked or ignored entries block reclamation.

### 5. Report and Close Out

Report only items emitted by this turn's `poll`; re-list waiting lanes from `unchanged` only on `poll --full` turns:

- Lanes auto-advanced this turn (`lane_id`, `issue`, action, current stage).
- `escalated` queue: `blocker + recommended option + rationale` for each so the user can approve in one line.
- `awaiting_merge` queue: PR/MR coordinates and acceptance status.
- Users can inspect or take over any session via `herdr` (TUI lanes) or Herdr Mac App / `hc attach <terminal_id>` (Core lanes).

After a Milestone closes, dispatch the next Milestone without waiting for the user. When Coordinator context grows large, hand off to a new Coordinator thread: include ledger path, active lanes, old thread ID, and pending items in the handoff summary; in the new thread run `adopt --id <lane_id> --from <old_thread_id>` and `watch --id <lane_id>` for each active lane, then run `poll --full`. Do not run indefinitely in one thread.

## Context Budget

- Coordinator never reads source code or full diffs—only lane delivery summaries and the ledger.
- Bound `herdr agent read` to a small tail window. Never `ls` or `cat` the ledger `lanes` directory or large logs.
- Never dump the full tool list.

## Event Wakeup

Run `watch` before the first `send`; subscribe each lane once. It records the current lane state in the ledger. macOS launchd manages one sentinel per Herdr session and T3 thread, restarting it on unexpected exit. Inspect it via `launchctl list <label>` using the `sentinel.label` returned by `watch`. While awaiting start or restart, `pid` may be `null` while the subscription remains active.

The sentinel polls this thread's subscribed lanes every 15 seconds, reading reported state and stall records from the ledger. Only on state change does it send a `[herdr-autopilot WAKE]` via T3-injected `$T3CODE_CLI_PATH thread send` carrying the JSON poll payload. Skill prefixes in tails are JSON-escaped and decode to verbatim text. Lanes with unchanged state and tail for 10 minutes are reported once under `stalled` to catch missed sub-worker wakeups or hung background commands. After restart, the sentinel reuses the ledger and never resends already-reported states.

The shared `runSentinel` entrypoint accepts an optional sync or async `isOwnerBusy(threadId)` probe. When provided, pending changes buffer while the Coordinator is busy and coalesce into one wakeup once idle, keeping only changes still valid on the latest poll. Herdr CLI treats the owner as idle; failed incremental deliveries fall back to manual Coordinator Triage.

Lanes unsubscribe upon entering `done` or `awaiting_merge`. When the last lane unsubscribes, the sentinel writes `nothing_watched` to its `sentinel.log` and unloads the launchd job. Re-run `watch` if a lane resumes. On SIGTERM, SIGHUP, or SIGINT, the sentinel logs the signal name before exiting.

- Never create `schedule_task`, cron jobs, or periodic polling timers.
- Emit at most one macOS system notification per transport failure and record it in the log path printed by `watch`. On seeing a notification, return to the Coordinator thread and run `poll --full`.
- If the wakeup channel breaks (`watch` reports missing T3 env, a system notification fires, or lanes progress with no WAKE), inform the user and switch to user-driven polling—still without periodic timers.
