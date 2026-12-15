---
name: test-review
description: "专项审查分支、PR/MR 或 WIP 中测试的正确性与必要性。按二八原则聚焦高价值覆盖，结合目标项目规范、BDD 业务结果、独立预期与消融测试识别假绿、脆弱测试及有效覆盖，分别审查 Standards 与 Spec，核实 fixture、mock 和 CI 接线。"
---

# Test Review

Perform a read-only review of tests and the behaviors they prove. `Standards` checks compliance with project testing standards; `Spec` checks protection of accepted requirements. Read related production code, callers, and CI only to verify test evidence—do not expand into a repo-wide code audit.

## 1. Pin Scope

Record the repository, base ref, target HEAD, worktree state, and requested scope. When the user or caller supplies a Review Packet / Evidence Bundle, verify and reuse its exact base, head, diff relation, and path list. If no base ref is provided and none can be obtained from an explicit PR/MR coordinate, ask only for that gap.

For branch comparisons, pin resolved commit SHAs for base and head: record `git merge-base <base-sha> <head-sha>`, `git diff <base-sha>...<head-sha>`, and `git log <base-sha>..<head-sha> --oneline`. When the caller requests an exact two-dot comparison, preserve that relation instead of switching to merge-base. Confirm refs are valid and scope is non-empty before dispatching reviews.

For WIP, include staged, unstaged, and untracked files within the requested scope; preserve their contents and paths separately so HEAD diffs do not miss uncommitted tests. If other writers or unrelated dirty files exist, have the caller supply an isolated snapshot. Both axes read the same pinned version; re-verify head and worktree inputs after review—any change invalidates prior conclusions.

Enumerate added, modified, and deleted tests, shared fixtures, test configs, and CI entry points; follow test imports and entry points under test to read relevant implementations. Still check existing coverage when production behavior changes without test edits. Report empty scope as "no changes to review"; absence of test edits does not mean tests are correct.

Done when both axes share identical pinned evidence, high-value behaviors have concrete test coordinates or explicit gaps, and remaining behaviors have explicit coverage trade-offs.

## 2. Load Project Basis

Read the target repository's root and nearest `AGENTS.md` first, following their navigation to testing principles, quality standards, verification workflows, and module test entry points. Include `CODING_STANDARDS.md` and `CONTRIBUTING.md` when present; common locations include testing sections of `docs/agents/quality-standards.md`, `coding-standards.md`, `ui-e2e.md`, and `ci-demand.md`—read only sections applicable to the current change.

Read actual discovery commands, selection rules, and failure propagation from manifests, test configs, pre-commit hooks, and CI, especially CI-only commands not covered by root scripts. Distinguish "documented requirement", "wired in CI", and "actually run this time"; when an existing check is unwired or broken, report a wiring defect rather than inventing duplicate rules.

For `Spec` (Executable Contract), use user-specified issue / `Done Means` / `.ael/` (`Invariant`, `impl.Bind.verified_by`, `Decision.rationale`) / acceptance criteria first, then trace originating MMF Issues from commits or PR/MR references following the target project's issue-tracker guide. When `.ael/` exists, also check **Contract Crystallization**: verify cross-PR invariants introduced by the change are encoded in tests and `.ael/` public boundaries rather than left inside ephemeral `.ael/changes/<mmf>.k`. If no contract source exists or is unreadable, mark `Spec` as `Unknown` / unreviewed—never treat the current implementation or test expectations as requirements.

Project standards override the generic review questions below. When no project standards exist, mark "no project testing standards" and make only behavior-evidenced judgments—never present this skill's heuristics as hard project rules.

### Pareto Principle: Select High-Value Tests First

Protect primary business value with a small set of critical tests: focus on the ~20% of tests that deliver ~80% of protection, allowing minimal or zero coverage for low-value tails. Treat the ratio as a prioritization heuristic, not a test-count or coverage quota; never fabricate value percentages without evidence.

