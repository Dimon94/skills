---
name: autopilot
description: 在 T3 Code 或 Refresh 里按 Map / Epic / Fix 分组调度。遵循 principle-never-block-on-the-human 与 Escalation Policy：Type 2 可逆决策由总控自解并多轮对齐 MMF 合同（AEL 薄合同或弹性 Spec），仅 Type 1 不可逆决策、MMF 终审放行与合入确认经人工签核后落地收尾，全体 MMF 落地后直接收口 Epic。
disable-model-invocation: true
---

# Autopilot

Main script: `node scripts/autopilot.js <cmd>` (abbreviated `ap <cmd>` below); Decision Ledger script: `scripts/decisions.js`; topology mapping script: `scripts/topology.js`. All scripts output JSON and exit non-zero on failure. Multi-PR gates, mainline checks, and zero-write halts are defined in [`autopilot-full.md`](../dimon-mode/playbooks/autopilot-full.md) (stacked and verify-only runs use [`autopilot-stack.md`](../dimon-mode/playbooks/autopilot-stack.md)).

## Three-Layer Gates and Delivery Topology

- **Inside slices (deterministic gates, zero LLM review)**: Run only tests, scripted E2E, lint, and Required Checks inside child slices; do not dispatch LLM reviews. After each step, append one decision and evidence pointer via `node scripts/decisions.js append --file <decisions.tsv> --slice <id> --decision "<summary>" --status <pass|warn|block|escalate|fail|unknown|info> --reason "<reason>" --evidence "<path-or-URL>"`.
- **MMF closeout (Independent Verifier gate)**: Converge to **Required Checks** + **1 round of author/judge-separated Independent Verifier** (exploratory `parent vs head` acceptance in a real runtime environment; pure library / non-interactive repos fall back to real public API proof + P0/P1 defect gating). Retain **Interdiff Review** and 2-consecutive-`block` halt, without running heavy dual-axis reviews repeatedly over Prose Specs.
- **Human review (morning audit)**: Run `node scripts/decisions.js attention --file <decisions.tsv> --out <Attention.md>` in the background to extract exceptions from `decisions.tsv`, merge with the Independent Verifier summary, and mount directly on `smyw <dir> --adapter audit` for point-and-annotate feedback—do not launch a third wave of cross-model review.
- **Inter-MMF topology mapping (keep `1 MMF = 1 MR`)**: Run `node scripts/topology.js plan --input <mmfs.json>` to route automatically by `Blocked by` and `writeSet`—independent MMFs with disjoint write sets go to `Autopilot-full` (parallel); dependent chains or overlapping write sets go to `Autopilot-stack` (Stacked PRs). Land bottom-up contiguous verified prefixes with `topology.js merge-prefix`, and after rebase use `topology.js patch-id --repo <dir> --base <ref> --head <ref>` to decide whether prior Independent Verifier verdicts carry over. Serial slices inside an MMF land on the same MR branch—never split them into multiple PRs.

## Model Routing

Before launching any top-level session, leaf Subagent, or cross-harness task, select the **Execution Profile** (`work.<id>`, backed by a **Model Pool** in `groups`) matching that work. Re-select on each dispatch when a session transitions to ticket splitting, implementation, testing, or review. Config is maintained by `delivery-pipeline-setup` and read via `scripts/model-routing.js`.

- **Registered lanes**: Call `ap plan`, spread `...plan.launch_args` verbatim into the launch call, and pass `plan.plan_id` to `ap register`. `ap register` verifies the target thread's launch provider and model before advancing the issue. Resume already-registered lanes from their existing ledger entry.
- **Ad-hoc tasks or cross-repo Coordinators**: Call `ap catalog` to inspect available `{id, label, hint}` work types, then call `ap model --launch <top|subagent> --task <type>`. For reviews, replace `--task` with `--review-scope <implementation|whole-change> --axis <standards|spec|verifier>`. Spread the returned `launch_args` verbatim into the launch tool, and step through returned `fallbacks[]` in order on provider unavailability or LLM Cascade fallback. For independent harness switches, use `delegate_task`'s `target`.
- `top` calls `t3_thread_launch` with `modelSelection`. `subagent` calls `delegate_task` with `target`. Abort that dispatch if the tool supports only inheritance. If the T3 provider, exact model, or effort is unavailable, report the config entry and tool error.
- `model_route` returns the config key, harness, model, and effort; `skill_prefix` returns `<P>` (`$` for Codex, `/` for all others).
- **Execution Forwarding (config-strict)**: `ap catalog` exposes optional `executor` per work type (set per work row in Pipeline.app). `ap plan --stage mmf|fix` returns `execution: { mode: "direct" }` or `{ mode: "delegate", task: <executor> }` and bakes the matching contract into `callback_prompt`; `ap register` rejects a launch message missing it. Under `delegate`, the session plans, verifies, and integrates only; every product-file edit goes through [`worker-dispatch`](../worker-dispatch/SKILL.md) on `work.<executor>` regardless of breakeven, and `ap plan --stage dev|repair` from that MMF rejects any other `--task`. When all executor candidates fail or trip the circuit breaker, `ap escalate` instead of editing as Architect. Without `executor`, the session implements itself as before.

