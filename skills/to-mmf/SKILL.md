---
name: to-mmf
description: "判定正好一个 MMF 后整理并发布 Linear 薄合同：在 AEL 支持语言（TS/JS、Rust、Python、Go、C）且本机可用 `ael` 时默认接入 `.ael/` + `.ael/changes/<mmf>.k` 静态锚定，其余情况优雅降级为弹性 Spec。"
disable-model-invocation: true
---

This skill takes the current conversation context and codebase understanding and produces a spec. Do NOT interview the user; just synthesize what you already know.

**Code-first, AEL-backed & remote-ledger principle**: A Linear MMF Issue is a thin coordination record for humans—never write static Markdown Spec/Plan files into the target repository. For agents, **actual code, executable acceptance tests, and `.ael/` static bindings are the sole local contract**; when remote prose conflicts with verified live code, treat code as truth and update the remote Issue.

**Capability-based routing (AEL vs. Elastic fallback)**:
- **AEL-backed thin MMF (default for supported stacks)**: When the target repo uses an AEL-supported language (TypeScript/JavaScript, Rust, Python, Go, or C) and the `ael` CLI is installed locally, initialize minimal `.ael/` public boundaries via `ael setup` if absent, declare `AEL: .ael/changes/<mmf>.k` (or `AEL: .ael/`) in `## Dependencies`, and keep component boundaries, invariants, `Decision.rejected_alternatives`, and BDD `impl.Bind.verified_by` anchors inside `.ael/` + `.ael/changes/<mmf>.k` verified offline by `ael check`. The Linear Issue stays ultra-thin (`## Problem Statement`, `## Done Means`, `## Dependencies` with `UI:` and `AEL:`), omitting prose `## Business Flow` and `## Testing Decisions`.
- **Graceful Elastic fallback**: When the target repo uses an unsupported language (such as Swift or prose-only repos) or `ael` is unavailable locally, fall back seamlessly to an Elastic Spec in Linear (`## Problem Statement`, `## Done Means`, `## Testing Decisions`, `## Dependencies` with `UI:`) paired with code-native types and executable tests.

## Process

1. Explore the repo to understand the current state of the codebase, if you haven't already. Use the project's domain glossary vocabulary throughout the spec, and treat live code, tests, and Architectural Fitness Functions as ground truth (never write standalone ADR files; record irreducible Design Rationale in Commit-Level Rationale or the remote Linear Issue). Locate and read `codebase-design/SKILL.md` in full from the runtime directory, and evaluate touched Modules, Interfaces, Depth, and Seams against project goals (including parent Epic goals and system direction); when dependencies are missing, name the paths and affected decisions and mark the Spec unready. When the MMF comes from an Epic, read back confirmed scope, decisions, `Blocked by`, and downstream candidates via the Epic Issue link and MMF ID, and carry them into the Spec. Check for an existing published Spec with the same ID first and reuse its coordinates if found. Creating a new Spec under an Epic is dispatched as a unique work item by the delivery coordinator holding the Epic claim. When the user supplies an Epic and MMF directly, resume from that Epic's delivery entry point using the same claim and dependency gate.

2. **Classify the MMF.** A Spec describes one MMF—the unit of acceptance, merge, and release, mapping to one MR. Answer two questions: if split in half, is there a cut where each half can ship independently and be useful on its own; and can the whole ship independently and be useful on its own? Pick one outcome:
   - Splittable -> multiple MMFs: stop and return `NEXT: to-epic <reason>` to the caller (when invoked standalone, ask the user to run `/to-epic`), listing the identified MMF candidates and their user outcomes.
   - Indivisible, and ships usefully as a whole -> exactly one MMF: continue.
   - Cannot ship usefully on its own -> less than one MMF: stop and return `NEXT: blocked-human <reason>` to the caller, explaining it is a ticket inside some MMF and naming that MMF (or `Unknown` if unclear).
   Exit criteria: one of the three outcomes selected, with explicit answers and rationale for both questions.

