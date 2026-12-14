---
name: interrogate
description: "对抗式多视角审查：派发独立对手尝试击穿代码改动或设计方案，只有通过真实运行证明的反例才能存活。用于 /interrogate、\"对抗审查\"、\"挑刺\"、\"压测这套设计\"。"
disable-model-invocation: true
---

# Interrogate

Spawn independent adversaries specifically to break the current change or design. **Only findings proven by a real run survive.** This skill only reports verified counterexamples—do not edit code directly.

## 1. Frame

- Scope is the target named by the user; otherwise the full branch diff against its base branch plus uncommitted working-tree changes.
- Restate the intent first using `in-your-own-words` from the user request, commits, and PR description; ask the user if intent is unclear.

## 2. Fan out

Reuse [arena](../arena/SKILL.md) Phase A (model selection and isolated worktrees, copying uncommitted changes into each worktree) and Phase B (parallel Fan Out), giving every adversary Subagent the same brief:

> Try to break this change. Prove every finding with a real run against the actual code (a failing test, a repro script, or command output showing wrong behavior); for a design or plan, run a prototype or probe. Keep repros inside your own worktree. For each finding, state: title, exact repro command, actual output, and the output required by intent. **Delete any speculation you did not personally run and verify** (excluding style, naming, structural preference, or risks depending on future assumptions). Zero findings is a valid result.

## 3. Verify

Rerun every adversary's command on the main thread: keep only findings that actually reproduce a failure and violate intent (or break security/data Invariants), and drop the rest. Merge findings sharing the same Root Cause into one entry crediting all source adversaries. Skip `arena` Phases C, D, and E (keep every verified defect rather than picking one winner).

## Output

- **Intent**: the restated goal.
- **Verified Findings**: for each finding, the exact command, actual output, which intent clause it violates, and who found it; state `no verified findings` when none survive.
- **Dropped**: per adversary, the dropped count and reasons.
