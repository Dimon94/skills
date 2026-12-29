---
name: implement
description: 按派发合同实施一片并回交检查证据，或按完整 Spec、MMF、计划和用户需求实施并在集成提交上完成整体验收。
disable-model-invocation: true
---

# Implement

When given a `Brief`, run "Execute a Slice". When given a Spec, MMF, plain plan, or standalone complete request, run "Full Acceptance". For small changes, treat the user's request as the spec. See the [Delivery Contract](../to-tickets/references/delivery-contract.md) for field definitions and JSON CLI invocation.

## Execute a Slice

1. Verify the current worktree starting commit matches `base`, then read `read_first` and project conventions. Restate this slice's scenarios, `goal`, `expected`, and exclusions. If precedent, scope, or business decisions are missing, return to the Tech Lead with the original ticket ID, slice ID, and gaps.
2. Invoke `bdd` to select public entry points that prove this slice's outcome. Reuse existing checks when they already reject the target failure. For bugs, reproduce on the same input and entry point before fixing. When adding a new check, state which failure it rejects that existing evidence cannot. Modify only files within `writable` (files and directories), and run the contract's `check` plus any risk checks explicitly assigned to this slice. Record gaps when scope is insufficient.
3. Commit authorized files only when permitted. Inside a slice, run **deterministic gates only (zero LLM review)**: run `check`, scripted E2E, lint, and Required Checks on the clean delivery commit, Read-Back the contracted output, and compare against the Independent Oracle. After each slice, append one Decision Ledger row via `node <autopilot>/scripts/decisions.js append --file <decisions.tsv> --slice <slice_id> --decision "<summary>" --status <pass|warn|block|fail|unknown> --reason "<reason>" --evidence "<evidence-path>"`. Record the actual command, SHA, observed output, and pass/fail in `record.run`. Record each unfinished item in `record.gaps` using the `Gap` schema in the [Delivery Contract](../to-tickets/references/delivery-contract.md#execution-artifacts-a03), filling `kind` and `rerun` (`[]` when no rerun command exists). From the target repo root, pipe `{input: brief, record}` to `node <this-skill>/scripts/implement.js`, return the resulting `SliceEvidence` to the Tech Lead, and end the slice. Keep gaps open if no commit was made. Full gates and one round of author/judge-separated independent verification run centrally at MMF closeout.

## Full Acceptance

Start at Step 1 when implementing directly. When slices were dispatched, restore the original scenarios and full contract manifest from the plan frozen before work started, collect all slice receipts, integrate them, and proceed to Step 3. A single scenario may verify outcomes built across multiple slices.

Under Context Pressure, if the user has authorized delegation, hand bulk reads to a Subagent and collect summaries per `principle-guard-the-context-window`. When handing off, list the task branch, current SHA, changes, verified items, gaps, and the first recovery action. If WIP commits are authorized, write recovery notes into the commit body per `git-worktree` sections 3 and 4; otherwise return the recovery notes directly.

## 1. Read In Acceptance Criteria

Record the current commit SHA at the start as the fixed point for Step 6 review.

When the user provides a ticket reference, fetch the ticket and its Spec (if any) from the issue tracker and state the ticket title first; ask if the reference is ambiguous.

Break acceptance criteria out of the spec item by item: every "must" and "must not" gets one criterion. Every criterion requires an Independent Oracle: input or action, expected outcome, and source (see `bdd` for criteria). Backfill missing details from the original spec; if no source can be cited, stop and ask the user. Under orchestrated dispatch (packet carries a Lane ID), do not ask the user: write the unsourced criteria into the artifact and exit with `LANE_DONE <lane> BLOCKED needs-decision:acceptance-source; <artifact-path>`.

When the spec defines an `Interface` in code, every `Ensures:` line is also an acceptance criterion, and the implemented signature must match. If a deviation is required, document the deviation and rationale in the delivery summary.

Add failure modes matching the change as additional acceptance criteria:

- **Async writes**: identity switch or navigation away while awaiting, late responses, cancellation, re-entrancy.
- **Persistent writes**: partial failure, restart recovery, legacy data versions.
- **Multi-step state, retries, cancellation, or irreversible side effects**: check against the spec's Business Flow state diagram; if none exists, draw one and include it in the delivery summary for user confirmation.

Freeze all original scenarios, oracle source blobs, and either the dispatch manifest or the single-lane record per [Delivery Contract](../to-tickets/references/delivery-contract.md#freeze-and-handback). Approve the command and timeout that assert all outcomes from each original scenario's Seam. Mark commands safe to rerun in an exported copy as `local`. Mark external operations as `external` and separately approve read-only readback commands. The Tech Lead holds this plan; execution slices return only slice evidence.

Exit criteria: fixed-point SHA recorded; every "must" and "must not" in the spec mapped to an acceptance criterion; every criterion has an Independent Oracle or is handed to the user for confirmation; all applicable failure modes listed.

## 2. Implement in Slices

Subtract before adding: read `principle-subtract-before-you-add/SKILL.md` and `principle-laziness-protocol/SKILL.md` in full from the runtime directory, list removable existing complexity within scope (dead code, validations not required by the spec, hollow wrappers), and delete it before adding new code.

Before slicing, write the 4 items of the "Throughput Checkpoint" from `dimon-mode/SKILL.md` into your todo list and use them to decide serial execution, parallel execution, and delegation.

Advance by observable outcomes: invoke `bdd` per slice and reuse checks that distinguish right from wrong outcomes. When the target repo has `.ael/` and `ael` is installed, run `ael contract <file>` before editing core files so component boundaries and rejected alternatives stay in view. When the Tech Lead needs to delegate, invoke `delegate-ticket`, hand over the baseline and slice design, collect receipts, and integrate. Run typechecking and single test files frequently.

When a ticket carries `Preview:` and this slice is a UI slice, treat the locked smyw version referenced by `Preview:` as the sole design source: map design values to existing project tokens and components, implement only the states shown in the locked version, and leave unwired backend parts as props. For UI slices involving motion, gestures, or user-facing data lists, consult [ui](../ui/SKILL.md) on demand (Build branch for motion/gestures; Break branch for `break-ui` worst-case data before finishing).

When a slice is larger than a handful of glanceable edits (batch edits, migrations, analysis, verification), read `principle-build-the-lever/SKILL.md` in full from the runtime directory and build a rerunnable script, codemod, or generator first to execute or prove the slice.

Exit criteria: every acceptance criterion has a `bdd`-selected check or a documented gap with run records or rationale for omitting tests; deleted complexity is listed (or "None" with the inspected scope).

## 3. Real-Environment Verification

Layer verification: types, lint, and API design rule out whole classes of bugs first; tests and real execution prove behavior; formal verification is reserved for parts that genuinely need it.

1. **Entry-point inventory**: List all callers and public entry points of every modified `Interface`, verify each adopts the new contract, and update stale assertions and docs together.
2. **E2E**: Select relevant scenarios from the entry-point inventory and the project's scenario registry; use `blast-radius` when uncertain. Run all runnable scenarios for large refactors. Skipped scenarios or those blocked by missing prerequisites do not count as passed—list them as gaps.
3. **Formal verification**: Mandatory whenever changes touch files or functions listed in a project `formal-verify-<area>` Coverage Record. Reproduce any model-checker trace on real code; if unreproducible, suspect the model first. Formal verification proves only that the implementation matches the model's rules; whether the rules match intent is a human judgment. Under orchestrated dispatch, touching `covers` in `coverage.json` makes it a Required Check executed by the orchestrator against the committed head at the pre-review gate. When covered code changes its `fingerprint` while the verification still holds, update the fingerprint via `autopilot/scripts/required-checks.js fingerprint --skill <name>`. When the verification itself (skill directory or `harness`) must change, have a human commit it separately on the target branch and rebase the lane onto that commit. If review uncovers an input outside the Decision Table (Out-of-Table Finding), add the dimension or value back in the Spec and rerun exhaustive checking rather than patching inputs one by one; if the issue is step ordering or interleaving, update the TLA+ model in the Spec, rerun it with `tla`, and replay the new violation trace as a step-by-step test on real code. When a critical path carries guarantees hard to cover exhaustively with tests (concurrency, retries, idempotency, state machines, funds, deduplication) and lacks coverage, propose `create-formal-verification-skill` in the delivery summary without creating it in this turn.
4. **Oracle checks & diff-based Mutation Testing**: When a change intersects a `verify-oracle-*` Coverage Record, run its recorded command and `gaps` check. Use [Oracle maintenance](../maintain-oracle-skill/SKILL.md) for stale evidence, failed laws or ownership changes. For regular unit suites where diff-based **Mutation Testing** is configured (e.g., StrykerJS `--mutate <file:startLine-endLine>` / `--incremental` for JS/TS, `cargo mutants --in-diff` for Rust), run it against changed code to mechanically reject **Low-Value Tests** without LLM review. A replay checks one history only. The orchestrator still runs Required Checks on the committed head.
5. **Full tests, AEL closeout, and CI**: Before finishing, run the project's full test suite and its canonical CI or check command once. When the target repo uses `.ael/`, complete the AEL closeout sequence before merge: (a) run all dynamic `Done Means` and BDD tests green, (b) verify **Contract Crystallization** (every cross-PR invariant introduced by this MMF is encoded in in-code tests/gates and `.ael/` public boundaries), and (c) remove the ephemeral `.ael/changes/<mmf>.k` file so temporary waivers self-expire and rerun `ael check` green.

Exit criteria: every check has its command and result read from real artifacts (running feature, actual values, diff)—read `principle-prove-it-works/SKILL.md` in full from the runtime directory; compilation, Subagent self-reports, and file timestamps alone do not count as passing; entry-point inventory verified item by item; unrun items listed with reasons.

## 4. Reconcile

Run Ablation first: read `principle-minimize-reader-load/SKILL.md` in full from the runtime directory, try removing or inlining each newly added layer, abstraction, and state one by one, and compare against the same Step 3 checks. Keep the simplification if checks stay green without increasing reader load; otherwise revert. Keep unverifiable items and mark them `Unknown`. Report each item's disposition and evidence.

Then reconcile item by item: map every acceptance criterion to its check and result. Fix missing implementations or checks first; list genuinely unachievable items as gaps rather than weakening criteria to fit the implementation.

When a ticket carries a `Preview:` field, record `match`, `deviation`, `missing`, or `extra` plus evidence for every change-item id per [code-review UI/Preview verification](../code-review/references/preview-verdicts.md). Full acceptance takes the union of all tickets' `Preview:` entries to cover every locked change item. For UI changes, compare against the locked version per viewport width and per element, output an element/expected/actual/status table, derive the four verdicts from that table, and attach live app screenshots; attach code coordinates for workflow and backend changes. If the UI cannot be run, mark those items and screenshot gaps as `Unknown`. Fix mismatches first; return unfixable ones as Spec gaps.

Exit criteria: every acceptance criterion has a check and result or is listed as a gap; with `Preview:`, every change item has a verdict and evidence; `Unknown` items are returned as gaps.

## 5. Commit

Before review, commit the work to the current branch using `git-commit` when authorized so review targets a fixed commit. Without commit authorization, review covers uncommitted workspace changes and the delivery summary states that the review target is not a commit.

Exit criteria: work committed and SHA recorded, or missing commit authorization documented.

## 6. Closeout Gate and Risk-Gated Independent Verification

The verification unit is one MMF (`1 MMF = 1 MR`). Zero LLM review inside slices; MMF closeout defaults to **deterministic closeout** (Step 3 Required Checks + AEL **Contract Crystallization** + Oracle / diff-based **Mutation Testing** → **Verifiable Attestation**). Dispatch LLM `code-review` only when risk triggers fire or the user explicitly requests it, retaining Interdiff Review and stopping after 2 consecutive `block` rounds. Pick the case matching this scope:

- **Entire MMF completed (risk-triggered or explicitly requested)**: After committing, check the risk triggers in `code-review` Section 1.6 (uncovered permissions/auth/data-exposure/persistent-state/external-contract paths, weakened test assertions without mutation/oracle coverage, uncovered live UI/runtime behavior, or explicit user request). If none fire and all Step 3 deterministic gates are green, skip LLM review and record `PASS (deterministic-only)` with the Step 3 **Verifiable Attestation**. Otherwise invoke `code-review` for one round of independent verification with fixed point set to the SHA before the MMF started, supplying `Done Means`, `.ael/` boundaries, `UI: confirmed` / `Preview:` lock, entry-point inventory, `decisions.tsv`, and reconciliation results.
- **Single ticket or slice within an MMF**: Skip this step (zero LLM review; rely on slice deterministic gates and `decisions.tsv`); run full verification when the final slice of the MMF finishes.
- **Standalone small change without a spec**: Skip this step and deliver on Step 3 checks.
- **Orchestrated dispatch** (packet carries a Lane ID): Skip this step; the orchestrator schedules independent verification and morning `Attention` synthesis at MMF closeout.

One round only, bounded by the **Growth stop** in `code-review` Section 4. Stack post-review fixes as new commits on top without rewriting the reviewed commit. Handle findings by severity:

- **P0/P1**: State the Root Cause, identify which equivalence class the counterexample belongs to and which decision dimension is missing, and fix the entire class rather than that single input. Add a row to the Spec's Decision Table if one exists; otherwise write table-driven tests covering values along that dimension. Turn the counterexample and sibling values green together, then rerun the full test suite and CI command. Do not open a re-review; under orchestrated dispatch, the orchestrator verifies via Interdiff Review.
- **Spec gap**: Hand to the user to tighten the spec wording, then reconcile against the tightened criteria. Under orchestrated dispatch, do not ask the user: write the gap and evidence coordinates into the artifact and exit with `LANE_DONE <lane> BLOCKED needs-decision:spec-gap; <artifact-path>`.
- **P2**: Deduplicate per project conventions. Cite an existing link or record when already tracked. File a new item if authorized to write to the tracker or hardening backlog; otherwise list it in the report as a pending item with trigger scenario, impact, evidence coordinates, and fix direction.
- **P3**: Keep in the report only; do not act on it.
- **Counterexample will not turn green**: Stop and do not report success. Run `postmortem` to record the confirmed failure lesson and `retro` to propose environment improvements; hand both outputs and the unresolved issue to the user.

Exit criteria: when skipped, state which branch applied; when reviewed, every P0/P1 counterexample is green with command and output recorded, every P2 has an issue link, record location, or pending-item entry, and full tests plus CI ran after the final fix; or stopped and handed to the user per above.

## 7. Handback

State verification commands and results, rationale for reused checks, and remaining gaps in the delivery summary. Verify actual results on the final clean commit. Whenever the integration commit changes, rebind affected checks and `code-review` verdicts.

Fill the final integration SHA and all slice receipts into the Step 1 plan. Populate gate receipts and the `Verifier` receipt (either `status: "n/a"` with `deterministic-only | <deterministic-gates-run> | <no-risk-trigger-observation>` when Section 6 skipped LLM review, or `status: "pass"` from the `code-review` Independent Verifier with **Verifiable Attestation** when risk-triggered), then from the target repo root pipe `{input: plan, record}` into `node <this-skill>/scripts/implement.js`. The script executes local checks or read-only readbacks in an exported copy of the integration commit; existing `record.observations` serve only as comparison claims. See [Delivery Contract](../to-tickets/references/delivery-contract.md#evidence-collection-and-verdict) for the protocol and rerun examples.

Return `MmfVerdict`, verifying that the verdict and observations match `head` and `planDigest`. On `return`, use `gaps[].kind` to report the scenario, expected vs. actual result, associated slice, and rerun command. Re-verify through the same entry point whenever the commit or plan changes. Once a ticket or MMF is accepted and merged into the target branch and tracker write permission is granted, update the direct Issue status and Read-Back to confirm (keep pending acceptance and note why if an external release gate exists).
