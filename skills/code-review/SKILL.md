---
name: code-review
description: "Risk-gated Independent Verifier since a fixed point: deterministic mechanical, AEL Contract Crystallization, and diff-based mutation gates first; skip LLM review when deterministic gates cover the diff, and dispatch one-pass parent vs head Differential Verification only for uncovered high-risk surfaces or explicit user requests."
---

# Code Review

Fulfill the **Independent Verifier** role (author/judge separation) for MMF closeout and standalone diff reviews. Deterministic checks own routine correctness; LLM verification runs only when risk triggers fire or the user explicitly requests it. Verify behavioral truth directly against `Done Means`, `.ael/` architectural boundaries, executable tests, diff-based **Mutation Testing**, and real-environment `parent vs head` **Differential Verification** (degrading to real public API verification for pure libraries/headless projects) plus one round of P0/P1 critical-defect gating—without relying on static Prose Specs or author self-reports. Retain **Interdiff Review**, pre-run **Required Checks**, and stopping after 2 consecutive `block` rounds.

## 1. Deterministic Gate and Risk Triage (Zero LLM)

1. Pin the fixed point (`parent` / `main` / commit SHA; ask if unspecified). Verify `git rev-parse <fixed-point>` resolves and the diff is non-empty.
2. Capture unified scope: `git diff --merge-base <fixed-point>` + `git ls-files --others --exclude-standard` + `git log <fixed-point>..HEAD --oneline`. Reuse a caller-supplied Review Evidence Bundle only after verifying its fixed point, HEAD, and file list.
3. Run the project's canonical CI / lint / typecheck / **Required Checks** first (cite existing results if the caller already ran them and HEAD is unchanged). If mechanical checks fail, return directly to the caller to fix; do not dispatch the Independent Verifier.
4. **AEL & Contract Crystallization gate (when `.ael/` exists)**: Run `ael check --no-daemon --strict` and `ael diff --base <fixed-point> --fail-on-breaking --no-daemon` (if `ael diff` exits `70` because `<fixed-point>` predates an upstream AEL schema upgrade, fall back to inspecting `git diff <fixed-point> -- .ael/`). Fail fast on any error or warning from `ael check --strict` (look up meanings with `ael doc rules`) and on breaking spec weakening such as removed `Forbid` edges or loosened invariants; trace each finding with `ael skill show understand` (Review a change). At MMF closeout, verify **Contract Crystallization**: no ephemeral `.ael/changes/<mmf>.k` or temporary `Waiver` remains on the branch, `.ael/ael.pins` is in sync, and every cross-PR invariant introduced by the diff is encoded in code types, BDD tests, or `.ael/` public boundaries (`impl.Bind.verified_by`).
5. **Diff-based Mutation Testing (when configured)**: Run the project's incremental mutation check on the diff (`verify-oracle-*` `gaps` for pure logic/state machines; StrykerJS `--mutate <file:startLine-endLine>` / `--incremental` for JS/TS unit suites; `cargo mutants --in-diff` for Rust) to catch **Low-Value Tests** mechanically. Fail fast on surviving non-equivalent mutants in modified logic.
6. **Risk-gated skip decision**: If Steps 3–5 are green AND none of the triggers below match, skip Section 2 completely and emit `PASS (deterministic-only)` with **Verifiable Attestation** in Section 3:
   - Diff touches **permissions, auth, data exposure, persistent state/migrations, or external wire contracts** without formal/oracle/automated contract coverage;
   - Diff modifies or weakens existing test assertions and no diff-based **Mutation Testing** or `verify-oracle-*` covers the changed logic;
   - Diff changes live UI/runtime behavior without automated `verify-*` / **Deterministic Replay** coverage;
   - User or orchestrator explicitly requested an LLM Independent Verifier pass.

Exit criteria: valid baseline, non-empty diff, green deterministic gates, and an explicit `skip-to-attestation` or `dispatch-verifier` decision with matched triggers.

## 2. Independent `parent vs head` Differential Verification

Dispatch one independent Subagent who did not author the change to run a single-pass verification in a real runtime environment (using dual-slot **Ephemeral Environment** `VERIFY_SLOT=parent|head` when the project ships `verify-<app>`, or real public APIs for pure libraries). Evaluate against the executable oracle hierarchy:

1. **Completion predicates & visual baseline**: `Done Means` from the Linear MMF Issue or user request, plus `UI: confirmed <ref> sha256:<64-hex>` or `Preview:` lock when UI changed.
2. **Architectural boundaries (`.ael/`, when present)**: `Component.owns`, `Forbid` edges, `Invariant`, `Decision.rejected_alternatives`, and `impl.Bind.verified_by`.
3. **Executable tests & anti-cheat audit**: Confirm new or modified tests assert real public outcomes rather than mirroring implementation (**Low-Value Tests**) and did not silently weaken existing assertions to turn checks green.
4. **Live behavioral delta (`parent vs head`)**: Exercise core paths, boundary counterexamples, and regression risks; do not trust author self-reports. **Code and executable tests are ground truth**: if remote Linear wording conflicts with verified live behavior, treat verified code as truth and flag the remote wording as stale/needs-sync (do not raise a blocking P0/P1 against a correct implementation).
5. **Inline high-risk surface probe**: Whenever the diff touches **permissions, data-exposure, persistent-state, or external-contract** without mechanical check or formal verification coverage, trace critical paths, identity/authorization boundaries, and failure recovery in the same pass. Skip anything tooling/lint already enforces as well as taste/naming nits.

