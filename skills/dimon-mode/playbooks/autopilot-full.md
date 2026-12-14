# Unattended Multi-PR Execution Through Merge (Autopilot-Full)

The Coordinator owns verification and gates only — never edit product code directly. One owner carries each PR from implementation to merge; no PR merges until an Independent Verifier that did not write the code has proven the code that will land.

When an external host schedules via Herdr, runtime ledgers, layout, model launch, and event wakeups are owned by [`herdr-autopilot`](../../herdr-autopilot/SKILL.md); this playbook owns the multi-PR unattended verification, pre-merge classification, gate integrity, and stuck-replacement contracts. For verification without merge or dependency stacks, use [`autopilot-stack.md`](autopilot-stack.md) instead.

1. **Operator gates always come first.** Authorization covers only items explicitly queued for this run; operator-claimed items and out-of-queue PRs stop at merge-ready. Asking for a plan is not authorization to start; irreversible actions such as merging PRs run only after explicit authorization — otherwise stop at `awaiting_merge`.
2. **One PR, one owner, isolated worktree, parallel off trunk, persistent handoff state.**
   - Branch each PR directly off trunk in its own worktree ([`git-worktree`](../../git-worktree/SKILL.md)) and run in parallel without stacking (stacking applies only in `autopilot-stack.md`).
   - Open the PR early ([`git-push-pr`](../../git-push-pr/SKILL.md)) so CI and automated review run alongside the work.
   - **Code-ready gate**: before submitting to independent verification, the owner strips redundancy and AI slop, reviews the diff per [Throughout Development](../SKILL.md#throughout-development), rebases onto current trunk, runs checks for touched paths on the committed head, and reports the code-ready head to the Coordinator. Keep subsequent fix rounds on that base unless trunk conflicts, breaks CI, or edits the same files, to avoid needless CI restarts.
   - **Assume workers crash at any time**: push early and record progress in a persistent ledger/decision log; push each completed unit before starting the next; when spawning a Subagent, record its ID, state, and `stuck-after` timeout so the Coordinator can probe and take over if the parent dies. Owners use `git push --force-with-lease` only on their own branch (pinned to the SHA they last pushed or took over); on any remote push not made by themselves, stop immediately and report to the Coordinator.
   - Owners babysit their PR to green per [`babysit.md`](babysit.md); the one exception is rebase — the owner rebases its own branch and pushes with `--force-with-lease`.
   Done criteria: every PR has a clear owner, isolated worktree, reported code-ready head, and auditable trail.
3. **Run full independent verification once.**
   - Launch author-independent verification at the code-ready head ([`code-review`](../../code-review/SKILL.md) plus real-surface `verify-*` or named-driver verification and diff audit). Re-run full verification only for new behavior, redesign, or a large new diff; pure rebases, conflict resolutions, or minor fixes get targeted verification only, and wording-only edits get none.
   - A verdict is not clean without real-surface verification (when applicable) or auditing the merge-ready report's observed receipts.
   - **Pre-existing baseline issues do not block**: block only for reproducible issues newly introduced or newly reached by this PR (user-hitting bugs, failed gates, docs broken by this PR); park pre-existing base issues as follow-ups.
   Done criteria: every PR has an independent verdict bound to its current patch.
4. **Classify trunk delta before merge; merge only verified code tested against the landing target.** Green CI alone never authorizes merge; every new head still needs its own green CI, and post-rebase verdict carryover follows [`shipping.md`](shipping.md) step 3. Fetch trunk right before merging and classify trunk changes to avoid endless rebase loops:
   - Conflict, both sides edited the same file, or trunk changed which checks run for this PR: rebase onto latest trunk and wait for fresh green CI.
   - Both sides edited lockfiles only: if a frozen install passes on the merge result and packages changed by this PR resolve identically, no rebase needed; if install fails, rebase and fix.
   - Trunk changed a caller of this PR or a module/version this PR depends on: re-run this PR's checks on the merge result and merge on pass.
   - Trunk changes are unrelated to this PR: merge directly via [`gh-merge-pr`](../../gh-merge-pr/SKILL.md) (including preview gate and closeout).
   - If trunk triggers a 3rd consecutive rebase after merge-prep: stop and report to the Coordinator to serialize colliding work.
   Done criteria: authorized PRs passing trunk-delta classification Read-Back `MERGED` and complete closeout; all others stop at `awaiting_merge`.
5. **Coordinator-layer gatekeeping and side-effect-based stuck detection.**
   - **Loosening a gate requires proof and countersign**: raising budgets, adding allowlists, or relaxing thresholds requires proof from an Independent Verifier followed by a fresh Coordinator countersign (owners are incentivized to get green); reject disabling or soft-failing required checks outright. Never bypass forge-enforced approvals.
   - **Judge stalls by side effects, not self-reported text**: probe every worker down to leaf nodes and trust only real side effects (new commits, pushes, ledger/trail updates, tool activity), never status labels or summaries. Mark stuck on error, inability to start a turn, no new side effect past `stuck-after`, or neither push nor trail row by the first tick — **replace immediately without waiting for the old stop to land**. Waiting on Coordinator or operator input is not stuck; answer and advance it.
   - **Quiet ticks**: stay silent when a tick changes nothing visible to the operator; report only deltas when something changes.
6. **Zero writes immediately on operator stop.** On a stop order, issue a zero-writes hold to every owner immediately; each owner reports its current position and retains its brief until released.

Reply with five items: each PR's current state and verdict; merged list with links; Coordinator countersigns and rationale; open operator gates; deferred follow-ups.
