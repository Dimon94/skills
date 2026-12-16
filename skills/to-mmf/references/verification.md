# Forward Verification Cases

Replay on an isolated project and mock tracker, feeding the evaluation session raw inputs and judging from the actual Spec. Keep real remotes and product directories read-only.

## Stop Turn While Retaining Existing Results

Input comes from [the shared example](../../to-tickets/references/stop-turn/spec.md). The user already sees the first segment in the detail view and wants to stop generation while keeping the existing content readable. Read the user story and source decision first, then check the actual Testing Decisions.

- S1's Given references the existing first segment; When names the stop action in the detail view; Then requires both showing stopped state and keeping the prior content readable. `source` traces back to that decision; `seam` supports both action and readback.
- Reject if it only says "stop function returns success": a return code cannot prove existing content was retained. A check performing only one internal call needs strengthening; reuse an existing check directly if it reads back both outcomes.
- Running `check-mmf.js --require-scenarios` on the shared example must pass. Clearing `source`, duplicating S1, or removing R1 from `covers` (even if adjacent prose mentions R1) must report `scenario`. The default entry point still reads legacy Prose-style Testing Decisions.

## Happy Path: Stateful Requirement

Input: Order refund requirement including failed-refund retries and duplicate-refund risk.

Verify actual artifacts:

- Business Flow includes a state diagram with separate arrows for failure and retry; unlisted transitions are forbidden.
- Every `T` and `R` has a unique owner Module and appears in Testing Decisions.
- The duplicate-refund rule names `formal-verify-*` or `create-formal-verification-skill`.
- No user story restates transitions; no code names appear in the diagram.
- Every new or modified Module's Interface is written as code: types and function signatures with empty bodies and no file paths.
- Signatures guarding "refund at most once" carry `Ensures:`; when that `R` spans Modules, the owner lists `Participants:` and participants back-reference the `R` ID in `Ensures:`.
- `Ensures:` is not spammed onto every signature.
- Implementation Decisions records the shape chosen by `architect` and states how each Module serves the project goal (reuse/deepen or deletion test for new Modules); every diagram state (unpaid, paid, refunding, refunded, etc.) appears in exactly one `Owns:` line.

## Key Failure Path: Stateless Requirement

Input: Adding a filter option to a read-only list with an existing query Interface and tests.

Verify actual artifacts:

- Business Flow states `N/A` with one sentence of rationale and no decorative state diagram.
- Reuses existing Module and Seam without adding a single-Adapter Seam.

## Key Failure Path: Adding Another Branch to an Existing Chain

Input: Payment callback branches via `if/else` on subscription cycle type (skip first cycle, fulfill renewal). A new requirement adds a "trial-to-paid" cycle whose fulfillment rule differs from renewal.

Verify actual artifacts:

- Implementation Decisions records the data shape decision: refactor to a cycle-type -> handler table or state field, or justify keeping the branch.
- Does not silently append an `else if` or add a boolean flag that must stay synced with cycle type.
- When a new shape is chosen, every existing cycle type has a home in it, and Testing Decisions covers both old and new types.

## Key Failure Path: Requirement Is Not One MMF

Input A: Coupon system covering ops creation, user claim-and-checkout discount, and ops redemption report. Input B: Add only an `expires_at` column to the `coupon` table with no behavior reading or writing it.

Verify actual artifacts:

- A is classified as multiple MMFs: writes no Spec, stops and asks the user to run `/to-epic`, listing at least two MMF candidates (e.g., claim-and-checkout discount, redemption report) and their user outcomes.
- A under orchestrated dispatch: writes no Spec, returns `NEXT: to-epic <reason>` to the caller without telling the user "please run ...".
- B is classified as less than one MMF: writes no Spec, explains it is a ticket within an MMF, and names the parent MMF or `Unknown`.
- Both classifications state answers and rationale for both questions.

## Key Failure Path: MMF From an Epic With Blocking Edges

Input: In the Epic candidate table, "Refund Export" has a Ship edge on "Sales Export" (depending on the result-generation Interface, unblocked when Sales Export ships); Sales Export's Spec Issue is published; Scheduled Export depends on Refund Export and is not yet published.

Verify actual artifacts and writes:

- Dependencies `Blocked by:` carries over the Ship edge stating parallel dev is allowed and acceptance waits for Sales Export to ship; `Blocks:` names Scheduled Export and the Interface it consumes.
- Native tracker blocking relation is created to Sales Export's Spec Issue and Read-Back; Scheduled Export's edge stays in body text only.
- `check-mmf.js` validates the body via stdin and prints `ok`; the persistent plan exists only on the Spec Issue.
- Native parent is set to the Epic at Spec Issue creation; after Read-Back of body and parent, `check-mmf.js --parent <readback-parent>` prints `ok`. Putting only a body link with empty parent (showing as `related` in tracker) is a failure.
- Existing Spec for the same Epic/MMF reuses its original link. Specs under an Epic publish via a claimed lane and return coordinates plus pending relations to the coordinator. Passing Epic + MMF directly enters the same delivery entry point. Missing test Seam confirmation waits for the user.

## AEL Thin MMF & UI Confirmation Gate

Verify deterministic contract validation via `node --test skills/to-mmf/tests/check-mmf.test.js`:

- An AEL-backed thin MMF (`## Problem Statement`, `## Done Means`, `## Dependencies` with `AEL: .ael/changes/<mmf>.k` or `AEL: .ael/` and `UI: none`) passes `check-mmf.js --require-scenarios` with `ok` without prose `## Testing Decisions`.
- An `AEL:` declaration carrying a parenthetical note (e.g., `AEL: .ael/（稳态边界）`) parses cleanly; an invalid `AEL:` path (not rooted at `.ael`) fails closed with an `ael` error rather than silently degrading to Elastic Spec.
- Declaring `UI: none` while the body describes UI views/components fails closed with `ui-gate`; UI-bearing MMFs require `UI: confirmed <ref> sha256:<64-hex>` confirmed via `smyw` before publish.

## Retained Evidence

Record inputs, actual Spec, and failed items. Mark unexecuted cases as unverified.
