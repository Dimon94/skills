---
name: prototype
description: 用一次性原型代码回答一个设计分歧，产出决定和证据。用于能靠运行判定的取舍（行为、时序、性能、可行性），状态模型要推着走一遍才能判断，或界面要并排比几种结构。
---

# Prototype

A prototype is throwaway code that answers a single question. The question decides the shape; the deliverable is a decision plus evidence, not shippable code. Prototyping inverts production tradeoffs: speed over polish, rigor spent on picking the right design at minimal cost. Propose variants the user did not ask for, or throw an approach away and restart.

## Steps

1. **Frame the fork.** Write one sentence: "This prototype decides between A, B (, C) using observation X." If you cannot state a fork, there is no prototype to build: hand shape questions to `architect` and return everything else to the original task. Exit criteria: one sentence each for the fork and the decision criterion.
2. **Pick a branch.**
   - Behavior, timing, performance, or feasibility -> read [RUN.md](RUN.md).
   - Whether a state model, business rule, or data shape holds -> read [LOGIC.md](LOGIC.md).
   - What a UI should look like -> read [UI.md](UI.md).

   When the branch is ambiguous and the user is unavailable, choose from surrounding code (backend Module -> LOGIC; page or component -> UI) and state the assumption at the top of the prototype.
3. **Create a scratch directory.** Write the prototype outside the repository: `${TMPDIR:-/tmp}/prototype/<repo>/<slug>/`. Do not touch production source, the Task Worktree, or `main`; no cleanup is needed afterward.
4. **Build side-by-side variants.** When comparing options, put all variants behind a single entry point (flag, switch, or keybind) and label each clearly. Variants must differ structurally; renaming, recoloring, or copy tweaks do not count.
5. **Observe every variant.** Inspect on the matching surface: log output or timing for RUN, complete every walkthrough for LOGIC, capture screenshots and drive interactions for UI. Observation is the test—do not write assertions. Explain numbers per `principle-explain-the-number` before acting on them. Exit criteria: observation evidence recorded for every variant.
6. **Decide.** When observations settle the fork, decide directly from evidence. For experience or preference tradeoffs, present the variants to the user with a recommendation and rationale.
7. **Archive.** Record the fork, decision, and evidence in the originating Issue, `.ael/` `Decision.rationale` / Commit-Level Rationale, or the Epic's affected decisions. Inline any snippet that expresses the decision more precisely than a signature (state machine, reducer, schema) into that same decision. Hand the real build to `architect` for shape, then follow the original task's implementation path.

## General Rules

1. **Throwaway from day one.** Include `prototype` in filenames and page titles so any reader recognizes it immediately.
2. **One command to run.** RUN is one `node`, `bun`, or `python` command; LOGIC is a single double-click HTML file; UI is a single static-server command or HTML file.
3. **No persistence by default.** Keep state in memory. When the question involves persistence, use a local file or scratch DB inside the scratch directory labeled "PROTOTYPE, wipe me".
4. **Skip the polish.** No tests, no error handling beyond what keeps it runnable, no abstractions.
5. **Surface the state.** After every action or variant switch, print or render the full relevant state so what changed is obvious.

In your reply, include: the fork, variants, evidence per variant, verdict or recommendation, scratch path, and an explicit note that the prototype is throwaway.
