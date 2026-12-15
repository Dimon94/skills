---
name: to-epic
description: 按需查证、拷问或试做，把大需求收敛成可逐个验收上线的 MMF，并按授权发布 Epic Issue。
disable-model-invocation: true
---

# To Epic

Start from a conversation, large requirement, or existing Epic, lock down the user outcomes to deliver, resolve decisions that shape slicing, and produce an Epic plan in the remote issue tracker. An MMF is the unit of acceptance, merge, and release: one MMF maps to one Linear MMF contract (`to-mmf`) and one MR; each candidate is later turned into an MMF contract by `to-mmf` and executed locally via `figure-it-out` / `Autopilot`. Keep target repositories clean: publish Epic and MMF coordination records solely to the remote tracker—never commit static Epic/Spec Markdown files into the repo, where actual code, executable tests, and `.ael/` static bindings (when present) are the sole local contract.

## 1. Lock the Goal and Advance Open Questions

1. **Define the goal.** State who can ultimately do what, how it is verified, scope, and Invariants. Read the target project's instructions, terminology, tracker conventions, relevant code, verification entry points, `.ael/` boundaries (when present), and Commit-Level Rationale / Architectural Fitness Functions (never create standalone ADR files). When referencing an existing requirement or Epic, read its body, comments, and existing MMF Issues first, preserving original coordinates and still-valid decisions. If the goal lacks domain terminology and `GLOSSARY.md` has no matching entry, stop and ask the user to run `/reframe`, then resume with the rewritten description; under orchestrated dispatch, return `NEXT: blocked-human Goal lacks domain terminology; user must run /reframe`.
2. **Surface actionable questions.** Scan the full requirement for questions whose answers change scope, the first MMF, acceptance criteria, or dependencies. For each well-formed question, note which decision it affects and what it waits on. Leave not-yet-askable unknowns attached to the affected candidate or scope. Work first on the highest-impact question whose prerequisites are already met.
3. **Pick the right action per question.**
   - **Verify facts.** Use `investigate` for repo code and existing capabilities; use `research` for external primary sources. Gather evidence yourself whenever facts are checkable.
   - **Grill decisions.** For goals, scope, or business semantics only the user can decide, run multi-round `grilling`. Ask only questions whose prerequisites are met, always giving a recommendation and stating which acceptance criterion or split it changes.
   - **Build a prototype.** When behavior, interaction, or feasibility can only be judged from a concrete artifact, use `prototype` in an isolated scratch directory to run the minimal experiment answering that question. Hand experience tradeoffs to the user; settle feasibility by measurement.
4. **Record answers and re-evaluate.** Write conclusions, evidence, and changed decisions back into the Epic draft. After every new piece of evidence or ruling, reassess which questions are now unblocked. Slice directly once the goal and first MMF are verifiable; keep far-horizon unknowns attached to their candidates. If slicing or dependency ordering uncovers a new question that changes current decisions, return to this step.

Before slicing, locate and read `codebase-design/SKILL.md` in full from the runtime directory, and inspect `.ael/` (when present in the target repo) to ground real `Component` ownership and forbidden dependencies. Evaluate architecture against project goals (the target project's long-term direction plus this Epic's goal): identify deep Modules to reuse, deepen, or create, the single state owner, narrow Interfaces, and real Seams (per Adapter rules). When dependencies are missing, name the paths and affected decisions and leave them unready.

**Exit criteria:** Goal, scope, and goal-aligned Module/Seam direction are verifiable; first MMF choice and acceptance have evidence; every unknown blocking current slicing is resolved or documented with its blocking decision and unblock condition. If the entire Epic is exactly one MMF, hand it to `to-mmf` using Step 5's handoff format.

## 2. Select the First MMF

Choose one core, small, complete path on the main user journey that validates key unknowns. Narrow user cohort, data scope, rules, or formats so this MMF is end-to-end verifiable and cannot be split into two halves that can each ship independently and be useful on their own.

Specify who does what from which entry point, what outcome they get, and what acceptance evidence proves it. State separately whether it validates user demand, technical end-to-end flow, or delivery capability; when reliable answers already exist, go straight to minimal complete delivery. Run smaller probes first for feasibility questions and label probe artifacts separately.

Preserve real Invariants (money, authorization, data) on every behavior exposed in this slice, keeping verification scope proportional to the exposed surface. Land the first MMF on the chosen architectural direction: reuse or establish deep Modules, narrow Interfaces, and public Seams serving project goals, placing foundational Interfaces shared by subsequent slices here so later candidates stack cleanly along the same Seam.

**Exit criteria:** The first MMF has a complete user outcome, explicit acceptance criteria, and selection rationale; any unknown preventing it has a concrete question and unblock condition.

## 3. Expand Subsequent Candidates

Thicken progressively along user activities, business rules, paths, data, or input modes. Tie every candidate back to the Epic goal and run both split tests:

- Upper bound: if there exists a cut where each half can ship independently and be useful on its own, split into two MMFs; if it cannot be cut that way, it is one MMF regardless of size.
- Lower bound: anything that cannot ship on its own is too small for an MMF—fold it into the MMF that uses it as a ticket.

Enabling work shared by multiple MMFs (e.g., a database migration) has no standalone user value: fold it into the first MMF that needs it as a structural ticket stating the business outcome served, Invariants preserved, and completion criteria.