## Topology and Naming Contract

Each **Map**, **Epic**, and standalone **Fix** occupies its own session group bound to one top-level Coordinator thread; global max depth is **1** (top-level session → leaf Subagent). Take all group names and titles from `ap plan`; `ap register` verifies them via Read-Back.

| Scenario | stage | Launch | Group Name (≤24 cols) | Thread Title (≤28 cols) | First Command |
| --- | --- | --- | --- | --- | --- |
| Map Coordinator | `map` | Top `t3_thread_launch` | `Map <Key> <short>` | `[Map] <Key> <short>` | `<P>wayfinder <map URL>` |
| Map search/research | `search` | Leaf `delegate_task` | Same Map group | `[Search] <Key> <short>` | `<P>wayfinder <map URL> <ticket URL>` |
| Map non-search ticket | `grill` / `proto` | Top `t3_thread_launch` | Same Map group | `[Grill\|Proto] <Key> <short>` | `<P>wayfinder <map URL> <ticket URL>` |
| Epic Coordinator | — (no lane) | The Coordinator thread itself | `Epic <Key> <short>` | `[Coord] <Key> <short>` | Run `<P>to-epic <goal & ref>` in this thread; never launch a separate Epic session |
| MMF under Epic | `mmf` (with `--seq N --task <profile>`) | Top `t3_thread_launch` | Same Epic group | `[M<N>] <SpecKey> <short>` | `<P>to-mmf` → `<P>to-tickets` → dispatch Developers by Wave → `<P>dimon-mode` push PR |
| Sub-ticket in MMF | `dev` / `merge` / `test` / `review` / `repair` | Leaf `delegate_task` | Same Epic group | `[Dev\|Merge\|Test\|Review\|Repair] <Key> <short>` | Execute single responsibility per ticket contract |
| Standalone Bugfix | `fix` (with `--task`) | Top `t3_thread_launch` | `Fix <Key> <short>` | `[Fix] <Key> <short>` | `<P>dimon-mode` per `bug-fix.md` / `small-change.md` |
| Epic-scoped Bugfix | `fix` (with `--task --epic <EpicKey>`) | Top `t3_thread_launch` | Joins `Epic <Key> <short>` | `[Fix] <Key> <short>` | Same as Standalone; the Epic Coordinator plans, registers, and closes it—never hand the Fix to another thread to self-plan |

- **Group and rename top-level first**: Before dispatching, call `t3_thread_group` on the Coordinator thread itself to join the group. Keep its title if it already starts with `[Map] `, `[Epic] `, `[Fix] ` (or `[M<N>] ` for a registered MMF); for pure coordinator threads, call `t3_thread_update({ action: "rename", title: plan.owner_title })` to rename to `[Coord] <Key> <short>`. Leaf Subagents inherit the group automatically.
- **Cross-project routing**: When the target repo is not the current T3 project, get `ap model --launch top --task planning`, launch the group's top-level Coordinator in the target repo via `t3_thread_launch({ projectId, ...selection.launch_args, title, message })`, add it to the group, reply with its `link`, and end the turn (`delegate_task` does not dispatch cross-project locally).
- **Coordinator boundary**: Write only ledger and dispatch—never edit product code, never enter confirmation gates on the user's behalf, and operate strictly on allowlisted lanes owned by this thread.

## Handoff to Coordinator

Run inside the lane's own thread:

```bash
ap handoff --reason coordinator-review --summary "draft ready for review"
```

Use `coordinator-review`, `mmf_signoff`, `awaiting_merge`, `done`, or `blocked` as appropriate. Add `--preview <smyw URL>` when a preview exists. For MMF `awaiting_merge` submission, pass `--mmf-plan <abs-path>` (validated fail-close before waking the Coordinator; add `--compare <abs-path>` for UI changes). Pass `--id <lane_id>` if the same thread has multiple active lanes. Caller identity comes from T3-injected `T3CODE_THREAD_ID`. Stay silent while waiting on own children or making internal-only progress.

The ledger retains the latest handoff and returns `lane_id`, `event_seq`, and `reason`. The shared sentinel buffers changes while the Coordinator is busy and coalesces them into one wakeup once idle. Executing `record-reply`, `escalate`, `set-stage`, or `resolve` (from escalated state) acknowledges the ledger's current sequence number so it drops out of `poll`. Repeated `resolve` preserves the current state and handoff watermark.

## Main Loop

On every wakeup (native leaf result, sentinel `[autopilot WAKE]`, heartbeat, or user message), execute in order:

### 1. Poll

```bash
ap poll            # --full also lists silent lane identities; on sentinel wake, triage directly from its snapshot
```

- `quiet` with no new tasks: report a single-line active count and end the turn.
- `dispatch_diagnostics` reports missing dispatches. On `dispatch_needed`, the owning MMF runs `ap dispatch` upon entering implementation. On `missing_dev`, the owning MMF continues dispatching the listed sub-tickets. Missing-dispatch diagnostics are readable on every poll.
- In `needs_attention`, triage handoffs by `reason`, `summary`, and `preview`. Inspect and answer pending questions via `t3_pending_request`. The sentinel distinguishes prompts by T3 pending-request ID (falling back to tail fingerprint on legacy snapshots); wake payloads carry Triage fields only.
- `unsettled_done` lists `done` top-level lanes whose thread reads back not settled (never settled, or reactivated by a later message such as a smoke run). Execute each item's `action` (`t3_thread_organize` settle); the T3 CLI cannot settle, so `ap` only detects it.
- `stalled` means the thread is idle with no active runs, active children, or pending Triage signals for at least 20 minutes, accompanied by `tail`. Manual polls record displayed timeouts. The sentinel emits only currently valid timeouts and records delivery receipts for restart deduplication. On `missing`, verify whether the registered thread can still be read back.
- `sentinel_needed: true`: run `ap watch` to start or restore the 15-second zero-token code sentinel (`register` starts it automatically for top-level sessions; `--managed` unloads it once active lanes hit zero).
- `heartbeat_needed: true` (optional fallback): call `schedule_task({ title: "autopilot heartbeat", schedule: { type: "interval", everyMs: 1200000 }, bindToCurrentThread: true, prompt: "[autopilot HEARTBEAT] run ap poll per autopilot main loop" })`, then `ap heartbeat --set <id>`.
- `heartbeat_idle: true`: remove the old heartbeat via `delete_scheduled_task`, then run `ap heartbeat --clear`.

Done when: poll state and heartbeat state are both recorded.

### 2. Enqueue (four sequential steps; stop immediately on failure)

For Map work, run `ap frontier --map <map>` first and dispatch only undispatched tickets in `frontier`: `research` runs as `search` (Subagent), other tickets run as `grill` / `proto` (new top-level sessions), and any newly produced Epic gets its own `Epic` group.

The MMF top-level session owns the MMF end to end by default: it implements the code, fixes review findings, integrates, and accepts in one context. Split only when the Spec's Dependencies carries `拆票依据: parallel|relay <reason>` and native child tickets exist; then Developers own each ticket's code, fixtures, and fixes. Independent review stays a separate lane either way.

For standalone MMFs, pass the same coordinate to `--epic` and `--issue`; before starting or submitting for review, read back that the Spec has no native parent. For MMFs under an Epic, verify the registered group matches the parent Epic and keep the integration branch name free of the parent Epic's key.