3. **Select optional heavy attachments on demand** (per the **Elastic Spec** principle—never impose documentation or preview tax on pure engineering MMFs or MMFs with objective completion predicates):
   - **Always required**: problem and goal (`## Problem Statement`), executable completion predicate (`## Done Means`, at least one `done means ...`), dependencies/repo ownership (`## Dependencies` with `UI:` gate), plus either `AEL: .ael/changes/<mmf>.k` (in AEL-backed thin mode, where boundaries and BDD `verified_by` anchors live in `.ael/`) OR public-entry **BDD Scenarios** (`## Testing Decisions`, in Elastic fallback mode).
   - **Optional `## Business Flow` + `/statechart`**: Attach a state diagram only when behavioral state persists across steps or time, or involves failure retries, approvals, cancellation, or irreversible side effects; otherwise omit this section (legacy 9-section Specs may write `N/A` with rationale). When TLA+ scope applies, model states and rules `R` in TLA+ (one `INVARIANT` per `R`; action set must include external actors mutating shared state between any steps) and ask the user to run `/statechart`: replace hand-drawn diagrams with the generated diagram, and for every violation trace either fix the design or add it as a `Testing Decisions` scenario.
   - **Optional Decision Table**: Attach a Decision Table and Bounded Exhaustive Checking after the `## Testing Decisions` scenario table only when a rule's outcome depends on multi-dimensional input combinations.
   - **UI prototype and visual confirmation gate (explicitly declared on every Elastic Spec)**: Every Elastic Spec must declare UI scope in `## Dependencies`—either `UI: none` (for pure backend, CLI, protocol, or refactor MMFs) or a confirmed visual lock (`Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>` or `UI: confirmed <ref> sha256:<64-hex>`). When the MMF includes any UI change (views, pages, console panels, layouts, or interactive components), read or initialize `DESIGN.md` via [atelier](../atelier/SKILL.md), build structural variants per [prototype/UI.md](../prototype/UI.md), and confirm the visual baseline via `smyw` before publish (`check-mmf.js` fails closed if `UI:` is omitted or if `UI: none` conflicts with UI deliverables in the Spec body).
   - **Optional Performance Verification**: Attach only when latency, throughput, memory, or cost regressions matter for this MMF; add a Perf predicate under `## Done Means` naming the metric, probe command, trunk baseline measured first, and failing threshold.

   TLA+ applicability (**evaluate per rule `R` individually**, never blanket per feature; model only when all three hold):
   - Correctness depends on step ordering: 2+ actors or processes interleave, or failure/retry/timeout/crash-recovery allows reaching the same state via different orders.
   - Violation severity is P0/P1: duplicate side effects, lost or stuck state, irreversible miswrite.
   - State space is exhaustively checkable within small bounds (a few values per variable, a few steps), and modeling cost is at most 3x one review round.

   Not applicable: single-step input classification (use Decision Table), UI layout and copy, linear single-path flows, numerical/algorithmic correctness (use property tests), pure CRUD.

4. Write business decisions as independently sourced Given / When / Then scenarios per [bdd](../bdd/SKILL.md). Cover every `T`/`R` plus decided failure, retry, and cross-step Invariants. A single scenario may cover both transitions and rules. Select checks on public Seams that observe all outcomes, stating rationale for reusing, strengthening, or deferring decisions.

Prefer reusing still-applicable testing decisions from the Issue. When the caller passes `planning_mode: auto`, pick Seams that observe full outcomes from independent business expectations and public entry points, record the choice, rationale, and evidence coordinates, and continue; for Type 2 reversible design forks within Epic boundaries or Epic design alignment with the Coordinator, return `NEXT: coordinator-review <items-to-decide-or-align>` rather than blocking a human; return `NEXT: blocked-human <open-decisions>` only for Type 1 irreversible decisions, items exceeding approved Epic boundaries, or conflicting business expectations with no Coordinator. When invoked standalone or under manual plan-review contracts, obtain user confirmation whenever applicable confirmations are missing.

