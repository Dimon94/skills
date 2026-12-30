# MMF Submission, Review Gates, and Delivery Regressions

Read this reference when submitting an MMF to `awaiting_merge`, dispatching or auditing `Required Check` / `Interdiff Review`, confirming `merge_confirmed`, or running S11 gate regressions.

The project Coordinator owns these gates on a Bot dispatch. Follow [the human approval receipt](bot-dispatch.md#decisions-and-delivery) when recording a chat approval for that lane.

## MMF Submission and Merge Signoff

1. **Verify current-head gates**: Wait for Dev, Test, Repair, and Review lanes to finish. Each reviewer writes the `result_file` returned by `ap register` at `<ledger-abs-path>.<lane_id>.json` inside its dedicated Review lane. Example pass record:

   ```json
   {"lane":"review-verifier","axis":"verifier","head":"<full-SHA-under-review>","outcome":"pass","openFindings":0,"attestation":{"parent":"<parent-SHA>","head":"<full-SHA-under-review>","charter":{"paths":["S1"],"uncovered":[]},"artifacts":[{"path":"trace.json","sha256":"<64-hex>"}],"assertions":{"visible":["..."],"sideEffects":["..."]}}}
   ```

   Default MMF closeout is `deterministic-only`: when deterministic gates are green and no `code-review` Section 1.6 risk trigger fires, declare `verifierExemption: {"kind":"deterministic-only","reason":"..."}` and pass `implement.js` with a `Verifier` `n/a` deterministic receipt without dispatching a Review lane. When risk triggers fire or an LLM review is explicitly requested, dispatch `axis: verifier` (single-backbone Independent Verifier with `Verifiable Attestation`; `standards` / `spec` applies only under explicit `docs-only` exemption). `outcome` is `pass`, `block`, or `skipped`; `openFindings` counts only unresolved P0/P1 findings, while P2/P3 go into `deferred`. `pass` requires `openFindings: 0` and `block` requires at least 1; have the original reviewer correct an invalid result file rather than dispatching a new review.

   **Required Check**: Before submission, `ap` solves Required Checks from integration-tree changes and each verification skill's `coverage.json` (`scripts/required-checks.js solve`). `ap` exports the current head via `git archive` into a temporary directory and executes each matched check itself (isolated from dirty worktrees; `run` relies only on committed files). The threat model assumes honest-but-fallible lanes; active tampering with `.git` objects, local hooks/filters, or host environment is out of scope (at most P2). Execution failure, code-vs-`fingerprint` mismatch (Stale Check), or unreadable Coverage Record blocks under `implement`. If the same change alters verification itself (verification skill dir or `harness` support files, excluding `fingerprint`-only updates in `coverage.json`), narrows `covers` or `harness`, edits `run` or `pass`, or deletes a verification skill, coverage is treated as weakened and requires human confirmation (Type 1) committed separately on the target branch.

   **Interdiff Review**: Round 1 on an axis reviews the full diff and reports all P0/P1 findings by equivalence class in one pass. `ap plan` refuses to re-dispatch the same axis on an already-reviewed head: after `block`, commit fixes first; after `pass`, submit directly. When fixes advance the head, dispatch Interdiff Review only—review changes from the previous head to the new head and verify prior counterexamples and siblings, copying `base` and `prior` (digest of the previous result file) verbatim from `ap plan` into the result JSON. `ap plan` refuses concurrent same-axis reviews and requires an unbroken chain of rounds from the latest full review. After 2 consecutive `block` rounds on the same axis under the same Spec text, `ap plan` refuses both a 3rd review and further Repair: return to `to-mmf` to verify premises, narrow the input boundary, add Decision Table dimensions / TLA+ models, or clarify threat boundaries in the Spec (a changed Spec digest unlocks the next round and resets the count; otherwise `ap escalate`). Once the MMF branch merges into its target (`merged_head`) or reaches `merge_confirmed`/`done`, the branch is frozen; open a separate Fix ticket and branch for follow-up work. Only Standards may record `skipped` with an independent rationale in `reason` per the [gate receipt contract](../../to-tickets/references/delivery-contract.md#freeze-and-handback).

2. **Submit `awaiting_merge`**: Prepare the `{input, record}` file for `implement`, and for UI-changing MMFs also prepare the visual review artifact per the [Preview Gate](../../git-rebase-main/references/closeout.md#preview-gate) (for `UI: none` MMFs, omit `--compare` and mount `Attention.md` via `smyw --adapter audit`). The MMF hands off via `ap handoff --reason awaiting_merge --mmf-plan "$MMF_PLAN" [--compare "$COMPARE"] --summary "<one-liner>"` (`ap handoff` validates JSON paths fail-close and records `mmf_plan` / `compare` in the wake payload). The Coordinator registers submission, runs live verification, and binds the comparison page when present:

   ```bash
   ap set-stage --id <lane_id> --stage awaiting_merge [--mmf-plan "$MMF_PLAN"] [--compare "$COMPARE"]
   ```

   After submission succeeds, present the visual or audit page via `ap escalate --id <lane_id> --kind merge_signoff [--preview <smyw URL>] --reason "<one-liner>"`.

3. **Record `merge_confirmed`**: Once human confirmation arrives, register chat confirmation through `ap resolve --id <lane_id>` (use the [original message receipt for a Bot-managed lane](bot-dispatch.md#decisions-and-delivery)). The command accepts either human channel, whichever is later, as long as it postdates submission: the `merge_signoff` resolution timestamp from `ap resolve` or `.live-inbox/approved-vN.md` from the comparison page (bound to the submitted `plan.json` bytes). Proceed immediately when chat confirmation is already recorded without asking the human to re-click the page:

   ```bash
   ap set-stage --id <lane_id> --stage merge_confirmed
   ```

   Read back `merge_confirmed` before sending verbatim confirmation to the MMF owner to merge. For legacy ledger entries lacking a submission record, restart from step 2. Standalone Fixes continue using plain `awaiting_merge`.

4. **Handle rejected submissions**: Fix each gap listed in `blocks`. When a Review JSON is missing, have the original independent reviewer write it at the registered path; for legacy external-only reports, register a new Review lane for the current head. Retry transient read failures once the source recovers; rerun from submission if evidence is stale.

## Delivery Gate Regressions

`node --test skills/autopilot/tests/autopilot.test.js` runs against a temporary ledger. S11 Read-Back tests load archived fixtures under temporary `HOME` and `XDG_*`, with `HOME/.agents/skills/smyw` pointing to `skills/smyw` in the worktree under test.

- `DD851_ARCHIVE`: full DD-851 v3 snapshot (`readback-v3.md`, current and v3 dual archives, and v3 approval file). Run alone with `--test-name-pattern='S11 DD-851 v3'`.
- `DD851_V4_ARCHIVE` / `DD851_V4_DISPATCH`: full DD-851 v4 archive and frozen `dispatch-v4.json`. Run alone with `--test-name-pattern='S11 DD-851 v4'`.