1. Once native child tickets are published and read back, run `ap dispatch --spec <direct MMF> --waves '[["DD-101"],["DD-102","DD-103"]]'` inside the registered MMF thread. Take Waves from `to-tickets` output (use full issue URLs on GitHub). For a signed-off unsplit MMF pass `[[MMF ref]]`; no waiver is needed, `missing_dev` comes back empty, and you implement the Spec in this thread (skip step 2). With child tickets, `ap dispatch` rejects a Spec missing `拆票依据`. Dispatch the returned `missing_dev` items per current dependencies and authorization.
   - Linear projects that use Magpie MCP pass `--linear-transport mcp` for AEL and Elastic MMFs. The binding retains the transport through dispatch and review. Legacy Preview locks require GraphQL source and project authorization.
   - On recovery, pass `--completed '<JSON object mapping native child issue refs to full Git SHAs>'` for landed tickets without Dev lanes. Each ticket must read back as Done, and its referenced commit must name the ticket and be reachable from the MMF HEAD and registered target. Omit the option to reuse the saved evidence, or pass a replacement object to correct it. An empty object clears it. Dispatch and review verify the evidence against current state.
2. Split MMFs only: for each runnable ticket in the current Wave, execute the four steps below with `--stage dev`, the ticket's task type, `isolation: "worktree"`, and `role: "implementation"`. Leaves branch from the MMF's committed integration baseline with `--base` set to the MMF integration branch. Wait for the native leaf result after registration.
   - **Worker Dispatch bridge for multi-file / Straggler tickets**: Only when `plan.json`'s `breakeven` shows parallel wall-clock (including handoff, cold start, merge) beats doing the ticket directly in one session, follow [`worker-dispatch`](../worker-dispatch/SKILL.md) inside the MMF thread: write one compact scratch `plan.json` splitting the ticket into balanced, disjoint **Low-Freedom Brief** slices, validate with `gate validate-plan --start-base <mmf_start_base>`, and generate prompts with `gate render-prompt`. For each slice, run `ap plan --stage dev --issue <ticket> --task <slice.task_type> --label "<short-slice>"`, launch `delegate_task({ title: plan.title, ...plan.launch_args, isolation: "worktree", role: "implementation", mode: "async", task: rendered.prompt })`, and register each slice under its unique `--id <slice_id>` (`dev-dispatch.progress` keeps the ticket pending and `ap set-stage --stage done` defers closing the parent ticket until all sibling `Dev` slices for that ticket are `done`).
3. Developers return commits and focused verification (Mandatory Handback JSON when using `worker-dispatch`). Integrate finished waves via `gate merge-wave --decisions <decisions.tsv>` (passing real `duration_ms`), run repository-wide **Integration Gates** (branch checks, governance, structure, full build/tests) centrally on the MMF integration branch, then transition merged Dev lanes to `done` and continue to the next Wave. Route review findings to whoever wrote the code: the MMF thread itself when unsplit, otherwise the original Developer. Use an independent `repair` leaf only when that writer is gone. On recovery, read back native threads and verify ownership for any existing writer before dispatch.

1. **Plan**:
   ```bash
   ap plan --stage <stage> --issue <issue> [--map <Map> | --epic <Epic>] [--seq <N>] \
     --label "<short-label>" [--group-label "<group-short>"] \
     [--task <task_type> | --review-scope <implementation|whole-change> --axis <verifier|standards|spec>]
   ```
   Pass explicit **Execution Profile** (`--task`) for every code-writing stage: `mmf`, `dev`, `repair`, and `fix`. Pass explicit review scope and axis for `review`. Defaults for non-coding stages: `map` / `epic` → `planning`, `test` → `testing`, `search` → `research`, `grill` / `proto` → `design`.
2. **Group and rename Coordinator**: If this thread is not yet in `plan.group`, call `t3_thread_group({ action: "group", group: plan.group })`. If `plan.owner_title` is non-empty and this thread's title starts with neither the group role prefix (`[Map] ` / `[Epic] ` / `[Fix] `) nor `[Coord] `, also call `t3_thread_update({ action: "rename", title: plan.owner_title })`.
3. **Launch and group**:
   - `plan.launch === "top"`: call `t3_thread_launch({ title: plan.title, ...plan.launch_args, workspaceStrategy, message })`, then call `t3_thread_group({ action: "group", threadId, group: plan.group })` on the new thread.
   - `plan.launch === "subagent"`: call `delegate_task({ title: plan.title, ...plan.launch_args, isolation, role, task })` (inherits group automatically).
   - For review tasks, paste `plan.review_prompt`, replacing `<lane_id>` with the lane ID to register and `<head>` with the full SHA of the integration commit under review.
   - Include the first command and issue coordinate in `message` / `task`. For write tasks, state: "You are already in an isolated worktree; work in place and do not create another worktree or branch." For leaf Subagents, state: "You are a leaf executor; finish independently in this thread without spawning Subagents. Run only slice-scoped Local Action Checks inside your temporary `t3/*` worktree; never run repository-wide branch-name or governance hooks (such as `check-git.sh`) and never treat temporary `t3/*` branch naming as a blocker." Paste `plan.callback_prompt` verbatim for top-level sessions.
