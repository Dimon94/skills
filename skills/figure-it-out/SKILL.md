---
name: figure-it-out
description: "当任务不命中任何现成窄剧本时（大型迁移、跨模块复杂改造、或人离开后待审计的长程任务），先设计可审计的分阶段剧本、按假设循环推进并用 decisions.tsv 留痕。用于 /figure-it-out。"
disable-model-invocation: true
---

# Figure It Out

When a task matches no existing playbook, design a custom one first. The first deliverable before any code is the workflow itself: scale rigor to risk, advance via a scientific hypothesis loop, and leave a **Decision Ledger** (`decisions.tsv`) a human can audit at a glance after stepping away.

## Phase A: Frame

Do not start until you can state all three:

- **Falsifiable done predicate** (`Done Means`, per `principle-prove-it-works`).
- **Quantified scope and known blockers**: rough unit count, effort, and upfront blockers surfaced by grounding.
- **Rigor level (biased high)**: One-Way Doors (Type 1) and high blast radius get strong gates; reversible low-stakes steps get minimal ceremony. Rigor is gates and artifacts, not "trying harder".

Present one Frame checkpoint before committing to a long-running task; reversible work proceeds directly per `principle-never-block-on-the-human`.

## Phase B: Design the Workflow

Decompose into independently verifiable atomic units per `principle-foundational-thinking` and `principle-sequence-verifiable-units`. Sequence riskiest unknowns first, and build the verification harness and baseline (`parent vs head`) before features:

- Run `architect` for One-Way Door architecture decisions (and `arena` only on major contention); skip them for mechanical work whose shape is already clear.
- Fan Out in parallel only across real Seams, with each writer in its own worktree (`principle-separate-before-serializing-shared-state`).
- Record the designed phase list in the todo list, and append a row to `decisions.tsv` immediately as each step lands.

## Phase C: Run the Hypothesis Loop

Each unit is a controlled experiment: state the hypothesis -> make the smallest change -> measure on the real artifact against the done predicate -> keep if it advanced, revert if it did not.

- Trust real artifacts, never self-reports; if something passes too easily, suspect the observation method first.
- Pair delegated work with an independent judge (`VERIFIED` / `NOT VERIFIED` / `INCONCLUSIVE`; `INCONCLUSIVE` is not a pass).

## Phase D: Decision Ledger and Morning Audit

Append one row per step via `node skills/t3code-autopilot/scripts/decisions.js append --file <decisions.tsv> ...`; at wrap-up, run `decisions.js attention` to distill `Attention.md`, and optionally attach `smyw <dir> --adapter audit` so a human can review and annotate findings back into the loop.

## Phase E: Verify and Codify

Verify the Phase A done predicate on the real product (not only the test harness); codify recurring corrections as scripts or gates per `principle-encode-lessons-in-structure`.

## Outputs

The designed playbook, rigor level and rationale, paths to `decisions.tsv` and `Attention.md`, real-run results against the done predicate, and any remaining open items.
