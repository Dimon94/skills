# Landing Batch and Stacked PRs (Shipping)

You own what lands on trunk. Verify each PR independently, land only the contiguous verified run from the bottom of the stack, and keep hands off the stack while landing.

Single-PR Review Packet, preview gate, merge, parity Read-Back, and closeout are owned by [`gh-merge-pr`](../../gh-merge-pr/SKILL.md); this playbook owns multi-PR and stacked merge ordering, verdict carryover, and stop boundaries. Merging PRs is a remote write and requires explicit user authorization first.

1. **Verify each PR independently.** Read and write PR state with `gh`. For each PR, an Independent Verifier that did not write the code tests the real user path (`verify-*` or equivalent public entrypoint, comparing base vs. head) plus [`code-review`](../../code-review/SKILL.md) and records `PASS`, `PASS+NOTES`, or `FAIL`. Green CI and automated bot approvals are not verdicts, and author self-testing is not independent verification. Done criteria: every PR in the candidate stack has an independent verdict on record.
2. **Lock the contiguous verified run from the bottom.** Walk up from the lowest unmerged PR and stop at the first PR without `PASS` or `PASS+NOTES`. The PRs below it form this merge run, and the top one is the ceiling. A verified PR above an unverified one stays out of the run and waits; if it does not depend on lower code, rebase it onto trunk, obtain a fresh independent verdict on trunk, and land it standalone. Done criteria: run list, order, and ceiling are explicit.
3. **Re-verify that verdicts still cover the current head.** Stacked rebases rewrite the SHA of every upper PR. Before reusing an older verdict, compare `git patch-id` at the verdict SHA against the current head:
   - Identical `patch-id`: patch review facts are candidates for carryover, but the new base's dependencies, callers, and runtime may have changed — the current head must still pass its own Required Checks.
   - Differences limited to tests, docs, or lint config: if a build-based verification lane produces identical build artifacts at both SHAs aside from reproducible noise (differences that also appear between two builds of the same SHA, or embedded commit SHAs), that lane's result stands; report every noise kind and file. The test, doc, or lint changes themselves still require fresh checks and review.
   - Lanes with no comparable build artifact (e.g., dev server or pure runtime checks) and any other drifted lane must re-run.
   Done criteria: every PR in the run has a valid verdict and fresh checks on its current head.
4. **Land bottom-up, one PR at a time.** Always merge only the lowest unmerged PR in the run via [`gh-merge-pr`](../../gh-merge-pr/SKILL.md) (preview gate, merge, parity Read-Back, closeout):
   - After merging, Read-Back with `gh pr view <pr> --json state,mergedAt,baseRefName,mergeCommit` to confirm `MERGED` into trunk; entering a merge queue or enabling `--auto` is still a wait state, not landed.
   - Arm `--auto` only when the verdict covers the current head and the user authorized it.
   - After the current PR lands, retarget the PR immediately above it (whose base pointed to the merged branch) onto trunk (`gh pr edit <pr> --base <trunk>`), rebase its patch onto latest trunk, and push with `git push --force-with-lease`; evaluate verdict carryover per step 3 and merge once checks are green.
   Done criteria: current PR Reads-Back `MERGED` and the next layer is retargeted and re-verified.
5. **Do not touch the rest of the stack while landing.** Aside from step 4's retarget and rebase of the next PR to land, do not modify any other branch or base in the stack; GitHub automatically shifting a child PR's base to trunk when its parent merges is expected. If a merge stalls, diagnose the blocker before changing anything. Done criteria: ceiling reached with no unplanned branch rewrites.
6. **Stop at the ceiling.** Extending the merge run requires new independent verdicts and starts back at step 1.

Reply with four items: verified run and ceiling; each PR's verdict and verifier; landed PRs with Read-Back evidence (merge SHA, base branch); what the next gap needs.
