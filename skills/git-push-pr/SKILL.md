---
name: git-push-pr
description: Push a verified branch and create or update exactly one GitHub pull request. Use when the user asks to 推送远程/建 PR/更新 PR and grants push authority. Read-only without explicit authority; never approves, merges, or closes issues.
---

# Git Push PR

Push the current branch and bind it to exactly one GitHub PR. Push and PR
mutation require explicit authority for this branch; without it, run the
checks below read-only and report what would happen.

## 1. Prove the branch

- Worktree is clean. Dirty → commit per `git-commit` first, or stop.
- Fetch the target branch (`git fetch origin <target>`) and confirm the source branch is ahead of and not behind `origin/<target>`. If behind, rebase directly onto `origin/<target>`; on conflicts, resolve them per both sides' intent and rerun checks—never `--abort` unilaterally. Keep the source branch for pushing; `git-rebase-main` merges and reclaims the source branch, so do not invoke it when only updating a branch for a PR.
- Run the branch's deterministic local CI gate before pushing: canonical lint/typecheck/tests, `Required Checks` (`required-checks.js` when coverage records exist), AEL closeout (`ael check --no-daemon --strict` and `ael diff --base origin/<target> --fail-on-breaking` when `.ael/` exists), and diff-based **Mutation Testing** / `verify-oracle-*` when configured. Unverified work does not get pushed.
- Run the [Preview Gate](../git-rebase-main/references/closeout.md#preview-gate) before pushing.

## 2. Check existing PRs

Prefer the host's native `pull_request_*` tools when available; otherwise run `gh pr list --head <branch> --json number,state,headRefName`.

- Zero → create in step 3.
- Exactly one → update it (title/body refresh if the branch's story changed).
- More than one open for the same branch → stop, report the duplicate.
  Never batch-create.

## 3. Push and bind

1. `git push -u origin <branch>`. Non-fast-forward rejection → stop and
   report; never force-push without explicit rewrite authority.
2. Create (`pull_request_create` or `gh pr create`) or update (`gh pr edit`) the single PR. Before drafting or refreshing the body, read `mattpocock-skills:pr` (runtime entrypoint: `~/.agents/skills/pr/SKILL.md`) and follow its template. Place two compact, scannable blocks at the top of the PR body so the human reviewer can decide merge/queue in one glance:
   - **Intent**: 1–3 lines from `/in-your-own-words` or the linked Issue stating what changed and why.
   - **Verifiable Attestation**: fixed baseline and pushed head SHA, exact deterministic commands run and pass/fail results (CI, AEL, Required Checks, Oracle/Mutation), whether risk-gated `code-review` ran or skipped (`deterministic-only`), and any unrun checks or remaining risks.
   Only link issues directly resolved by this PR via `Closes #n`.
3. Read back via the host PR tool or `gh pr view --json url,headRefOid,state` and confirm the PR head
   matches the local commit just pushed.

## 4. Report

PR URL, branch, pushed head SHA, and that approval/merge was left untouched.

## Boundaries

- No `gh pr merge`, no approval, no issue close — those belong to
  `gh-merge-pr`.
- Remote-write authority covers this branch and this one PR only.
