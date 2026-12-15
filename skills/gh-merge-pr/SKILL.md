---
name: gh-merge-pr
description: 审查并合并单个 GitHub PR，读回落地结果、关闭对应 Issue、删除源分支并回收临时工作树。用于 current-head Review 或完整合入收尾；仅 Review 保持只读，裸分支转交 git-push-pr。
---

# GH Merge PR

Own a single GitHub PR from current-head Review through full closeout. During Review, only read remote state, prepare an isolated checkout, and generate reports. When the user explicitly asks to merge the PR, land it and complete closeout; reuse existing session authorization, with scope and completion criteria governed by the [Merge Closeout Contract](../git-rebase-main/references/closeout.md).
Orchestrate multi-PR and stacked-PR landing via [`shipping.md`](../dimon-mode/playbooks/shipping.md), and iterative single-PR cleanup (conflicts, discussions, CI) via [`babysit.md`](../dimon-mode/playbooks/babysit.md).

## 1. Bind the Review Packet

Read the PR identity, target branch, head SHA, commits, diff, body, linked MMF Issue (`Done Means`, `AEL:`, `UI:`), `.ael/` boundaries (if present), repository standards, checks, review status, and unresolved discussions:

```bash
gh pr view <n> --json number,title,body,url,headRefOid,headRefName,headRepository,headRepositoryOwner,isCrossRepository,baseRefName,state,isDraft,mergeable,reviewDecision,statusCheckRollup,closingIssuesReferences
```

Fetch base and PR head, then record the fixed three-dot diff command and commit list in an isolated checkout.
Every Review Subagent must receive the exact same Review Packet; block immediately on missing PR identity, unresolvable base/head, or an empty diff. Rebuild the Packet by default when the head SHA changes; for verdict carryover rules under rebase-only or test/doc/lint-only changes using `patch-id` and build equivalence, follow step 3 of [`shipping.md`](../dimon-mode/playbooks/shipping.md). Record the Main Worktree, source branch and remote, any Review worktree created for this run, and the Task Worktree so closeout can locate them.

Done when: the Packet uniquely identifies the repo, PR, base, head, diff, MMF/contract inputs (`Done Means`, `.ael/`, `UI:` if any), and standards sources, and all closeout targets are locatable.

## Review Rounds

Review this PR in a single round, as defined by `code-review`; one round includes the primary review and any triggered specialist reviews. If the caller already has an MMF Review covering this PR, reference it directly without rerunning.

Fix commits do not open a re-review: once the counterexample for each P0/P1 turns green and Required Checks pass again, close the finding and list the counterexample commands and results in the report. Clean merges and conflict resolutions are likewise verified by tests. If a counterexample cannot be turned green, return `BLOCKED` with unresolved items and do not proceed to landing.

## 2. Fixed Primary Review

Launch a Read-Only Subagent to run `code-review` against the Review Packet. `code-review` owns the single-backbone **Independent Verifier** pass (mechanical + `.ael/` **Contract Crystallization** gates, real-environment `parent vs head` **Differential Verification**, inline high-risk surface probes, and P0/P1 counterexamples); this skill supplies only the fixed point, full diff, commit list, MMF/contract inputs, and standards sources without duplicating its review rules.

When `.ael/` exists in the target repo, `code-review` verifies `ael check --no-daemon` passes and no ephemeral `.ael/changes/<mmf>.k` remains. When no remote MMF Issue is linked, verify directly against executable tests, `.ael/` (if present), and the PR diff; never fabricate requirements. Wait for the primary review to finish before deciding on specialist reviews so later steps do not dilute the fixed primary review.

Done when: the Independent Verifier emits a current-head `PASS` or `BLOCK` verdict (with **Verifiable Attestation** when required by MMF closeout/orchestrator gates).

## 3. Evidence-Based Specialist Reviews

Select specialist reviews strictly from user requests, the MMF contract, changed paths, and primary review findings.
Bind each triggered skill to the same Review Packet; except for those marked `(user-invoked)`, run each in an independent Read-Only Subagent:

| Skill | Trigger Evidence |
| --- | --- |
| `complexity-optimizer` | Explicit performance targets, or diff hits nested scans, N+1 queries, render recomputation, large data, or hot paths; review only the diff and direct call chain |
| `thermo-nuclear-code-quality-review` (user-invoked) | User explicitly requests a strict maintainability review, or primary review uncovers major structural risk |
| `vercel-react-best-practices` (user-invoked) | Diff changes React/Next.js rendering, data fetching, or bundle behavior |
| `supabase-postgres-best-practices` (user-invoked) | Diff changes Postgres/Supabase queries, schema, RLS, or connection settings |
| `blast-radius` | Diff touches shared libraries/public interfaces, DB schema, wire format, feature flags, or cross-language data readers; user explicitly requests blast-radius analysis; or primary review finds unclear external impact from a small diff |

Skills marked `(user-invoked)` cannot be invoked by the model and do not enter a Subagent: when triggered, hand over the Review Packet, ask the user to run `/<name>`, and wait for their report before entering step 4.

