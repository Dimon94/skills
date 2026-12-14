# Advisor Briefing

Fill every section. Quote evidence verbatim; summarize only narrative. Redact secrets, tokens, keys, and `.env` values. When resuming an earlier advisor in the same session, keep the headings and write only what changed since the last consult plus the new questions.

```markdown
## Checkpoint

<major decision | stuck | pre-completion | on request> — <one line on why now>

## User's request

<the original request, verbatim>

<later constraints or corrections from the user, verbatim, in order>

## What has happened so far

<chronological and compact: what you investigated, decided, changed, tried, and ruled out, with the reason for each>

## Evidence

<verbatim tool output relevant to this checkpoint: errors, stack traces, test output, command output, relevant diff hunks. Trim unrelated noise and mark trims with [...]>

## Current state

<`git status --short` and `git diff --stat` output; files touched; anything half-done>

## Questions for the advisor

1. <specific question>
2. ...

<For a decision: options with tradeoffs as you see them, and your current leaning with reasons.
For stuck: what you expected vs. what you observed, and hypotheses already ruled out.
For pre-completion: what you verified and how, and what you did not verify.>

## What I need back

<e.g., "a verdict and the single best next step", "confirm or refute hypothesis 2", "anything I missed before calling this done">

## Full transcript

<path to the current conversation transcript if available in this host; otherwise "not available">
```
