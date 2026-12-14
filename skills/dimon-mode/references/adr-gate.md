# ADR Pre-Rejection Gate

Pass all 4 criteria below before writing or proposing anything under `docs/adr/`; if any criterion fails, skip and do not write an ADR.

1. **Mechanize first (Harness Engineering)**: never write an ADR for rules that constrain code or process behavior — encode them as a linter, type, test, or `tools/check-*` (Computational Feedback Sensor) instead.
2. **All 3 required to create an ADR (skip if any is missing)**:
   - Hard to reverse, or touches cross-module boundaries, external contracts, licensing, or security compliance;
   - Real rejected alternatives exist, and reading the code and `git log` alone cannot reconstruct why they were rejected;
   - States an explicit Reversal Trigger (what changing condition requires a new ADR to supersede this one).
3. **4 forbidden junk categories**: single-ticket implementation specs (field/format/command details), restating current code or directory state, reversible local refactors, and postmortem logs (`retro` defaults to gates/tests or Skill revisions, not `docs/adr/`).
4. **Pre-write gate**: every new or updated ADR must declare a valid `Status: proposed | accepted | superseded (by ADR NNNN) | rejected`, must never reuse a 4-digit number, and superseding an old decision must update the old ADR to `superseded (by ADR NNNN)`.
