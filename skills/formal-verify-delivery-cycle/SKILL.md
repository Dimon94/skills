---
name: formal-verify-delivery-cycle
description: "有界穷举检查 delivery-cycle 维护入口的时序、配置漂移、结果分类、重试与恢复进展。改动 skills/delivery-cycle/scripts/delivery-cycle.js 的执行、前读、写入、回读、时钟或结果判定代码，或改 tests/fake-adapters.js 时使用。"
---

# formal-verify-delivery-cycle

Exhaustively inject native rollover, manual moves by others, Monday midnight crossings, Cycle boundary drift, and read/write faults at Cycle query, Issue Pre-Read, patch send, and Read-Back while running the real `maintainCurrentWeek`. The recovery round restores single-week config, verifies world truth and results, and confirms zero writes on a subsequent rerun. Verification uses a simulated Linear adapter throughout; it does not replace DD-540 live Linear acceptance and does not guarantee exactly-once external writes.

## 1. Check Whether Changes Are Covered

```bash
git diff --stat caa6c86d6b35de78f02eaf434c0c14fb7d6ede97 -- skills/delivery-cycle/scripts/delivery-cycle.js skills/delivery-cycle/tests/fake-adapters.js
```

Any output means the change is covered. See [references/coverage.md](references/coverage.md) for covered functions and properties. Changes limited to `assessFormalDelivery`, identity grouping, or adapters (`linear-graphql.js`, `evidence.js`, `run.js`) are not covered—run ordinary tests instead.

## 2. Run

Prerequisite: Node.js 22 (verified on v22.22.0). Zero external dependencies; runs offline.

```bash
node skills/formal-verify-delivery-cycle/scripts/verify.js
```

Takes ~1 minute. Passes only when exit code is 0 and the final line is exactly `RESULT: PASS`; the penultimate `SCOPE:` line records properties and bounds. Pass `carry`, `exclude`, or `idle` to run a single Scenario. Unknown Scenarios exit 2 without exploring or printing PASS.

After modifying decision branches in covered code, run the 11 Mutants to prove checks still fail when guards break. Takes ~11 minutes; edits and restores `delivery-cycle.js` in place, so the file must have no uncommitted changes.

```bash
node skills/formal-verify-delivery-cycle/scripts/mutants.js
```

Final line must report `MUTANTS: ALL CAUGHT` and `identical=true`. `MISSED` or a missing anchor means `mutants.js` has drifted from the code; update it per section 4. Exit code 2 means restoration failed: inspect with `git diff -- skills/delivery-cycle/scripts/delivery-cycle.js`, then restore with `git checkout -- skills/delivery-cycle/scripts/delivery-cycle.js`.

## 3. Read Results

`VIOLATION <property> run<n> <Issue>: <reason>` is followed by a code-level Counterexample Trace: `readIssue`, `patchIssue`, environment events, and each round's `maintainCurrentWeek` result. `choices=[...]` records the trace's choice sequence.

- `RP`: points to an Issue still non-conforming or an unsynchronized result in the recovery round. Check `unmet` and `status` after single-week config restoration.
- `RD`: points to a send after configuration drift, or failing to halt writes and report `configuration_mismatch` after observing drift. Trace Cycle events before the write by round and Issue.
- `RC`: points to a classification violation for an idle round, unfinished eligible backlog/exclusions, unknown post-write Read-Back, or configuration block. Any observed non-conforming target must appear in results. Cross-check `class`, `unmet`, `issues`, and `problems`.
- `EXEC`: points to an unhandled exception in the maintenance entry point. Locate the fault via the stack trace and recorded operations for that round.

Determine code defect vs. modeling error first:

1. Environment event occurred before Pre-Read, so the code could already observe it at send time -> code defect. Report the trace; never weaken properties or `world.js` to accommodate the implementation.
2. Environment event occurred only after `patchIssue` was sent, or depends on a platform-impossible state -> modeling error; fix the injection point in `scripts/world.js`.
3. Non-zero `unobservedRaceTraces` is not a failure: it counts traces where another actor wrote after Pre-Read and this write overwrote it. Without CAS, Spec R8 only guarantees not moving back already-observed transitions.

## 4. Update After Intentional Changes

1. Changed `await` points: verify `world.js` still calls `envStep` before every `listCycles`, `readIssue`, and `patchIssue`. Add matching injection points for any new port call.
2. Changed property rules (Spec DD-540 change): update checks in `verify.js` first, then run `mutants.js` to confirm the new checks fail on Mutants.
3. Broken Mutant anchor: update `from` in `mutants.js` `MUTANTS` to the equivalent line in the new code while preserving the "delete this guard" semantics.
4. Confirm verification still describes the code only after both commands pass and every function coordinate in [references/coverage.md](references/coverage.md) is verified. When only covered code changed and verification needs no edits, commit the code, run `node skills/t3code-autopilot/scripts/required-checks.js fingerprint --skill formal-verify-delivery-cycle`, and write the output to `fingerprint` in `coverage.json` without touching other files. Never update without confirmation; the orchestrator reads `coverage.json` to compute Required Check and Stale Check. Editing this skill directory (including section 1) or `fake-adapters.js` modifies the verification itself: the orchestrator escalates to a human for a standalone commit on the target branch, and lanes rebase onto that commit.
5. If covered code changed after the last confirmed `fingerprint` without re-checking, run `/maintain-formal-verification-skill` to bring verification back in sync with the code.
