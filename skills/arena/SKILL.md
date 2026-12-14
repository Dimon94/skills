---
name: arena
description: "并行派发 N 个候选同题竞技，交叉盲评后选出基座并嫁接其余候选的最强设计。用于 /arena、复杂架构或实现分歧怕单次尝试锁死错误形状时。"
disable-model-invocation: true
---

# Arena

Open a todo list with six phases before launching any candidate: `Frame`, `Fan out`, `Cross-judge`, `Pick`, `Graft`, `Verify`.

## Phase A: Frame

Every candidate receives the same prompt, so the prompt is the contract.

1. State the deliverable shape each candidate must produce.
2. Define 3–6 gradeable Rubric criteria for the Phase D judge; **do not show the Rubric to candidates**.
3. **Select models and isolate outputs**: Read `~/.config/delivery-pipeline/model-roles.json` per [model selection in dimon-mode](../dimon-mode/SKILL.md#model-selection) and select 2–3 candidates (prefer cross-vendor or distinct reasoning configurations); if a model is unavailable, fall back within the same family or keep at least 2 runners and state so explicitly. Assign each candidate an isolated output location per `principle-separate-before-serializing-shared-state` (prefer a dedicated Task Worktree via [git-worktree](../git-worktree/SKILL.md) `worktree.sh new`; otherwise `/tmp/arena-<slug>/candidate-<n>/`).

## Phase B: Fan out

Fan out N independent background Subagents in a single turn. Give each candidate the same task, shared context coordinates, its own output directory, and instructions to include a brief trade-off rationale (alternatives considered and what was rejected). If a candidate produces no output, proceed with N-1 and note the dropout.

## Phase C: Cross-judge

After all candidates finish, spawn one Read-Only Subagent judge from a different vendor than the main thread. Have it score each candidate by path label only (without exposing model names) criterion by criterion against the Phase A Rubric and recommend a base. If cross-vendor judging is unavailable, state explicitly that it was skipped or downgraded.

## Phase D: Pick a base

Read every candidate end to end, score each against the Rubric criterion by criterion, and compare with the Cross-Judge verdict (disagreement signals bias or an ambiguous Rubric—read both rationales before deciding). Prefer the base a future maintainer can extend most easily without breaking Invariants; on a tie, choose the cleaner Boundary and smaller API per `principle-laziness-protocol`.

## Phase E: Graft

Walk each losing candidate once more, extract at most 1–2 clearly superior mechanisms per candidate, and Graft them into the base by hand per `principle-redesign-from-first-principles` to keep a single mental model—never paste mechanically. If candidates converge strongly, ship the consensus shape; if they wildly diverge, Phase A was under-specified—reframe and re-run instead of averaging the divergence.

## Phase F: Verify

Run real execution verification on the synthesized artifact per `principle-prove-it-works`. If verification uncovers a new issue, check whether Phase A missed a constraint or Phase E missed a Graft, and fix it rather than papering over it.

## Outputs

One synthesized artifact accompanied by a brief synthesis note: chosen base and rationale, Cross-Judge verdict, each Graft with its source candidate, rejected items and reasons, convergence or dropouts, and real-run verification results.
