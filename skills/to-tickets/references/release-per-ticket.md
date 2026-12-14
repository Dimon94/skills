# Exception Mode: Per-Ticket Merge

Trigger: After reviewing this MMF's ticket count and total split signals in Step 7, the user confirms the MMF cannot be split further yet still wants per-ticket merges into `main`. Merging per ticket trades single-MR simplicity for hiding techniques and closeout slices.

This document layers on top of [SKILL.md](../SKILL.md): default vocabulary, checks, steps, and dependency edge rules still apply; only additions are listed below.

## Additional Vocabulary

- **Closeout slice**: Removes the second path left behind by a hiding technique: toggle, legacy adapter, or legacy column.
- **Done**: Merged + deployed + at least internally usable. A disabled flag open only to internal accounts still counts as done; external rollout is tracked by milestone and never blocks the next slice.
- **Independent merge within a Wave**: Slices in the same Wave develop in parallel and each merges as soon as it finishes, without waiting for sibling slices in the Wave or for a milestone.
- **Milestone**: A release cut line on the story map. Once all slices in a milestone are done, flip that batch's release toggle so target users actually use it and trigger external checkpoints (acceptance, settlement, etc.). Milestones govern rollout only, never merging. _Avoid_: phase merges, batch releases.

## Additional Checks

Add closeout slices as an exception to the deletion test: they point to the path being removed.

5. **Independently deployable**: Merging into `main` alone deploys cleanly without altering existing behavior.
6. **Bounded hiding**: Every toggle, dark launch, branch by abstraction, or expand-contract must have a matching closeout slice. A release toggle's closeout slice immediately follows its milestone's rollout. When replacing an internal Interface with no external callers, read `principle-migrate-callers-then-delete-legacy-apis/SKILL.md` in full from the runtime directory and migrate callers plus delete the old Interface in the same Wave with no intermediate state.
7. **Small batch**: Each slice's split signal stays within `ticket-sizing`'s split threshold (or carries its recorded retention rationale); merge each slice individually upon completion rather than piling slices on a branch. Merging back to `main` within ~2 days is a heuristic, not a hard gate.

## Additional Steps

- **Step 2 Contract Ticket fixtures never enter `main` red.** Under per-ticket merges, mark unimplemented behavior fixtures in the Contract Ticket as pending (`skip` or `todo`) to be enabled by the owning behavior ticket; existing checks stay green after the Contract Ticket merges.

- **Step 3 add hiding techniques.** Hide incomplete work before merging by choosing a technique from the hiding table in [Splitting Patterns](splitting-patterns.md) and adding its closeout slice. Exit criteria: every hiding technique has a closeout slice.
- **After Step 6 schedule milestones.** Draw release cut lines along the main user flow:
  - Milestone 1 contains the Contract Ticket, core loop behavior tickets, and the minimum behavior tickets needed for target users to use it for the first time. Rules whose absence breaks the flow or risks financial loss or data corruption belong in the same milestone; never ship a car without brakes.
  - Each subsequent milestone delivers exactly one additional externally perceivable business outcome with its own release toggle.
  - A release toggle lives only until its milestone rolls out, then is deleted by its closeout slice. Keeping toggle lifetime within 1-2 weeks is a heuristic, not a hard gate; if expected to live longer, propose splitting that milestone into two external outcomes.
  - For every milestone, specify rollout audience (staged or full external target users; internal usability is already covered by per-slice "Done"), approver and acceptance outcome, and any external project checkpoints (demo, sign-off, settlement, billing).

  Exit criteria: every slice belongs to a milestone; every milestone specifies rollout audience, approver, and acceptance outcome; no plan lets a single toggle span all the way to the final slice. If only one milestone exists, state why.
- **Step 7 add columns and table.** Add three columns to the slice table—"Milestone", "Small Batch Verdict & Rationale", and "Hiding Technique / Closeout Slice"—and allow `closeout` as a `Kind` value. Add a milestone table:

| Milestone | Included Slices | External Business Outcome | Rollout Audience & Action | Approver & Acceptance Outcome | External Checkpoint | Closeout Slice |
| --- | --- | --- | --- | --- | --- | --- |

## Additional Review Signals

Small tickets merged and then stockpiled into one big release, or batched by "phase" before merging; all toggles left until the final ticket to flip or delete. When multiple tickets exist, also verify Waves and milestones can be scheduled per "After Step 6 schedule milestones".

## Execution Handoff

Once slices are published, hand parallel dependency execution and per-ticket deployment to `delivery-pipeline`'s standalone ticket mode (`delivery_mode: ticket_release`). Readiness checks only the ticket's blocking edges; each ticket opens its own MR and closes after deployment readback. Merge authorization and deployment readback follow that mode's `release_stage` rules, ending at `deployed`. Execute milestone rollouts and external checkpoints per the milestone table (mappable to tracker milestones). When the host lacks `delivery-pipeline`, merge per ticket under the target project's own branching and release contract.
