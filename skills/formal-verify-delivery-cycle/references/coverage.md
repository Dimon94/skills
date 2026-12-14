# formal-verify-delivery-cycle Coverage Record

Sync commit: `caa6c86d6b35de78f02eaf434c0c14fb7d6ede97` (`delivery-cycle` code was verified to match this verification at this commit).
Function coordinates refer to line numbers in `skills/delivery-cycle/scripts/delivery-cycle.js` at that commit.

## Properties

Each property states its guarantee and the consequence of breaking it. Checkpoints live in `scripts/verify.js` and `scripts/world.js`.

| ID | Property | Consequence if Broken | Checkpoint | Spec |
| --- | --- | --- | --- | --- |
| R8 | When sending `patchIssue`, never write `cycle-0` if the clock has crossed Monday or the round's latest Pre-Read already saw `cycle-1` | Work rolled into the new week gets pulled back into the ended week | `World.checkSend` | DD-540 R8, DD-545 |
| R9 | Before every `patchIssue`, the round has a readable Pre-Read for that Issue proving every patched field is still needed | Blind replay after Unknown/failure, or redundant writes to already-conforming Issues | `World.checkSend`, `needed` | DD-540 R9, DD-544 |
| R9V | Every item with `write: 'verified'` has a Read-Back after the round's final `patchIssue` confirming the patch | Platform returns `success: true` without persisting, falsely reporting synchronized | `checkRun` | DD-540 R9 |
| R9S | `status: 'synchronized'` has zero `failed`/`unknown` items and zero blocking problems | Partial success masquerades as full success and the user never reruns | `checkRun` | DD-540 R9, R11 |
| R11 | Second rerun after freezing the environment (run3) sends zero `patchIssue` calls and reports `changed = 0` | Redundant writes or falsely reported changes in steady state | `checkIdempotent` | DD-540 R11, DD-544 |
| RP | After run2 restores single-week config and freezes, eligible work is in the current or a valid later Cycle, excluded items carry the marker and are out of the current week, and status is `synchronized` | No-op or stalled implementation still passes | `World.restoreConfig`, `World.truth`, `checkProgress` | DD-844 R4 |
| RD | Target current-week Cycle boundaries are still valid at send time; observing drift halts further sends and reports `configuration_mismatch` | Mutates Cycles using stale boundaries or falsely reports synchronized | `World.checkSend`, `checkRun` | DD-844 R2 |
| RC | A stable idle round sends zero writes and reports synchronized. Unlanded eligible work, excluded items still non-conforming or unverified after Read-Back, unknown post-write Read-Back, or observed configuration drift must never report synchronized. List all observed non-conforming items including Pre-Read failures. Mark Read-Back timeouts `unknown` | Conflates idle with stuck, or treats unknown writes as success | `classifyRun`, `checkRun` | DD-844 R6 |

## Covered Functions

| Function | Coordinates | Related Properties |
| --- | --- | --- |
| `maintainCurrentWeek` | delivery-cycle.js:176 | All (entry point under test) |
| `recordBlocked` | :205 | R9S |
| `applyEach` | :213 | R9, R11 |
| `readWeekCycles` | :296 | R8, RD |
| `applyPicks` | :521 | R9, RP (`exclude` Scenario) |
| `record` | :543 | R9V, R11 |
| `patchClaim`, `writePatch` | :551, :558 | R9V |
| `readState` | :567 | R9 |
| `patchFor` | :575 | R9, R11 |
| `classifyReadback` | :588 | R9V, R9S, RC |
| `applyTarget` | :599 | R8, R9, RD |
| `preRead` | :614 | R8, R9 |
| `scheduledLater`, `skipLater` | :626, :634 | R8 |
| `recheckWeek` | :652 | RD |
| `readBack` | :662 | R8, R9V |
| `ensureClock` | :673 | R8 |
| `finish` | :684 | R9S, RP, RC |

Environment side depends on `FakeLinear` in `skills/delivery-cycle/tests/fake-adapters.js` (`nativeRoll` and incremental `applyPatch` semantics).

## Atomic Steps and Code Await Points

This bounded model abstracts one port call as one atomic step and injects environment events before it enters. This is an exploration-boundary assumption, not a JavaScript atomicity guarantee on the remote platform. Arbitrary remote interleaving while requests are in flight, response snapshot timing, and multi-process behavior are outside this model.

| Model Step | Code Await Point | Events and Faults |
| --- | --- | --- |
| Read current-week Cycle | `readWeekCycles` -> `linear.listCycles` (entry `findCurrentCycle` and `recheckWeek` :653) | Native rollover, manual move, Monday crossing, config drift |
| Pre-Read | `preRead` -> `readState` :616 | Same as above; read timeout |
| Write | `applyTarget` -> `writePatch` :606 | Check R8/R9/RD at send time, inject in-flight event, then pick write outcome |
| Read-Back | `readBack` -> `readState` :663 | Same as above; read timeout |

