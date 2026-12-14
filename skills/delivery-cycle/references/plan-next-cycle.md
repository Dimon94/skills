# Plan Future Cycle

Entry: invoked when the user schedules next week or a specified future week. Full scheduling covers Cycle name, goal description, and selected Issue placement; proposal-only requests stop at read-only candidates. Reuse team, goal, and write authorizations already confirmed in this session, completing missing steps without re-asking one by one. This skill never dispatches development; existing automated scheduling continues unchanged.

## 1. Bind Scope and Target Week

Read the real current time and compute next Monday 00:00 to the following Monday 00:00 in `Asia/Shanghai` (or use the user-specified week with explicit absolute dates). Resolve Team, Project, and Cycle IDs via official Linear MCP with full pagination; when only a Team is given, cover all projects in that Team instead of picking one arbitrarily. Each Team uses its own Cycle shared across its projects.

Read back each Cycle's actual start and end timestamps and match existing Cycles strictly by target week. Reuse existing Cycles; matching names do not prove matching dates. A Sunday end date in the UI and Monday 00:00 in the API represent the same week.

Done when every Team has a target week, project scope, and target Cycle—or explicit missing-Cycle / config differences. `Upcoming` / `Planned` future Cycles are valid for planning.

## 2. Build Work Set and Goals

Read in-progress, in-review, and pending-acceptance Issues, plus parents, child tickets, dependencies, and delivery records for selected goals. Cross-check existing Cycle assignments and the dedicated exclusion label; parent markers inherit per `SKILL.md` (`Exclusion and Restoration`). Planning never creates an exclusion label; report honestly if unconfigured.

- Include in-progress work by default, even if it will not finish within the week. Selected next-week goals and their actionable child tickets may be scheduled ahead, including Backlog items; leave dependencies untouched—scheduling neither clears blockers nor authorizes starting work.
- Keep existing schedules on unselected unstarted siblings; never add completed or canceled items to a future week. Each Issue belongs to at most one Cycle: list work already in the current week as carryover candidates while preserving current-week history so the current-week maintenance entry evaluates it in the new week; also preserve items scheduled in other weeks. Move them early only when the user explicitly reschedules them.
- Verify MMF identity from original Specs, bodies, and parent-child links—titles or nesting alone do not prove identity. Script-parsing gaps such as numbered headings do not alter original Specs; native planning may schedule verified contracts while reporting script gaps separately. Standalone bugs and research may be scheduled as work items, but unverified MMF identity does not count toward formal delivery. Keep Epics as cross-Cycle overviews; schedule test fixtures only within explicit test scope.
- Form goals per Team while allocating review and acceptance bandwidth jointly; prioritizing focus goals does not replace the full in-progress work set. Record reasons for goal adjustments, and continue unfinished work on existing Issues, branches, and worktrees. Formal delivery still uses the single formula in `SKILL.md` (`Formal Delivery`).

Done when each candidate has a real ID, source, target week, and inclusion rationale, with work-item counts separated from MMF counts. Read-only requests deliver the proposal and pending changes here.

## 3. Prepare Native Cycle

Within authorized scope, verify 1-week duration, Monday start, `Asia/Shanghai` timezone, and 0 cooldown. Use native config/creation capabilities to supply the target Cycle; Linear owns team configuration. Modifying team config requires explicit authorization: when unauthorized, list exact differences and a change draft without bisecting biweekly Cycles or pre-labeling them as single-week, while continuing with other Teams.

Prefer official MCP. When MCP lacks config, naming, or description tools, use the signed-in Linear UI; block an action only on genuine capability/permission limits—never misreport a missing MCP tool as unsupported by Linear. When the target Cycle is missing, use native creation or auto-create settings within existing authorization rather than building a separate Cycle engine.

Format new names as `YYYY-MM-DD｜<cycle theme>` derived from the round's selected goals; preserve existing custom names and valid goals, updating incrementally for new decisions. Organize descriptions and chat output per [Cycle Presentation](cycle-presentation.md). Read-Back config, name, and full description after saving, trimming any truncated text to form limits.

Done when target Cycle boundaries, name, and description are persisted and Read-Back verified, and any unauthorized/blocked changes are tracked separately without blocking permitted work.

## 4. Schedule Issues Ahead

Skip this step for read-only proposals or Teams with unverified Cycles. For full scheduling, assign each selected Issue to the target Cycle's real ID via `save_issue {id, cycle}`; never bypass the current-week CLI's time gate or spoof future clocks.

Before each write, Pre-Read scope, status, exclusion marker, and current Cycle; skip if already in the target Cycle, and preserve state if completed/canceled or newly conflicted. Submit only ID and Cycle—never dependencies, labels, description, or workflow fields. Read-Back Cycle membership and original fields after writing; never treat a save response or HTTP status as completion proof.

**`Backlog -> Todo` is native Linear scheduling behavior.** Accept and report it within authorized scheduling; never set `In Progress` or dispatch development. Reverting `Todo` back to `Backlog` clears the Cycle, so never toggle status to fake scheduling. For any other status change, check latest facts/history first to preserve concurrent development progress rather than rolling back to a stale snapshot.

If the first Read-Back fails to confirm, re-read before deciding; if still mismatched or unreadable, record `unknown`/`failed` alongside already-succeeded items. Retries read current placement first and write only unlanded items without rolling back confirmed ones.

Done when every selected Issue is in the target Cycle or has a concrete reason for retention, failure, or `unknown`, with native status transitions listed separately.

## 5. Verify Full-Week Results

List Issues for each target Cycle with full pagination and check for omissions against the selected set; expand parent-child items while deduplicating formal delivery by MMF. Leave pre-existing unselected Cycle members untouched. Report Cycle URLs, dates, goals, scheduled Issue counts, native status transitions, and remaining gaps.

Full scheduling succeeds only with Read-Back evidence for both Cycle preparation and Issue placement—naming, describing, or listing candidates alone is insufficient. Separate advance scheduling from live operational acceptance: native scheduling success does not prove current-week scripts, cross-week carryover, or formal delivery are accepted. Report every gap by actual cause; never defer executable preparation just because the Cycle has not started.
