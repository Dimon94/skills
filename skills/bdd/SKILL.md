---
name: bdd
description: 从用户场景、独立预期和公开入口决定复用哪条检查、补哪条检查，或把哪项业务决定交回需求作者。用于 AEL 薄 MMF 的 `Done Means` / `impl.Bind.verified_by`、弹性 Spec 的 Testing Decisions、按票实现和复现缺陷。
---

# Decide Verification from Business Scenarios

1. **Write Scenarios that distinguish right from wrong.** Specify Given (who is in what state and what data exists), When (who performs what action through which public entry point), and Then (what results or external side effects can be read back). List every expected outcome and post-action Invariant. Cite an Independent Oracle for each expectation: `Done Means` / `.ael/` `Invariant` from an approved MMF contract, a user-confirmed concrete example, a real bug reproduction, a hand calculation, an external standard, or prior-version behavior (Characterization Test) for pure refactors. Derive expectations only from these sources.
2. **Test existing checks with Mutants.** Against project testing standards, inspect the inputs, entry points, and assertions of existing checks. Imagine a Mutant that would give the user a wrong result, and judge whether the check kills it. Interaction-only assertions cannot kill a "called, but wrong outcome" Mutant; add state Read-Back. Check single rules at the fastest public seam; verify cross-component wiring by reading back through the public entry point. Rules for money, permissions, concurrency, and deduplication must kill their corresponding Mutants; prefer the project's existing Bounded Exhaustive Checking for timing combinations. For structural refactors, compare against prior-version behavior through the same public entry point.
3. **Return a decision and rationale per Scenario.**
   - **Reuse** an existing check. Give its coordinates, the Mutant it kills, and the outcomes it covers; one check may cover both a transition and its Invariant.
   - **Add or strengthen** a check. Name the Mutant that existing evidence fails to kill, and fill only the gap. For bugs, write a minimal failing reproduction first, then verify the fix with the same check. For confirmed new behavior, write a failing check first, then implement and rerun.
   - **Needs decision**. List unclear outcomes, conflicting sources, or undecided public entry points so the requirement author supplies the business decision and the Tech Lead supplies site context. Preserve the original Scenario and ticket ID.

For example, if a user sees "Paragraph 1" in turn details and clicks Stop, the turn should show as stopped and the details should still read back "Paragraph 1". Reuse a check that reads back both outcomes from details. If the check only asserts that the stop function was called, a Mutant that clears the output still passes; add state Read-Back of the details. If the user has not decided what happens to existing output after stopping, return that decision to the requirement author.

Under AEL thin MMF mode, bind confirmed BDD tests directly to `Done Means` and `.ael/` `impl.Bind.verified_by`; under Elastic fallback, record confirmed examples in the [Testing Decisions Scenario table](../to-tickets/references/delivery-contract.md). Developers run focused checks along the Scenarios supplied in the Dispatch Contract; the Tech Lead verifies end-to-end acceptance against the original Scenarios on the integrated build.
