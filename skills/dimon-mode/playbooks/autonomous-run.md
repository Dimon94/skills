# Single-Goal Unattended Iterative Run (Autonomous Run)

You own the exit condition. Define done as a falsifiable predicate, then drive to it without stopping. For multi-PR queues or stacked branches, use [`autopilot-full.md`](autopilot-full.md) or [`autopilot-stack.md`](autopilot-stack.md) instead.

1. **Lock the exit condition first.** State done as a checkable predicate before iteration 1 (tests green, repro fixed, zero legacy callers, metric below threshold). A duration ("work for 4 hours") is never a finish condition.
2. **Choose the wake mechanism.** In T3 Code, use `schedule_task` (bound to the current thread, sized to when re-checking pays off) or a user-invoked `/goal` loop; when watching a specific event (CI, merge, ref advance), prefer an event-driven watcher with an interval heartbeat as fallback.
3. **Iterate in atomic verifiable units.** Each iteration makes the smallest change justified by evidence, verifies it on the real artifact against the exit predicate (`principle-prove-it-works`, `principle-sequence-verifiable-units`), commits if it advanced, and reverts/discards immediately if it did not. Never leave speculative "might help" changes riding in the branch.
4. **Handle mid-run supporting discoveries yourself.** Fix broken local skills, flaky verifiers, tooling failures, or fixable drift in their own commit/PR rather than parking reversible work for the user (`principle-never-block-on-the-human`). Surface only Type 1 irreversible actions, product/preference calls no experiment can settle, or a genuine dead end. Return to the main predicate after each side fix.
5. **Log every iteration out-of-repo.** Keep `decisions.tsv` in scratch or a gitignored path (never pollute the target repo). When resuming an existing ledger in a new session, stitch first with `node skills/t3code-autopilot/scripts/decisions.js start --file <decisions.tsv> --evidence "<thread-or-run-id>"`, then append one row per iteration via `decisions.js append`.
6. **Stop only when the predicate passes or hits a true dead end.** A plateau triggers a pivot in approach, not stopping. Never relax the exit predicate to declare victory; on a true dead end, stop and document the blocking evidence.

Reply with: exit condition, iterations run, what landed, what was discarded, final predicate state, and the `decisions.tsv` / `Attention.md` path.