`readCycleConfiguration`, `readLabel`, and `listIssues` are not injected (including the `observedNonWeekly` branch added in `44158e1` for partial config reads, which runs before any write and only appends a problem): they occur immediately before or after the first `listCycles`, so adjacent `listCycles` covers those injection points. `evidence.read` is always `not_met` and not injected.

Write outcomes (`PATCH_OUTCOMES` in `world.js`): `ok`, timeout after write, timeout before write, empty body after write, `errors` rejection, `permission_denied`, and `success: true` without persisting.

## Bounds and Assumptions

- Scenario `carry`: P1 (no Cycle), P2 (in `cycle-0`), P3 (no Cycle); all are in-progress MMF parents with `not_met` evidence. Clock starts at Sunday 23:59:59 Asia/Shanghai (`cycle-0` week).
- Scenario `exclude`: P1 is in `cycle-0` and targeted by `exclude`; P2 has no Cycle and is eligible for inclusion.
- Scenario `idle`: P1 is already in the current week; all perturbations and faults disabled across all four rounds.
- Each trace runs 4 consecutive calls against the same simulated Linear. run0 and run1 share a budget: environment events <= 2 (native rollover, manual move of P1 to `cycle-1` by another actor, Monday crossing, shifting current Cycle `endsAt` +7 days—each at most once), faults <= 2 (read timeout or non-`ok` write outcome). run2 simulates the owner restoring the initial single-week boundary and freezing events/faults, then verifies final world truth for eligible work and exclusions. run3 stays frozen and checks R11.
- Scale: `carry` 213,580 traces, max 39 choice points, 14,062 traces with unobserved post-Pre-Read overwrite. `exclude` 113,113 traces, max 30 choice points. `idle` 1 trace. Full run takes ~1 minute.
- Environment assumptions: each port call is one atomic step; writes apply atomically per Issue with incremental `applyPatch` semantics. Native rollover occurs at most once per Cycle; `readIssue` returns latest state at Read-Back time; clock is monotonic. Config changes become visible when reading Cycles. Drift occurring after send is outside that in-flight request's decision boundary.
- Classification uses pre/post world truth plus the round's send and Read-Back records. Native rollover and other perturbations can stale an already-conforming plan. If another actor reschedules an Issue after exclusion is confirmed, per-round classification preserves the last observable state and run2 verifies clearing any current-week residue.

## Not Covered

- No CAS: concurrent writes by others arriving after Pre-Read and before our write are overwritten (`unobservedRaceTraces`). This verifier counts them rather than failing; Spec R8 likewise guarantees only not moving back already-observed transitions.
- Child tickets, carryover, formal delivery assessment (`assessFormalDelivery`, `placement`, `groupMMFs`), `restore` selection, pagination faults, config anomalies outside Cycle boundaries, and scope/identity drift.
- More than 3 Issues, more than 2 environment events or faults, or two concurrent `maintainCurrentWeek` processes.
- Real adapters (`linear-graphql.js`, `linear-mcp.js`, `evidence.js`, `run.js`) and live Linear platform behavior. Verification calls simulated Linear only with zero network I/O. PASS does not substitute for DD-540 live Linear acceptance and does not guarantee exactly-once external writes under arbitrary concurrency.

## Tool Choice

No local JVM is installed, so TLC/Apalache cannot run directly, and no code-level JS verifier is installed. Hand-writing a TLA+ model would duplicate business rules and risk model-to-code drift. Therefore we use Bounded Exhaustive Checking via schedule exploration: run the real `maintainCurrentWeek` and DFS-enumerate all environment and fault choices before every port `await`. The trade-off is coverage limited to the bounds above rather than an unbounded proof.

## Failure Proofs

`scripts/mutants.js` applies 11 Mutants one by one (~11 minutes total). For each Mutant it runs `verify.js`, verifies the expected violation code and exit code, then restores the original bytes and checks SHA-256 identity.

| Mutant | Fault Injected | Caught Property |
| --- | --- | --- |
| `drop-observed-expiry` | `scheduledLater` always returns `false` | R8 |
| `drop-clock-check` | `ensureClock` returns immediately | R8 |
| `skip-pre-read` | `applyTarget` uses planned Issue instead of Pre-Read | R9 |
| `send-when-conforming` | Removes `unchanged` early return for empty patch | R9, R11 |
| `trust-claim-without-readback` | `classifyReadback` treats `accepted` as verified | R9V |
| `count-unchanged-as-changed` | `record` counts `unchanged` in `changed` | R11 |
| `partial-as-synchronized` | `finish` reports `partial` as `synchronized` | RC, R9S |
| `noop` | `maintainCurrentWeek` immediately returns `unsynchronized` | RP, RC (`idle`) |
| `omit-week-check` | `applyTarget` skips pre-write Cycle re-read | RD |
| `hide-unreadable-target` | Pre-Read failure only blocks the round and omits the failed Issue | RC |
| `exclude-failure-as-unchanged` | Rejected exclude write recorded as `unchanged` | RC |

DD-844 S4 modified `writePatch` in an isolated copy to catch timeouts and immediately resend. Running `verify.js carry` reports `VIOLATION R9`, with a trace showing two sends to the same Issue without an intervening Pre-Read.
