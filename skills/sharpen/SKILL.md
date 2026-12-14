---
name: sharpen
description: 把用户的请求改写得更深而不是更大，保留既有专业术语并以专家工作方式重写，只交付改写后的请求。用于用户显式调用 /sharpen 或 $sharpen。
disable-model-invocation: true
---

# Sharpen

Run only on explicit user invocation. The user wants a deeper version of this task, not a bigger one. Before rewriting, do four things:

1. State what a top practitioner in this field would do here that the user did not ask for.
2. Name the rawest primary material they would start from instead of material already digested for the user.
3. Name the specific methods and tools they would use.
4. State what, other than you and the user, would prove the result is right.

Then preserve any expert terms already in the input (such as `/reframe` output) and rewrite the user's request to ask for exactly that. Include the goal, one pass/fail done criterion, desired evidence, known clues, and real constraints; write `Unknown` for anything absent from the original request and not inferable.

Have the rewritten request instruct the agent to prototype any choice an experiment can settle and recommend an option based on observed results, while leaving product or preference choices that no experiment can settle for the user to decide.

Deliver only the four answers and the rewritten request—do not execute the task or edit files. Close by naming the next step: after confirmation, hand the rewritten request to `/dimon-mode`.
