---
name: delivery-cycle
description: 规划 Linear 下周 Cycle，完成周期命名、目标说明与 Issue 排期；维护本周工作集合、持久剔除与恢复、按正式交付结转。用于安排下周、查看周期建议、同步本周或核对 MMF 交付。
---

# delivery-cycle

This skill owns the Cycle planning and maintenance workflow. Future scheduling uses Linear native capabilities; current-week maintenance and formal delivery assessment belong to the scripts below. M2 automation and M3 weekly reports reuse the script judgment.

## Entry Selection

| User Intent | Entry Point and Completion Criteria |
| --- | --- |
| "Preview next week's plan" / "Give me a proposal" | Read-only [Plan Future Cycle](references/plan-next-cycle.md): deliver candidate goals and a concrete change list. |
| "Plan next week's Cycle" / "Schedule next week" / execute an approved proposal | Run [Plan Future Cycle](references/plan-next-cycle.md) end to end: prepare Cycle, write goal description, schedule Issues, and Read-Back. Reuse existing authorization and finish in one pass; an unstarted Cycle does not block scheduling. |
| "Sync current week" / "Exclude or restore" / "Verify formal delivery" | Run the current-week script and maintenance rules below. |

Resolve Team, Project, and Cycle from the session and Linear first. Ask only for gaps that cannot be verified and affect scope, goal trade-offs, or authorization. For multi-team requests, handle each Team's Cycle separately while budgeting the user's review and acceptance capacity jointly. Bind `teamId`, `projectId`, and the dedicated exclusion label ID before running the current-week script; future planning does not require those script flags as prerequisites.

When drafting or rewriting a Cycle description, presenting candidate goals, or reporting Cycle results, read [Cycle Presentation](references/cycle-presentation.md): present user value and completion criteria by concrete requirement, use a minimal diagram in chat, and write concise plain text for Linear descriptions. This also applies to current-week reports while keeping the current-week script's write fields unchanged.

## Current-Week Script Entry

`run.js` maintains the actual current week only. Future planning uses the native entry above with real wall-clock time; `cycle_missing` means only the current week lacks a Cycle and never blocks next-week preparation.

```bash
node skills/delivery-cycle/scripts/run.js --team <teamId> --project <projectId> --exclusion-label <labelId> \
  [--exclude id1,id2] [--restore id1,id2] [--spec-acceptance <Spec identifier>=<commentId>:<verified|not_met>] \
  [--transport mcp|graphql] \
  [--team-config observedAt=<ISO>,cyclesEnabled=true,timezone=Asia/Shanghai,cycleDurationWeeks=1,cycleStartDay=1,cooldownWeeks=0]
```

Writes one line of `MaintenanceResult` JSON to stdout. Exit codes: `0` for `synchronized`, `1` for all other outcomes, `2` for argument errors. PR merge facts are read back read-only via `gh api`.

Linear transports:

- Default `--transport mcp`: calls the authorized official Linear MCP (`linear__get_team`, `list_cycles`, `list_issues`, `get_issue`, `list_issue_labels`, `list_comments`, `save_issue`) through `mcporter call magpie.call_tool` on the local magpie hub. OAuth stays in the hub—never ask for an API key or read Keychain. Issue IDs on this transport are identifiers (e.g., `DD-541`); pass identifiers to `--exclude`/`--restore`.
- Optional `--transport graphql`: reads a Personal API Key from macOS Keychain (service `refresh-linear-api-key`, account = current system user) and sends it only in the `Authorization` header. Missing read scope affects only this transport.
- When the default transport fails, never fall back to asking the user for a key or opening a secret prompt; report the error `code` directly.

Official MCP `get_team` returns basic team identity only—no timezone, Cycle duration, start day, or cooldown. Without the UI-verified snapshot below, the default transport returns `configuration_unverifiable` listing the missing fields. The script still reads Cycles once: if any observed Cycle is not 7 days, it also emits `configuration_mismatch` with the Cycle ID and actual duration in days. Report readability, missing config fields, and actual observed Cycle boundaries to the user; report duration mismatch only when a non-7-day Cycle is observed. Never infer timezone or settings from Cycle dates, and never claim missing team parameters were verified.

Team configuration originates in the Linear Settings UI (owner: Linear team settings; not owned by this skill). To satisfy the config gate on the default transport, the calling agent must open the team's Cycle settings page itself in this turn, read all five fields, and pass them via `--team-config` with `observedAt` set to the read timestamp (with timezone). Record only values visibly observed on screen; omit unseen fields so the script flags them. Never use second-hand claims, cached values from prior runs, or desired values. The script uses the snapshot only to fill fields missing from `get_team` and never persists it; if `observedAt` is earlier than `get_team`'s `updatedAt`, it is stale and returns `configuration_unverifiable` requiring re-verification. After the snapshot passes, rule 1 still verifies real Cycle boundaries: a 14-day Cycle still returns `configuration_mismatch`, and no matching current-week Cycle returns `cycle_missing`. Malformed snapshots, unknown fields, or combining `--team-config` with `--transport graphql` exit `2` with zero requests. `--spec-acceptance` is repeatable or comma-separated; malformed values exit `2` with zero requests.

