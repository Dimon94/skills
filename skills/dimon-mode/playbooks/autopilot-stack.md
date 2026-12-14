# Unattended Multi-PR Execution Through Verified (No Merge)

Run the full [`autopilot-full.md`](autopilot-full.md) workflow with only these two overrides:

1. **Replace step 4: stop at verified, never merge.** Stop immediately once every PR has an independent verdict and green checks on its current head, then hand the PR list back to the operator. After handoff, neither owners nor the Coordinator may push without explicit operator go-ahead. Every tick or wakeup prompt must name this file explicitly so the no-merge constraint holds throughout.
2. **Allow dependency stacking in step 2.** Stack a PR only when it genuinely builds on another unmerged PR: set its base to the parent PR's branch instead of trunk; only the stack root rebases onto trunk, and upper PRs rebase onto their parent PR's branch. When a lower PR gets a new head, restack upper branches; after restacking, check verdict carryover for unchanged `git patch-id` per [`shipping.md`](shipping.md) step 3 and re-run Required Checks on the new head.

Follow [`autopilot-full.md`](autopilot-full.md)'s reply structure, replacing "merged list" with each PR's link, base branch, current head SHA, and independent verdict (listed bottom-up for stacked PRs).
