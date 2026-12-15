---
name: to-tickets
description: 把一个 MMF 的 Spec 切成 MR 分支内可并发开发的 ticket：合同票先冻结 Interface，行为票按 T/R 唯一归属切分，脚本核对覆盖与依赖图后经用户裁决发布；也用于审查现有拆票。用于用户显式调用 /to-tickets 或 $to-tickets。
disable-model-invocation: true
---

# To Tickets

Input is an MMF contract (from `to-mmf`) plus the settled skeleton prototype / architectural boundaries. Output is a set of tickets sliced along real file and Module boundaries that together implement the MMF, run concurrently by Wave, and are roughly uniform in size. Tickets are work boundaries inside the MMF's MR branch; the entire MMF preserves `1 MMF = 1 MR`—one independent verification, one merge, one release.

**Just-in-time decomposition and tree-mutation authority**:
- **Skeleton first, split second (Just-in-Time Decomposition)**: Once an MMF enters the execution plane, settle its shape with `architect` and a skeleton prototype first; **skip sub-ticket splitting for any MMF that a single serial lane can finish within context**, delivering directly via small verifiable commits on the MMF's MR branch.
- **When to split**: Invoke this Skill only after the skeleton settles and you confirm multiple **Write-Set Disjoint** parallel slices or a long-horizon relay, splitting along real file/Module boundaries and writing back to Linear so pre-work guesswork never produces stale tickets.
- **Linear tree mutation authority**: Only the **Coordinator or a human** may create, re-slice, or adjust the Epic/MMF/ticket tree in Linear. Sub-executors must never mutate the Linear tree directly; if an MMF boundary is wrong or needs re-slicing, stop and hand back to the Coordinator (reversible re-slice) or a human (scope change).

**Exception mode**: When the user has reviewed this MMF's ticket count and total split signals, confirmed it cannot be cut into smaller MMFs, and still wants per-ticket merges, read [Exception Mode](references/release-per-ticket.md) in full—it layers additions on top of this file.

## Vocabulary

- **Contract Ticket**: The sole ticket in Wave 1. Freezes only the minimal signatures needed to remove false cross-ticket dependencies, shared write targets and their variants (enums, registries, route tables, config keys, migration numbers), scenario index, and stubs + minimal fixtures on public Seams proving signatures are callable; rules `R` that must be honored go in `Respects`. Keep the Contract Ticket lean—never stuff single-ticket private details into Wave 1.
- **Behavior ticket**: Owns a set of `T`/`R` and delivers one verifiable outcome ("who · from which entry point · does what · sees what") along deep Modules and public Seams.
- **Structure ticket**: Changes structure only with unchanged behavior (e.g., deepening an existing shallow Module) to serve the behavior ticket immediately following it. **Spike**: produces an answer rather than production code.
- **Owns / Respects**: Every `T` and `R` in the Spec is `Owns`-assigned to exactly one `behavior` ticket that implements it; rules a ticket must obey without implementing go in `Respects` and do not count as coverage. An `R`'s owner is the ticket implementing its mechanism (matching the Spec Module's `Owns:` line).
- **Wave / Critical path**: Layers and longest chain in the dependency graph. Tickets in the same Wave satisfy Write-Set Disjointness and run in parallel; the critical path sets the MMF's shortest delivery time.

## Slicing

Evaluate the input and whether splitting is needed first:
- If the input can be cut into two halves that can each ship independently and be useful on their own, it is more than one MMF: stop and return `NEXT: to-epic <reason>` to the caller (when invoked standalone, ask the user to run `/to-epic`), listing MMF candidates.
- If the skeleton is settled and **a single serial lane can complete it within context with no parallel speedup or long-horizon relay needed**: waive sub-ticket splitting, record one sentence of rationale, and return directly to MMF implementation (`implement`) without creating a redundant child ticket in Linear.
- When parallel slices or multi-cycle relay are confirmed, split just-in-time along settled real boundaries as follows:

1. **Read the Spec and settled skeleton.** If given an Issue, read its full body and comments. List all `Done Means`, `T`, `R`, User Story numbers (if any), and scenario IDs. Read each scenario's precondition, action, full expected outcome, and public entry point; locate `codebase-design/SKILL.md` in the runtime directory and inherit the deep Modules, narrow Interfaces, Seams, and state owners (`Owns:`, `Interface`, `Ensures`) settled by the Spec and skeleton prototype. Read relevant code using the target project's vocabulary to verify real coordinates of every Interface and shared write target. Exit criteria: every ID, Module, Interface, and Seam has coordinates or is marked `Unknown`.

   Only when the Spec's Dependencies contain a `Preview:` dual-lock line, verify the confirmed dual-lock against the raw GraphQL Spec body per [spec-preview changes](../spec-preview/SKILL.md#changes) and assign every returned change item to a ticket; Elastic Specs without dual-lock skip this step.

