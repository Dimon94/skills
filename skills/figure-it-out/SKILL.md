---
name: figure-it-out
description: "统一本地执行引擎：承接远程 Linear Issue（to-mmf 产物或独立长程工程任务），先定可审计分阶段剧本、搭验真基线、按假设循环迭代并用仓外 decisions.tsv 留痕。用于 /figure-it-out。"
disable-model-invocation: true
---

# Figure It Out

Unified local execution engine for complex or long-running tasks—whether continuing from a remote Linear MMF (`to-epic` → `to-mmf`) or running a standalone engineering migration. Remote tracker Issues hold human-facing goals and `Done Means`; inside the repository, **actual code, executable tests, and `.ael/` bindings (when present) are the sole local contract**. The first deliverable before product code is the execution workflow itself: scale rigor to risk, advance via a scientific hypothesis loop, and keep an out-of-repo **Decision Ledger** (`decisions.tsv`) a human can audit at a glance.

## Phase A: Frame (Sync with Remote Ledger)

When a remote tracker (Linear) is configured, read the parent Epic/MMF Issue as the canonical Frame input instead of duplicating static plan files in the target repo; fall back to chat only when no tracker exists. Do not start until you can state all three:

- **Falsifiable done predicate** (`Done Means`, per `principle-prove-it-works`).
- **Quantified scope and known blockers**: rough unit count, effort, and upfront blockers surfaced by grounding.
- **Rigor level (biased high)**: One-Way Doors (Type 1) and high blast radius get strong gates; reversible low-stakes steps get minimal ceremony. Rigor is gates and artifacts, not "trying harder".

Present one Frame checkpoint before committing to a long-running task; reversible work proceeds directly per `principle-never-block-on-the-human`.

## Phase B: Design the Workflow

Decompose into independently verifiable atomic units per `principle-foundational-thinking` and `principle-sequence-verifiable-units`. Sequence riskiest unknowns first, and build the verification harness and baseline (`parent vs head`) before features:

- Before editing any repo file, create the Task Worktree via [git-worktree](../git-worktree/SKILL.md) (`bash ~/.agents/skills/git-worktree/scripts/worktree.sh new <type>/<scope>`); never run bare `git worktree add`.
- **UI prototype gate**: when the task adds or modifies UI (views, pages, console panels, layouts, or styles) and the MMF Issue lacks a confirmed visual baseline (`UI: confirmed ... sha256:...` or compatibility `Preview:` lock), stop before writing production UI code—enter [ui](../ui/SKILL.md) (Explore branch to read/initialize `DESIGN.md` and run `ui-research` if needed), build real-context variants per [prototype/UI.md](../prototype/UI.md), and confirm the chosen layout in `smyw` first.
- When `.ael/` exists in the target repo, run `ael contract <file> --no-daemon` before editing core files and complete **Contract Crystallization** (dissolve `.ael/changes/<mmf>.k` + green `ael check --no-daemon`) in Phase E.
- Run `architect` for One-Way Door architecture decisions (and `arena` only on major contention); skip them for mechanical work whose shape is already clear.
- Fan Out in parallel only across real Seams, with each writer in its own `worktree.sh new` worktree (`principle-separate-before-serializing-shared-state`).
- Record the designed phase list in the todo list, and append a row to `decisions.tsv` immediately as each step lands.

## Phase C: Run the Hypothesis Loop

Each unit is a controlled experiment: state the hypothesis -> make the smallest change -> measure on the real artifact against the done predicate -> keep if it advanced, revert if it did not.

- Trust real artifacts, never self-reports; if something passes too easily, suspect the observation method first.
- **Verify on the matching surface**: check each unit on the surface where users experience it. For UI changes, drive the real running app or browser and capture inspectable visual evidence (screenshots, computed layout/styles, or `/verify-<app>`); `jsdom` or unit-test text assertions are wrong-surface for UI and count as `INCONCLUSIVE`, never `VERIFIED`.
- Pair delegated work with an independent judge (`VERIFIED` / `NOT VERIFIED` / `INCONCLUSIVE`; `INCONCLUSIVE` is not a pass).

## Phase D: Decision Ledger and Morning Audit

Keep `decisions.tsv` in scratch or a gitignored path (never pollute the target repo). When resuming an existing ledger across sessions, run `node skills/t3code-autopilot/scripts/decisions.js start --file <decisions.tsv> --evidence "<thread-or-run-id>"` first to record the prior timestamp range, then append one row per step via `decisions.js append`. At wrap-up, run `decisions.js attention` to distill `Attention.md`, optionally attach `smyw <dir> --adapter audit`, and write only the concise outcome summary and PR links back to the remote tracker Issue.

## Phase E: Verify and Codify

Verify the Phase A done predicate on the real product (not only the test harness—for UI or locally installed plugins/apps, deploy/load into the real host and inspect the rendered surface; never close out or merge with unverified `INCONCLUSIVE` surface checks); codify recurring corrections as scripts or gates per `principle-encode-lessons-in-structure`.

## Outputs

The designed playbook, rigor level and rationale, paths to `decisions.tsv` and `Attention.md`, real-run results against the done predicate, and any remaining open items.