4. **Register**:
   ```bash
   ap register --id <lane_id> --plan-id <plan.plan_id> --task-id <taskId or launchId> --child <threadId> \
     --issue <issue> [--map <Map> | --epic <Epic>] --stage <stage> [--seq <N>] \
     --repo <main-repo-path> --base <merge-branch>   # pass --read-only for read-only lanes
   ```
   `register` reads back the planned model, Coordinator and target thread grouping, topology, title prefix, and top-level callback contract. On match, it moves the issue to In Progress and starts the 15-second code sentinel for top-level lanes. On failure, clean up the failed thread (`task_cancel` or `t3_thread_organize(archive)`) before retrying.

Done when: `ap register` exits `0` and issue Read-Back is In Progress.

### 3. Triage

All Triage follows [principle-never-block-on-the-human](../principle-never-block-on-the-human/SKILL.md) and **Escalation Policy**, partitioning authority by **Type 1 / Type 2 Decisions**:

- **Type 2 (reversible) auto-advance**: Design trade-offs during MMF Spec planning, test seam selection, routine retries, and scheduling hiccups are decided directly by the Coordinator against Epic intent—never call `ap escalate` to block the human. For routine ops/exception auto-replies, run `ap record-reply --id <lane_id> [--decision "<proxy-decision>"] --note "<summary>"` (default `ops` mode, 3-round circuit breaker), then send via `t3_thread_send` (or `t3_pending_request` for open prompts) on exit `0`; on exit `2`, escalate as `circuit_breaker`.
- **Multi-round Spec alignment (Evaluator-Optimizer Loop)**: Under `planning_mode: auto`, when an MMF hits a reversible divergence or finishes a Spec draft, it hands off via `handoff --reason coordinator-review`. The Coordinator evaluates against the Epic's goals, scope, Interface, and `Blocked by`, runs `ap record-reply --id <lane_id> --mode mmf-align --progress <version-or-gap-sig> [--decision "<Type 2 proxy decision>"] --note "<revision-summary>"`, and sends back revision instructions. Hard cap is **6 rounds**, with early `circuit_breaker` escalation (exit `2`) after **2 consecutive rounds** without substantive progress; proxy decisions are append-only.
- **MMF contract final signoff (`mmf_signoff`)**: Once the Coordinator confirms the MMF contract (AEL-backed thin MMF or Elastic Spec) aligns with the Epic, hand off via `handoff --reason mmf_signoff` (with `--preview <smyw URL>` when UI changes exist; omit `--preview` when `UI: none`). The Coordinator pauses for human authorization with `ap escalate --id <lane_id> --kind mmf_signoff [--preview <smyw URL> | --no-preview] [--decisions "<summary>" | --no-proxy-decisions] --reason "<one-liner>"` (recorded `--decision` entries attach automatically). Upon approval, send the verbatim reply to the MMF via `t3_thread_send` and run `ap resolve --id <lane_id>`. If the human confirms directly in the MMF thread or `smyw` while the lane is `escalated` for `mmf_signoff` / `merge_signoff`, the MMF calls `ap handoff --reason mmf_signoff` (or `awaiting_merge`) to wake the Coordinator; the Coordinator verifies the approval and runs `ap resolve --id <lane_id>` (MMF never self-resolves). Only after `mmf_signoff` and `resolve` may the MMF run `ap dispatch`.
- **Stage boundary**: Stage transitions stay within the same topology; once the MMF contract is human-confirmed and enters implementation, the original MMF session dispatches leaves per registered Waves.
- **Mandatory escalation kinds (Type 1 and final signoff)**: `ap escalate` requires an explicit `--kind <irreversible|scope_drift|mmf_signoff|merge_signoff|circuit_breaker>`; the CLI rejects untyped or Type 2 escalations. Routine human gates for MMF delivery are strictly `mmf_signoff` and `merge_signoff` (using `smyw` for UI prototypes/comparisons or `smyw --adapter audit` for morning audit); escalate otherwise only for Type 1 irreversible actions (deleting data, force-pushing shared branches, external publishing, missing permissions/secrets), `scope_drift` (exceeding approved Epic bounds or altering Epic intent), Map decision tickets, or `circuit_breaker`. On entering a mandatory escalation or changing kind, the CLI persists state and fires one macOS notification, and `poll.escalated` supplies the action card. Merge signoff follows the next subsection. For other kinds, forward the user's decision verbatim via `t3_thread_send`, then run `ap resolve --id <lane_id>`.