2. **Cut the Contract Ticket.** Pull forward into the Contract Ticket only the minimal Interfaces, shared write targets, scenario index, and minimal public-Seam fixtures needed to eliminate false cross-ticket dependencies; concrete business assertions belong to the owning behavior tickets on those Seams. Keep the Contract Ticket lean so Wave 1 does not bloat serially. Acceptance: compiles cleanly, stubs are callable, and fixtures run and fail red on unimplemented behaviors. Skip the Contract Ticket when there is no shared cross-ticket shape. If an Interface shape or technical feasibility is unknown, cut a spike first. Exit criteria: every cross-ticket Interface and shared write target needed by downstream behavior tickets is in the Contract Ticket, or its exclusion is explicitly justified.
3. **Cut behavior tickets.** Group `T` with high cohesion and low coupling along the Spec's goal-aligned deep Modules and public Seams, one ticket per group: each ticket encapsulates its deep Module's implementation decisions without slicing through a deep Module's internals just for parallelism; merge small behaviors sharing the same deep Module Working Set when the merged ticket stays under the split threshold and does not lengthen the critical path. Assign each `R` to the ticket implementing its mechanism and put `Respects` on other tickets; every User Story maps to at least one ticket. Use [Splitting Patterns](references/splitting-patterns.md), prioritizing mandatory rules and highest-value paths. If a ticket needs an existing Module deepened first to keep the change small, place a structure ticket ahead of it; when replacing an internal Interface with no external callers, read `principle-migrate-callers-then-delete-legacy-apis/SKILL.md` in full from the runtime directory and include both migration and deletion in this MMF. Never create "integration", "wiring", or "regression" tickets—full acceptance is the MR's `code-review` Independent Verifier pass. Assign any `R` requiring human sign-off to one behavior ticket. Exit criteria: every behavior ticket passes the Slice Checks below.
4. **Wire dependency edges.** Allow only two edge kinds: depending on the Contract Ticket, or requiring another ticket's delivered behavior to verify this ticket's acceptance (e.g., cannot verify turns without sessions). Do not add edges merely for calling an Interface (already frozen in the Contract Ticket) or touching the same Module/file. Every Wave must satisfy Write-Set Disjointness (when the target repo has `.ael/`, verify Write-Set Disjointness against `Component.owns` globs rather than guessing file overlap): if two tickets still write the same shared target, pull that shared part into the Contract Ticket first; if a single writer is a genuine Invariant, read `principle-separate-before-serializing-shared-state/SKILL.md` in full from the runtime directory before deciding to add an edge or merge, and state the Invariant. Schedule Waves to shorten the critical path; do not shred non-critical paths into tiny tickets. Exit criteria: every edge names the behavior or contract it depends on, and every Wave satisfies Write-Set Disjointness.
5. **Size tickets.** Invoke `ticket-sizing` using each ticket's Working Set to compute per-ticket split signals, ticket count, and MMF total; split tickets above the threshold along public Seams and independent acceptance boundaries, and merge adjacent small tickets sharing the same deep Module Working Set with no critical-path speedup. Merge any behavior ticket owning zero `T`/`R` into an adjacent ticket. Keep split signals on the planning side only. Exit criteria: every ticket has a split signal and zero empty behavior tickets exist.
6. **Check.** Write the ticket draft in the format below to a planning location unreadable by execution agents (outside the target project repo, or a designated planning artifact path unreferenced by tickets).

   ```bash
   # Elastic Spec (no Preview dual-lock):
   node <this-skill-dir>/scripts/check-tickets.js --require-scenarios <spec.md> <tickets.md>
   # Spec with Preview dual-lock (verifies both locked plan and confirmed Spec source):
   node <this-skill-dir>/scripts/check-tickets.js --require-scenarios --preview <plan-vN.json> --confirmed <spec-draft-vN.md> <spec.md> <tickets.md>
   ```

   Fix every `error` before continuing. Address every `overlap` warning: pull shared parts into the Contract Ticket or state why merge-conflict risk is accepted. Then perform per-scenario semantic reconciliation: read the Spec's Given / When / Then, relevant `Ensures`, and the ticket's acceptance criteria side by side, pointing to the exact ticket sentence that rejects any implementation missing that outcome. Return tickets with omissions or weakened assertions under their original ticket ID; escalate expectation changes to the requirement author. Exit criteria: zero `error`, every original outcome verifiable on its owning ticket, and `waves` plus `critical-path` recorded.
7. **Return the plan.** Summarize the slice table, Waves, critical path, `ticket-sizing` results, and draft coordinates. Under `planning_mode: auto`, re-slice non-conforming tickets within original Spec scope and re-pass Step 6, returning rationale, changes, and evidence coordinates. Return `NEXT: to-epic` with candidates and user outcomes if multiple independently shippable MMFs emerge. When invoked standalone or under manual plan-review contracts, present the slicing recommendation for user review. Return `NEXT: blocked-human` when business expectations must change, unauthorized exception mode is needed, or business decisions are missing. Proceed to Step 8 only after receiving a publish Action or explicit user publish authorization.

| Ticket | Wave | Kind | Owns | Respects | Stories | Verifiable Outcome | Blocked by (Behavior or Contract) |
| --- | --- | --- | --- | --- | --- | --- | --- |

