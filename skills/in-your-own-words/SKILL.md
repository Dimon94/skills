---
name: in-your-own-words
description: 用自己的话复述用户真正的目标和想解决的问题。用于用户显式调用 /in-your-own-words 或 $in-your-own-words。
disable-model-invocation: true
---

# In Your Own Words

Run only on explicit user invocation. Restate in concise prose (matching the user's language) what you understand the user's goals and underlying problem to be, without parroting their wording.

Separate facts confirmed by the user from your own inferences. Write `Unknown` for missing information; ask questions only about ambiguities that materially change your understanding.

Deliver only the restatement—do not edit files or start implementation. Let the user correct your understanding before acting.
