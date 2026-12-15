---
name: correct
description: 从仓库历史找出 agent 反复犯的错误类别，逐类在能生效的最高层级让它不可能再犯，并证明新检查会在真实旧错误上失败。用于用户显式调用 /correct 或 $correct。
disable-model-invocation: true
---

# Correct

Run only on explicit user invocation. The user keeps correcting agents in this repo for the same mistakes. Change the repo so the next agent cannot make them.

Assume every contributor is an agent that sees only the files it opened, copies the nearest example, and takes the shortest path that compiles. Design the repo so a change that looks right from one file is right for the whole repo.

Start from the mistake the user described if given; otherwise mine the repo history yourself. Session-level lessons belong in `retro`; this skill only changes the repo.

## 1. Find the Mistake Classes

Read recent commits, reverts, review comments, agent instruction files, and comments explaining workarounds. Group mistakes into Mistake Classes. A class counts once it has happened twice.

Done criteria: every class has at least two evidence coordinates (commit SHA, comment link, or file and line number).

## 2. Fix Each Class at the Highest Level That Works

Judge per `principle-encode-lessons-in-structure`, picking the highest level from top to bottom:

1. **Eliminate it with architecture.** Give each piece of state one owner and each task one supported way. Hide internals so the wrong import fails. Replace hand-synced lists with one source of truth. Delete old ways and dead code an agent would copy.
2. **Enforce it with types so the bad state cannot be written.** If bad code still compiles, add a lint or CI check whose error names the file, type, or function to use instead. If the pattern is already common, fail only when a change adds more.
3. **Test the behavior.** Fix or delete any test that still passes when the behavior it checks breaks, or that fails when only the internals change.
4. **Write docs or agent rules last, only for judgment calls.** Nothing fails when an agent skips them.

Done criteria: every class has a selected level and states why higher levels do not work.

## 3. Fix and Prove

Fix the most frequent classes first, one isolated change per class. Prove each new check fails on a real past mistake: replay that mistake onto the current code, confirm the check fails, then revert the replay. Run the same command locally and in CI. Exceptions go on the offending line with a reason, an expiry date, and a human's approval.

Make changes in the project's Task Worktree; commit per project rules only when the user explicitly asks.

### Replay Proof on Codified Rules (Test Fixtures, AEL, or Preview Corpus)

For rules approved for codification as mechanical gates (`--check`, lint, `ael check`, or test), prove both sides before declaring completion: replay the past mistake against a minimal failing test fixture or `.ael/` violation to prove non-zero exit (red), then confirm the fixed state exits 0 (green). Under legacy `spec-preview corpus` confirmation-gate codification, replay against the archived prior draft (`plan-v1.json` / `spec-draft-v1.md`) red and confirmed archive (`plan-v<N>.json` / `spec-draft-v<N>.md`) green. Do not declare codification complete if either side of the proof is missing.

Done criteria: every fixed class has run output proving the past mistake fails the check.

## 4. Keep the Rule Table

Record each rule inside the check that enforces it: the Contract Script's contract block, the lint rule's error message, or the test's name and oracle source. Only when no such location exists, maintain a `rule -> enforcer` table in the agent instruction file; test rules belong in the "mechanical gates" Rule Table of the project's testing standards. Failure narratives, Root Cause, and recall conditions belong in `postmortem`—do not duplicate them in the Rule Table.

When the user corrects you, fix the mistake and record the rule. A rule written in docs with no enforcing check is a repeat—elevate it to the highest level per step 2 in the same change. Delete a rule once its mistake can no longer happen.

## Reply

For each class, give: evidence, selected level, why higher levels did not work, and the run proving failure. List any unfixed classes with reasons.