Check current and concurrently planned candidates against the Step 1 `codebase-design` direction: single owner per responsibility and state, complexity internalized inside the deep Module that owns it, small complete Interfaces exposing capability, and main behavioral tests crossing the same Seam as callers. Prefer reusing or deepening existing Modules and Interfaces.

MMFs and Modules need not map 1:1. Keep far-horizon candidates at outcome, dependency, and unknown level; refine as execution approaches.

**Exit criteria:** Every approved outcome is covered by a candidate or existing capability; every candidate records answers and rationale for both split tests; deferrals or cuts have explicit scope decisions; current candidates have verifiable acceptance criteria and far-horizon unknowns remain visible.

## 4. Wire Blocking Edges and Order Start Waves

Assign every MMF candidate a stable ID and reuse it when resuming, reordering, or linking published Specs.
Write `Blocked by` for every candidate: list which MMFs or external prerequisites it waits on, or write `None` plus one sentence of rationale. For every edge, specify the required Interface, capability, or feedback, name the provider and unblock evidence, and classify the edge type:

- **Start**: this candidate cannot begin until the prerequisite delivers, because prerequisite feedback could change this candidate's scope, business semantics, or acceptance, or the required Interface cannot be aligned yet. Block only the affected parts and state which decision the observation could change.
- **Ship**: shared Interfaces are aligned and writes are isolatable, so this candidate can develop in parallel; acceptance and release wait for the prerequisite's real capability, data, permissions, or migration state. Controlled fakes or samples prove only what they actually exercise.

Record ordinary file overlap as a conflict risk rather than a blocking edge; wire edges for shared state, Invariants, or ordering constraints according to real impact.

Schedule Waves from **Start** edges: candidates with no unresolved Start edges form the current frontier and develop in parallel; remaining candidates serialize along Start edges. Refine far-horizon edges on demand. Mark any candidate that changes user-facing interactions or high-risk boundaries as `review-gated` (requires human review before merge); external prerequisites owned by humans are recorded as `operator gates` with their unblock evidence.

**Exit criteria:** Every candidate has `Blocked by` (including `None`); every edge has type, rationale, and unblock evidence; Start edges are acyclic; current frontier is listed and blocked candidates state their wait point.

## 5. Save, Hand Off, and Resume

Record overall goal, scope and Invariants, MMF candidate table, Start Waves, and open decisions. When the caller passes `planning_mode: auto` and original goals and acceptance have sources, autonomously split independently shippable MMFs while recording before/after cuts, rationale, and evidence coordinates. When invoked standalone or under manual plan-review contracts, get user confirmation on initial goals and slicing. Continue refining unstarted candidates and dependencies within approved scope.

Escalate to the user for adding/removing/changing approved outcomes or acceptance, key business-semantic tradeoffs, costs beyond current authorization, or irreversible impact; when invoked by an orchestrator, return `NEXT: blocked-human <open-decisions>`. When an in-progress MMF is affected, coordinate active work and Interfaces before updating candidates and dependencies.

**Publish first, then hand off.** Once slicing decisions are recorded, the tracker is configured, and publish authorization is granted, create or update the Epic Issue per project conventions, Read-Back its body, relations, and links, and return title, ID, and URL. Persist settled plans and decisions into the Issue and link research or prototype evidence. Without publish authorization or tracker coordinates, return the draft; under orchestrated dispatch, return `NEXT: blocked-human` noting what is missing.

Before updating an existing Epic, acquire write ownership per the delivery chain's Epic claim contract and re-read the body and relations; if another coordinator holds it, have that coordinator write back. When claim ownership cannot be verified, deliver pending edits in chat. Updates preserve existing Spec links; the active holder syncs native dependencies across existing Specs on both sides and names Dependencies sections needing updates. On partial failure, report succeeded coordinates and remaining actions.

**Hand off ready MMFs.** List Epic Issue or draft coordinates, code baseline, scope, acceptance, relevant Modules/Interfaces, Start Waves, dependencies, and pointers to settled decisions. Flag candidates still blocked by Start edges and their wait points. Under orchestrated dispatch, return `NEXT: to-mmf <candidate-and-rationale>`. When invoked standalone, hand the published Epic link to the user's chosen Epic-capable entry point (also giving the stable ID if advancing a single MMF). When the chosen entry point requires an MMF contract first, the coordinator holding Epic claim schedules `to-mmf`. A standalone single MMF that never formed an Epic goes straight to `to-mmf`. Link MMF Issues back to the Epic once published.

**Exit criteria:** Planning artifact is readable back or explicitly marked unpublished; ready candidates, wait points, and handoff inputs are complete. Report planning completion, first MMF completion, and full Epic outcome acceptance separately.

## Epic Artifact

Keep goal, scope and Invariants, architectural direction (Module, Interface, and Seam decisions from `codebase-design`), candidate table, Start Waves, settled decisions, and open decisions in the body. Write conclusions from investigation, grilling, and prototypes into affected decisions or candidates and link evidence.

| MMF ID & Candidate | User Outcome & Acceptance | Split Rationale (Indivisible · Ships & Useful Alone) | Relevant Modules / Shared Interfaces | Blocked by (Type · Rationale · Unblock Evidence) | Gate (`review-gated` / `auto`) & Next Action / Spec Link |
| --- | --- | --- | --- | --- | --- |

When resuming, revisit only affected decisions with new evidence or feedback and re-slice only affected candidates. Full Epic delivery is proven only by actual acceptance of all approved outcomes.
