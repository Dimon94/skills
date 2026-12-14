---
name: code-review
description: "Two-axis diff review (Spec + conditional Standards) since a fixed point, one full round per MMF then incremental re-reviews, with runnable P0/P1 counterexamples. Trigger: review branch, PR, WIP, or \"review since X\"."
---

# Code Review

Fulfill the **Independent Verifier** role (author/judge separation, ADR 0026) for closing out an MMF: run exploratory `parent vs head` user acceptance in a real runtime environment (degrading to real public API verification for pure libraries/headless projects) plus one round of P0/P1 critical-defect gating, replacing heavy repetitive two-axis reviews over Prose specs. Retain ADR 0025 Interdiff Review, pre-run Required Checks, and stopping after 2 consecutive `block` rounds; keep parallel two-axis output for compatibility when the caller explicitly requests both axes or when the Spec contains a `Preview:` lock line.

## 1. Pin Baseline, Pre-Run Mechanical Gates, and Real-Environment `parent vs head` Verification

1. Pin the fixed point (`parent` / `main` / commit SHA; ask if unspecified). Verify `git rev-parse <fixed-point>` resolves and the diff is non-empty.
2. Capture unified scope: `git diff --merge-base <fixed-point>` + `git ls-files --others --exclude-standard` + `git log <fixed-point>..HEAD --oneline`. If the caller supplies a Review Evidence Bundle, verify fixed point, HEAD, and file list before reusing it.
3. Run the project's canonical CI / lint / typecheck / Required Checks first (cite existing results if the caller already ran them and HEAD is unchanged). If mechanical checks fail, return directly to the caller to fix; do not dispatch the Independent Verifier.
4. **Independent verification (`parent vs head` Differential Verification with Verifiable Attestation)**: Have an independent Subagent who did not author this MMF test behavioral differences between `parent` and `head` in a real runtime environment (using dual-slot **Ephemeral Environment** `VERIFY_SLOT=parent|head` when the project ships `verify-<app>`, or real public APIs for pure libraries) against `Done Means` and BDD Scenarios. Verify core paths, boundary counterexamples, and regression risks; do not trust author self-reports. **Code first**: Specs are for humans; for agents, code and executable acceptance tests are the sole implementation truth. If Spec Prose conflicts with code and real execution proves the code behavior is right, treat code as truth and flag the Spec wording as stale/needs-sync (do not raise a blocking P0/P1 against a correct implementation).
5. **Emit Verifiable Attestation**: On `pass`, write `attestation` into the verifier `result_file` binding `parent` and `head` SHAs, a **Session Charter** (`charter.paths` and any `charter.uncovered` `{item, reason}`), at least one on-disk non-empty **Execution Trace Artifact** (`artifacts[].{path, sha256}`), and explicit visible-state plus side-effect assertions (`assertions.visible`, `assertions.sideEffects` — write `none: <reason>` if truly read-only). Append the artifact path to `decisions.tsv` (`evidence` column) for `smyw --adapter audit`. Elastic Specs must not silently fall back to two-axis review without an explicit `verifierExemption` (`docs-only` or `legacy-two-axis`; pure libraries still run public-API **Differential Verification**).

Exit criteria: valid baseline, non-empty diff, green mechanical gates, and a verified **Verifiable Attestation** from the Independent Verifier backed by on-disk **Execution Trace Artifact** files.

## 2. Identify Two-Axis Inputs and On-Demand Modules

> Compatibility mode: run Sections 2-4 only when the Spec carries a `Preview:` lock line, the caller explicitly requests two-axis review, or the Spec declares an explicit `verifierExemption`.

- **Spec source** (search in order): (1) issue references in commit messages; (2) path passed by the user; (3) file under `docs/`, `specs/`, or `.scratch/` matching the branch or feature; (4) ask the user if still missing. If confirmed absent, skip the Spec axis and note `Spec: skipped`.
- **Standards source**: Collect repo standard docs (including `CODING_STANDARDS.md`, `CONTRIBUTING.md`, relevant `AGENTS.md`). Enable the Standards axis only when the diff touches **permissions, data exfiltration, persistent state/schema, or external contracts** without mechanical check or formal verification coverage, or when the user explicitly requests OCR native; otherwise write `Standards: skipped` with the reason.
- **On-demand modules** (read only when triggered):
  - Diff contains application code (non-Markdown) or user explicitly requests OCR native -> read [references/ocr.md](references/ocr.md).
  - Spec Dependencies contain a `Preview:` lock line -> read [references/preview-verdicts.md](references/preview-verdicts.md).