`NEXT:` is the cross-host continuation signal. When a lane registered by T3 Code Autopilot needs Coordinator handling, submit via `ap handoff` per [Handoff to Coordinator](../t3code-autopilot/SKILL.md#handoff-to-coordinator): use `coordinator-review` for alignment, `spec_signoff` with `--preview` for preview sign-off, and `blocked` (stating the matching `NEXT:` in the summary) for parent-level blocks or returning to Epic re-slicing.

5. **Lock the shape**: When an approach fork is empirically decidable, run `prototype` first and record the verdict and evidence in Implementation Decisions rather than proposing abstract options for review. Design or deepen touched Modules per `codebase-design` anchored to project goals: prefer reusing or deepening existing Modules, internalize complexity inside deep Modules, keep Interfaces small, and maintain real Seams satisfying the dual-Adapter rule. When creating or modifying Modules, run `architect` and record chosen signatures, state ownership, and goal-aligned tradeoffs in Implementation Decisions. Exit criteria: every Business Flow state names its owner Module in one line, and every new or modified Module states its Depth, Seam, and reuse/deepen or deletion-test conclusion.

6. Write the MMF contract using the template below (validated as AEL-backed thin MMF when `## Done Means` + `AEL:` are present, Elastic Spec when `## Done Means` is present without `AEL:`, and legacy 9-section Spec otherwise). Check item by item before publishing:
   - AEL-backed thin MMF requires `## Problem Statement`, `## Done Means`, and `## Dependencies` (`Repo:`, `AEL: .ael/changes/<mmf>.k` or `.ael/`, `UI:`, `Blocked by:`, `Blocks:`; plus `Epic:` and `MMF:` under an Epic). Elastic fallback also requires `## Testing Decisions` (BDD scenario table). Do not put concrete source code file paths in the Linear body.
   - If optional `## Business Flow` (with `T`/`R` and states) is included, every `T`, `R`, and state must have a unique `Owns:` owner and every `T`/`R` must be covered in `## Testing Decisions`. Fill gaps first; if unfillable, write `Unknown` and name the impact.
   - Pipe the draft body via stdin to `node scripts/check-mmf.js --require-scenarios`. The script auto-detects AEL-backed thin mode vs. Elastic mode vs. legacy 9-section mode and checks sections, completion predicates, Dependencies, UI gate declaration (`UI: none` vs. confirmed `Preview:` / `UI: confirmed ... sha256:...` lock and body conflict detection), unique `T`/`R`/state ownership (if present), scenario table columns/coverage (when required or present), and forbidden source file paths; fix every error and rerun until it prints `ok`.
   - **UI preview and confirmation (mandatory when the MMF includes UI changes; declare `UI: none` to skip)**:
     - Prototype + `smyw` confirmation: read the project's `DESIGN.md` (or initialize it via [atelier](../atelier/SKILL.md) if absent or lacking Design Intent), build real-context variants via [prototype/UI.md](../prototype/UI.md), confirm the visual baseline in `smyw`, and record `UI: confirmed <ref> sha256:<64-hex>` in `## Dependencies`.
     - Compatibility dual-lock preview (when using `spec-preview`): from the target project root, run the `init` / `build` / `confirm` flow of [spec-preview Contract Script](../spec-preview/spec-preview.mjs) with Node.js, launch `smyw` to obtain confirmation, insert the `Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>` dual-lock line, and verify `node scripts/check-mmf.js --require-scenarios --require-preview` outputs `ok`; after confirmation, optionally trigger `corpus` non-blockingly for retrospective learning (never block publish, never call `refresh-design` to overwrite `DESIGN.md`). Under `planning_mode: auto` with a Coordinator, return `NEXT: spec_signoff <verified-live-url>` while awaiting preview confirmation.
   - **Publish and Read-Back**: Publish the body to the MMF Issue and apply the `ready-for-agent` label. For MMFs under an Epic, write `Epic: <URL>` and `MMF: <id>` in Dependencies at creation time and set the tracker's native parent to that Epic in the same create call (body links only create `related`, not parent-child; never defer parent assignment to the coordinator). Under compatibility dual-lock, once you have the MMF ID, run `rekey <repo> <draft-id> <repo> <spec-id>`. Read back the raw Markdown `description` via tracker GraphQL (for Linear, run `node skills/t3code-autopilot/scripts/dev-dispatch.js <ISSUE_KEY>`, which reads macOS Keychain `refresh-linear-api-key`) and save it to a file, along with native parent, identity fields, and known Map links (use raw GraphQL only—MCP rendered output rewrites references). Pipe the read-back body to `node scripts/check-mmf.js --require-scenarios --parent <readback-parent>` (pass `''` if parent is empty; append `--require-preview` and verify confirmed source per [spec-preview changes](../spec-preview/SKILL.md#changes) when a `Preview:` lock line is present). Publishing is complete only when this passes; on any failure, stop at publish, fix the error, and re-read back. Return published coordinates and pending relations to the coordinator so it updates the Epic body and cross-MMF relations.

When reviewing legacy 9-section Specs, continue reading with `node scripts/check-mmf.js` (non-breaking); before preparing new tickets, return missing scenarios or Independent Oracles to the requirement author.

<spec-template>

## Problem Statement

The user's problem and the goal this MMF achieves (from the user/caller perspective; no internal file paths).

## Done Means

At least one executable completion predicate specifying how a machine or public entry point verifies this MMF is done:

- `done means ...` (specify runnable check, public entry-point readback, and expected outcome)

## Business Flow

(**Optional section**; omit when there is no cross-step state persistence, failure retry, cancellation, or irreversible side effect. When present, draw the state diagram and rules as shown below.)

<business-flow-example>

```mermaid
stateDiagram-v2
  state "Unpaid" as unpaid
  state "Paid" as paid
  state "Refunded" as refunded
  [*] --> unpaid
  unpaid --> paid: T1 payment succeeded
  paid --> refunded: T2 refund completed
```

- R1: A single order can be refunded at most once

Unlisted transitions are forbidden. Every `T` and `R` is an MR acceptance item for this MMF.

</business-flow-example>

- Use business terms the reader sees or cares about for states and arrows; keep code and variable names for Implementation Decisions.
- Write arrows as `T<n> event [guard]`, giving failures, cancellations, and retries their own arrows. Write rules as `R<n>` for invariants that must always hold.
- Define states and transitions only here; User Stories explain why these behaviors are needed.
- Keep arrows around ~20. If exceeded, merge states the reader does not distinguish; if still unclear, this is more than one MMF—stop and return `NEXT: to-epic <reason>` to re-slice (when invoked standalone, ask the user to run `/to-epic`).

## User Stories

List only stories that explain user motivation for this MMF. Number each story for ticket reference.

1. As an <actor>, I want a <feature>, so that <benefit>

<user-story-example>
1. As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
</user-story-example>

Keep transitions, retries, and Invariants in Business Flow, and concrete examples in Testing Decisions.

## Implementation Decisions

A list of implementation decisions that were made. This can include:

- The modules that will be built/modified
- The interfaces of those modules that will be modified
- Technical clarifications from the developer
- Architectural decisions
- Schema changes
- API contracts
- Specific interactions

Use `codebase-design` terms and anchor design choices to the project goal. For each Module built or modified, state:

- Which `T`, `R`, and Business Flow states it owns, on one `Owns:` line (omit when Business Flow is `N/A`). Use diagram state IDs. When one `R` requires multiple Modules to uphold together, add `Participants:` under the owner listing the other Modules, and have each participant back-reference the `R` ID in the relevant signature's `Ensures:`.
- Its Interface, written as code: write types and function signatures in the target project's language with empty bodies. For signatures where getting it wrong breaks `T`, `R`, or callers, add `Ensures:` below listing return guarantees, error modes, and ordering constraints; give remaining signatures a one-line note only.
- Its Seam: reuse an existing one first; justify a new one by the Adapter rule in `codebase-design`.
- How this shape serves the project goal: reusing or deepening an existing Module, or passing the deletion test for a new Module.
- Its data shape decision, when the requirement would add one more branch to an existing if/else or switch chain, or a second flag that must stay in sync with an existing one: read `principle-model-the-domain` and `principle-redesign-from-first-principles` in full from the runtime skill directory, then record the changed shape or why the branch stays.

Write only the interface code needed to constrain implementation; keep it short.

Do NOT include specific file paths. They may end up being outdated very quickly.

If a prototype produced a snippet that encodes a decision more precisely than a signature can (state machine, reducer, schema), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

## Testing Decisions

Write each scenario per [the scenario table and stop-turn example](../to-tickets/references/delivery-contract.md) using columns `id | covers | given | when | then | source | seam`. Use stable IDs like `S1`, `S2`; `covers` lists Business Flow `T`/`R` (or `N/A` when Business Flow is `N/A`). `then` specifies all observable outcomes and relevant Interface `Ensures`. `source` locates the Independent Oracle; `seam` names the public action and readback entry point.

When a rule `R`'s outcome depends on multi-dimensional input combinations (free-text formats, missing/conflicting/corrupt evidence, nested or colliding paths), add a Decision Table after the scenario table: list every outcome-affecting dimension and its values (probing systematically for missing required fields, missing vs. zero/empty distinction, literal shape vs. decoded type, filesystem object types like file/dir/symlink, and live facts vs. registered identity mismatch), with one row per equivalence class, expected output, violation severity (`P1`/`P2`), and a conservative fallback row for incomplete evidence. Mark undecided rows `Unknown` for user ruling (defaulting to `P1` when violation impact is P1). Scenarios cover representative rows; the Decision Table governs all rows. For any `R` with a Decision Table, specify Bounded Exhaustive Checking: write an independent Test Oracle from the table and run differential checks against the implementation across all combinations. Division of labor: Decision Tables govern single-instant input combinations; step ordering, interleaving, or retries belong to Business Flow's TLA+ model checked via `/statechart`.

After the table, specify each scenario's check and selection rationale, verifying it observes every outcome and rejects Invariant violations:
- For any `R` involving money, concurrency, duplicated side effects, or irreversible steps: name the project's `formal-verify-*` skill that checks it, or note the need to generate one with `create-formal-verification-skill`.
- When the project has `verify-*`, map each `T` to its end-to-end journey check.
- Combine all three into a Traceability Matrix: one row per `T`/`R` stating the check or why none exists. Each verification skill's Coverage Record must include machine-readable `coverage.json` (`fingerprint`, `covers`, `run`, `pass`, with in-repo support files listed in `harness`) so the orchestrator can derive Required Checks.

## Dependencies

Blocking edges between this MMF and other MMFs or external prerequisites. When coming from an Epic, write `Epic: <URL>` and `MMF: <id>` first, then record relevant Epic dependencies and unblock evidence. For standalone MMFs, write `None` plus one sentence of rationale.

- `Repo:` The Git repository directory name where this MMF's code lives (e.g., `tiktok-ad-automation`) so dispatchers know whether cross-repo routing is needed. If one MMF spans two repos, stop and return `NEXT: to-epic <reason>` to split by repo (when invoked standalone, ask the user to run `/to-epic`).
- `AEL:` (When using AEL-backed thin mode) Path to the repo's change overlay or `.ael/` root (e.g., `.ael/changes/mmf-1.k` or `.ael/`). Presence of `AEL:` enables thin Linear mode where boundaries, invariants, and BDD `verified_by` anchors are verified offline by `ael check`.
- `UI:` Required on Elastic Specs and AEL-backed thin MMFs—write `none` (with brief rationale) for non-UI MMFs, or `confirmed <ref> sha256:<64-hex>` after `smyw` confirmation (may be omitted when a valid `Preview:` dual-lock line is present).
- `Preview:` (Optional) Under compatibility dual-lock preview, copy the lock line emitted by `confirm` verbatim; omit when there are no UI changes or `UI: confirmed ...` is used instead.
- `Blocked by:` Per prerequisite (MMF or Spec link, external capability), state type, depended Interface/capability/feedback, and unblock evidence. Type is **Start** (cannot start until prerequisite delivers) or **Ship** (Interface aligned, parallel dev allowed, acceptance and release wait for prerequisite).
- `Blocks:` MMFs depending on this MMF and the Interfaces they consume. Coordinate with them before changing those Interfaces.

## Out of Scope

(Optional section; explicitly list exclusions to prevent scope creep; omit if none.)

## Further Notes

(Optional section; supplementary background or reference links; omit if empty.)

</spec-template>
