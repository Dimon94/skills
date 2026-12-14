---
name: no-comments
description: 在 dimon-mode 下编写、修改或审查代码与测试时使用，也可单独调用。清理无用注释，保留必要约束与公开合同，修复注释掩盖的绕路代码。
---

# No Comments

Read [Comment Sicko review rules](references/comment-sicko.md) first. Express intent through naming, types, and structure when writing code. Determine review scope by entry point:

- In the `dimon-mode` development flow, review only this task's code and test changes, including new files.
- When invoked standalone via `/no-comments` or `$no-comments`, use the files or diff specified by the user; otherwise use the current diff against the base branch (default `main`), including staged and working-tree changes.

Report nothing to review if the diff is empty. Use adjacent code only for gathering evidence. In a read-only task, stop and report after step 2 so the original implementer applies fixes.

## Steps

1. If you are the delegated read-only reviewer, inspect directly per the rules without re-spawning. Otherwise spawn one Read-Only Subagent via the host's native interface, passing the rules, scope, and target project standards. If the host does not support spawning or the task forbids it, self-review and note the missing independent perspective.
2. Audit every deletion, keep, and Root Cause fix proposal. Reject out-of-scope claims, assertions without code coordinates, and misdeleted exceptions; reject the report if the reviewer edited any file. For `IMPORTANT`, `do not remove`, suppressions, and workaround excuses, trace to the concrete symbol and invoke `how` or `why` when needed. Mark insufficient evidence as `Unknown` and keep it pending; shortening a comment is not a fix. On rejection, rerun once with the reasons named; on a second rejection, fail explicitly without applying the report.
3. Delete confirmed useless comments. For special cases in our own code, first ask whether deleting a dead path, parameter, or workaround—or using the real API, clear naming, types, or simpler structure—makes the explanation unnecessary. Sketch a minimal shape before structural changes, then fix the Root Cause within authorized scope. If the Root Cause is out of scope, report exact coordinates and open items rather than stacking symptom guards.
4. For constraints such as `do not remove` or fixed wording that can be expressed via types, runtime validation, tests, or lint, propose the lowest-cost encoding. Implement directly if already authorized; otherwise wait for approval and keep valid unencoded constraints in the meantime. Keep necessary comments about external platform quirks. Before deleting a correctness or safety suppression, fix the underlying issue and run the relevant check; if unverifiable, keep it and report the block.
5. Run the minimal relevant verification for the target project and inspect the diff to confirm it contains only accepted in-scope changes. Report deletion count, keep reasons, Root Cause fixes, restored items, rerun count, constraint encodings, and `Unknown`. Never claim unverifiable behavior is fixed. Invoking this skill grants no commit, push, or release permission.
