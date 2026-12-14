# Run Prototype

Use a minimal script to let the options run and produce the answer. Best for questions you cannot settle on paper but can resolve in one run: which is faster, which has a higher hit rate, whether an API can do X, or whether a timing sequence races.

## When to Use This Branch

- "Which of A and B is faster / cheaper / higher hit rate?"
- "Can this library or API do X?"
- "Will concurrent calls reorder or drop events?"
- The answer is an empirical measurement rather than human taste.

The agent runs, observes, and decides directly from the measurement without asking the user for preference.

Use [LOGIC.md](LOGIC.md) for "is this state model right?" and [UI.md](UI.md) for "what should this look like?".

## Steps

1. **Write the decision rule.** State the fork, what to measure, and which outcome wins at the top of the script. Example: "On the same 10k real requests, higher hit rate wins; if within 2 percentage points, pick simpler string concatenation."
2. **Write the minimal script.** Write only what answers the question. No production framework, no tests, no abstractions. Import candidate implementations directly when possible; otherwise write a minimal equivalent in the script and document what was simplified.
3. **Run all arms on identical input.** Each option is one arm selected via the same CLI flag or switch, using the same input, machine, and warmup. Prefer real data samples; if synthetic data is unavoidable, state the distribution assumptions.
4. **Print observations.** Emit the same format per arm: option name, observed metric, sample size, and run count. For timing questions, repeat runs and report the distribution rather than a single run.
5. **Explain the numbers.** Per `principle-explain-the-number`, state what limits the measurement and rule out confounding effects (caching, warmup, I/O, data skew). Never decide on an unexplained number.

## Anti-Patterns

- **Running only one arm.** A number without a control cannot settle a fork.
- **Different inputs across arms.** Input variance contaminates the outcome delta.
- **Growing the script into a benchmark suite.** Stop once the question is answered; for long-term metric tracking, hand off to the project's benchmark suite or `dimon-mode`'s `playbooks/hillclimb.md`.
