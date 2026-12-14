# Session Pickup and Cross-Session Recall

Records left by prior sessions and shared ground truth (git, PRs, Linear Issues, incident logs) are authoritative inputs. Read them — do not redo them. Use this playbook after session compaction, returning after days away, or recalling "where did I leave off" across sessions.

1. **Lock the scope.** Define the time window (default: last 7 days), topic, and current workspace (never read unrelated private chats across projects); if the user already gave a complete status brief, use it directly and skip mining.
2. **Find records and sweep shared ground truth.**
   - **Local sessions and worktrees**: read `ls` and `wip:` bodies per `git-worktree` section 4; read this project's session logs and compaction summaries (sorted by true mtime; for long logs read the tail first then grep for decision points; delegate large chunks to a Read-Only Subagent and receive summaries only).
   - **Shared ground truth (mandatory when a specific feature, file, or bug is named)**: check `git log` / `gh pr list` / Linear Issue comment history and revert records in parallel, so reading only personal chats never misses fixes or reverts made by others.
3. **Verify against live state.** For every discovered branch, PR, and ticket ID, Read-Back true current state via `git` / `gh` / tracker rather than trusting stale conversation claims.
4. **Compare done vs. planned and name the resume point.** Do not re-run repros already confirmed in the previous session, and do not redo finished work; before delivery, verify inherited "already passed" claims on the real artifact per `principle-prove-it-works`.
5. **Route remaining work to the matching playbook or Skill** and continue.

## Compact Brief Format (Trim Details Before Leads When Over One Screen)

- **Overview (≤5 bullets)**: what this is and where it is blocked.
- **Lead list (one line each, mandatory status tag)**: `[merged #N]`, `[open PR #N]`, `[in flight <branch>]`, `[verified, uncommitted]`, `[reverted #N]`, `[planned, not started]`.
- **Recurring issues (≤5 bullets)**: include attempted fixes that failed or were reverted to avoid stepping into old traps.
- **Next step**: the single highest-value concrete resume action.
