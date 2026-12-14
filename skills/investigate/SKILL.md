---
name: investigate
description: "只读调研本仓代码与历史，产出带引用的解释或方案推荐。用于「调研 / investigate」「搞清楚 X」「A 还是 B」「确定吗」类请求；机制走 how，动机叠加 why，不改代码。"
---

# Investigate

Investigation is read-only: produce a cited explanation or recommendation, never code changes or a PR.

## Step 1. Route

- Mechanism questions (how X works, which layer it belongs to, who owns it): route through the `how` skill.
- Motivation questions (why it was designed this way, why Y was chosen): layer the `why` skill on top of `how`.
- Design decisions (A vs. B): gather facts with `how`, then complete the comparison yourself.

## Step 2. Output

- Explanations: use `how`'s output shape (Overview / Key Concepts / How It Works / Where Things Live / Gotchas).
- Decisions: give a clear recommendation plus a tradeoffs table.
- "Are we sure?" questions: give your real judgment with reasons; if the premise is wrong, correct the premise before answering.

## Boundaries

When the conclusion is "change the code", hand the conclusion back to the user so they can start a separate fix or feature flow. Investigation itself never modifies code.
