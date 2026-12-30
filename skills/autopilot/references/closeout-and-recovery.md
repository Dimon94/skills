# Closeout, Failure Triage, and Coordinator Handoff

Read this reference when closing an Epic, handling retention exceptions, triaging `stalled`/`missing` or failing lanes, or handing off a Coordinator thread.

## Failure Triage: Suspect State Before Code

Before retrying or replacing a failing or `stalled` lane, diagnose in strict order and tag `failure_owner` in `decisions.tsv` via `--failure-owner <env|coordinator|worker>`:

1. **State & Ledger (`env`)**: Check ledger consistency, stale worktree locks, dirty target tree, or missing/unsettled thread handles (`ap poll --full`). Fix state first; do not count `env` failures toward worker circuit breakers.
2. **Environment & Runtime (`env`)**: Check missing dependencies, broken worktree symlinks, T3/MCP availability, or host runner errors.
3. **Config & Contract (`coordinator`)**: Check model routing config, brief ambiguity, missing `read_first` precedents, or overlapping write sets (`merge_conflict`). Tighten the brief and retry with the same model.
4. **Code & Execution (`worker`)**: Only after ruling out state, environment, and contract, attribute the failure to `worker` and advance retry/fallback or repair.

## Retention Exceptions (MMF Closeout)

Pass `--keep-issue-open` to defer closing the issue, `--keep-tree` to retain the worktree, or both—each requires `--reason "<reason>"`. MMF closeout still verifies merge confirmation and target branch. Retained items are recorded in `delivery.kept`; on retry after interruption, pass the same flags or omit them to reuse the ledger decision.

## Epic Closeout

The last MMF's `ap set-stage --id <lane_id> --stage done` runs Epic closeout itself; no manual archive step remains.

1. **Automatic close and archive**: When the Coordinator owns no active lane, `set-stage` reads the Epic tree (Linear, archived children included). If any descendant is not terminal, it writes nothing and reports `closeout[].pending`. Otherwise it closes the Epic to `Done`, archives leaves first and the root last through [`linear-archive-issues`](../../linear-archive-issues/SKILL.md), reads back non-null `archivedAt` with unchanged status for each, and skips already-archived issues. `--keep-issue-open` skips archiving entirely.
2. **On failure**: The error is recorded in `lane.closeout` and the command exits non-zero. Fix the cause (credentials or permissions) and rerun the same `set-stage` command to resume.
3. **Settle and continue**: Execute the returned `thread_actions`, which include the Coordinator settle once the tree is archived. Keep threads in their group rather than archiving them. If the roadmap has continuous-advance authorization, launch the next unblocked Epic immediately.

GitHub roots report `closeout[].unsupported`; follow that project's archive workflow before settling.

Done when: `closeout` for the Epic root reads `closed: true`, `ap poll` returns empty `unsettled_done`, and the Coordinator thread is settled.

## Coordinator Context Handoff

When Coordinator context grows too large, a new top-level session runs `ap adopt --id <lane_id> --from <old_thread_id>` for each active lane (migrating group Coordinator binding), joins the group, runs `ap poll --full`, and recreates the heartbeat while the old thread deletes its old heartbeat.

For a Bot dispatch, keep the project thread and its ledger claim when the Bot conversation changes. For a change of Coordinator or a stopped executor, follow [Bot recovery](bot-dispatch.md#recover-a-dispatch).
