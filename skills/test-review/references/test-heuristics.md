# Test Heuristics

Role: help `test-review` locate test-value defects. Project standards and accepted requirements set the contract; the questions below are review heuristics derived from testing literature. See [research notes](../../../docs/research/2026-10-09-test-value-principles.md) for sources and access constraints.

## Reconstruct User Outcomes First

For each affected Scenario, write: **Role/Requirement -> Given preconditions -> When real action -> Then observable outcome -> Independent Oracle -> Buggy implementation it rejects**. Outcomes include outputs, persisted state, public errors, or external side effects—including "no write/charge on failure". Keep only preconditions that affect the outcome. Write `Unknown` when no requirement basis exists, and continue checking mechanics.

BDD clarifies business behavior; TDD is a development feedback loop; unit, integration, and E2E describe test scope. Judge these dimensions independently. GWT syntax does not guarantee valuable examples, and business tests can run through component entry points. A function-level money rule may protect user outcomes, while a UI E2E test may only check a static title. Execution layer still follows project testing standards. References: [North: What's in a Story?](https://dannorth.net/blog/whats-in-a-story/), [Adzic: Specification by Example Retrospective](https://gojko.net/2020/03/17/sbe-10-years.html), [Fowler: Business-Facing Test](https://martinfowler.com/bliki/BusinessFacingTest.html).

For example, "purchase succeeds" should verify amount, fulfillment, or entitlement Read-Back per the requirement; "export succeeds" should verify exported content matches the selected scope; "save succeeds" should verify reloaded state. Specific outcomes come from the Spec—do not turn these examples into a universal checklist.

## Challenge with Established Concepts

| Concept | Review Action |
| --- | --- |
| Pareto trade-off | Select critical tests per the [Pareto Principle in SKILL.md](../SKILL.md) before proposing additions or cuts. Name primary protection value and acceptable uncovered tails; do not expand every Boundary into a checklist. |
| Business outcome | Name the beneficiary role and required output. Separate "function was called" or "success toast appeared" from what the test actually proves. |
| Regression protection / Behavioral | Name a requirement-relevant buggy implementation and trace it to a failing assertion. Passing despite a business bug is a **False-Green Test / false negative**. |
| Independent Oracle | Trace whether expected values come from requirement examples, hand calculations, standard vectors, or audited baselines rather than copying actual output under test. "Independent Oracle" is this skill's summary term grounded in Beck's critique of copying actuals. |
| Ablation testing | Read the Ablation section below, then check what protection is lost if the test is removed and which test fails if key business logic is removed. Never use "green before and after deleting" as proof of discriminative power. |
| Refactor resistance / Structure-insensitive | Challenge with equivalent algorithms, internal renames, or file moves. Failing when the contract is unchanged is a **false positive**; public protocols or confirmed visual changes are not equivalent refactors. |
| Real Boundary / Predictive | Trace test Boundaries along the real owner, callers, and dependencies. Both outcome and interaction checks can be valid; state which real contracts doubles leave unproved. Predictive passing is not deployment or business acceptance proof. |
| Stable feedback / Deterministic, Isolated | Check mutable data, clocks, randomness, concurrency, and waits. Isolation means tests do not interfere with each other—it does not require mocking every collaborator. |
| Diagnosability / Specific, Assertion Roulette | Failures must pinpoint a concrete outcome. Multiple assertions may protect one Scenario together; the defect is undiagnosable failure, not assertion count. |
| Net protection value | Weigh added protection against runtime, flakiness, and maintenance cost. Before merging or deleting, name substitute coverage or acceptable low-value protection loss; optimize fixtures or execution stage first for unique high-value slow tests. |

Concept sources: [Beck: Test Desiderata](https://testdesiderata.com/), [Beck: Canon TDD](https://newsletter.kentbeck.com/p/canon-tdd), [Fowler: Mocks Aren't Stubs](https://martinfowler.com/articles/mocksArentStubs.html), [Meszaros: xUnit Test Patterns Ch. 16 preview](https://www.oreilly.com/library/view/xunit-test-patterns/9780131495050/ch16.html), [Khorikov: Unit Testing excerpt & chapter map](https://enterprisecraftsmanship.com/files/Unit-Testing-Chapter-1-Excerpt.pdf). These sources ground the concepts; the review actions above are derived by this skill.

## Navigate by Keywords

Search the current diff and related tests for these clues, then read actual values, expected values, production entry points, and failure propagation. Evaluate both risks and legitimate contracts for every row. Framework names vary; still inspect along Scenarios even if no keyword matches.

| Search Clue | Questions to Investigate | Valid Use Cases |
| --- | --- | --- |
| `sha256`, `md5`, `digest`, `hash` | Does a source/fixture fingerprint only lock files against change? Is the expected digest computed live from the same actual output? Does the digest pass when business logic is wrong? | Standard vectors, tamper rejection, artifact integrity, identity, or confirmed byte contracts. Matching digests prove byte identity, not business correctness. |
| `getByText`, `toHaveTextContent`, `textContent`, `innerHTML` | Does it check a permanently rendered label or real post-action state? Would a failed flow render the same text? | Amounts, selections, error guidance, accessible names, confirmed copy contracts. Check state source and real triggers. |
| `toMatchSnapshot`, `toMatchInlineSnapshot`, golden | Who audited the baseline? Are regressions turned green via blind snapshot updates? Does the snapshot lock public output or internal tree structure? | Audited visual, serialization, or output contracts; explain which user outcome breaks via concrete diffs. |
| `readFileSync`, `read_text`, `includes`, source regex | Does it only prove a word, helper, or path appears in source while runtime behavior can still be wrong? | Real generated artifacts, parsed inputs, config/protocol contracts; if the project only requires file existence, limit the claim to existence. |
| `jest.fn`, `vi.fn`, `mockResolvedValue`, `toHaveBeenCalled` | Does it replace the owner under test and assert fake results? Does it test internal collaboration while missing real output? | Real owner calling an external seam (amount, recipient, count, order, failure routing); state uncovered service Boundaries. |
| `expect(true)`, `assert True`, `toBeTruthy`, `toBeDefined`, `not.toThrow`, `status(200)` | Does the assertion pass unconditionally, check only non-null/no-throw, or claim more than it proves? | Confirmed existence checks, error/HTTP contracts, explicitly scoped smoke tests. |
| Expected & actual share function under test, auto-updating baseline | Do both sides reuse the same buggy algorithm? Do expectations come from an unreviewed current implementation? | Independent examples/standard vectors, audited baselines; property/metamorphic checks need requirement-backed Invariants that reject a concrete buggy implementation. |
| `waitFor`, `dynamic import`, `collect`, `void onPress` | Does a local timeout include cold module loading? Does a button return value prove the whole operation finished? Does post-failure cleanup tear down doubles still in use? | Separate module readiness from behavior waits; keep real owner, business state, and side-effect assertions; use controlled probes to diagnose timeouts rather than raising budgets. |
| `UNREGISTERED`, `registry`, `owner`, `check:` | Does the gate read the required owner? Do valid inputs pass? Does static parsing drop validation fields? Can another owner's registration accidentally allow this input? | Run minimal positive/negative cases against real scan and registry scope; preserve governance fields and fail explicitly on parse errors; error copy is not Root Cause—fix wiring instead of duplicating rules or widening shared registries. |
| `skip`, `retry`, `allow_failure`, `catch`, `sleep`, unawaited calls | Were critical assertions skipped, exceptions swallowed, or failures dropped before runner/CI? Do retries hide real bugs? | Explicitly excluded scope, bounded waits, or external coordination while preserving final failures and gap evidence per project standards. |

## Ablation Testing: Prove Unique Protection

Here "Ablation testing" is this skill's operational definition: run an empty-return probe first, then two checks. Removing key logic to test discriminative power resembles mutation testing; PIT's docs note that valid tests should catch altered return values, conditions, or removed calls while warning not to treat equivalent Mutants as missing coverage. [PIT: Basic Concepts](https://pitest.org/quickstart/basic_concepts/)

Judge protection value first. Use Ablation only on minimal Scenarios where critical protection or deletion is disputed—never run it on every test. Even after proving unique coverage, apply the Pareto Principle to decide whether that protection justifies its cost; accepted low-value gaps need no mutation suite.

1. **Empty-return probe:** In an isolated copy, change the entry point under test to return empty or type defaults (empty collection, `null`, `0`, zero side effects). If the target test still passes, it rejects no buggy implementation: rewrite assertions or restore real coverage and skip the next steps. Proceed only if it fails on a concrete outcome assertion; crashes or compile errors do not pass the probe.
2. **Select a realistic bug:** List a concrete bug this test should catch from accepted requirements (e.g., miscounted total, skipped persistence, bypassed permission check). Verify the correct implementation passes and the buggy one actually violates the contract; compile errors, fixture crashes, and equivalent edits do not prove business discrimination.
3. **Ablate key logic:** Temporarily remove or bypass that logic in the isolated copy. The target test must fail on a concrete outcome mismatch. If it still passes, trace assertions, doubles, and entry point; scope the conclusion to this bug Scenario.
4. **Ablate the test itself:** Against the same buggy implementation under identical execution conditions, compare the suite with vs. without this test. Failing with it and passing without it proves unique protection; if both fail, list the remaining detecting coordinates and check other Scenarios, entry points, and environments before judging duplication; if both pass, the bug was never protected—rewrite assertions or restore real coverage. Partial overlap does not imply an entire test has no value.

On a correct implementation, passing with or without a test is normal and never justifies deletion. Overlapping tests may cover distinct entry points, Boundaries, or execution stages; verify value against actual contracts. Cheap test generation does not lower the bar: cite a concrete requirement, detectable bug, and incremental value over existing coverage before accepting CI, flakiness, reading, and maintenance costs.

Trace statically first; run a minimal counterexample only when needed, recording original/buggy implementation, selection and discovery commands, exit codes, failure reasons, and substitute coverage. Follow `SKILL.md` for execution permissions and isolation; when uncertain, keep the candidate and mark `Unknown`—do not install mutation tools or scan the entire repo.

## Stage Proportionality

A **Mismatched Test** is a Low-Value Test whose scale, environment, or infrastructure does not match the project's current stage or real operating conditions, so its conclusions cannot answer the project's current questions. See `Mismatched Test` and `Low-Value Test` in `repo://GLOSSARY.md` for term boundaries.

| Subtype | Diagnostic Question | Counterexample |
| --- | --- | --- |
| Stage mismatch | Does the project have evidence today that it needs an answer to this question? What observed or committed fact supplies the scale, concurrency, or data volume? | Running a 300k-click load test on a brand-new project with no traffic or capacity commitment. |
| Environment distortion | Can conclusions from this environment predict real production behavior? | Simulating distributed multi-node behavior on one local machine to infer production capacity or fault behavior. |
| Overbuilt infrastructure | Does anyone currently maintain this added infrastructure and read its output? | Adding load-test clusters, mutation suites, coverage gates, or multi-browser matrices with no maintainer or reader. |

Capacity tests backed by real traffic or committed SLAs and staging environments matching production topology are valid. Still verify scale basis, predictive power, and maintenance ownership; environment distortion applies at every stage. Determine project stage from the target project's own declarations and agent memory—this section does not define stages.

When classifying a Mismatched Test, cite concrete evidence of requirement, scale basis, environment, or maintenance ownership, and recommend trimming to the minimal check needed for current acceptance. Write `Unknown` when evidence is insufficient; never classify by keywords like "load test", "distributed", or "mutation" alone.

## Form Auditable Conclusions

For every suspect, provide **test coordinates + requirement/rule coordinates + concrete bug + why existing assertions miss or false-alarm + minimal remediation direction**. Separate executed counterexamples, static inferences, and `Unknown`. When needed, verify one buggy implementation in an isolated copy only; repo-wide mutation, coverage targets, and formatting overhauls are not default tasks.

Prioritize keeping the minimal test set protecting primary business outcomes and high-impact risks; rewrite Mirror Tests or assertions masked by doubles; merge duplicates and propose low-value cuts or uncovered trade-offs per the Pareto Principle. Recommend deletion when an old contract is retired with zero unique coverage. Review proposes directions only; write permissions follow `SKILL.md`.