8. **Publish and Read-Back (Coordinator or human only).** Executed by the Coordinator (once approved) or a human to the target project's configured tracker; sub-executors must never write to the Linear tree directly. Publish in Wave order (dependencies first), replacing local draft IDs with tracker IDs. Set each ticket as a child Issue of the Spec with native blocking relations while preserving the body's `Blocked by:` line (read by dispatchers). Apply the `ready-for-agent` label by default. Do not close or modify the Spec Issue. After publishing, Read-Back every ticket's parent-child relation, blocking relations, and body, and rerun Step 6's script and semantic reconciliation on the read-back bodies. Remote writes require explicit user authorization. Exit criteria: read-back matches the approved slice table with zero script `error`.

### Slice Checks

Verify every behavior ticket against all five items; re-slice if any fails:

1. **Deletion test**: Deleting this ticket causes a human-observable outcome to disappear.
2. **Verifiable**: Outcome is written as "who · entry point · does what · sees what" and can be verified standalone on the branch.
3. **One kind of change**: Separate structural changes from behavioral changes.
4. **Owned**: `Owns` lists at least one `T` or `R`.
5. **Architecture and locality**: Does not slice through the internals of a Spec-defined deep Module, verifies across a public Seam, and avoids redundant Working Set reloads within the same Module without speedup.

## Ticket Format

For scenario handoffs, Implementation Contracts, or slice-level evidence, read [Delivery Contract and Stop-Turn Example](references/delivery-contract.md).

In the draft, use one `## <local-id>: <title>` block per ticket; its body is the publish body and uses only `###` subsections. Place tracker fields strictly before the first `###`. Put `Scenarios`, `Interface`, and `Ensures` under `### What to build`, one per line. When a structure ticket, Contract Ticket, or spike has no behavioral scenarios, write `Scenarios: N/A (<concrete reason>)` and give the entry point checking structure preservation or contract callability. Field names may be written `**Blocked by**: 02` or `**Blocked by:** 02`.

Write `None` for `Blocked by` when unblocked; if a blocking ticket has not been created yet, write `Unknown (<reason>)`. The latter raises a warning, blocks dispatch of this ticket and its dependents, and excludes them from Waves and critical path; fill in the ticket ID once created and recheck.

`Parent` states the parent Issue reference and title so readers know which requirement this ticket belongs to without opening the parent; omit if the source is not an existing Issue.

`Preview` lists change-item IDs claimed by this ticket separated by commas or whitespace; omit if none.

```markdown
## 03: User stops a running turn and retains partial results
- Parent: <Spec Issue> (<Spec Title>)
- Repo: tiktok-ad-automation
- Kind: behavior
- Owns: T9
- Respects: R11
- Stories: 12, 13
- Modules: PiTurnRunner
- Preview: <change-item id list>
- Blocked by: 02

### What to build
- Scenarios: S1
- Interface: Turn detail `stop(turn: Turn): Turn` (Spec / Implementation Decisions).
- Ensures: Returns a stopped turn while retaining previously visible results.
- Scope: Handle running turns only; repeated stop belongs to an adjacent ticket.

### Acceptance criteria
- [ ] S1 (T9, R11): Given detail already displays the first segment, when the user clicks Stop in turn detail, reading back the same detail shows stopped status and still includes the first segment.

### Prereq check
Write executable check and expected evidence when depending on upstream capabilities; delete this section if none.
```

Copy `Repo` verbatim from the Spec's Dependencies `Repo:` line so dispatchers select the right repository.

Rules: never copy Spec prose, never write boilerplate paragraphs, never include file paths, never write token counts. When a prototype state machine, schema, or type shape is more precise than prose, inline only the decision-rich core and cite its source.

## Reviewing Existing Splits

Preserve original ticket IDs, ownership, dependencies, and claim status. Read legacy inputs via `check-tickets.js <spec.md> <tickets.md>` to recover the original dependency graph and ownership diagnostics; claimed tickets continue under their original Implementation Contract. Before replanning or dispatching, move any `T`/`R` owned by a non-behavior ticket onto the behavior ticket that implements it, moving rules the original ticket must obey into `Respects`. When scenarios, sources, or interfaces needed for new delegation are missing, return the original ticket ID, missing items, and owner to the Tech Lead; business expectations go back to the requirement author. For tickets that already have scenarios, still run Step 6's semantic reconciliation and slice checks per ticket. Key red flags: Wave 1 holds a single behavior-implementing skeleton ticket with everything hanging beneath it; Contract Ticket stuffed with single-ticket private details causing serial bloat; an `R` listed under multiple tickets with no unique owner; Wave violating Write-Set Disjointness (multiple tickets editing the same enum, registry, or entry point); slicing through a deep Module's internals or mixing deepening work into a behavior ticket; splitting small behaviors sharing one Working Set into fragments with no critical-path gain; "wiring", "integration", or "release" tickets; large blocks of Spec prose copied into tickets. Every finding points to a ticket ID and the failed check or script rule. For already-dispatched or claimed tickets, report recommendations only—do not rewrite them.
