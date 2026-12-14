# Worktree and Local Cache Disk Reclamation

This playbook deletes local state with no code-review safety net; the gates below are the review itself. Routine single-task cleanup after merge belongs to [`git-worktree`](../../git-worktree/SKILL.md) section 5 (`worktree.sh gc --apply`); use this playbook for bulk cleanup of stale worktrees, external tool worktrees (e.g., T3 / IDE trees), simulators, and caches to reclaim disk space.

1. **Snapshot and full inventory.** Record `df -h /` first. Enumerate every worktree path from `git worktree list --porcelain` — never type directories from memory (avoids missing `.cursor/worktrees/`, `*.wt/`, or other tool directories per `principle-encode-lessons-in-structure`); for managed Task Worktrees also run `worktree.sh ls` and read-only `worktree.sh gc`. Collect per worktree: size, mtime, merged status against target base (explicitly compare against `origin/<branch>` when a PR targets a non-default branch), tracked uncommitted changes (`wip:N`), untracked temp files (`scratch:N`), linked PR status, and holding processes (`lsof`). Run slow scans in the background. Done criteria: pre-cleanup `df -h /` and complete classified worktree table.
2. **Classification is advisory, not deletion authorization.** Active or pinned sessions are the source of truth for usage (per `principle-prove-it-works`). Cross-check every candidate against currently pinned and active sessions from the user or host sidebar; keep any worktree still used by a pinned session even if tools mark it `safe`.
3. **Verify suspected active worktrees with a Read-Only Subagent.** For worktrees with recent session logs or unclear ownership, dispatch a Read-Only Subagent per `principle-guard-the-context-window` to inspect the matching session logs (logs are large — do not dump into main context) and report whether the session is still active/pinned and whether it spawned repro or sibling worktrees. Done criteria: every candidate's occupancy status is backed by evidence, with no guessing.
4. **Stop on irreversible loss.**
   - `wip:N` (tracked uncommitted changes): deleting a clean worktree is recoverable from its branch, whereas uncommitted changes are lost permanently. Show `git diff` first and wait for explicit user decision.
   - `scratch:N` (untracked temp files): list every filename before deleting.
   - Autonomy boundary: clean, merged worktrees confirmed free of sessions/processes may proceed to cleanup; hold any `wip`, unmerged, or active worktree.
5. **Reclaim the confirmed set and verify.**
   - `worktree.sh`-managed trees: run `worktree.sh gc --apply` from the Main Worktree first (4-condition safe GC, without `--force`).
   - Other stale or external tool worktrees explicitly confirmed by the user: run `git worktree remove <path>`; add `--force` or remove leftover directories only after confirming zero uncommitted loss and that leftovers are ignored build artifacts, then run `git worktree prune`. Keep branch refs by default unless the user also authorized deleting them.
   - Re-run `df -h /` and `git worktree list --porcelain` to verify.
   Done criteria: target trees removed from both list and disk, with before/after `df -h /` delta recorded.
6. **If disk is still tight, clean simulators and local caches (macOS).** Clean only caches not claimed by the user; list sizes and ask confirmation before irreversible caches:
   - iOS Simulators: `xcrun simctl --set testing delete all` (XCTestDevices clones), `xcrun simctl delete unavailable`, check old runtimes with `xcrun simctl runtime list`, and after confirmation run `xcrun simctl runtime delete <id>`.
   - Other large consumers: Xcode `DerivedData` and `iOS DeviceSupport`, IDE backup/snapshot directories, package manager caches (`pnpm`, `uv`, `brew`, `yarn`).

Reply with three items: before/after `df -h /` and space reclaimed; list of cleaned worktrees and caches; one-line reason for every retained item (which session/process holds it, or uncommitted/unmerged changes).
