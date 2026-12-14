# Pause Triage and Stage Transitions

Read this file whenever `poll` returns a non-empty `needs_attention`. Core principles live in [dimon-mode/SKILL.md](../../dimon-mode/SKILL.md) and its `principle-*` leaves; multi-PR gate re-signing, side-effect-based stall detection, and zero-write halts are owned by [`autopilot-full.md`](../../dimon-mode/playbooks/autopilot-full.md) (or [`autopilot-stack.md`](../../dimon-mode/playbooks/autopilot-stack.md) for verify-only/stacked runs). This file owns only Herdr Triage routing and command actions.

Herdr `done` / `idle` status can false-positive: judge by real side effects (new commits, pushes, ledger changes, actual tail output) rather than status text, per step 5 of [`autopilot-full.md`](../../dimon-mode/playbooks/autopilot-full.md).

## Three-Tier Triage Table

| Tier | Trigger Conditions | Action |
| --- | --- | --- |
| **Auto-Reply** | 1. Stage closes and names the next command: `/to-spec`, `/to-tickets`, `/delivery-pipeline-herdr`;<br>2. Routine planning, design, ticket-splitting, and publishing decisions inside `to-epic`, `to-spec`, `to-tickets`, or `dimon-mode` (MMF slicing, Spec boundaries, standard UX/implementation trade-offs, confirming ticket split and publishing to tracker)—Coordinator decides directly per `dimon-mode` principles (preferring the simplest option aligned with repo conventions or the sub-agent's recommendation) without interrupting the user;<br>3. Binary technical/design choices resolvable by reading code, running tests, or checking the active Spec;<br>4. Reversible continuation confirmations (e.g., advancing to the next ticket Wave, rerunning checks after fixing review findings);<br>5. Launching the next Milestone once the current Milestone closes, without waiting for the user;<br>6. Host or tool version mismatches that do not affect functionality (e.g., Pi version notice)—continue;<br>7. Coordinator session disconnect, or lane classified as stuck per step 5 of `autopilot-full.md` (errors, unable to start a turn, or no real side effects past `stuck-after`)—replace and re-dispatch immediately under the original contract;<br>8. **No progress**: WAKE includes `stalled` (state and tail unchanged for 10 minutes). Read the tail to act: if waiting on sub-workers, instruct it to reclaim completed sub-tickets per Driver flow and dispatch the next batch; if asking for an option choice, decide per item 9; if hung on a background command, instruct it to inspect/kill the hung process and resume;<br>9. Lane presents options with a recommendation that does not relax gates (no lowered thresholds, skipped tests, or added allowlists)—adopt the recommendation directly without asking the user;<br>10. Toolchain bugs (Driver, watcher, or this skill's scripts missing wakeups or hanging): first nudge the lane past the immediate snag, then enqueue a `bugfix` lane per section 2 to fix the toolchain without asking the user. | Pass `record-reply` circuit breaker first, then reply via `autopilot.js send`; call `set-stage` on stage advance; rebuild and re-dispatch under the original contract if stuck. |
| **Escalate** | Escalate only on the conditions below; a lane merely asking a question or listing options does not qualify.<br>1. Missing external permissions, logins, secrets, or hard external business/compliance constraints absent from the repo and issues;<br>2. A `wayfinder` lane's `grilling` or `prototype` ticket asking the user questions or requesting human review;<br>3. `blocked` on first-time terms/permissions/unknown dialogs, or `record-reply` circuit breaker tripped in the same state (default: 3 consecutive replies without advancing stage);<br>4. Two consecutive failures of the same class without locating Root Cause (nudge to pause per `principle-attack-the-premise`);<br>5. Lane requests relaxing a gate (raising budget, adding allowlist, lowering threshold) without independent verification proof, or requires human re-signing (see step 5 of `autopilot-full.md`). | Call `escalate` and report `blocker + recommended option + rationale` to the user; forward their decision and call `resolve` once received. |
| **Hard Block** | Merging PR/MR, force-pushing shared branches, deleting data, production deploys, external messages, operator halt (zero-write stop order), or any merge action while running `autopilot-stack.md` mode (see autonomy rules in `dimon-mode` and steps 1 & 6 of `autopilot-full.md`). | Never enter passphrases on the user's behalf; mark merge-ready PR/MRs `awaiting_merge`; on halt, immediately send zero-write instructions to all lanes; mark all others `escalated` and report. |

## Auto-Reply Writing Rules

Keep replies to sub-agents short, firm, and executable:

- For stage transitions, send the exact slash command and coordinates (e.g., `/to-spec MMF-2, scope in Epic #123`).
- For binary technical choices, instruct the sub-agent to decide via runtime evidence rather than guessing.
- For reversible review-finding fixes, require reproducing the failure via the original entrypoint before turning it green, without relaxing acceptance criteria.
- During `pipeline`, when observing a sub-ticket start implementation or pass acceptance and merge into the integration branch, call `node scripts/autopilot.js sync-issue --issue <ticket> --target <started|review|done>` with Read-Back before reporting progress.

## Standard Stage Transitions

- **Feature chain**: `epic` → `spec` → `tickets` → `pipeline` → `awaiting_merge` → `done`
- **Bugfix chain**: `bugfix` → `awaiting_merge` → `done`
- **Wayfinder chain**: `wayfinder` → `done`; re-run `frontier` after each ticket lane closes to dispatch the next batch.

If a sub-agent reports during `tickets` that scope exceeds a single MMF boundary and requires re-slicing, step back to `epic` per `dimon-mode` or escalate to the user—never force it into `pipeline`.
