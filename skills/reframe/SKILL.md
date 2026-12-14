---
name: reframe
description: 为用户要构建的内容命名专业术语，借用相邻领域解决同形问题的词汇，再用这些术语重写需求描述。用于用户显式调用 /reframe 或 $reframe。
disable-model-invocation: true
---

# Reframe

Run only on explicit user invocation. Teach the user the expert terms for what they are building. Start directly from their original files, code, and verbatim description—not a secondary summary.

If the user's description could point to more than one problem, first list the 2–3 problems it could be: give each one naming term and the distinguishing signal that separates it from the others. Then unpack the terms for the most likely one and state why you picked it.

1. Give 8 to 12 expert terms, ranked from highest to lowest by how much each changes what gets built. For each, include: the original term and a one-sentence plain-language definition, which part of the user's description it names, one real project/paper/system that uses it with that meaning plus a link, and what concrete request that word lets the user make of an agent.
2. Pick 2 to 3 neighboring fields that solved the same shape of problem under different names. For each field, state what transfers, where the analogy breaks, and which terms to bring back.
3. Name what the user did not mention but must care about for this problem.
4. If the target project has a GLOSSARY, check each new term against it. When a new term names the same concept as an existing entry or has no matching entry in the GLOSSARY, list the new term, related entries, and recommendation, and ask whether to add it to the GLOSSARY via `domain-modeling`.
5. Rewrite the user's description using these terms. Use the canonical term for concepts matching existing entries; tag uncataloged new terms as `pending GLOSSARY`.

Open and verify every link to confirm the source uses the term with that meaning; cut any citation you cannot verify. No padding or pleasantries.

Deliver only the above output and the rewritten description—do not execute the task or edit files. Close by naming the next step: add user-approved terms to the GLOSSARY via `domain-modeling` first; run `/sharpen` if the prompt needs to be deepened without expanding scope (adding done criteria and evidence); otherwise hand the rewritten description directly to `/dimon-mode`.
