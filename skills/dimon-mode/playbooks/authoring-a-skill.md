# Authoring or Editing a Skill

Write Skills only in the `my-skills` repo, inside its Task Worktree.

1. Automatically read and apply `writing-for-agents` (host full name `mattpocock-skills:writing-for-agents`) to draft and review, while following [Throughout Development](../SKILL.md#throughout-development). Document ownership is defined in `my-skills` `docs/agents/writing-standards.md` section 4.
2. Validate: run `node scripts/check-skills.js` at the worktree root; exit code 0 is required to pass. `known` lines are registered broken links in Upstream Snapshots — leave them alone; fix every `error` line.
3. Structural changes (steps, routing, gates, script interfaces): if the edited Skill has `references/verification.md`, verify actual artifacts against its forward cases. Skip this step for wording-only edits.
4. Once validation passes, automatically commit via `git-commit` and integrate into `main` via `git-rebase-main` (including `worktree.sh gc --apply` to clean up the Task Worktree) without waiting for manual trigger.

When you repeatedly encounter a workflow with no owning Skill, propose creating one.
