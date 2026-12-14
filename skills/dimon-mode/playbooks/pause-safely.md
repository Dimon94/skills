# Pause Safely

Run when the user explicitly says pause (`暂停`). What counts as a pause, how to stop, and which recovery fields to record are owned by `git-worktree` section 3.

1. If any background commands or Subagents are running, stop them first and note what was stopped. Done criteria: no background command or Subagent for this task is still running.
2. Pause and commit `wip:` per `git-worktree` section 3; record everything stopped in step 1 in the `wip:` commit body. Done criteria: `git-worktree` section 3 done criteria are met, and the body lists stopped background commands and Subagents (or `none` if there were none).

Follow `git-worktree` section 3's reply format, plus one extra item: anything still only in session context and not yet on disk. Do not paste diffs.
