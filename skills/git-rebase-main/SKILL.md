---
name: git-rebase-main
description: 将已完成的任务分支合回本地 main，并关闭对应 Issue、删除任务分支、回收临时工作树。用于本地 rebase、合回主分支与收尾；不推送目标分支。仅更新待发 PR 的分支时直接 rebase。
disable-model-invocation: false
---

# Git Rebase Main

Merge the current task into local `main` with a linear history, then complete closeout. Code integration runs locally only; handle issues and remote source branches per the [Merge Closeout Contract](references/closeout.md), and never fetch or push the target branch.

## 1. Bind the Task

Record the repository, source branch and HEAD, Main Worktree, the worktree holding `main`, direct issues, acceptance criteria, and any reclaimable Task Worktree for this run. Pin the remote source HEAD per step 1 of the [Merge Closeout Contract](references/closeout.md); verify paths and branches with `git worktree list --porcelain`. Resolve identity first if the source branch is detached HEAD or issue mapping is unclear. If no issue exists, record `none`—do not create a ticket just for closeout.

Read the project's `AGENTS.md` merge rules first. If `main` advances only via PR/MR, do not merge into local `main`: report the conflict and switch to `git-push-pr`. Merging locally puts `main` ahead of remote and causes every subsequent PR closeout to fail fast-forward as `BLOCKED`.

Done when: every closeout object has an explicit identity and ownership; authorization scope follows the closeout contract.

## 2. Commit Task Changes

This skill merges from a task branch only. If the current branch is `main`, or the `main` worktree contains changes belonging to this task, move those changes into a Task Worktree per section 2 of `git-worktree`, then run this skill from the Task Worktree.

When the Task Worktree has changes, invoke `git-commit` to commit only verified paths belonging to this task. Leave unrelated changes in place; if they block rebase or reclamation, report `BLOCKED` instead of committing or discarding them to force a clean tree.

Done when: the current branch is the task branch, changes to merge are committed on it, minimal verification passes, and the source branch and HEAD are recorded.

## 3. Verify the Main Worktree

Snapshot `git -C <main> status --porcelain=v1` before integration (or run `worktree.sh audit --files`). Leave changes by other authors or tasks in the `main` worktree untouched and report them to the user per section 2 of `git-worktree`; if they block fast-forward in step 5, or if integration introduces any new dirty path in the Main Worktree, report `BLOCKED`.

Done when: the `main` worktree has no changes belonging to this task, the `main` base commit and status snapshot are pinned, and integration absorbs no unrelated changes.

## 4. Rebase

Run `git rebase main` inside the Task Worktree (Serialized Merge Queue: integrate one verified worktree at a time). On a real conflict, verify both sides' intent before resolving hunks, preserve the task state, and never `--abort` unilaterally.

After rebasing, compare `git diff main...HEAD | git patch-id --stable` before and after the rebase per Review Invalidation:

- Unchanged `patch-id` and no conflict/shared-file/CI-rule drift: prior independent verification verdicts carry over; run only the task's minimal post-rebase verification on the new HEAD.
- Changed `patch-id`, conflict resolution, or shared-file/caller drift: re-run Required Checks and verification on the new HEAD.
- If concurrent trunk advances force a 3rd rebase past merge prep, halt and report `BLOCKED` so the coordinator serializes colliding work.

Done when: rebase finishes, verification passes, and `main` is an ancestor of the source branch HEAD.

## 5. Fast-Forward main

Before fast-forwarding, run the [Preview Gate](references/closeout.md#preview-gate) and satisfy the confirmation criteria for the current branch. Advance `main` with Compare-and-Swap semantics so concurrent advances are never overwritten:

- `main` is checked out in a worktree: verify `git rev-parse main` still matches the pinned base SHA, then run `git merge --ff-only <source-head>` in that worktree using the verified pinned SHA.
- `main` is not checked out anywhere: verify the old `main` is an ancestor of the source HEAD, advance it with `git update-ref refs/heads/main <source-head> <old-main-head>`, then return to the Main Worktree and check out `main`.

If fast-forward, the old SHA check, or the post-merge Main Worktree `git status --porcelain=v1` snapshot comparison fails, report `BLOCKED` and preserve the current state.

Done when: local `main` contains the verified source HEAD, the Main Worktree is on `main`, and no new dirty paths appeared in the Main Worktree.

## 6. Verify and Close Out

Run the minimal post-merge check on `main`. Once it passes, verify preview attachments and clean local caches per the [Preview Gate](references/closeout.md#preview-gate).
Then follow the [Merge Closeout Contract](references/closeout.md) to close direct issues, reclaim the Task Worktree, delete the source branch, and perform per-item Read-Back.

Done when: verification on `main` passes and the closeout contract returns `COMPLETE`.

## 7. Report

Report the new `main` HEAD, merged commits, where task changes were committed, and every item required by the closeout contract.
If the merge succeeded but items remain open or unreclaimed, report `BLOCKED` and list the recovery actions.