Programmatic entry point:

```js
import { maintainCurrentWeek } from './scripts/delivery-cycle.js';
import { createKeychainTransport, createLinearAdapter } from './scripts/linear-graphql.js';
import { createEvidenceAdapter, createGhPullReader } from './scripts/evidence.js';
import { createLinearMcpAdapter, createMcpEvidenceSource, createMcporterCaller } from './scripts/linear-mcp.js';
```

Adapter contracts live in the L5 block of [scripts/delivery-cycle.js](scripts/delivery-cycle.js), MCP tool mappings in [scripts/linear-mcp.js](scripts/linear-mcp.js), and GraphQL mappings in [scripts/linear-graphql.js](scripts/linear-graphql.js). Report `permission_denied` (zero writes) only on explicit platform authorization refusal (MCP error containing `permission`/`forbidden`/`unauthorized`/`scope`, or GraphQL `Invalid scope` / HTTP 401/403); all other read failures report `capability_unavailable`. `readIssue` returns `{id, teamId, projectId, statusType, labels, parentId, cycleId, specRef}`, extending Spec §3 with `teamId`, `projectId`, and `specRef`; items missing `teamId`/`projectId` are handled as `scope_invalid` with zero writes.

MMF identity checks only `to-mmf` structure: an Issue is an MMF parent Issue (`specRef` = its own identifier) when its description matches any of the three `to-mmf` templates in [linear-graphql.js](scripts/linear-graphql.js)—(a) AEL thin MMF (`## Problem Statement`, `## Done Means`, `## Dependencies` with `AEL:`), (b) Elastic Spec (`## Problem Statement`, `## Done Means`, `## Testing Decisions`, `## Dependencies`), or (c) legacy 6-heading Spec (`## Problem Statement`, `## Solution`, `## User Stories`, `## Implementation Decisions`, `## Testing Decisions`, `## Out of Scope`). Epic parents, child tickets, and title format do not matter, so standalone zero-ticket MMFs qualify. `to-tickets` ticket templates (`## Parent` / `## What to build` / `## Acceptance criteria`) and Epics are not MMFs. Missing descriptions or incomplete templates are not MMFs; an in-progress item not belonging to a verified MMF reports `identity_unverifiable`.

Division of responsibility:

- CLI handles deterministic work only: Linear reads/writes, template-based Spec identity checks, GitHub PR merge Read-Back, and reading back snapshot comments to confirm they belong to the Spec.
- Before invoking the CLI, the agent reads the original acceptance/closeout comments (including Independent Verifier closeout summaries) for each candidate MMF. Pass `--spec-acceptance` with the comment ID and verdict only when the source text explicitly states acceptance passed or failed; otherwise omit it so the condition remains `Unknown`. Keep evidence interpretation read-only and delegate maintenance writes to the CLI.

## Maintenance Rules

1. The current week is the half-open 7-day window starting Monday 00:00 `Asia/Shanghai`. Team config must have Cycles enabled, `Asia/Shanghai` timezone, 1-week duration, Monday start, and 0 cooldown. Target Cycle boundaries must match the current week exactly; never bisect biweekly Cycles.
2. When prerequisites fail, perform zero writes, return overall `unsynchronized`, and emit a stable code: `configuration_mismatch`, `configuration_unverifiable`, `cycle_missing`, `exclusion_marker_missing`, `permission_denied`, or `capability_unavailable`. Report `exclusion_marker_missing` if the exclusion label is unreadable or belongs to another team; never substitute a local list.
3. Read Issues with full pagination. An Issue with a valid `specRef` is an MMF parent; its direct children are tickets. Epics never enter Cycles. In-progress items with broken identity report `identity_unverifiable`; out-of-scope items report `scope_invalid`. Neither is written.
4. When the parent or any child ticket is in progress, include the parent and in-progress tickets. Keep the parent's existing status; do not include newly created unstarted sibling tickets or Backlog items without active work. An unstarted ticket already in the current Cycle does not justify including the parent.
   An MMF is relevant only if: the parent is in progress or sits unfinished in any past Cycle; the parent is in the previous or current Cycle (including completed, for carryover evaluation); or an in-progress ticket exists outside future Cycles. Unfinished tickets (including unstarted) in past Cycles (including earlier than last week) carry over only when their MMF is already relevant—they never make an MMF relevant on their own. When the MMF is irrelevant, record them as `unchanged`/`unchanged` with no writes and no problems. See `Cross-Week Carryover` below.
   Items already in a future Cycle (start >= current week end, including next week or later) are treated as scheduled by others: filter them out before inclusion, record `unchanged`/`unchanged`, never write or pull them back into the current week, and do not pull their parent into the current week. Observe-only items do not count as conforming in overall status (see rule 7). When a parent is in a future Cycle while a ticket is included in the current week, attach `workflow_drift` to the parent for the original owner to verify.