#### MMF Submission and Merge Signoff

1. Verify independent review, target branch, verification, and platform gates for the current head. Wait for Dev, Test, Repair, and Review lanes to finish. Each reviewer writes the `result_file` returned by `ap register` at `<ledger-abs-path>.<lane_id>.json` inside its dedicated Review lane. Example pass record:

   ```json
   {"lane":"review-verifier","axis":"verifier","head":"<full-SHA-under-review>","outcome":"pass","openFindings":0,"attestation":{"parent":"<parent-SHA>","head":"<full-SHA-under-review>","charter":{"paths":["S1"],"uncovered":[]},"artifacts":[{"path":"trace.json","sha256":"<64-hex>"}],"assertions":{"visible":["..."],"sideEffects":["..."]}}}
   ```

   Default MMF closeout is `deterministic-only`: when deterministic gates are green and no `code-review` Section 1.6 risk trigger fires, declare `verifierExemption: {"kind":"deterministic-only","reason":"..."}` and pass `implement.js` with a `Verifier` `n/a` deterministic receipt without dispatching a Review lane. When risk triggers fire or an LLM review is explicitly requested, dispatch `axis: verifier` (single-backbone Independent Verifier with `Verifiable Attestation`; `standards` / `spec` applies only under explicit `docs-only` exemption). `outcome` is `pass`, `block`, or `skipped`; `openFindings` counts only unresolved P0/P1 findings, while P2/P3 go into `deferred` and do not block. `pass` requires `openFindings: 0` and `block` requires at least 1; a result file that breaks this is invalid, and its own reviewer corrects it instead of a new review being dispatched.

   **Required Check**: Before submission, `ap` solves Required Checks from integration-tree changes and each verification skill's `coverage.json` (`scripts/required-checks.js solve`). `ap` exports the current head to a temporary directory via `git archive` and executes each matched check itself (isolated from dirty worktree state; `run` may rely only on committed files), trusting no self-reported receipts. The threat model assumes honest-but-fallible lanes; active tampering with `.git` objects, local hooks/filters, or host environment is out of scope (at most P2). Execution failure, code-vs-`fingerprint` mismatch (Stale Check), or unreadable Coverage Record blocks under `implement`. If the same change alters verification itself (verification skill dir or `harness` support files, excluding `fingerprint`-only updates in `coverage.json`), narrows `covers` or `harness`, edits `run` or `pass`, or deletes a verification skill, coverage is treated as weakened and requires human confirmation (Type 1) committed separately on the target branch.

   **Interdiff Review, never re-review**: Round 1 on an axis reviews the full diff and reports all P0/P1 findings by equivalence class in one pass. `ap plan` refuses to re-dispatch the same axis on an already-reviewed head: after a `block`, commit fixes first; after a `pass`, submit directly. When fixes advance the head, dispatch Interdiff Review only: review changes from the previous head to the new head and verify prior counterexamples and siblings, copying `base` and `prior` (digest of the previous result file) verbatim from `ap plan` into the result JSON. Both values are recorded in the ledger at dispatch; omitting or altering them invalidates the result. `ap plan` refuses concurrent same-axis reviews. Gates require an unbroken chain of rounds from the latest full review—skipping a blocking round, rewriting an older round, or missing a verdict blocks. After 2 consecutive `block` rounds on the same axis under the same Spec text, `ap plan` refuses both a 3rd review and any further Repair: return to `to-mmf` to verify premises, narrow the input boundary, add Decision Table dimensions / TLA+ models, or clarify threat boundaries, and write the result into the Spec. A changed Spec digest unlocks the next round automatically and the count restarts; with no Spec change, `ap escalate` to the human. Once the MMF branch has merged into its target (a reviewed head is in the target, or a merge commit pulled the branch in; recorded as `merged_head`) or the lane is `merge_confirmed`/`done`, the branch is frozen: `ap plan` refuses Repair and refuses review of commits added after the merge; open a separate Fix ticket and branch instead. Only Standards may record `skipped` with an independent rationale in `reason` per the [gate receipt contract](../to-tickets/references/delivery-contract.md#freeze-and-handback). Detailed reports may be saved separately as Markdown.
2. Prepare the `{input, record}` file for `implement`, and for UI-changing MMFs also prepare the visual review artifact per the [Preview Gate](../git-rebase-main/references/closeout.md#preview-gate) (for `UI: none` MMFs, omit `--compare` and mount `Attention.md` via `smyw --adapter audit`). The MMF hands off via `ap handoff --reason awaiting_merge --mmf-plan "$MMF_PLAN" [--compare "$COMPARE"] --summary "<one-liner>"` (`ap handoff` validates the JSON paths fail-close and records `mmf_plan` / `compare` in the wake payload). The Coordinator registers submission, runs live verification, and binds the comparison page when present (`--mmf-plan` and `--compare` default to the handed-off paths when omitted):

   ```bash
   ap set-stage --id <lane_id> --stage awaiting_merge [--mmf-plan "$MMF_PLAN"] [--compare "$COMPARE"]
   ```

   `MMF_PLAN` points to the frozen implementation acceptance plan and receipt; `COMPARE` (required only when a comparison bundle is attached) points to `compare/plan.json`. After submission succeeds, present the visual or audit page via `ap escalate --id <lane_id> --kind merge_signoff [--preview <smyw URL>] --reason "<one-liner>"`.
3. Once human confirmation arrives, run `ap resolve --id <lane_id>` and record merge confirmation. The command accepts either human channel, whichever is later, as long as it postdates submission: the `merge_signoff` resolution timestamp recorded by `ap resolve` (the human confirmed in chat), or `.live-inbox/approved-vN.md` from the comparison page. For UI comparison pages it also verifies current evidence and comparison-page bytes. Never ask the human to click the page again after they already confirmed in chat. smyw binds each approval to the reviewed `plan.json` bytes and the merge gate accepts a page approval only when that binding matches the submitted comparison page, so a pre-submission or legacy approval neither disables the Confirm button nor passes the gate:

   ```bash
   ap set-stage --id <lane_id> --stage merge_confirmed
   ```

   Only after reading back `merge_confirmed` do you send the verbatim confirmation to the MMF owner to merge. For legacy ledger entries lacking a submission record, restart from step 2. Standalone Fixes continue using plain `awaiting_merge` to await user confirmation.

When submission is rejected, fix each gap listed in `blocks`. If a Review JSON is missing, have the original independent reviewer write the file at the registered path. If a legacy review has only an external report and no `result_file`, register a new Review lane to produce the formal JSON for the current head. Retry read failures once the source recovers; rerun from submission if evidence is stale.

### 4. MMF / Non-Search Top-Level Closeout and Settle

1. **MMF merge Read-Back**: PR/MR closing references point only to the direct Spec issue. After merge, the MMF session syncs local mainline to remote and hands off via `ap handoff --reason done --summary "<merge & verification results>"`.
2. **MMF closeout**: Upon `done` handoff, the registering owner runs `ap set-stage --id <lane_id> --stage done`, verifying target-branch containment of the submitted commit, direct Spec status sync, and worktree reclamation. On success it returns `thread_actions`; execute each one in the same turn (for top-level lanes, `t3_thread_organize({ action: "settle", threadId })` marks the thread Done in T3; when the last lane of a Fix group closes, or the Epic issue tree is archived, the list also settles the owning Coordinator thread). For Epic and Fix groups the same command archives the lane's own issue tree, and once the Coordinator owns no active lane, the group root's tree (`scripts/issue-archive.js`); the result carries `closeout`. If reclamation fails after issue update, the lane stays `pending`; fix the worktree issue and rerun the same command. Direct Specs bound in the T3 ledger close through this entrypoint. `ap sync-issue` handles standalone syncs such as Epic closeout; `herdr-autopilot`'s standalone `sync-issue` follows its own tracker sync contract directly from arguments without reading the T3 ledger.
3. **Epic / Map Coordinator settle and continuation**: Upon child top-level (`Epic` / `MMF` / `Grill` / `Proto`) report or sentinel wakeup, verify ledger and issue state, settle the closed top-level thread per `thread_actions` (keep it in the group; do not archive), and dispatch the next unblocked MMF or `frontier` ticket. Once all MMFs of the current Epic have landed, run [Epic Closeout](#epic-closeout).
4. **Retention exceptions**: Pass `--keep-issue-open` to defer closing the issue, `--keep-tree` to retain the worktree, or both—each requires `--reason "<reason>"`. MMF closeout still verifies merge confirmation and target branch. Retained items are recorded in `delivery.kept`; on retry after interruption, pass the same flags or omit them to reuse the ledger decision.

Done when: merged worktrees/branches are reclaimed, `ap poll` returns empty `unsettled_done`, and unblocked work is dispatched or Epic closeout is complete.

### Epic Closeout

The last MMF's `ap set-stage --id <lane_id> --stage done` runs Epic closeout itself; no manual archive step remains.

1. **Automatic close and archive**: When the Coordinator owns no active lane, `set-stage` reads the Epic tree (Linear, archived children included). If any descendant is not terminal, it writes nothing and reports `closeout[].pending`. Otherwise it closes the Epic to `Done`, archives leaves first and the root last through [`linear-archive-issues`](../linear-archive-issues/SKILL.md), reads back non-null `archivedAt` with unchanged status for each, and skips already-archived issues. `--keep-issue-open` skips archiving entirely.
2. **On failure**: The error is recorded in `lane.closeout` and the command exits non-zero. Fix the cause (credentials or permissions) and rerun the same `set-stage` command to resume. Do not archive by hand.
3. **Settle and continue**: Execute the returned `thread_actions`, which include the Coordinator settle once the tree is archived. Keep threads in their group rather than archiving them. If the roadmap has continuous-advance authorization, launch the next unblocked Epic immediately.

GitHub roots report `closeout[].unsupported`; follow that project's archive workflow before settling.

Done when: `closeout` for the Epic root reads `closed: true`, `ap poll` returns empty `unsettled_done`, and the Coordinator thread is settled.

### 5. Report

Report only changes from this turn's `poll`, using verbatim thread `link`s:
- Lanes advanced or archived this turn (`lane_id`, `issue`, action).
- `escalated` cards with `lane_id`, `kind`, `reason`, and optional `preview`. State what needs a human decision and the recommendation rationale. For `mmf_signoff`, attach the live-probed `smyw` URL and `decisions`; if the Spec includes a TLA+ model, attach the `tla` check result and any violation trace so the user handles it in the same final signoff without a separate escalation.
- `awaiting_merge`: PR/MR coordinates, acceptance status, and `smyw` comparison-page confirmation progress.

## Delivery Gate Regressions

`node --test skills/autopilot/tests/autopilot.test.js` runs against a temporary ledger. S11 Read-Back tests load archived fixtures under temporary `HOME` and `XDG_*`, with `HOME/.agents/skills/smyw` pointing to `skills/smyw` in the worktree under test.

- `DD851_ARCHIVE` points to the full DD-851 v3 snapshot (`readback-v3.md`, current and v3 dual archives, and v3 approval file). Run the rejection path alone with `--test-name-pattern='S11 DD-851 v3'`.
- `DD851_V4_ARCHIVE` points to the full DD-851 v4 archive (`readback-v4.md`, current and v4 dual archives, and v4 approval file); `DD851_V4_DISPATCH` points to the frozen `dispatch-v4.json`. Run start and submission alone with `--test-name-pattern='S11 DD-851 v4'`.

## Handoff

When Coordinator context grows too large, a new top-level session runs `ap adopt --id <lane_id> --from <old_thread_id>` for each active lane (migrating group Coordinator binding), joins the group, runs `ap poll --full`, and recreates the heartbeat while the old thread deletes its old heartbeat.
