---
name: worker-dispatch
description: 单会话内按 Architect / Editor Split 模式，由强模型完成上下文阅读与零自由度 Low-Freedom Brief 计划后，通过 T3 Code 原生 delegate_task 并行派发低成本执行模型（work.implement / catalog 角色）完成多文件代码修改、测试或文档编写，并经确定性 fail-close 门禁验收、串行合入与 1 次重派即熔断的 LLM Cascade 升级。用于显式调用 /worker-dispatch、需要将大篇幅或多切片机械执行下放给性价比子代理时。
---

# Worker Dispatch

You remain the Architect and final owner of correctness. Read context, make all design decisions, and lower them into zero-creativity **Low-Freedom Brief** slices executed in parallel by low-cost workers resolved from `~/.config/delivery-pipeline/model-roles.json` through T3 Code native `delegate_task` (`isolation: "worktree"`). Never shell out to headless CLIs such as `claude -p` or hardcode a provider or model.

Contract script: `node <this-skill-dir>/scripts/gate.js <cmd>` (abbreviated `gate <cmd>` below). Routing script: `node <t3code-autopilot-dir>/scripts/autopilot.js <cmd>` (abbreviated `ap <cmd>`; see [t3code-autopilot Model Routing](../t3code-autopilot/SKILL.md#model-routing)).

## 1. Breakeven Gate

Before dispatching workers, route the change through the cheapest reliable path:

1. **Purely mechanical bulk edit** (renames, schema/field fan-out, template generation): write and run a deterministic script or codemod yourself (0 extra LLM tokens).
2. **Small or tightly coupled edit** (1–2 files, small diff, or heavy shared state where writing a zero-freedom brief costs more output tokens than editing directly): implement directly in your Task Worktree.
3. **Multi-slice or high-volume mechanical work** (3+ files, parallel code/test/doc slices, contract/schema/scaffold tickets, or substantial boilerplate/CRUD/doc creation): proceed directly to Step 2. Never classify a multi-file prerequisite, contract, or scaffolding ticket (>2 files) as Architect direct work.

Done when: you have chosen script, direct edit, or worker dispatch and stated the reason in one line.

## 2. Discover Models and Plan Waves

1. Record the session starting commit before touching any file: `start_base=$(git rev-parse HEAD)`.
2. Run `ap catalog` to inspect configured `{id, label, hint}` work types. Pick the matching low-cost executor per slice (`implement` for mechanical code edits, `text` for prose/docs, `testing` for test suites, etc.).
3. Resolve each needed `task_type` fresh with `ap model --launch subagent --task <id>`. Keep both primary `launch_args` and ordered `fallbacks[]`. Report every matched route as `work.<id> -> <agent>/<model>/<effort>`. If config is missing or invalid, stop and instruct the user to run `/delivery-pipeline-setup`.
4. **Zero-Direct-Code Default (Hard Architect Budget)**:
   - Default to **0 files edited by the Architect before Wave 1** (`base = start_base`). Put SQL migrations, shared types/contracts, module stubs, test fixtures, smoke/unit tests, site configs, and static assets into disjoint **Wave 1** slices executed by workers.
   - Only when a tiny shared declaration or wiring file is strictly required to unblock parallel Wave 1 slices may the Architect commit directly before Wave 1, strictly capped at **≤ 3 files and ≤ 250 added lines** (`start_base..base`). Never directly author module bodies, fixtures, tests, configs, or assets as "scaffolding".
5. Partition work into ordered **Wave**s satisfying **Write-Set Disjointness**:
   - Every slice in the same wave must own a strictly disjoint set of exact repo-relative files in `writable` (no globs, no directory prefixes).
   - Keep tiny shared wiring files (barrel exports, registries, route tables; ≤ 3 files per wave boundary) for the Architect to edit centrally between waves rather than forcing extra waves.
6. Write `plan.json` (in scratch outside the repo) containing one **Low-Freedom Brief** per slice per [`references/worker-prompt.md`](references/worker-prompt.md).
7. Validate the plan mechanically before launching any worker (pass `--start-base` on Wave 1 so `gate.js` fails close on `architect_over_scaffolding` if direct edits exceed 3 files or +250 lines):

```bash
gate validate-plan --plan /path/to/plan.json --repo <task-worktree> --start-base <start_base>
```

Done when: `gate validate-plan` exits `0` (including `architect_budget.ok === true` on Wave 1) and every `task_type` has resolved `launch_args`.

## 3. Dispatch Wave in Parallel (T3 Code Native)

1. Call `orchestrator_capabilities` once per thread before the first `delegate_task`.
2. For each slice in the current wave, assemble the worker prompt from [`references/worker-prompt.md`](references/worker-prompt.md) (passing only that slice's minimal **Working Set**, exact `read_first` anchors, `steps`, `forbidden`, and `check`—never forward main-thread chat history).
3. Launch all slices in the wave concurrently via `delegate_task`:
   - Spread primary `...launch_args` (`target`) verbatim.
   - Set `isolation: "worktree"`, `role: "implementation"`, `mode: "async"`, and `title: "[Worker] <slice_id>"`.
   - If launch fails due to provider/model unavailability, step through `fallbacks[]` in order; exhausting all candidates fails that slice without silently switching models.
4. End your turn and wait for native completion notifications. Do not poll running delegates (`task_status`, sleep, or timers).

Done when: every slice in the current wave has returned a completed result (with worker worktree path / branch) or failed launch.

## 4. Verify, Merge, and LLM Cascade

Process finished slices one by one through the **Serialized Merge Queue** without trusting worker self-reports:

1. Run the fail-close verification and merge gate on each slice:

```bash
gate merge-slice \
  --target <architect-task-worktree> \
  --source <worker-worktree> \
  --base <wave-base-sha> \
  --brief /path/to/<slice_id>.json
```

   `merge-slice` runs `verify-slice` first and refuses to merge unless:
   - the worker worktree is clean (`git status --porcelain` empty),
   - `HEAD` is a non-empty strict descendant of `base`,
   - every changed, added, deleted, or renamed file in `base..HEAD` is inside `brief.writable` (fail-close on `scope_drift`), and
   - `brief.check` exits `0`.
   On clean cherry-pick, the slice lands on your Task Worktree; on `merge_conflict`, `merge-slice` aborts cleanly leaving `<architect-task-worktree>` untouched.
2. **LLM Cascade on failure (max 1 retry per slice)**:
   - **Attempt 1 fails** (`scope_drift`, `check_failed`, `dirty_worktree`, `no_commit`, or `merge_conflict`): launch **at most 1** fresh `delegate_task` (never reuse via `t3_thread_send`) pasting the exact violation/error output and tightened instructions—either on the primary model (when the brief had an ambiguity) or `fallbacks[0]` (when the primary model could not follow the brief).
   - **Attempt 2 fails (Circuit Breaker)**: stop retrying, discard the failed worker branch, and implement that single slice directly as the Architect in `<architect-task-worktree>`.
3. Record each slice's outcome (`task_type`, model, attempt count, `pass`/`escalate`/`fail`) in out-of-repo `decisions.tsv` via [`decisions.js`](../t3code-autopilot/scripts/decisions.js) so First-Pass Acceptance Rate and **Cost per Task** stay auditable.
4. After all slices in a wave merge (plus at most ≤ 3 tiny central wiring files edited by the Architect—never feature bodies or tests), run the repository's own build, typecheck, and full test suite on `<architect-task-worktree>` before starting the next wave.

Done when: every wave is merged, all central wiring is complete, and the Architect has observed green build/tests on the final clean commit.
