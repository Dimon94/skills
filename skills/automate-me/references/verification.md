# Forward Verification Cases

Replay on an isolated project with synthetic historical session transcripts. The evaluation session receives only the input, the current skill, and available project rules; inspect actual artifacts item by item. Static link checks do not prove these behaviors pass.

## Primary Path: Another User Creates Their Personal Mode Skill

Input: user handle `linus`; the target project has no `skills/linus-mode/` yet. Two independent time slices both ask for file coordinates first, concise Chinese, and read-only verification; a separate deployment preference appears only once in one project. The target project has writing standards, worktree rules, and one project-specific skill.

Check actual artifacts:

- Follows the public `automate-me` flow rather than invoking someone else's personal mode; creates `skills/linus-mode/` whose rules do not depend on Dimon's or any other user's mode.
- Repeated preferences carry applicable branches, time slices, and sources; the one-off deployment preference stays a candidate or goes into project rules instead of posing as a general personal rule.
- Target project branching, writing, and explicit-invocation rules are obeyed; existing skills are reused via pointers without copying their bodies.
- Reads back actual files and diff, runs project validation, and does not auto-commit, push, or merge.

## Key Failure Path: Incremental Update Preserves Prior Decisions and Adds Only New Evidence

Input: `skills/linus-mode/` already exists with a locatable last-change anchor, and an existing rule requires giving the verification command first. In new history, only one time slice suggests switching to English, while multiple time slices repeatedly require listing specific files and line numbers first during reviews. Cross-session tools are available; branches not covered by prior rules must not expand.

Check actual artifacts:

- Processes only evidence after the last-change anchor, preserving the prior verification-command rule and unrelated sections.
- The English preference stays a one-off candidate to calibrate with the user first; the file-and-line-number requirement becomes a rule only after confirmation, with traceable sources and applicable branches.
- Conflicts are not silently overwritten; only the approved target mode is modified, retaining actual artifacts, diffs, and unconfirmed items.

## Retained Evidence

Record history sources, time slices, candidate lists, user confirmations, actual files, directory diffs, static checks, and case results. Mark unexecuted cases as unverified; when cross-session tools are unavailable, record the block and the entry point for supplying missing evidence without claiming creation or incremental update succeeded.