**On-demand modules** (read only when triggered):
- UI lock present (`UI: confirmed` or `Preview:` lock line) -> read [references/preview-verdicts.md](references/preview-verdicts.md).
- Application code diff with `ocr` installed, or user explicitly requests OCR native -> read [references/ocr.md](references/ocr.md).

**Finding rules**: Report everything in one pass without stopping at the first P0/P1. Group multiple inputs sharing one Root Cause into one equivalence-class finding stating the covered input range, missing decision dimension, and one representative counterexample. Scan the diff for siblings of every issue class found. Read the threat model and applicability boundary declared in the contract first; adversarial scenarios outside that boundary cap at P2 and must not block as P0/P1. **Every P0/P1 must include a runnable counterexample** (one of: failing test/command on current code; concrete input with expected vs. actual output; `file:line` for secret/data leak). Without a counterexample, downgrade to P2 or mark `Unknown`. A finding that asks for a test names the realistic regression and why existing checks miss it. Always check at the fixed point first to determine whether the issue is pre-existing in the baseline. No word limit for P0/P1; ≤200 words for everything else.

Exit criteria: single-pass independent verification completed with all P0/P1 findings backed by runnable counterexamples (or downgraded/marked `Unknown`).

## 3. Emit Verdict and Verifiable Attestation

1. Output `verdict` (`BLOCK` if any unresolved P0/P1 exists, otherwise `PASS`), counts per severity, worst item, high-risk surface coverage note, verification gaps, and an OCR summary line if OCR ran. Record stale remote wording or contract gaps without altering the verdict. Treat interrupted, timed-out, or verdict-less reviews as incomplete and rerun the same round.
2. **MMF closeout & orchestrated gates (mandatory Verifiable Attestation)**: On `pass`, write `attestation` into the verifier `result_file` binding `parent` and `head` SHAs, a **Session Charter** (`charter.paths` and any `charter.uncovered` `{item, reason}`), at least one on-disk non-empty **Execution Trace Artifact** (`artifacts[].{path, sha256}`), and explicit visible-state plus side-effect assertions (`assertions.visible`, `assertions.sideEffects` — write `none: <reason>` if truly read-only). Append the artifact path to `decisions.tsv` (`evidence` column) for `smyw --adapter audit`. An explicit `verifierExemption` with `kind: "deterministic-only"` (when Section 1.6 triggers do not fire and deterministic gates pass, paired with a `Verifier` `n/a` receipt) or `kind: "docs-only"` may skip Section 2 runtime **Differential Verification** (pure libraries without `deterministic-only` coverage still run public-API **Differential Verification**).
3. **Ad-hoc manual review (standalone PR/WIP outside orchestrated gates)**: On-disk **Execution Trace Artifact** files are optional; still include the exact verification commands and observed outputs in the review report.

Exit criteria: verdict issued, and **Verifiable Attestation** + `decisions.tsv` evidence recorded when running under MMF closeout or orchestrated gates.

## 4. Severity and Rounds

Follow the target project's quality standards when defined; otherwise use this scale (set by the reviewer; implementers may not downgrade):

- **P0**: Irreversible data corruption, severe security vulnerability, or total unavailability.
- **P1**: Deterministic failure on the critical path, permission bypass, persistent state corruption, or external contract breakage.
- **P2**: Conditional bug, recovery failure, clear performance regression, or high-blast-radius maintenance risk (hand to caller to file an issue; non-blocking).
- **P3**: Local clarity or consistency issue that does not break current behavior (keep in report only; non-blocking).

- **Baseline rule**: Issues already present at the fixed point are rated P2 and labeled `pre-existing in baseline, original severity P0/P1`. If this diff copies the issue or routes a new entry point through it, keep the original severity; if unverifiable, treat as introduced by this diff.
- **One full round per MMF, interdiff only after fixes**: The review unit is the entire MMF; run one full verification in round 1 and report all findings at once. After fixes, run **Interdiff Review** only: inspect the delta from the prior head to the new head and verify prior counterexamples and sibling issues are closed; never re-review the same head.
- **Growth stop**: when review fixes add a module, public interface, or persisted state the request did not need, or the fix diff rivals the reviewed diff in size, stop before the next fix and ask the user, naming the cause and the smallest alternative. Orchestrated lanes return `BLOCKED needs-decision:review-growth` instead of asking.
- **Comments and repeated blocks**: When handling review comments and automated bot feedback, Triage via [bugbot-triage.md](../dimon-mode/references/bugbot-triage.md) into `fix` (batch into one push), `dismiss` (close with source/runtime counter-evidence), or `ask` (escalate high-risk/ambiguous items to a human). If counterexamples still fail to turn green after 2 consecutive `block` rounds, stop delivery and run `postmortem` and `retro`.