5. Before writing any item, recompute the current week and Pre-Read the Issue; verify again via Read-Back after writing. Skip writing items already in the target Cycle.
   - On Pre-Read, if the item left the authorized team or project, report `scope_invalid`; if parent/child links or `specRef` drifted from planning time, report `identity_unverifiable`. Skip writing that item and continue others.
   - Right before writing, re-read Cycles with full pagination: if current-week boundaries no longer match, report `configuration_mismatch`; if the current-week Cycle disappeared, report `cycle_missing`. Both halt all remaining writes. Re-evaluate the current item's Pre-Read state against the refreshed Cycle list.
   - `cycle_expired` triggers on either: the `Asia/Shanghai` clock crossed Monday 00:00; or an item planned in the current Cycle is found in the immediately following Cycle on Pre-Read, pre-write recheck, or Read-Back. Because Linear native rollover and mid-week manual moves are indistinguishable, halt conservatively on both. Mark the item `failed` and stop all remaining writes for the old week.
   - An inclusion target not in the current Cycle at plan time that appears in a future Cycle on Pre-Read is treated as scheduled by others: mark `unchanged` without failure and continue.
   - When halting remaining writes, include the current item and all unprocessed items in `items` (`unchanged`/`failed`) and emit one blocking problem. Exclusions/restorations run before inclusions; if blocked during that phase, the inclusion plan does not exist yet and inclusion items are not listed in `items`.
   Never move an item back to an old week once new-week membership is observed. Re-plan for the new week on the next invocation. Without CAS, drift occurring between Pre-Read and write can only be detected and reported via Read-Back, not eliminated.
6. Patches contain only `cycle` and incremental exclusion label changes (`addLabels`/`removeLabels`); never submit other labels or fields. Read-Back `cycleId` and `labels` after writing, and base the verdict solely on Read-Back:
   - Read-Back matches target -> `verified`, even if the write response timed out or returned GraphQL errors.
   - Write timed out, returned empty/malformed body, or Read-Back was empty, errored, or lacked `cycleId` -> `write_unknown`.
   - Write claimed success but Read-Back does not match -> `readback_mismatch`.
   - Write returned GraphQL errors or `success: false` and Read-Back does not match -> `write_failed`.
   - Write claimed exclusion succeeded and Read-Back shows the label added, but the item remains in the current Cycle -> `native_assignment_conflict`; explicit platform refusal of exclusion is `write_failed` per above.
   - Write throwing `permission_denied` or `capability_unavailable` is a deterministic failure: report as-is with item `failed`, never `write_unknown`.
7. Overall status counts only items with write targets; observe-only items (future-Cycle items, past-Cycle tickets of irrelevant MMFs, unremoved current-week tickets) appear in `items` but do not count as conforming. All targets conforming -> `synchronized`; at least one conforming (including already-conforming `unchanged`) with remaining failures or unknowns -> `partial`; unblocked with zero conforming and at least one unknown -> `unknown`; otherwise `unsynchronized`. When blocked with zero conforming, always return `unsynchronized`. `changed` counts only Read-Back-confirmed mutations. Mid-run blocking (e.g., pre-write `cycle_missing`) after at least one conforming item returns `partial` because prior writes actually landed; entry-gate blocking returns `unsynchronized`.
8. Retry by invoking again. Every run re-verifies and Pre-Reads: items that were `unknown` last run but actually took effect become `unchanged` without replay; after `partial`, only remaining non-conforming items are written. Never roll back `verified` items.

## Formal Delivery

`assessFormalDelivery({spec, main})` is the single formula. Both `verified` -> `delivered`; either `not_met` -> `not_delivered`; otherwise `unknown`. `effectiveAt` takes the later timestamp only when `delivered` and both event timestamps exist; otherwise `null`. Timestamps must be timezone-aware ISO 8601 strings for real calendar dates (`2026-02-30` is invalid); all other shapes count as missing. Keep `Unknown` with `evidence_unavailable` when evidence is insufficient. Malformed evidence or `verified`/`not_met` without `source` degrades that condition to `unknown`.

Workflow status, Integration state, HTTP 200, verbal claims, and commit timestamps never substitute for these two proofs.

Both proofs reuse original-owner facts without creating new markers or ledgers:

- `main`: PR merge fact recorded in closeout (owner: `git-rebase-main` closeout). Read Spec Issue attachments, keep and deduplicate links matching `https://github.com/<owner>/<repo>/pull/<n>`. When exactly one exists, read back via `gh api repos/<owner>/<repo>/pulls/<n>`: merged with `base.ref` equal to the repo default branch -> `verified` (`source` = PR URL, event time = `merged_at`); unmerged -> `not_met`; merged to another branch -> `unknown`. Zero PRs, multiple PRs, or read failure -> `unknown`.
- `spec`: snapshot of the original Spec acceptance/closeout comment (see division of responsibility above). The script reads back the comment; if it belongs to this Spec Issue, take the snapshot verdict (`source` = comment URL, event time = `null`, because comments may be written retroactively so `createdAt` does not prove acceptance time). Consequently, even when confirmed delivered via this adapter, do not infer delivery week: preserve existing placement and report `delivery_time_unverifiable`. Missing snapshot, unreadable comment, or comment on another Issue -> `unknown`.

SHAs/timestamps inside comment bodies and commit dates are not valid evidence. Read failures (including `permission_denied`) set only that condition to `unknown` with the cause in `reason`. The maintenance entry reads parent evidence once per MMF through this formula; tickets inherit the parent verdict.

## Cross-Week Carryover

Parent formal delivery verdict determines placement for the entire MMF:

| Delivery Verdict | Placement | Action |
| --- | --- | --- |
| `not_delivered` or `unknown` | Move into current-week Cycle | `carry` if previously in a past Cycle, else `include` |
| `delivered`, `effectiveAt` >= current week start (e.g., Mon 00:30) | Keep in or move into current week | Same as above |
| `delivered`, `effectiveAt` < current week start | Must not be in current week: set `cycle=null` if in current week and Read-Back; leave past-week placement untouched | `not_carry` |
| `delivered`, `effectiveAt = null` | Keep existing placement, do not write, report `delivery_time_unverifiable` | `unchanged`, `write: unknown` |

Attach `workflow_drift` for the original owner when a parent is Done but undelivered, or Started but already delivered. When the parent was delivered before this week, remove all unfinished tickets (including unstarted) from the current-week Cycle with it. Removal is evaluated independently of inclusion: even if the parent is not in the previous or current Cycle and the MMF is otherwise irrelevant, if any unfinished ticket sits in the current Cycle, read parent evidence once and clear those tickets if delivered before this week without including or writing the parent. For any other verdict (including `Unknown` or missing timestamp), do not write, preserve placement, report per the table and evidence rules, and attach `workflow_drift` to still-in-progress tickets. Placement always follows the table without changing workflow status. Never duplicate, reopen, or move completed tickets. Treat future-Cycle items as scheduled by others; include in-progress items from earlier Cycles per rule 4; carry unstarted past-Cycle items only when the MMF is already relevant.

## Exclusion and Restoration

Exclusions live solely in Linear as the dedicated exclusion label on Issues. Never store a local per-item copy, so exclusions persist across runs and processes until restored by the user.

1. `exclude` and `restore` accept only verified MMF parents or tickets. Out-of-scope IDs report `scope_invalid` and unverified identities report `identity_unverifiable` with zero writes. If an ID appears in both lists, apply `exclude` and report `pick_conflict` (informational code).
2. Process explicit selections before planning remaining items. Pre-Read, incrementally patch, and Read-Back each selection:
   - `exclude`: add the marker. If unfinished and in the current Cycle, also set `cycle = null`; if outside the current week or already completed, add the marker only and leave placement untouched.
   - `restore`: remove the marker from the target only without submitting `cycle`. Subsequent planning re-evaluates placement by current identity, status, and formal delivery without forcing inclusion.
   - Already-conforming selections record `unchanged` with zero mutations and no duplicate labels.
3. Marker Boundaries:
   - A marked parent excludes the entire MMF; verified child tickets (including newly created ones) inherit exclusion without copying the label onto children.
   - A marked child ticket excludes only itself, not siblings or the parent.
   - Restoring a parent does not clear a child's own marker; restoring a child does not bypass a parent's marker.
4. Every maintenance run clears excluded, unfinished items that appear in the current Cycle (action `exclude`), leaving completed or non-current-week items untouched.
5. If native auto-assignment overrides clearing the Cycle, report `native_assignment_conflict`: retain the marker, leave status untouched, and do not claim success. The next run will detect and correct it again; M1 does not promise the platform will never re-add it.
6. Selections not confirmed by Read-Back do not enter the inclusion plan; if a parent is unresolved, hold the entire MMF for this run. On the next run, Read-Back first and mark already-effective changes `unchanged` without replay.

## Current-Week Maintenance Boundaries

The current-week script never modifies team config, creates Cycles or labels, or alters workflow states, other labels, or other fields. Native configuration and scheduling Boundaries for future planning belong to that entry point. Neither entry archives, closes, or reopens Issues, nor pushes, merges, or deploys; Cycle results never gate development, dispatch, budgets, or recovery.
