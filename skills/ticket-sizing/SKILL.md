---
name: ticket-sizing
description: 逐票 token 拆分信号与拆票粒度：拆分 implementation tickets、审查现有拆票粒度或估算逐票 token 时使用。
---

# Ticket Sizing

Estimate a token split signal for each candidate ticket and set ticket granularity using independent acceptance and dependency Boundaries. In the delivery chain, this skill is called by `to-tickets` step 5.
The split signal answers one question only: should this ticket be split along another independent acceptance Boundary? Use it only during ticket slicing; never write it into ticket bodies, dispatch packets, or lane prompts, and never treat it as an execution budget. The per-ticket table belongs to planning and stays on the planning side.
Execution consumes whatever tokens the task requires; actual execution usage exceeding the forecast is normal—record that delta in the "Actual Calibration" column to improve future estimates.

## Procedure

1. Read the MMF contract (`.ael/` boundaries when present), candidate tickets, dependencies, and relevant code. For each ticket, define the acceptance goal, single Execution Worktree delivery Boundary, required code and tests to load, verification path, and primary unknowns. Done when every ticket has a concrete scope and evidence coordinates.
2. Proactively produce a token forecast for every candidate ticket using the next section and fill the per-ticket table without waiting for user prompts. Done when every ticket has a numeric range, component breakdown, assumptions, and confidence level—including tickets without historical run data.
3. Keep, split, or merge using the criteria below. Re-estimate final tickets after scope changes, deduplicating shared context on merged tickets, then fill the MMF summary row. Done when every final ticket has a forecast, decision rationale, independent acceptance, and explicit dependencies; tickets above the split line have a split proposal or state the Boundaries tried and why they cannot be split; each MMF summary row includes a recommendation and rationale.
4. Save the per-ticket table and return it to the caller `to-tickets`. Presentation, three-way selection, and publishing follow `../to-tickets/SKILL.md` (slicing step); this skill does not publish.
   Save the table where execution agents cannot read it: outside the target project repository, or in the target project's designated planning artifact location unreferenced by any ticket. Ticket titles and bodies contain only behavior, acceptance, dependencies, and prereq checks.
   When invoked directly, display the per-ticket table in the final reply instead of only linking an artifact.
   Done when the caller can see each ticket's forecast range, split signal, key uncertainties, MMF totals and recommendation, and saved path before user selection.

## Token Forecast

This is an upfront engineering estimate—label all figures as inferred, never as post-run measurements.
Never substitute `Unknown` for the forecast range. When evidence is scarce, state explicit scope assumptions, give a wider range with low confidence, and list items to verify. When scope is undecided, give a conditional forecast ("assuming coverage of X only: L–U tokens") and mark the granularity conclusion as pending scope clarification.

- **Peak Context Forecast (Working Set):** Estimate tokens that must remain simultaneously in context during execution: instructions/specs, relevant code/tests, and implementation/debugging dialogue plus tool output. Give numeric ranges and rationales per component, summed across the peak concurrent phase with shared content counted once. Base estimates on expected read scope, volume, change complexity, and verification/rework paths.
- **Split Signal:** Add an explicit numeric buffer above the peak upper bound and state the risk covered by the buffer. See `Split Line` below. Cumulative token consumption does not equal simultaneous context occupancy; if the user separately requests cost or cumulative input/output forecasts, track them in a separate column—slicing uses only the split signal.
- **Calibration and Capacity:** Use measured records from comparable tasks to calibrate forecasts; when none exist, mark only "Actual Calibration" as `Unknown`. Record the current model/host usable context capacity only with evidence; otherwise mark `Unknown` and mark capacity fit as pending verification while still delivering the token forecast. When capacity is known, use it as a split input: if the split signal exceeds usable capacity, split along an acceptance Boundary or narrow the read/verification scope and re-estimate. Round numbers to evidence precision; do not apply generic frontend/backend multipliers or hardcoded model thresholds.

Per-ticket artifact format (a list with the same fields is also acceptable):

| Ticket | Acceptance Goal / Dependencies | Peak Context Forecast (tokens) | Split Signal (tokens) | Breakdown / Assumptions / Confidence | Actual Calibration / Usable Capacity | Keep, Split, or Merge & Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| MMF Total | MMF Name · Ticket Count | | Split Signal Sum | | | Recommendation & Rationale |

Include one summary row per MMF (see the MMF entry in `../../GLOSSARY.md`). The total is a reslicing signal with no fixed threshold: this skill provides a recommendation and rationale; the user decides.

## Delegated Assessment

`to-tickets` may delegate per-ticket assessment to a Read-Only Subagent by passing this skill's absolute path, the MMF contract, candidate tickets and dependencies, and relevant code evidence. The Subagent returns the complete assessment in the per-ticket format above; the caller verifies and saves the artifact.
Publishing remains with `to-tickets`. Assessment is mandatory; delegation is optional. Verify model and concurrency against host contracts.

## Criteria

Each ticket must have one checkable delivery goal that can be implemented, verified, and returned within a single Execution Worktree.
Express required upstream artifacts as explicit dependencies rather than implicit cross-ticket coordination. Ordinary file path overlap alone is not a reason to split.
When depending on an upstream **capability** (interface, service, configuration) rather than just an artifact, declare an executable prereq check in the ticket (command/probe + expected evidence) so readiness is verified at runtime rather than guaranteed by prose.

- **Split:** When a ticket contains multiple independently acceptable goals, or when the simultaneous context required to read, implement, and verify cannot be reliably held, split along deliverable or dependency Boundaries while preserving clear acceptance and integration order.
- **Merge:** Merge adjacent fine-grained tickets that lack independent acceptance value, share the Working Set of the same deep module, offer no critical-path speedup, and can be verified in one Execution Worktree. Preserve real dependencies; never automatically rewrite tickets that are already dispatched or claimed.

## Split Line

The split line is 100k: if a ticket's split signal exceeds 100k, look for an independent acceptance Boundary to split it. 100k is a forecast split line only, not a runtime limit; execution never pauses upon crossing it and uses whatever tokens the task needs.

1. Mark over-line tickets for splitting and cut along an independent acceptance Boundary; extract preparatory refactors into an earlier standalone ticket. Cut vertically: each part is a user path, business rule, data variant, or input mode that stays checkable end to end. Never cut by layer (server vs. client, schema vs. entry point, core package vs. wiring, view vs. page); a layer cut leaves neither part independently acceptable and multiplies Handoff Cost. Done when each new ticket has an independently checkable deliverable and explicit blocking dependencies.
2. When no vertical Boundary exists, keep the original ticket in one session (Context Continuity beats a layer split) and document which Boundaries were tried and why it cannot be split. Done when every retained over-line ticket has documented justification.
3. Re-estimate each new ticket against its real scope; if any still exceeds the line, repeat step 1 on it. Done when every ticket is within the line or carries a step 2 retention rationale, and show the user how each original ticket was split.

Never write `token`, split-line numbers, or per-ticket table column names into ticket bodies; `to-tickets` verification scripts scan ticket bodies for these.