- Select the minimal critical test set from accepted requirements, real usage frequency, failure impact, and past regressions. Prioritize core happy paths and critical failure Boundaries; money, permissions, data corruption, or history-loss risks touched by this change are high-value even when rare.
- Every added test must state the new high-value protection it provides and why existing coverage is insufficient. Trim duplicate Scenarios, implementation details, and low-impact combinatorial exhaustion; do not require a test for every branch solely because code changed.
- For uncovered low-value tails, record the trade-off and residual impact—do not auto-classify them as missing tests, `FAIL`, or `Unknown`. Accepted acceptance criteria and mandatory project checks remain required; when evidence is insufficient to judge value, write `Unknown` instead of calling it low-value.

Whenever reviewing test value or candidate deletions, read [Test Heuristics](references/test-heuristics.md) (business outcomes, Independent Oracle, Ablation testing, and keyword triage). Both axes load that file; use it to locate suspects, then verify against project standards and Spec. See `repo://skills/test-discipline/references/test-landmines.md` for the five mechanical gate landmines and per-language tools; return missing or unwired gates as wiring recommendations to the project owner.

Done when applicable rule files/sections, Spec sources, the minimal critical test set, and actual verification entry points are listed, with missing required sources marked `Unknown`.

## 3. Review Both Axes Independently

When the host supports subagents, the Coordinator launches two independent Read-Only Subagents. Give each the pinned coordinates, complete path and commit list, standards sources, Spec sources, and its axis requirements below; allow reading relevant implementations, but never pass one axis's conclusions to the other. Single-axis reviewers return only their own axis and never re-dispatch both axes. Only the Coordinator runs tests that write temporary state; both axes reuse that evidence. When the host does not support parallelism, run two separate rounds and report the execution mode.

### Standards: Test Mechanics and Necessity

Inspect discriminative power and execution cost of critical tests first, then check whether low-value Scenarios can be trimmed. For Pareto-selected Scenarios, audit project rules, local assertions, fixture ownership, isolation, and execution wiring:

| Aspect | Required Questions |
| --- | --- |
| Discriminative Power & Independent Oracle | Which concrete buggy implementation would make the assertion fail? What independent source supplies the expected value? Does the assertion invoke the real entry point under test and observe business outcomes, errors, or side effects? Why should an equivalent refactor change the result? |
| Weakened Checks in Diff | Does this diff modify both implementation and its checks: changed expected values, deleted or loosened assertions, skips, expanded allowlists, or gate/runner configs? Does every weakening have a requirement coordinate proving the old expectation was wrong? Report ungrounded weakenings as cementing buggy implementation into a contract. |
| Test Double Boundary | Does the owner under test still run real logic? Do doubles replace only necessary external seams? Do fake digests, fake pools, or fake state machines mask the behavior being proved? |
| Fixtures & Isolation | Do data, accounts, migrations, services, and waits match the role or failure mode of this case? After reusing templates, is each case's mutable state isolated and cleaned up? Are time, randomness, and concurrency repeatable? |
| Duplication & Staleness | Does this Scenario protect the same input, action, and error as an existing one? Is the old contract truly retired? Do keep, merge, or delete recommendations cite exact coverage coordinates? |
| Execution & Cost | Are tests actually discovered and wired into local/CI runs? Do retries, skips, timeouts, or `allow-failure` hide failures? When the project has landmine gates, does CI actually run them, and did this diff add inline suppressions or expand allowlists? Do selectors cover callers, shared inputs, deletions/renames, and propagate sub-pipeline failures? |

Use the heuristics keywords to locate candidates and trace actual values, expected values, and entry points under test. Evaluate legitimate uses alongside risk signals; a keyword match alone is not a finding. For slow tests protecting unique high-value Boundaries, reduce fixture cost first; recommend trimming only for low-value protection—never decide by runtime or coverage alone.

For delete or merge recommendations, list the replaced Scenario's entry point and assertions and verify substitute coverage; if none exists, state why losing that low-value protection is acceptable and its residual impact. Keep unique high-value coverage, though unique coverage alone does not justify keeping every test. Passing lint does not substitute for business review; cite tool-reported surface issues directly rather than duplicating them as manual findings.

Verify unique protection statically first for added tests and deletion candidates; run a minimal Ablation test only when high-value protection or substitute coverage is disputed. Write `Unknown` when protection changes cannot be proved—do not run Ablation on every test. Low AI generation cost does not override business value, CI cost, or maintenance cost.