Read-only means no edits to product files; `blast-radius` may run forensic scripts and tests to prove safety facts, but its output must be limited to reports and evidence—never stage, commit, or modify product code.

If none trigger, record `Specialist Review: none`. If a triggered skill is unavailable, record a Review gap; do not proceed to landing until all selected specialist reviews complete.

Done when: every piece of trigger evidence maps to a selected skill or an explicit Review gap, with zero unsupported specialist invocations.

## 4. Aggregate Current-Head Verdict

Preserve the primary Independent Verifier verdict and findings (plus any compatibility `ItemVerdict` output), and place each specialist report in its own section. Never let specialist conclusions override the primary review, and never collapse separate findings into a single score.

Treat provider state strictly as evidence: read `reviewDecision`, checks, mergeability, and unresolved discussions separately. Green CI and automated bot approvals do not replace an independently verified Verdict (see step 1 of [`shipping.md`](../dimon-mode/playbooks/shipping.md)).
Return `REVIEWED` only when all of the following hold:

- Primary review is complete and the counterexample for every blocker is green;
- Every selected specialist review is complete with zero unresolved blockers;
- Required Checks have terminally succeeded, discussions are resolved, and the PR is mergeable;
- The PR head still matches the Review Packet's head SHA, or subsequent commits contain only fixes with green counterexamples and clean merges;
- P2 findings are deduplicated and filed in the tracker, or listed as pending items for the user; P2 and P3 do not block.

If any state is pending, unknown, failed, or inconsistent, return `BLOCKED` with recovery actions. During the Review phase, do not modify product files, stage, commit, push, approve, merge, or mutate issues.

Done when: the Verdict is bound to the current head, with evidence for every blocker, gap, and provider gate.

## 5. Land the PR

Landing requires explicit user authorization to merge this PR, targeting the branch recorded in the Packet; existing session authorization remains valid.
Review-only requests stop after reporting in step 4.

1. Run the [Preview Gate](../git-rebase-main/references/closeout.md#preview-gate) for the reviewed head.
2. Re-read the head SHA. If it changed, return to section 1.
3. Run `gh pr merge <n> --match-head-commit <reviewed-head>` using the user's chosen strategy (default: `--merge`). Branch and worktree cleanup happens in step 7; do not pass `--delete-branch` here. Enable `--auto` per step 4 of [`shipping.md`](../dimon-mode/playbooks/shipping.md) only when the Verdict covers the current head and is authorized.
4. If branch protection or the merge queue rejects the merge, stay `BLOCKED`; use `--admin` to bypass protection only with explicit user authorization.

Done when: provider Read-Back reports `MERGED` and a merge SHA; entering a merge queue or enabling auto-merge is still a waiting state—do not close issues or delete source branches yet.

## 6. Parity Read-Back

Read back and confirm each of the following separately:

- The PR is `MERGED` with a merge SHA;
- After `git fetch origin <target>`, the remote target contains the merge SHA;
- Sync the target branch's worktree via `git pull --ff-only` to the read-back remote target HEAD and confirm it is clean; sync `main` only when `main` is the target branch, preserving and reporting any pre-existing unrelated changes in the Main Worktree per the closeout contract;
- The minimal post-merge check passes.

If `--ff-only` fails because local `<target>` has commits absent from remote, run `git cherry -v origin/<target> <target>` to classify them. If every line starts with `-` (patches already on remote), align local `<target>` to remote and continue. If any line starts with `+`, list those commit titles and ask the user whether to save them to `hold/local-<target>-<date>-<sha>` before aligning or leave the working state as-is, including the classification results in the question.

If any SHA is missing or mismatched, stay `BLOCKED` even if the provider reports merged.

Done when: parity holds across provider, remote target, local target, and active worktree.

## 7. Issue, Branch, and Worktree Closeout

Execute every step of the [Merge Closeout Contract](../git-rebase-main/references/closeout.md). Supply the same Packet's reviewed head, PR merge SHA, parity and post-merge check evidence, and the object inventory recorded in step 1.

Done when: the contract returns `COMPLETE`; direct issues are closed, and the source branch and temporary worktrees have cleanup Read-Back or an explicit not-applicable / retention rationale. `MERGED` or parity alone does not substitute for completed closeout.

## 8. Report

Report the Review Packet base/head, primary review, specialist selections and rationale, Verdict, merge SHA, parity evidence, per-item closeout contract results, unrun checks, and remaining risks. Report `REVIEWED`, `MERGED`, and closeout `COMPLETE` separately; if merged but closeout is incomplete, still report `BLOCKED` with recovery actions.

Route confirmed product defects from review findings to the debugging workflow; file new issues for requirement or product-intent gaps. This skill does not fix product code: handle PR discussion and CI cleanup via [`babysit.md`](../dimon-mode/playbooks/babysit.md), and multi-PR or stacked landing via [`shipping.md`](../dimon-mode/playbooks/shipping.md). On a real merge/rebase conflict, verify both sides' intent, resolve it, and rerun checks—never `--abort` unilaterally.
