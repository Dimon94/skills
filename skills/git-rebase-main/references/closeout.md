# Merge Closeout Contract

`git-push-pr`, `git-rebase-main`, and `gh-merge-pr` run the Preview Gate before advancing.
`git-rebase-main` and `gh-merge-pr` read section 1 when binding the task, verify preview attachments after the merge and minimal verification succeed, and then execute sections 2–5.
This file owns the closeout rules for preview attachments, direct issues, source branches, and temporary worktrees created in this run. Callers supply the landing evidence.

## Preview Gate

- **AEL Contract Crystallization gate (when `.ael/` exists)**: Before pushing, merging, or fast-forwarding `main`, verify no ephemeral `.ael/changes/<mmf>.k` or temporary `Waiver` remains on the branch and `ael check --no-daemon` exits `0`. If any error remains, record `BLOCKED` and stop closeout.
- **Single-layer confirmation without duplicates**: Every UI-bearing task or legacy `Preview:`-locked task (including MMFs scheduled by [T3Code Autopilot](../../t3code-autopilot/SKILL.md#3-triage)) must pass the human confirmation Preview Gate below before merging. Non-UI AEL thin MMFs and Elastic Specs declaring `UI: none` skip `spec-preview delta` and `smyw` comparison and advance on Required Checks + Independent Verifier **Verifiable Attestation** (plus `smyw --adapter audit` morning review when orchestrated). If the same reviewed head already received user confirmation on the current comparison page or change preview and the code has not changed, reuse that confirmation directly without asking a second time between push and merge.
- When the linked Spec has a `Preview:` lock line, before pushing the PR branch, merging the PR, or fast-forwarding local `main`, invoke [`spec-preview`](../../spec-preview/SKILL.md) with `compare <repo> <issue> <version> <sha256> <as-built-file> <verdicts-json>`.
  Take the version and SHA-256 from the lock line and the per-item verdicts from `code-review`'s Independent Verifier (`ItemVerdict`).
  On `MissingEvidence`, supply the missing evidence. On `PreviewLockMismatch`, re-verify the lock line.
  Pause advancement in both cases. Once generated, open the returned `compare/plan.json` with smyw `serve.mjs` for the requirement author, who explicitly accepts deviations, omissions, or unplanned changes on the page—or sends it back. Wait for explicit confirmation of the current comparison page before pushing or merging.
  If sent back, continue implementation, regenerate the comparison page, and resubmit for confirmation.
  After merging and before closing direct issues in step 2, attach `compare/plan-v<N>.json` (confirmed) and `compare/plan.json` (as-built) to the Spec Issue via Linear MCP. Download both attachments and run `node <git-rebase-main>/scripts/closeout-preview.mjs <repo> <issue> <files-json>`.
  The [closeout script](../scripts/closeout-preview.mjs) verifies attachment bytes and removes the local preview directory.
  `files-json` is a JSON array of the two downloaded paths in any order. On upload, Read-Back, or verification failure, record `BLOCKED` and keep the local directory.
  For traceability, download both attachments from the Spec Issue and run `restore <repo> <issue> <files-json>` to rebuild `compare/plan.json`.
- When there is no `Preview:` lock line and the task changes UI (or the user explicitly requests a change preview), before pushing the PR branch, merging the PR, or fast-forwarding local `main`, invoke [`spec-preview`](../../spec-preview/SKILL.md) with `delta <repo> <issue> <items-json>`. Attach before/after screenshots for pages and UI nodes, before/after code coordinates for flows and backend changes, and before-fail / after-pass check output for bug fixes.
  On `MissingEvidence`, supply the missing evidence and pause merging. Once generated, open the returned `plan.json` with smyw `serve.mjs` for the user.
  Wait for explicit user confirmation of the current preview before merging or pushing. If sent back, continue implementation, update the preview, and resubmit for confirmation.
  After merging and before closing direct issues in step 2, attach `plan-v1.json` to that issue, download the attachment and verify byte parity, then remove the local preview directory. On upload or Read-Back failure, record `BLOCKED` and keep the local preview directory.
- **Post-merge As-Built UI Baseline refresh**: After code lands on mainline and before closing direct issues in step 2, if the target repo has a `DESIGN.md` (single-app repo root, or a `设计基线：` pointer in repo-root `AGENTS.md`), run [`spec-preview`](../../spec-preview/SKILL.md) `refresh-design [app-dir]` to refresh the as-built coordinates section while preserving the `## 视觉与交互约束` section byte-for-byte, then pass `checkDesignBaseline` zero-dangling-reference verification. If refresh or verification throws `DesignBaselineError`, record `BLOCKED`, preserve the workspace, and stop subsequent closeout actions.

## 1. Pin Closeout Scope

When the user requests the full merge workflow, closeout is covered by the same task authorization; reuse existing session authorization instead of asking step by step. Review-only or branch-sync-only requests stay within their original scope. Honor any project-specific confirmation passphrases or permission requirements; mark any unauthorized object `BLOCKED` and name the required authorization.

Build an object inventory accessible from the Main Worktree even after temporary trees are deleted:

- Direct issues: tracker, repo or project, ID, and acceptance criteria. Derive from the user-bound task or explicit PR closing references (`Closes` / `Fixes` / `Resolves` and variants); cross-check PR body and platform links, preserving cross-repo identity. Keep parent, sibling, blocker, and merely referenced issues read-only. If the relationship is unclear, record `Unknown` and block closeout.
- Local source branch and expected HEAD; source remote, its repo URL, and expected remote HEAD; target branch, landed HEAD, and ancestry containment. Record both SHAs separately; the expected remote HEAD must belong to the landed commit set. After a local rebase, pin the pre-rebase source HEAD and prove the expected remote HEAD is its ancestor. For PRs, also record the Review Packet head, `MERGED` state, and merge SHA. Delete fork branches only when owned by the user or explicitly authorized.
- Main Worktree, Task Worktree, any Review worktree created for this run, and each one's branch, path, and HEAD. Mark the reclamation owner for each Task Worktree: trees listed by `worktree.sh ls` belong to `git-worktree`; all other temporary trees belong to section 3 of this contract.
  When no issue, remote source branch, or temporary tree exists, record `not applicable` per item with query evidence. Record explicit retention instructions for any object the user asked to keep.

Done when: every object has confirmed ownership, authorization, and expected final state, with zero guessed IDs, remotes, or paths.
Execute the following steps in order; if any step blocks, stop further writes and preserve both the working state and completed results.

## 2. Close Direct Issues

Verify each acceptance criterion against post-landing verification evidence. For issues requiring deployment or external acceptance, local merge evidence alone is insufficient to close them. Write back the landed commit/PR, verification results, and remaining risks, then read the current state:

- Already closed: record platform Read-Back, accept PR auto-close, and do not repeat the mutation.
- Still open and acceptance passed: close via the target tracker, then read back the closed/completed state. On GitHub, use explicit repo flags: `gh issue close <id> --repo <owner/repo>` and `gh issue view <id> --repo <owner/repo> --json state`; on other trackers, use their state transition API. Archiving does not substitute for a completed state.
- Missing acceptance, identity, permission, or Read-Back: record `BLOCKED` and leave the issue open—never treat merged status as passing acceptance.

Done when: every direct issue eligible for closure has closed-state Read-Back, or query evidence proving none applies.

## 3. Reclaim Temporary Worktrees

Verify the task source HEAD is in the target history. For squash/rebase merges, prove landing via the same PR's reviewed head, `MERGED` state, and target containment of the merge SHA; PR number or closed issue status alone is insufficient for reclamation.

Stop services started by this task and release write ownership. Move deliverables, closeout evidence, and non-reproducible ignored files to a persistent location and verify them there, then switch the working directory to the retained Main Worktree. Split reclamation by owner:

- Task Worktrees listed by `worktree.sh ls` and their local branches: reclaimed by `git-worktree` section 5 (run `gc --apply` in the Main Worktree). This section only performs Read-Back to confirm both tree and branch are gone; if `gc` prints a `keep` line for the tree, record its reason as `BLOCKED`.
- Other temporary trees (such as a Review worktree created by `gh-merge-pr`): inspect each tree for `git status --porcelain=v1 --untracked-files=all`, ignored files, in-progress Git operations, and active sessions/processes. Leave any tree still used by another writer untouched; record `BLOCKED` whenever safe removal cannot be proved. Run `git worktree remove <path>` only on inventoried, provably reclaimable trees; if the command refuses, preserve the state and never pass `--force`.

Leave the Main Worktree intact; never run global prune, reset, or clean to manufacture a clean state.

Done when: both `git worktree list --porcelain` and the filesystem confirm target temporary trees are removed, or retention reasons are recorded as `BLOCKED`; the Main Worktree is untouched, and other tasks' trees change only under `gc`'s own rules.

## 4. Delete Source Branches

After all source-branch worktrees are released, re-verify the HEAD of every remaining local and remote source branch; each must still match its expected SHA. Retain `main`, the target branch, protected branches, and any source branch with new commits, reporting the reason.

- Local branches of `worktree.sh` Task Worktrees: already reclaimed by `gc` in step 3; only read back that `refs/heads/<source>` no longer exists.
- Other local source branches: run `git branch -d -- <source>` from the retained Main Worktree. If squash/rebase merge causes the ancestry check to refuse, use `git update-ref -d refs/heads/<source> <expected-head>` only after step 3's PR landing evidence is complete and local HEAD equals the reviewed head; any other refusal stays `BLOCKED`.
- Remote source branch: read actual state via `git ls-remote --heads <source-remote> refs/heads/<source>`. If already absent, record it; if still present and its SHA matches the expected remote HEAD, delete with an expected-SHA lease:
  `git push --force-with-lease=refs/heads/<source>:<expected-remote-head> <source-remote> :refs/heads/<source>`.
  This deletes only the specified source ref; on permission failure, protection, or SHA mismatch, retain it and report—the target branch is unaffected.

Done when: local `refs/heads/<source>` and remote `ls-remote` both confirm the source branch is gone; missing permissions, new commits, or deletion refusal are recorded as `BLOCKED`—never treat a missing tracking ref as remote deletion success.

## 5. Read-Back and Report

Read back the target HEAD, Main Worktree branch, and `git status --short --branch`; confirm target verification passed and the Main Worktree remains on its intended branch. For local merges into `main`, the Main Worktree must be on `main`; when a PR targets another branch, separately verify parity between the local target ref and remote target while keeping the Main Worktree on its original branch.
When the project mandates that `main` advances only via PR/MR, also read back `git rev-list --count origin/main..main`: if greater than 0, record `BLOCKED` and classify those commits per `gh-merge-pr` section 6.
The Main Worktree should be clean; list any pre-existing retained unrelated changes separately and do not claim clean. Report each item:

| Object | Required Evidence |
| --- | --- |
| Direct Issue | tracker + ID + closed-state Read-Back, or not-applicable basis |
| Local / Remote Source Branch | name + expected HEAD + post-deletion query result, or not-applicable / explicit retention basis |
| Temporary Worktree | path + post-removal list and path check + persistent location of deliverables |
| Target and Main Worktree | target HEAD + current branch + status + post-merge check |

Report `COMPLETE` only when every object eligible for closure, deletion, and reclamation has Read-Back. If any item is missing, report `BLOCKED`, distinguish landed code from incomplete closeout, and provide concrete recovery actions; on retry, read current state and process only unfinished items.