### Spec (Executable Contract): Business Proof Validity

Map each affected high-value requirement and explicit acceptance criterion to beneficiary role and business outcome, Given preconditions, When real action/entry point, Then observable assertions, and existing coverage. Document why remaining requirements receive minimal or zero coverage; use GWT to clarify key Scenarios without rewriting all test syntax:

- Do test expectations match requirements rather than cementing a buggy implementation? Do the happy path and actually-hit failure Boundaries have discriminative power?
- Which concrete regression slips through if an assertion is deleted or weakened? When permission isolation, payment idempotency, history retention, quota settlement, upgrade/backfill/rollback, or recovery is touched, check relevant legacy data and state without building speculative test suites for untouched areas.
- Do added tests protect this requirement, or merely echo current constants, retired behavior, or unrequested features? Can existing tests detect production behavior changes?
- Does evidence pass through the contracted entry point and read back real outcomes? What layer does each of HTTP 200, green suite, coverage, screenshot, mock response, or CI completion actually prove, and what layer remains unproved?

Attach requirement coordinates and a triggerable counterexample to every gap; mark missing basis as `Unknown` rather than reporting guessed requirements as missing tests.

Done when both axes audit high-value Boundaries and explicit acceptance criteria, document trade-offs for remaining Boundaries, and ground every finding in a concrete trigger, impact, code coordinates, and independent basis.

## 4. Minimal Verification

Read existing execution logs first and verify SHA, input scope, and results. For CI failures, pin base/head and exact command inputs to separate product bugs, fixture errors, and checker wiring gaps; a green baseline lacking that input does not prove new Scenarios are bug-free. Report mechanisms proved by controlled probes separately from direct historical CI evidence. Resolve failures and concrete questions in critical tests first before widening runs; do not default to rerunning low-value tails or full suites. When verification is needed, choose the minimal existing project command that settles the concrete question while still running mandatory project checks; record command, exit status, and log/report coordinates. Verify whether a concrete buggy implementation is rejected in an isolated temporary copy; report static inference separately from actual counterexample runs. Full mutation suites, coverage engineering, and live paid/production operations are unnecessary.

Keep the reviewed scope strictly read-only: never modify reviewed code, standards, Git history, or external systems; run temporary counterexamples in isolated copies. Satisfy project isolation and authorization requirements before running tests that touch external services or shared mutable state. If execution is blocked, proceed with static review and name the verification gap.

Compare costs only under comparable run scope, environment, and cache conditions; record execution time, queue time, and parallel wall-clock time separately. Mark speedup ratios `Unknown` when data is insufficient.

Done when resolved questions have evidence, unresolved items and unrun reasons are readable, and verification stops once required checks pass.

## 5. Output

Start with `Scope`: base/head, diff relation, WIP scope, standards/Spec sources, and verification entry points.

The Coordinator outputs separate `## Standards` and `## Spec` sections; single-axis reviewers submit only their own axis. Order findings within each axis by project severity (or triggerable impact when no project scale exists). Every finding includes file and line number, Scenario, observable impact, rule or requirement coordinate, code/run evidence, and minimal remediation direction. Label experiential judgments as "judgment", static causality as "inference", and insufficient evidence as `Unknown`. Distinguish newly introduced issues from pre-existing ones.

Report finding count, highest severity, and verdict per axis: confirmed blockers -> `FAIL`; missing required sources or verification -> `Unknown`; otherwise follow project gates and state static-only vs. executed scope. Never merge or cross-rank the two axes; when both flag the same location, keep each axis's basis separate.

Provide a compact list of critical keeps, merge/delete candidates, and intentionally under-covered or uncovered tails, stating unique protection, substitute coverage, or accepted loss rationale. State which tests carry primary value and which costs can be cut—never conclude from test count or coverage numbers. End with unrun required checks and residual risks, separating critical gaps from accepted low-value trade-offs. Route rule or mechanical gate recommendations to the project owner; this skill never auto-edits standards, deletes tests, or approves merges.
