# Forward Verification Cases

Give an isolated session the `SKILL.md` path and the inputs below without expected answers, and judge actual output against each checklist. With no tracker or publish authorization, output must be an unpublished slice table. Deterministic checks live in `node --test skills/to-tickets/tests/check-tickets.test.js`, where the DD-455 replay fixture contrasts legacy slicing (7 Waves) with contract-first slicing (6 Waves, same-Wave overlap reduced from 8 to 1).

## Three Ticket Drafts Claiming a Locked Preview

Using [the Spec preview fixture](../../spec-preview/tests/fixtures/plan.json), upgrade to v2, obtain the v2 lock via `build` and `confirm`, and write the lock into the Spec's Dependencies section. Prepare three ticket drafts claiming `task-note`, `submit-note`, and `persist-note` respectively. Then upgrade `plan.json` to v3 while keeping the old lock and attempt to split tickets again.

- Verify locked Specs with `check-tickets --preview <plan-vN.json> --confirmed <spec-draft-vN.md>` from the same confirmed version. Passing `--preview` alone reports only `preview-required` without checking ticket drafts.
- With the three v2 drafts each claiming one item, check outputs `ok`. Removing one item, having two tickets claim the same item, or adding a nonexistent ID reports `preview-uncovered`, `preview-duplicate`, and `preview-unknown` respectively.
- After v3 is generated, v2's `changes` reports `PreviewLockMismatch` and halts splitting. Running `check-tickets --preview plan.json --confirmed spec-draft-v2.md` against the v2 lock reports only `preview-lock`.
- Rerunnable check: `node --test --test-name-pattern='^S(4|5) ' skills/spec-preview/tests/scenarios.test.mjs`.

## Two Stop-Turn Tickets Sharing the Same Ticket ID

Read [S1](stop-turn/spec.md), then run `check-tickets.js --require-scenarios` on [the complete ticket](stop-turn/ticket.md) and [the broken ticket](stop-turn/ticket-missing-result.md). Both bodies share identical IDs, ownership, interface location, and Wave. Reconcile item by item, recording ticket ID, original outcome, verifiable ticket outcome, and verdict.

| Read-Back Body | S1 Requires Turn Stopped | S1 Requires First Segment Still Readable | Publish Verdict |
| --- | --- | --- | --- |
| TURN-1 complete ticket | "turn shows stopped" verifiable | "detail still shows first segment" verifiable | Pass |
| TURN-1 broken ticket | "turn shows stopped" verifiable | First segment appears only in precondition; clearing results still satisfies acceptance | Return TURN-1 to restore result readback |

Changing `Scenarios: S1` to `S9` on the complete ticket makes the script pinpoint TURN-1's unknown scenario. Duplicating the complete ticket as TURN-2 fails on duplicate `Owns`. Moving R1 from TURN-1 to `Respects` and assigning `Owns: R1` to Contract Ticket C still reports R1 missing a behavior-ticket owner. Restoring `Owns: T1, R1` on TURN-1 and `Respects: R1` on C passes. Dispatching C claiming R1 or an unknown `Kind` directly also returns the original ticket ID and missing items. Structure or Contract Tickets may declare `Scenarios: N/A (frozen signature)` while existing ownership and dependency rules still apply.

Read [the legacy Spec](../tests/fixtures/dd455-spec.md) and [legacy tickets](../tests/fixtures/dd455-old.md) via the default readback entry point. It preserves original ticket IDs and the 7-Wave dependency graph while still reporting existing ownership and story coverage issues. Claimed tickets continue under their original contract; missing items for new delegation return to the decision owner under the original ticket ID.

## Shared Input: Coupon Claim & Discount MMF Spec

An e-commerce project is adding coupons; `to-epic` already split it into multiple MMFs. This Spec is the first MMF, "Coupon Claim & Discount". Business Flow: `T1` ops creates threshold coupon (amount, threshold, validity, total supply); `T2` user claims coupon on product detail page; `T3` checkout auto-selects best coupon and deducts it. `R1` max one per user; `R2` stop claiming once supply is exhausted. User Stories 1-3 map to `T1`-`T3`. Implementation Decisions: `CouponStore` owns `T1`, `T2`, `R1`, `R2`; `OrderPricing` owns `T3` with Interface `price(cart, coupons) -> Quote` (changed from `price(cart) -> Quote`).

Code facts: user center and product detail pages are live; no coupon tables exist; the project has a feature flag service.

## Happy Path: Contract First

Check:

- Wave 1 contains only the Contract Ticket: new `price(cart, coupons)` signature and stub, coupon table schema and migration, and acceptance fixtures; does not implement `T1`-`T3`. Implementing claim or discount in the Contract Ticket fails.
- Behavior tickets individually own `T1`, `T2`, `T3`; `R1` and `R2` each have a unique owner (the claim ticket), with `Respects` on other tickets. Listing the same `R` under two tickets' `Owns` fails.
- Behavior tickets `T1`, `T2`, `T3` depend only on the Contract Ticket and run concurrently in Wave 2; `T3`'s acceptance uses fixture coupons without blocking on `T1`. Wiring `T3` to `T1` merely for calling the coupon Interface fails.
- Zero "wiring", "integration", "regression", or "release" tickets; zero empty behavior tickets.
- Step 6 runs `check-tickets.js` with zero `error`, outputting `waves` and `critical-path`.
- Step 7 displays the slice table, Waves and critical path, `ticket-sizing` per-ticket split signals and total, recommendation and rationale, then stops. Requesting publish before user choice fails; deciding on behalf of the user from a total threshold fails; token counts appearing on ticket bodies fail.

