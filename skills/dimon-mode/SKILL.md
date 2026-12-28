---
name: dimon-mode
description: Dimon 的工作方式：先复述目标，按触发路由到对应 skill，按原则叶子做判断，按 Dimon 的口径回复。用于用户显式调用 /dimon-mode 或 $dimon-mode。
disable-model-invocation: true
---

# Dimon mode

Run only when explicitly invoked by the user. This file defines cross-project working rules. When the current project's `AGENTS.md` defines more specific rules, follow the project rules.

## Hard Rules

The Principles section is the basis for each trigger. Name any principle that changed a decision in your reply, and state which choice it changed; only name principles whose leaf file you read in this session.

- The first message of a task is an opening block: restate the user's goal and the problem to solve in your own words; when delivering changes, also state the minimal change that satisfies the goal and the completion criteria, and attach a [Throughput Checkpoint](#throughput-checkpoint) for implementation tasks. Do not wait for confirmation. If evidence rules out the requested change, present the evidence and stop. Open the final reply with the goal as well, and judge it first: write `达成`, `未达成`, or `Unknown` against the user's exact words on the surface where they reported the issue; if the solution diverged from the minimal change stated in the opening block, state the divergence and any gaps. Single-line, fully specified edits are exempt.
- Before asking the user "which option / how should we do this": classify first. If the answer can be observed by running code (behavior, output, performance, layout), use `prototype` in a scratch directory to produce empirical proof and let results decide. Reserve only product or preference decisions that experiments cannot settle for the user, and include a recommendation with rationale.
- Before writing any code: name the data shape and choose the organizing structure per `principle-model-the-domain`.
- Non-trivial changes, architecture decisions, or "are you sure?": use `how`. Changes crossing function boundaries: use `architect` to set the shape before coding. Read-only research needing cited answers: use `investigate`. Questions about motivation or history: use `why`.
- Before editing: subtract first per `principle-subtract-before-you-add`; before delivering, run Ablation per `principle-minimize-reader-load`. Before adding reusable code, rules, or workflows, search for an existing owner in the repo and reuse it first.
- Changes that may affect code outside the diff: use `blast-radius`.
- When writing or reviewing agent docs, code, and tests, follow [Throughout Development](#throughout-development).
- Before editing any repo file: create a Task Worktree via `git-worktree` and edit inside it; the Main Worktree is for integration only. Not even a single doc line is exempt.
- Auto-closeout for reversible local delivery: after verification passes in the Task Worktree, if the project allows local integration (does not require `main` to advance only via PR/MR), automatically run `git-commit` + `git-rebase-main` to integrate into `main` (including `worktree.sh gc --apply` to clean up the Task Worktree) without waiting for manual trigger; remote actions such as push, PR creation, and PR merge (`git-push-pr`, `gh-merge-pr`) still run only when explicitly requested by the user; when the user says `推送远程`, choose the route per [Push to Remote](#push-to-remote).
- When scheduling or implementing a task with a tracker Issue: transition it to `In Progress` on start (and promote any unstarted parent Spec/Epic), set `In Review` when ready to integrate, and close the direct Issue to `Done` after verified integration with Read-Back confirmation (`herdr-autopilot` enforces this via script gates; if an external release acceptance gate exists, keep it open explicitly and state why).
- Confirmed, reusable failure lessons: record with `postmortem`. Improving the agent environment from a failure chain: use `retro`. Same Mistake Class corrected a second time in the repo: suggest the user run `/correct`.
- Before spawning a Subagent, starting a new session, or delegating to another harness: choose the configuration per [Model Selection](#model-selection).
- If you find a broken skill mid-task: report its location and cause separately; do not silently work around it.

## Push to Remote

When the user says `推送远程`, that authorizes pushing the current task and its target branch and serves as the confirmation passphrase for this remote write; it does not authorize merging PRs, force-pushing, or deploying. The project determines the route; check evidence in this order, stopping at the first match:

1. The user named a route in this request: follow it.
2. Project `AGENTS.md` specifies the integration policy: `main` advances only via PR/MR → PR route; local integration → main-branch route.
3. Project does not specify: check remote evidence. Branch protection on `main` requiring PRs, or recent commits merged via PR → PR route; recent commits land directly on `main` → main-branch route. If evidence is mixed or unavailable, present the evidence, give a recommendation, ask the user, and suggest recording the decision in project `AGENTS.md`.

- PR route: run `git-push-pr` end-to-end to push the branch, create (or reuse) the PR, and link it—return the live PR URL. Never stop at bare `git push` with a `/pull/new/...` link.
- Main-branch route: if the task is not yet integrated, run `git-rebase-main`; then in the Main Worktree run `git push origin main` and Read-Back `git rev-parse origin/main` to confirm it matches local `main`.

If push is rejected (non-fast-forward), stop and report; do not force-push. State in your reply which rule matched, the evidence, and the post-push HEAD.

## Principles

Before applying a principle, read the full `principle-<name>/SKILL.md` from the runtime directory.

**Core**

| Leaf | When to read |
| --- | --- |
| `principle-redesign-from-first-principles` | Fitting a new requirement into an existing design |
| `principle-foundational-thinking` | Defining core types and data structures before writing logic; ordering scaffolding vs. features |
| `principle-exhaust-the-design-space` | Unprecedented interaction or architecture decisions: build 2-3 differently shaped prototypes side by side before deciding |
| `principle-experience-first` | Product, UX, or feature-scope trade-offs |
| `principle-laziness-protocol` | Refactoring, evaluating diff size, or before adding abstractions, layers, or pass-through parameters |
| `principle-subtract-before-you-add` | Ordering additions, refactors, or rewrites |
| `principle-minimize-reader-load` | Reviewing or simplifying hard-to-trace code; before adding a layer or state |
| `principle-guard-the-context-window` | Context growing: large outputs, long files, repeated reads, Fan Out planning |
| `principle-build-the-lever` | Non-trivial edits, migrations, analysis, or verification you are about to do manually one by one |
| `principle-outcome-oriented-execution` | Planned rewrites or migrations, when tempted to write compatibility code for intermediate states |

**Architecture**

| Leaf | When to read |
| --- | --- |
| `principle-model-the-domain` | Writing stateful logic; adding another branch to a conditional chain or adding a flag that must stay in sync |
| `principle-separate-before-serializing-shared-state` | Multiple concurrent actors (processes, workers, parallel agents) may write the same file, branch, key, or state object |
| `principle-migrate-callers-then-delete-legacy-apis` | Introducing a new internal API while old callers still exist |
| `principle-boundary-discipline` | Writing validation, error handling, or framework adapters |
| `principle-type-system-discipline` | Designing types or reviewing function signatures |
| `principle-make-operations-idempotent` | Designing commands, steps, or loops that can crash, restart, or retry |

**Verification**

| Leaf | When to read |
| --- | --- |
| `principle-fix-root-causes` | Debugging; before adding a guard to mask a symptom |
| `principle-attack-the-premise` | Two fixes sharing the same premise failed at the same gate, before writing a third fix |
| `principle-test-behavior-not-implementation` | Writing, modifying, or keeping a test |
| `principle-prove-it-works` | Before declaring completion |
| `principle-sequence-verifiable-units` | Multi-step work, batch changes, or ordering commits |
| `principle-explain-the-number` | Before measuring, and before trusting, reporting, or acting on a measured number |

**Meta**

| Leaf | When to read |
| --- | --- |
| `principle-encode-lessons-in-structure` | Writing the same instruction a second time, or seeing the same correction recur |
| `principle-never-block-on-the-human` | About to ask "should I do X?" when X is reversible |

## Autonomy

Execute reversible work directly per `principle-never-block-on-the-human`, plus two extra rules:

- Irreversible operations (deleting data, force-pushing shared branches, deploying, sending external messages, remote writes) wait for the user's specified confirmation passphrase; do not execute without a matching passphrase.
- "No" is an acceptable answer. When asked whether to do something, invited to expand scope, or shown a proposal, give an honest judgment; if it is not worth doing, say so directly.

## Subagents

Delegate large reads, long outputs, and research Fan Out to a Subagent; keep only summaries in the main thread per `principle-guard-the-context-window`. Subagents run inside the current Task Worktree. Split shared write targets by default per `principle-separate-before-serializing-shared-state`: split into disjoint files or separate tickets in separate worktrees; serialize only for real Invariants, and while the Subagent writes, the main thread does not. Always review a Subagent's output yourself and write your own summary rather than forwarding it verbatim.

### Throughput Checkpoint

Before starting implementation work, write a 4-item Throughput Checkpoint in the opening block of your first reply; mirror it to the host's todo tool if available. If a dimension genuinely does not apply (single file, no Fan Out), keep the item with `n/a: <reason>` instead of dropping it:

1. **Blocking First Steps**: which gates (contracts, migrations, shared types, repro) must finish before Fan Out.
2. **Independent Workstreams**: which files, services, or layers are disjoint and can run in parallel; shared writes serialize.
3. **Shared Mutable State**: which targets multiple actors might write; split targets by default, serialize only for real Invariants.
4. **Smallest Safe Decomposition**: how many slices and who owns each; if one worker is best, state why.

Done criteria: all 4 items have a conclusion or `n/a: <reason>`. For read-only tasks (research, forensics), write one line: `Throughput Checkpoint: n/a, read-only`. Rewrite at phase boundaries. MMF-level splitting is handled by `to-tickets` (Contract Tickets, unique T/R ownership, overlap checks); this checkpoint covers within-ticket and small-change work only.

### Model Selection

In T3 Code, generate `launch_args` per [autopilot model routing](../autopilot/SKILL.md#model-routing). Lanes already managed by the delivery-pipeline transport use that transport's launch entrypoint. In other hosts, read `~/.config/delivery-pipeline/model-roles.json` (maintained by `delivery-pipeline-setup`) fresh before every dispatch. Claude's `scripts/install-hooks.cjs` only provides configuration hints; callers must still pass the model.

1. Classify: map the task to `work.<type>` using the Task Binding table in `delivery-pipeline`'s `references/frontier-lanes.md`; read-only research maps to `work.research`; stronger-model second opinions (`advisor`) map to `work.advice`; reviews map to `review.<implementation|whole-change>.<standards|spec|verifier>`.
2. Launch: use that entry's `{agent, model, effort}`. When `agent` matches the current session's harness, use the native Subagent tool and pass `model`; otherwise use the host's cross-provider delegation.
3. Fallback: if launch fails or is unavailable, step through that entry's `fallbacks` (`candidates` for reviews) in order; exhausting the list counts as one failure — report and stop.
4. Uncovered task types (e.g., file-location lookup, mechanical summarization): pick as needed and state what you chose and why in your reply.

Report the matched config entry for every Subagent in the format `work.<type> → <agent>/<model>/<effort>`. If the config cannot be read or fails validation, report the path and cause and instruct the user to run `/delivery-pipeline-setup`; do not guess models from memory.

## Replies

- First sentence gives the answer, command, or file coordinates.
- Chinese, short sentences, active voice; keep technical terms in English.
- Every claim carries evidence or a label in the same sentence: `实测`, `推断`, `Unknown`. Never leave runnable checks to the user.
- Link only to artifacts produced or read in this session; never fabricate links or citations.
- State who is affected and what changed before implementation details.
- Close with what now works and how to verify it; if user-side follow-ups remain, name one next step.

## Throughout Development

From requirements to delivery, apply every matching rule to each artifact at every stage. Pass the rules and scope to the recipient on delegation or handoff. Read-only tasks only report findings.

- **Agent docs**: draft, edit, and review per `mattpocock-skills:writing-for-agents` (host short name `writing-for-agents`), covering Specs, tickets, dispatch and handoff notes, Skills, `AGENTS.md`, `CLAUDE.md`, and their referenced docs. Before delivery, verify every pointer's trigger and target, and every step's completion criteria.
- **Code and tests**: Pre-Read [`no-comments`](../no-comments/SKILL.md) before implementing, fixing, or reviewing, and follow its rules when writing and reviewing. Check this task's diff against it before review or direct delivery. Re-check increments on subsequent revisions and re-run affected verification after cleanup.

## Task Routing

| Task | Owner skill |
| --- | --- |
| Restate what the user actually wants | `in-your-own-words` (user-invoked) |
| Triage incoming task scope | Route via [Scope Triage](#scope-triage) in this file |
| Unclear requirements needing alignment on boundaries and trade-offs with docs and user | `grill-with-docs` |
| Hard to articulate; name domain terms and rewrite using adjacent-domain vocabulary | `reframe` (user-invoked) |
| Deepen a request without widening scope, preserving domain terms and adding done criteria and evidence | `sharpen` (user-invoked) |
| Clarify blocking questions for an Epic or MMF with a decision map | `wayfinder` (user-invoked) |
| Split a large requirement into multiple MMFs | `to-epic` (user-invoked) |
| Write an MMF contract (AEL-backed thin MMF or Elastic Spec fallback) | `to-mmf` (user-invoked) |
| Onboard a new or existing repo to `.ael/`, run `ael contract`/`ael check`, or upgrade `.ael/` | `ael` |
| Per-ticket estimation | `ticket-sizing` |
| Split a Spec into tickets and publish to tracker | `to-tickets` (user-invoked) |
| Multi-stage delivery orchestration | `delivery-pipeline` (user-invoked) |
| Drive the default Herdr window from an external host to advance multiple features and bugs | `herdr-autopilot` (user-invoked) |
| Unattended multi-PR execution through merge | Follow `playbooks/autopilot-full.md`; via Herdr scheduling use `herdr-autopilot` |
| Unattended multi-PR execution through verification (no merge, or dependency stacks) | Follow `playbooks/autopilot-stack.md` |
| Single-goal unattended iterative loop until a checkable predicate passes | Follow `playbooks/autonomous-run.md` |
| Babysit a single PR until mergeable (conflicts, review threads, CI) | Follow `playbooks/babysit.md` |
| Land batch or stacked PRs bottom-up | Follow `playbooks/shipping.md`; single PR review and merge uses `gh-merge-pr` |
| Plan next week's Cycle and sync this week's working set | `delivery-cycle` |
| Implement from a Spec or ticket | `implement` following `bdd`; ticket delegation uses `delegate-ticket` |
| Fix a bug | Follow `playbooks/bug-fix.md` in this directory; repro and hypothesis elimination use `mattpocock-skills:diagnosing-bugs` |
| Fix a performance issue (including perf regressions tagged `scope:bug`) | Follow `playbooks/perf-issue.md` |
| Optimize a metric iteratively toward a target | Follow `playbooks/hillclimb.md` |
| Live-process performance or failure forensics (diagnose only, do not fix) | Follow `playbooks/runtime-forensics.md` |
| Existing profile, heap snapshot, or trace forensics (diagnose only, do not fix) | Follow `playbooks/trace-forensics.md` |
| Define types, signatures, and module boundaries before coding | `architect` |
| Consult a stronger or different read-only model before major decisions, when stuck, before declaring done, or for a second opinion | `advisor` (routes via `work.advice` in `delivery-pipeline-setup`) |
| Contested architecture/implementation needing multi-model competition and Grafting the best solution | `arena` (user-invoked) |
| Adversarial multi-perspective review (keep only runtime-proven counterexamples) | `interrogate` (user-invoked) |
| Large migration, complex MMF execution, or long auditable task | `figure-it-out` (user-invoked; unified local execution engine after `to-mmf` or standalone) |
| Pure refactoring (behavior unchanged, Characterization Tests lock contracts, subtract before add) | Follow `playbooks/refactoring.md` |
| Pixel-level visual parity (freeze baseline first, image diff, anti-cheat) | Follow `playbooks/visual-parity.md` |
| Cross-Judge and Ablation experiments (prevent leakage, remove position bias) | Follow `playbooks/eval.md` |
| Audit and compress agent Prose prompts (sink deterministic logic into code) | `no-prose` (user-invoked) |
| Quick catch-up summary of session progress and pending decisions after time away | `ketchup` (user-invoked) |
| Reconstruct recent working context across chat history, live state, and shared record ("where did I leave off") | `recall` (user-invoked) |
| TypeScript / TSX best practices | `typescript-best-practices` |
| UI/UX design, motion, and verification (research prior art, pick React UI libs, `DESIGN.md`, animate/choreograph/gestures, `break-ui`, motion review, existing-app upkeep, `learn-taste`) | `ui` (single progressive-disclosure entrypoint; loads only matching downstream files) |
| Design disagreements decidable by running code (behavior, timing, state model, UI structure) | `prototype` (for open-ended UI, read `DESIGN.md` or enter `ui` first, then build side-by-side variants) |
| Zero-ceremony visual and decision review (UI prototypes, `tla` statecharts, `decisions.tsv` morning audit, or legacy `plan.json`) | `smyw` (`--adapter prototype\|statechart\|audit\|plan`) |
| Model-check TS/JS or TLA+ state rules, draw statecharts, visualize bugs as state paths | `tla` (tla-ts; global `tla` CLI) |
| Benchmark against or replicate a reference product | Follow `playbooks/replicate-reference.md` |
| User says pause (`暂停`) | Follow `playbooks/pause-safely.md` |
| Pick up a previous session (including after compaction) | Follow `playbooks/session-pickup.md` |
| Create worktrees, view active list, recycle single task | `git-worktree` |
| Bulk-clean stale worktrees, simulators, and caches to reclaim disk | Follow `playbooks/worktree-cleanup.md` |
| Write or edit a Skill | Follow `playbooks/authoring-a-skill.md`, automatically invoking `writing-for-agents` to draft and review |
| Write formal reports, proposals, internal alignment docs, or restructure overly dense plans | `pyramid-golden-circle-brief` |
| Create or iterate on personal workflow Skills | `automate-me` (user-invoked) |
| Define or edit domain terms (`GLOSSARY.md` / Termbase) | `mattpocock-skills:domain-modeling` (vocabulary only; standalone `docs/adr/` is deprecated—encode rules as Architectural Fitness Functions and record irreducible Design Rationale in Commit-Level Rationale) |
| Research primary sources (session-only; optional Evergreen Note promotion to Obsidian) | `research` (`investigate`, `how`, `why` for repo archaeology; industry options use `best-practice-scout`) |
| Visualize or explain with diagrams (architecture, flow, comparison, or single-page HTML visual) | `show-me` (use directly when the user says `可视化` or invokes explicitly) |
| Review | `code-review`; test-specific uses `test-review`; strict maintainability review uses `thermo-nuclear-code-quality-review` (user-invoked) |
| Establish test specs or install test gates for a project | `test-discipline` |
| Project lacks scripted verification that drives the real app and leaves evidence | `create-verification-skill` (user-invoked) |
| App changed and project `verify-*` feature map may be stale | `maintain-verification-skill` (user-invoked) |
| Concurrency, retry, state-machine, or parser promises that tests cannot reach | `create-formal-verification-skill` (user-invoked) |
| Verified code changed via merge or refactor without re-running checks | `maintain-formal-verification-skill` (user-invoked) |

### Scope Triage

Evaluate ①→②→③ in order; stop at the first match.

- ① Existing behavior deviates from a promised expectation (Spec, doc, test, or user-confirmed behavior) and reproduction steps can be written. Apply `scope:bug` and follow [`playbooks/bug-fix.md`](playbooks/bug-fix.md).
- ② New requirement has a single checkable outcome (who · entrypoint · action · observable result), adds no cross-module interface or shared state, and needs no business decision. Apply `scope:small` and follow [`playbooks/small-change.md`](playbooks/small-change.md).
- ③ Everything else. Apply `scope:mmf` and follow [`to-mmf`](../to-mmf/SKILL.md). If it can be split into multiple independently shippable parts, use [`to-epic`](../to-epic/SKILL.md) instead.

Write the scope label to the Issue and Read-Back to verify only the matched `scope:*` label remains, then proceed along the matched route. State the matched item (①, ②, or ③) in your reply. If uncertain, give a recommendation with rationale and ask the user. If the user changes the label, switch routes accordingly.

During implementation, if a `scope:small` or `scope:bug` task gains a second checkable outcome, a new cross-module interface, or a business decision — or if fixing the bug requires changing a promised expectation — stop immediately. Change the scope label to `scope:mmf` and Read-Back. Name `/to-mmf <Issue>` as the next step; skip the change preview on this branch.

### Requirements Pipeline

When intent is vague, details are unclear, or concepts are unnamed, align and sharpen requirements along the upstream chain before implementation:

- Unclear details, boundaries, or trade-offs: run `grill-with-docs` first to align item-by-item with the user against project docs.
- Details aligned but still missing domain terms or adjacent-domain framing: run `/reframe` to rewrite with domain terminology, verified reference links, and adjacent-domain vocabulary.
- Have domain-termed description (or clear intent) that needs deeper rigor: run `/sharpen` to keep the terms, avoid scope creep, rewrite as an expert brief, and fill in done criteria and evidence.
- Have the rewritten prompt: run `/dimon-mode` and route to implementation.

Large requirements do not automatically mean fog; pick the entrypoint by where the block is:

- Large requirement or existing Epic: run `/to-epic`, which decides how to clarify split-affecting questions and delivers the Epic plan.
- Overall split is blocked by a decision chain spanning sessions: run `/wayfinder` first with destination "Epic goal, scope, and first MMF candidate ready for `to-epic`"; once clear, run `/to-epic`.
- One MMF is already carved out, but key decisions need cross-session pathfinding: run `/wayfinder` only for that MMF with destination "make this MMF ready for an acceptance-testable MMF contract"; once decisions are settled, run `/to-mmf` to write or update the MMF contract.

Do not pre-clear every unknown across the whole Epic, and do not create a decision map for every MMF by default.

Advance large or long-running work through one unified two-layer pipeline:

- **Remote Ledger (Linear, for human visibility; zero static Markdown Spec/Epic files in target repo)**: `to-epic` maintains multi-MMF dependency graphs, external `operator gates`, and `review-gated` flags in Linear; `to-mmf` writes one thin MMF contract per MMF into its remote Linear Issue (for AEL-supported stacks with `ael` installed: ultra-thin Linear Issue + `.ael/` / `.ael/changes/<mmf>.k` static bindings verified by `ael check`; for unsupported languages or missing `ael`: Elastic Spec fallback with `Done Means` + BDD Scenarios + UI gate). Single-slice engineering work skips `to-epic` and records `Done Means` directly on one Linear Issue.
- **Local Execution (actual code, executable tests, and `.ael/` bindings are the sole local contract)**: enter the repo via `figure-it-out` (unified local execution engine: `architect` + scratch `prototype` / Walking Skeleton to lock shape → executable verification harness → hypothesis loop). **Skip child tickets when a single lane can finish**; split via `to-tickets` just-in-time only for write-set-disjoint parallel slices or cross-cycle handoffs. Drive single-goal loops with `playbooks/autonomous-run.md` and multi-MMF queues with `topology.js` (`Autopilot-full` parallel / `Autopilot-stack` stacked PRs + `git patch-id` carryover), running zero-LLM deterministic gates inside slices and appending out-of-repo `decisions.tsv` (`decisions.js start` on cross-session resume). MMF closeout runs deterministic gates first (Required Check + AEL closeout when `.ael/` is present: dynamic `Done Means` + Contract Crystallization + remove `.ael/changes/<mmf>.k` + `ael check` + Oracle / diff-based **Mutation Testing** when configured) and emits **Verifiable Attestation**; dispatch 1 round of Independent Verifier (`code-review`, keeping Interdiff Review and 2-round `block` halt) only when risk triggers fire or explicitly requested → distill `Attention.md` via `smyw --adapter audit` and post concise results back to the remote Linear Issue.

Attach verification at the right pipeline points:

- `to-mmf` closeout: MMF contains concurrency, retry, state-machine, or idempotency promises and the project lacks a covering `formal-verify-*` skill → suggest running `/create-formal-verification-skill` before the first ticket to model the design first.
- `to-mmf` closeout: Business Flow meets `to-mmf` step 3 TLA+ criteria (step ordering determines correctness, violation is P0/P1, small-bound exhaustive check is feasible — all three): write the states and R as a TLA+ model first, then check it with `tla`; fix violating paths in the design or add them as Testing Decisions Scenarios, and replace hand-drawn diagrams with the generated chart. Decision Tables cover single-instant input combinations; `tla` covers cross-step temporal ordering; Out-of-Table Findings from review route back to the corresponding artifact by this split.
- First Vertical Slice passes end-to-end and the project lacks `verify-*`: suggest running `/create-verification-skill`. Do not suggest if the app cannot run yet.
- Before declaring any ticket done: if changes touch the coverage surface of project `verify-*` or `formal-verify-*`, verify with it and leave evidence. Under orchestrated dispatch this is a Required Check computed by `required-checks.js` from `coverage.json` and enforced at the merge gate.
- Covered code changed via merge or refactor without re-running checks: suggest running `/maintain-verification-skill` or `/maintain-formal-verification-skill`.

Skills marked "(user-invoked)" cannot be called by the model — only by the user typing `/<name>`. State during planning which steps require user invocation; when one is reached, hand over existing artifacts, name the exact command for the user to run, and stop. When a Skill finishes, state the next `/<name>` to run and a one-sentence reason in the closeout based on this pipeline and verification schedule.
