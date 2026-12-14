# Bug Fix

Every shipped line must trace to runtime evidence. "Might help" hardening is a hypothesis, not a fix — do not ship it. When evidence refutes a hypothesis, revert what it motivated. Ship only the smallest change the evidence justifies.

1. Follow Phases 1–4 of `mattpocock-skills:diagnosing-bugs` to build a feedback loop, reproduce and minimize, eliminate hypotheses, and instrument. Attach the loop to the surface where the bug occurs (page, CLI, agent runtime), not an adjacent unit test. Ask the user to reproduce only when you can state a specific reason you cannot reach the target.
2. While eliminating hypotheses, use `how` on the affected subsystem and `why` for regression history. Rule hypotheses out with runtime evidence until only one survives.
3. Fix at the Root Cause per `principle-fix-root-causes`, and fix sibling sites of the same class. When the fix crosses function boundaries, use `how` to choose the landing site and `architect` to lock the shape first.
4. Follow `bdd`: reproduce first at the original public entrypoint with the same input, then fix. Reuse an existing check if it proves the original symptom. If the entrypoint is unavailable, record the reason and gap.
5. Verify on the same surface: the original repro now passes. "Same surface" includes the default state shown in the user's screenshot (collapsed, unexpanded, above the fold) — do not expand or switch state before verifying. When the change narrows only part of a behavior, also verify the preserved part still works. "Inconclusive" or a different surface is not a pass — state it explicitly. Unit tests prove branch behavior, not bug absence. If the same repro still fails after two fixes, apply `principle-attack-the-premise`: write down the shared premise of both fixes and verify it before writing a third fix.
6. Do not invoke `code-review` separately: the failing-then-passing repro in steps 4 and 5 is the verification. If the fix belongs to an in-progress MMF, the MMF closeout review covers it.

Reply in four sections: what was broken, Root Cause, fix, how you verified. Paste the failing-then-passing repro output verbatim.