## 3. Dispatch Subagents in Parallel

Launch enabled axes together in the foreground, passing each Subagent the unified diff commands, commit list, axis inputs, and any on-demand artifacts.

- **Standards brief**: Focus on P0/P1. Trace critical paths, permissions, persistent state, and external contracts; skip anything tooling/lint already enforces as well as taste/naming nits. Whenever you find one issue class, scan the diff for siblings. Cite the violated standard file and rule. No word limit for P0/P1; <=200 words for everything else.
- **Spec brief**: Focus on P0/P1. Report three defect classes: (a) missing or partially implemented requirements; (b) unplanned changes that alter externally observable behavior; (c) requirements that appear implemented but behave wrongly. Quote the exact Spec line and scan for siblings. Before reviewing, read the threat model and applicability boundary declared in the Spec or contract; adversarial scenarios outside that boundary are capped at P2 and must not block as P0/P1. When Spec wording itself permits two distinct observable behaviors, do not judge the implementation wrong; list it as a "Spec Gap" with both readings. No word limit for P0/P1; <=200 words for everything else.

Shared requirements for both briefs: report everything in one pass without stopping at the first P0/P1; group multiple inputs sharing the same Root Cause into one equivalence-class finding stating the covered input range, missing decision dimension, and one representative counterexample. Assign P0-P3 per the section below with trigger scenario and observable impact. **Every P0/P1 must include a runnable counterexample** (one of: failing test/command on current code; Spec quote + concrete input and actual output; `file:line` for secret/data leak). Without a counterexample, downgrade to P2 or mark `Unknown`. Always check at the fixed point first to determine whether the issue is pre-existing in the baseline.

## 4. Aggregate and Issue Verdict

Output `## Standards` and `## Spec` side by side without merging or reranking. End with a summary line per axis: `verdict` (`BLOCK` if any unresolved P0/P1 exists, otherwise `PASS`), counts per severity, and the worst item on that axis (plus an OCR summary line if OCR ran). Record verification gaps and Spec gaps in the report without altering the verdict. Treat interrupted, timed-out, or verdict-less reviews as incomplete and rerun the same round.

## Severity and Rounds

Follow the target project's quality standards when defined; otherwise use this scale (set by the reviewer; implementers may not downgrade):

- **P0**: Irreversible data corruption, severe security vulnerability, or total unavailability.
- **P1**: Deterministic failure on the critical path, permission bypass, persistent state corruption, or external contract breakage.
- **P2**: Conditional bug, recovery failure, clear performance regression, or high-blast-radius maintenance risk (hand to caller to file an issue; non-blocking).
- **P3**: Local clarity or consistency issue that does not break current behavior (keep in report only; non-blocking).

- **Baseline rule**: Issues already present at the fixed point are rated P2 and labeled `pre-existing in baseline, original severity P0/P1`. If this diff copies the issue or routes a new entry point through it, keep the original severity; if unverifiable, treat as introduced by this diff.
- **One full round per MMF, interdiff only after fixes**: The review unit is the entire MMF; each axis reviews the whole change in round 1 and reports all findings at once. After fixes, run Interdiff Review only: inspect the delta from the prior head to the new head and verify prior counterexamples and sibling issues are closed (see ADR 0025); never re-review the same head. When handling review comments and automated bot feedback, Triage via [bugbot-triage.md](../dimon-mode/references/bugbot-triage.md) into `fix` (batch into one push), `dismiss` (close with source/runtime counter-evidence), or `ask` (escalate high-risk/ambiguous items to a human). If counterexamples still fail to turn green, stop delivery and run `postmortem` and `retro`.
