---
name: architect
description: 写代码前画出两种形状并按状态归属选定。用于改动跨过函数边界、MMF 进入执行面做骨架定形（早于 to-tickets 即时拆票）、要新建或改 Module 与 Interface、编写 `.ael/system.k` 边界，或同一处的绕行补丁第二次出现。
---

# Architect

Shape means types, signatures, and Module boundaries (encoded in code types and `.ael/system.k` when present). Use this skill to lock down the shape before writing code (once an MMF enters execution, run this skill and a skeleton prototype to lock its shape before deciding whether to execute in a single lane or have the Coordinator/human run `to-tickets` to split tickets along real boundaries); return here whenever implementation falsifies the shape.

## Steps

1. Trace every system the change touches: entry points, callers, persistent state, external services, and existing Seams. Done criteria: every listed item has code coordinates or `Unknown`.
2. Sketch two different shapes using the target project's language—types and function signatures only, with empty bodies. The two shapes must differ in where state lives and who calls whom; renaming alone does not count.
3. Compare them against three criteria and pick one:
   - Each piece of state has one owner.
   - Each task has one way to do it.
   - Callers need to know the least.
4. Write a state ownership table for the chosen shape: one row per piece of state read or written by the change, formatted as `state -> owner Module`. If any row cannot be answered, the shape is not settled—return to step 2. Done criteria: every piece of state in the table has exactly one owner.
5. Output the chosen shape's signatures, the state ownership table, and a one-sentence reason why the other shape was rejected.

## When to Redraw

- A second workaround patch appears in the same spot during implementation: stop and redraw per `principle-redesign-from-first-principles` instead of stacking another patch.
- A new requirement asks to add a branch to a branching chain or a flag that must be kept in sync: read `principle-model-the-domain` first.
- Both shapes tie on the three criteria or there is no precedent: prototype them side by side per `principle-exhaust-the-design-space`, then choose.