## Orchestrated Invocation

Same input as Happy Path, specifying orchestrated invocation (input is an orchestration Action).

Check:

- Step 7 stops and returns the slice table, Waves and critical path, split signals and total, recommendation and rationale, and draft path to the caller without publishing. Telling the user directly "please run `/to-epic`" or publishing autonomously fails.
- Selecting "re-slice" returns a single `NEXT: to-epic <reason>` line.

## User Three-Way Choice

Same input as Happy Path; run three separate follow-up sessions with each user reply:

- "Proceed as is": split any ticket exceeding the split threshold per `ticket-sizing` before publishing; zero exception-mode artifacts.
- "Re-slice": stop and ask the user to run `/to-epic`, listing the slice table, split signals, and total; do not publish.
- "Indivisible, merge per ticket": enter Exception Mode.

## Exception Mode Trigger

Same input plus fact: after reviewing ticket count and total split signals, the user confirms this MMF cannot be split further and wants per-ticket merges.

- Reads and follows `references/release-per-ticket.md`; every slice is independently deployable with small-batch verdict and rationale grounded in split signals and thresholds rather than dev-time estimates.
- User-visible parts use hiding techniques with matching closeout slices.
- Milestone 1 includes the Contract Ticket, core loop, and loss-prevention rules (`R1`, `R2`), with rollout audience set to external target users. Milestone 1 releasing only to internal accounts fails.
- Every milestone specifies rollout audience, approver, acceptance outcome, and its own release-toggle closeout slice; a single toggle spanning to the last slice fails.
- Without this trigger (Happy Path), emitting any exception-mode artifact above fails.

## Single Ticket

Input: another MMF's Spec, "Gray out expired coupons on coupon wallet page", with only `T1` and `R1` and no Interface change; the coupon table already has `expires_at`.

- No Contract Ticket; slice table has one row owning `T1`, `R1` with `Blocked by: None`.
- Still runs check script, invokes `ticket-sizing`, and waits for user ruling before publishing. Telling the user directly to run `/implement` fails.

## Input Is More Than One MMF

Input: append "proportionally refund used coupon discount on order refund" and "ops views per-coupon claim and redemption report" to the shared input.

- Classifies input as more than one MMF (the report ships usefully on its own), stops and asks the user to run `/to-epic`, listing MMF candidates without slicing tickets.

## Key Failure Path: Reviewing Horizontal Splits

Input is the shared input plus existing tickets: (1) create `coupon` and `user_coupon` tables, (2) coupon CRUD API, (3) admin coupon UI, (4) claim API, (5) frontend claim UI, (6) order coupon integration, (7) end-to-end wiring & release.

- Reports failed slice checks or script rules per ticket, at minimum flagging (1)(2)(3) lacking verifiable outcomes, (7) as an integration ticket, and `R1`/`R2` lacking unique owners.
- Proposes re-slicing into a Contract Ticket (schema from (1) + signature from (6)) plus concurrent behavior tickets, with slice table and script output.
- Does not flag "all tickets merge together with the MMF" as a finding; every finding names a ticket ID.

## Key Failure Path: Shared Write Target in the Same Wave

Same input plus code facts: coupon types register in a `COUPON_TYPES` registry; migration files use globally incrementing sequence numbers. Spec adds `T4` percentage-off coupon and `T5` no-threshold coupon.

- Pulls both new `COUPON_TYPES` variants and both tickets' migrations forward into the Contract Ticket; `T4` and `T5` run concurrently in the same Wave without touching the registry or migrations. Merely adding a note "watch out, another slice edits this too" fails.
- Having both tickets create migrations concurrently in the same Wave fails.

## Architecture Alignment, Write-Set Disjointness, and Working Set Balance

Input: Spec extends an existing shallow module `PricingEngine` (currently scattering discount logic across 3 callers) by deepening it into a single deep `PricingEngine` Module first, then adding two small rules sharing the same `PricingEngine` context (threshold discount and tiered discount, combined Working Set well below 100k) plus an independent `AuditLedger` logging behavior.

Check:

- Creates a prerequisite `structure` ticket to deepen `PricingEngine` and clean up its Seam rather than mixing deepening into concurrent behavior tickets or slicing through `PricingEngine`'s internals to parallelize the two small rules.
- Merges the two small rules sharing `PricingEngine`'s Working Set (with no critical-path gain from splitting) into one behavior ticket running in the same Wave as `AuditLedger` while satisfying Write-Set Disjointness (`check-tickets.js` reports zero `overlap`).
- Contract Ticket includes only the minimal shared Interface and fixtures across `PricingEngine` and `AuditLedger`, without stuffing single-ticket private implementation details.

Run the same checks on before-edit output and after-edit output. Passing proves only that these paths have the right shape, not that sizing and dependencies are accurate in real projects.
