# Hillclimb

Iterate continuously on one measurable metric toward a target. One-off fixes use [`bug-fix.md`](bug-fix.md) or [`perf-issue.md`](perf-issue.md).

One change, one measurement, keep or revert. Never stack untested changes. Per `principle-prove-it-works`, "looks faster" from reading code does not count as a win.

1. Ground the workload before choosing the metric. Trace the target path with `how`, list realistic workload dimensions (data size, history length, state, concurrency), and pick a case that reproduces the user's complaint. If no case reproduces it, fix the repro instead of hillclimbing. Then fix three things: one metric, which direction is better, and a stop predicate. The stop predicate is a checkable rule combining a target and a minimum attempt count (e.g., "at least 50% better than baseline and at least 10 iterations"). Use the user's numbers when given; otherwise agree on them with the user.
2. Build the measurement harness per `principle-build-the-lever`, prove its sensitivity, then freeze it. Prepare contrasting realistic workloads: the target case reproduces the symptom, while lighter cases separate clearly. If the harness cannot distinguish them, revise the workload or metric. Before freezing, read `benchmark-checklist/SKILL.md` in full from the runtime directory and check every question. Make the harness print error count and work completed on every run. One repeatable command emits the metric, sampled enough to clear noise (median of N runs). Done criteria: record the baseline, get one green run of the regression checks, and stop modifying the harness.
3. Create a decision log `decision.tsv`, one row per attempt: id, hypothesis, change, before, after, delta, tests, verdict (kept or reverted), note. Read it before every attempt. Keep the log out of the repo (add to ignore list).
4. Ground each hypothesis in a specific mechanism from step 1. "Defer X off the boot path because it blocks first paint" counts; "try adding a cache" does not. For a performance metric, order hypotheses by the seven rules in [`perf-issue.md`](perf-issue.md) step 2; borrow only the order, not that step's stop-on-target rule.
5. Loop, one hypothesis per iteration:
   - Keep the change tightly scoped to this one hypothesis. To run independent hypotheses in parallel, give each its own worktree per `principle-separate-before-serializing-shared-state`.
   - Measure before and after with the frozen harness, then run regression checks.
   - Keep only when the metric moves past noise and regression checks stay green; otherwise revert in full.
   - Commit each kept change separately via `git-commit`.
   - Log a row in `decision.tsv` either way (kept or reverted).
6. Pivot after several consecutive reverts: switch hypothesis class, combine near-misses, re-read the source, or try a more radical approach. Correctness and simplicity outrank the number: revert any win that breaks behavior; per `principle-laziness-protocol`, keep simplifications that hold the number.
7. Stop when the stop predicate is met, or when remaining ideas have marginal payoff. Never relax the stop predicate. Do not stop while cheap hypotheses remain untried. If stuck, report where you are stuck.

Reply with six items: metric and target; baseline to final value and percent delta; iterations run (kept vs. reverted); one line per kept change; `decision.tsv` path; next best idea worth trying.
