# Baseline Test Spec Common Body Template

During initialization, write the body below into the target project's `docs/agents/testing-standards.md`, then append language sections per `SKILL.md` (`Language Detection and Filling`). Do not include this instruction header in the generated file.

---

# Testing Standards

This document is owned by this project. Tests protect only accepted requirements, concrete bugs, and currently affected Invariants.

## Selecting Checks

1. **Acceptance scope.** List the observable outcomes that must be proved first, then inspect existing checks. Any new test must name the concrete risk missed by existing coverage; changed files, coverage targets, or hypothetical requirements are not reasons. Use applicable static checks for doc-only or low-impact static changes. Reuse existing coverage when sufficient.
2. **End-to-end first.** Prefer E2E checks for current acceptance instead of duplicating equivalent tests across every layer. E2E means invoking the real public entry point—UI, API, CLI, or public library function—and observing key outcomes and real failure Boundaries.
3. **Isolation exceptions.** Add isolated tests only when a concrete failure Boundary cannot be reliably triggered or observed via E2E, stating the gap first. Enumerate known contract failure modes for that Boundary, write failing tests, then implement; confirm the contract first when behavior is undecided rather than exhausting hypothetical faults. Report E2E environment blockers as acceptance gaps.

## Stage Proportionality

Determine project stage from project `AGENTS.md` and agent memory. Answer every question before writing a test:

- Does the project have evidence today that it needs an answer to this question?
- What observed or committed fact supplies the scale, concurrency, or data volume?
- Can conclusions from this environment predict real production behavior?
- Does anyone currently maintain this added infrastructure and read its output?

If any answer is missing, do not write that test—return to the minimal check required for current acceptance. Apply the Pareto Principle: reserve tests for primary business value and high-impact risks.

## Assertions and Execution

- Assert public outcomes, errors, and Invariants, and name a concrete buggy implementation that makes the assertion fail. Derive expected values from contracts, requirement examples, hand calculations, or standard vectors—never copy from the implementation under test.
- Replace external dependencies only at existing seams in isolated tests; never widen public APIs for testing. Mock expectations never prove real integration.
- Use resettable isolated data. Use safe environments or fixtures for paid services, production data, and irreversible side effects.
- Control only the time, randomness, and concurrency affecting the current assertion so results repeat cleanly; prefer deterministic coordination for concurrency and document unavoidable external timing uncertainty.

## Mechanical Gates

Fixed sleeps, retries or inflated timeouts, mocking code under test or its private internals, allowing unhandled network requests, and signal-free polling are blocked in CI by per-language linter rules. Diagnostics state the fix; apply the fix instead of adding inline suppression comments. Baseline violations live only in allowlists, which must shrink monotonically.

The table below is this project's single registry for testing rules (empty until gates are installed):

| Landmine | Enforcing Rule | Config Coordinates | Allowlist & Baseline Count |
| --- | --- | --- | --- |

## Evidence Artifacts

Retain entry point, inputs or preconditions, expected vs. actual outcomes, rerun command, and report path. Reuse existing runner reports, logs, or screenshots; without a runner, save commands and outputs rather than introducing new reporting infrastructure. Screenshots or file existence alone do not prove pass.

Use diffs for content differences and outcome/state Read-Back for functional correctness. Use SHA-256 or other digests only for explicit integrity, security, or release contracts, naming that contract; matching digests never prove business correctness.

## Language Sections

Execute from the directory noted in each section. `Unknown` means no evidence yet—never install dependencies or fabricate commands from it.
