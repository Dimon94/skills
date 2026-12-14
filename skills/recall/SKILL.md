---
name: recall
description: "Reconstruct your recent working context from chat history, live state, and the shared record (git, PRs, Linear issues, incidents), then hand back a tight current-state brief. Use for /recall, 'recall my work on X', 'catch me up', or 'where did I leave off' before starting or resuming work."
disable-model-invocation: true
---

# Recall

Before starting or resuming work, rebuild the user's recent working context and hand back a tight capsule of where things stand now and what to do next. Keep it tight and on-topic. Read only what the in-scope threads need, then stop.

Your context lives in two records:
- **Your own chat history**: what you did and decided.
- **The shared record**: everything that happened around the same code under other names (git history, PRs, Linear issues, docs, and incident reports). Features with a long bug tail keep most of their story here, so never reconstruct from transcripts alone.

## Steps

1. **Classify, then route.** Resuming one specific interrupted or compacted chat belongs to [session-pickup.md](../dimon-mode/playbooks/session-pickup.md), not here. Turning habits into a durable skill belongs to `automate-me`. If the user already gave a full state capsule (paths, branch, change), use it and skip mining.
2. **Lock the scope before searching.** Pin the time window (default: last 7 days), the named topic, and the workspace (default: active workspace; never read another project's transcripts unasked). State the scope back. Never quietly turn "all" into "recent N".
3. **Sweep your chat history.**
   - In T3 Code, search current-project threads with `t3_thread_list` and read relevant slices with `t3_thread_read`. When local transcript files exist, order candidates by real modification time (`ls -t`), grep the topic first, read only matching regions, and skip the current chat plus noise (subagent, eval, and test chats).
   - For many chats, fan out read-only subagents on a fast model so raw transcripts stay out of the main thread. Each returns one block per chat: topic, user goal, decisions, open threads, struggles/corrections, and artifacts (PRs, tickets, branches) citing the thread link or UUID. For 1–2 chats, read directly.
4. **Sweep the shared record by default.** Whenever the topic names a feature, file, subsystem, area, or bug, run parallel checks against git, `gh`, and Linear in parallel with chat mining to answer: what is the current state, what was tried and reverted or failed to hold, and what symptoms remain. Null results are findings; note any unavailable tool. Skip only for pure activity recall with no named target ("what did I do this week").
5. **Verify against live state.** Check surfaced PRs, branches, and tickets against live `git`, `gh`, and tracker state. When a conclusion hinges on what an agent actually ran, read the full transcript rather than a summary.
6. **Write the brief to the output contract below.** Stay on the named topic. If the capsule and thread lines outgrow a screen, cut detail before cutting threads.

## Output contract

Lead with the capsule, then thread status, then recurring problems, then the next move:

- **Capsule**: at most 5 bullets stating what this work is and where it stands overall.
- **Threads**: one line each, prefixed with exactly one status tag: `[merged #N]`, `[open PR #N]`, `[in flight <branch>]`, `[verified, uncommitted]`, `[reverted #N]`, or `[planned, not started]`.
- **Problems**: at most 5 recurring issues, including fixes that shipped and got reverted, so the next attempt starts where the last one failed.
- **Next move**: the single most useful concrete action.

Cite chat findings by thread link/UUID and shared-record findings by source (PR #, issue ID, commit SHA). Keep unrelated adjacent tasks out unless they block this topic.
