# Placement Rules for Environment Changes

## Implementation vs Review

All work goes through two stages: implementation and review. The implementation agent carries the highest Context Pressure—it handles exploration, coding, and debugging failures. The review agent carries the least—it receives a diff, needs no exploration, and rarely writes code or debugs.

Therefore, the review agent enforces coding standards, not the implementation agent. When the review agent misses a mistake, update review rules or add an automated check rather than piling rules into implementation-side standing instructions.

## Automated Checks

- Read the project's own check commands first: `package.json` or build-tool lint/check scripts and CI workflows. An existing check that is unwired or silently broken is itself the finding—do not reinvent it.
- A repository with no guardrails (no pre-commit hook and no CI job running lint, typecheck, or tests) is itself a finding: an un-linted repo is a standing missed opportunity, not a neutral default.
- For mechanical violations, pick the cheapest option for the project's language and existing guardrails: a custom rule in the project's linter, a new pre-commit hook, or a new CI job. Default to building a check over writing a rule.

## Files

- `AGENTS.md` / `CLAUDE.md`: pushed into the context window of every agent working in this repo. Use very sparingly, usually only for Navigation Pointers to other files. When bloated, move steering instructions to coding standards or automated checks.
- Coding standards docs (e.g., `CODING_STANDARDS.md`): read during review, not implementation. Once over 1,000 lines, add Navigation Pointers to docs folders.
- `docs/`: reference files pointed to by other files. Check existing docs before creating new ones.
- Skills: well suited for "docs" because their `description` enters the agent's context window, and for user-invoked commands.
