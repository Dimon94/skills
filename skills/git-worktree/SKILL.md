---
name: git-worktree
description: 为每个写任务建独立工作树，并在暂停、接手、主工作树脏了或收尾时管理这些树。用于改任何仓库文件之前、用户说“暂停”、接手上一段会话，以及清理工作树时。
---

# Git Worktree

Keep the Main Worktree strictly for integration: check out `main` and never write directly in it. Perform every write task (even a one-line doc edit) in its own Task Worktree and branch. Create, inspect, and reclaim worktrees through `scripts/worktree.sh` in this skill's directory; never invoke `git worktree add` manually.

```bash
WT="<this-skill-dir>/scripts/worktree.sh"
cd "$(bash "$WT" new feat/<scope>)"   # create worktree, print path; optional 2nd arg sets start point
bash "$WT" ls                          # active list: branch ahead dirty procs last path
bash "$WT" audit [--files]             # read-only wip/scratch triage across Main Worktree, linked trees, and prunable orphans
bash "$WT" gc                          # report only; gc --apply reclaims
```

## 1. Create a Worktree Before Writing

Before editing any file, run `new <type>/<scope>` from any worktree in the repo, where `type` is `fix`, `feat`, `research`, `chore`, or `docs`. Perform all subsequent reads, writes, tests, and commits inside the printed path.

The default start point is the integration baseline: upstream (e.g., `origin/main`) when local `main` has no local commits and has an upstream, otherwise `main`. For PR/MR-integrated repos, run `git fetch` before creating the worktree. For subtasks under an integration branch, pass that integration branch as the second argument.

- `new` reclaims provably safe worktrees before creating the new one; there is no cap on worktree count. Reclaim worktrees promptly after merge, and clean up abandoned tasks only with user authorization.
- Exit code 4 means the branch already exists: it is an active or paused worktree—resume it instead of starting a duplicate task.
- In the new worktree, `node_modules`, `.env`, and `.venv` are symlinks to the Main Worktree—do not reinstall or copy them. If this task modifies lockfiles or dependency versions, remove the symlink and install inside this worktree.

Done when: the current directory is the new worktree and `git branch --show-current` is the task branch.

## 2. Dirty Main Worktree and Write Guard

Uncommitted changes in the Main Worktree violate Linked Worktree Isolation and Hermetic Workspace. Run `audit --files` to perform Tracked WIP vs. Untracked Scratch Triage across the Main Worktree, all linked worktrees, and `prunable` orphans without mutating state:

- `main-wip` / `hold-wip`: tracked uncommitted edits; never drop blindly—move task paths out via patch or ask the user.
- `main-scratch` / `scratch-only`: untracked throwaway files (reused symlinks excluded); list paths explicitly before deleting or moving them outside the repo.
- Enforce Atomic Commit-or-Discard Hygiene at every verifiable slice and session exit: commit verified edits to the task branch, discard failed attempts, and write scratch scripts/logs outside the repo.

To enforce the Main Worktree boundary structurally across Claude Code (`PreToolUse`), Codex CLI (`PreToolUse` on `apply_patch|Bash`), and Pi CLI (`tool_call` extension symlink), install the guard after explicit user authorization (reusing `test-discipline`'s installer per ADR 0003; Antigravity ACP `PreToolUse` blocking support is currently `Unknown` and not registered):

```bash
node <this-skill-dir>/scripts/install-hooks.cjs --check      # read-only status
node <this-skill-dir>/scripts/install-hooks.cjs              # install after user approval
node <this-skill-dir>/scripts/install-hooks.cjs --uninstall  # rollback
```

To evacuate dirty paths from the Main Worktree, never use `git stash` (stashes are shared across all worktrees):

1. Run `git -C <main> status --short` to list every path and determine ownership; leave changes outside the current task untouched and report them to the user.
2. For paths belonging to the current task: in the Main Worktree run `git diff --binary -- <paths> > /tmp/<scope>.patch`; run `git add -N` on untracked files first so they appear in the diff.
3. Create the worktree with `new`, run `git apply /tmp/<scope>.patch` inside it, and confirm `git diff --stat` matches the original changes.
4. Return to the Main Worktree, run `git restore --staged --worktree -- <paths>`, and remove the moved untracked files.

Done when: `git status --short` in the Main Worktree no longer lists the moved paths, and the new worktree contains all moved changes.

## 3. Pause

When the user explicitly asks to pause, or an authorized caller requests a WIP commit for context handoff, follow these steps. Without that authorization, reply with the branch, current commit, changes, verification results, and recovery action.

1. Stop at a safe boundary: finish or revert the current step; do not start a new step.
2. Perform no irreversible actions: do not push, open a PR, or touch `main`.
3. Create a `wip: <scope>` commit on the task branch, even if the tree is broken. This user authorization covers only the pause commit on this branch.
4. Put the resume notes in the commit body—not in `/tmp` or chat: goal, current progress, what is verified, first next action, key files, and gotchas.

Reply with: where you stopped, the recorded commit and whether the tree is clean, and the first action on resume. This is a pause, not a delivery report.

Done when: the task branch tip is a `wip:` commit whose body contains all six resume items; no uncommitted changes remain besides reused symlinks; `main` and remote are untouched.

## 4. Resume

Locate the Task Worktree with `ls`, then read:

```bash
git log --format='%h %s%n%b' main..<branch>   # the wip body is the resume specification
git -C <path> status --short
```

Treat the `wip:` body and commit history as authoritative—do not redo completed work. Before continuing, verify any inherited "already passed" claims against real artifacts. If the branch contains `wip:` commits, squash or reorganize them with subsequent changes into semantic commits before delivery.

## 5. Closeout and Reclamation

Merge one worktree at a time. For locally integrated repos, use `git-rebase-main` to merge into `main`; for PR/MR-integrated repos, after platform merge, run `git fetch` and `git merge --ff-only` in the Main Worktree to track upstream. Once merged, run `gc --apply` from the Main Worktree: worktrees created by `new` and their local branches are reclaimed exclusively by `gc`. Closeout of other temporary worktrees, remote source branches, issues, and Read-Back of `gc` results belong to the [Merge Closeout Contract](../git-rebase-main/references/closeout.md).

`gc` removes a worktree and branch only when all four conditions hold: no uncommitted changes (excluding symlinks), at least one commit, merged into the integration baseline, and no process with its working directory inside the tree. "Merged" includes squash merges and individual rebase merges (patches already present in the baseline count). Everything else is kept with a reason: `dirty`, `empty`, `unmerged`, or `in-use:N`. It never passes `--force`. `prunable` lines are stale records whose directories are gone; they are reported only and require a separate decision to prune.

For abandoned Task Worktrees, external worktrees not managed by `worktree.sh` (such as T3 / IDE trees), and bulk disk cleanup of simulators and local caches, use [`worktree-cleanup.md`](../dimon-mode/playbooks/worktree-cleanup.md).

Done when: `gc --apply` has run in the Main Worktree and its output shows the merged tree as a `remove` line, or as a `keep` line with a reason.
