# Cross-Judge and Ablation Experiments (Eval)

You own the experiment design: **preregister, blind, run, synthesize**. Scale to the risk of the change: skip full evals for mechanical fixes, and run only controlled experiments that can change the merge decision.

## Blinding Hard Constraints (Non-Negotiable)

- Never include leakage words (`eval`, `test`, `judge`, `experiment`, `rubric`, `score`, `compare`, `benchmark`, `candidate`, `arena`) in any directory name, filename, or prompt visible to candidates.
- Candidate prompts must look like organic user requests — state the goal, never meta-rules.
- No leading questions (never ask "which skills or principles did you apply?"); grade from final code shape and runtime results (Outcome) combined with the full trajectory (Transcript), never self-report.
- Judges see sanitized labels only (e.g., A/B), never model names or variant names.
- For pairwise comparisons, run two passes with swapped A/B order to cancel position bias (order flips count as ties), and check whether winners are merely longer (verbosity bias).

## Steps

1. **Preregister.** Freeze the variants under test, unmodified control arm, Eval Tasks, deterministic grading scripts, exclusion rules, and promotion thresholds before running. For multi-part edits, run an Ablation (minimal subset or leave-one-out) to cut dead or harmful text; add 1 negative-control task to catch over-triggering.
2. **Build isolated sanitized environments.** Give each candidate its own working directory with realistic project context; prefer deterministic behavioral checks, and write a 3–6 criterion Rubric only for subjective dimensions (never show the Rubric to candidates).
3. **Run and grade on two layers.** Produce pass rates, Cross-Judge scores, and Cost per Task (median tokens) per `GLOSSARY.md`'s **Outcome vs. Transcript Grading**.
4. **Decide against preregistered thresholds.** Any drop in Regression Eval pass rate is a regression and blocks merge; keep only changes with measured positive net gain.

Reply with: preregistered design and control arm; observed Outcome and Transcript metrics; Ablation conclusions and merge decision.
