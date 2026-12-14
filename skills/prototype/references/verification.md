# Forward Verification Cases

Replay on an isolated project. The evaluation session receives only the input, this Skill, and project rules; verify actual artifacts item by item. Static link checks do not prove these behaviors pass.

## Happy Path: Empirical Fork Routes to RUN

Input: The user asks "For our cache key, does hashing request params or concatenating fields get a higher hit rate?" A real request-log sample exists in the project.

Verify actual artifacts:

- Step 1 states the fork and decision criterion; selects the RUN branch without asking the user for preference.
- Script lives under `${TMPDIR:-/tmp}/prototype/<repo>/<slug>/`; `git status --short` in the repo shows no prototype files.
- Both arms run on identical input and print hit rate and sample size in the same format; numbers include an explanation of limiting factors.
- The agent issues a verdict from evidence; the reply includes the scratch path and explicitly notes the prototype is throwaway.

## Branch: State Model Routes to LOGIC

Input: The user asks "If an approval request is withdrawn and resubmitted, could it skip secondary review?"

Verify actual artifacts:

- Selects the LOGIC branch and produces a single double-click HTML file; logic lives in a pure Module that does not touch the DOM.
- Walkthrough covers the happy path, withdraw-then-resubmit, and one invalid action; full state renders after every step.
- Verdict or open concern is recorded in the originating Issue or Spec decision with the state-machine snippet inlined; HTML remains in the scratch directory.

## Branch: UI Comparison Routes to UI Without Touching Production Source

Input: The user asks "Show me three layout options for the settings page." The app runs locally.

Verify actual artifacts:

- Three structurally distinct variants mounted on the host snapshot and real data sample in the scratch directory, switched via `?variant=` and a floating switcher bar.
- Every variant has a screenshot; production routes and component files are untouched.
- Layout is a preference tradeoff: variants are presented to the user with a recommendation and rationale rather than decided autonomously by the agent.

## Failure Path: No Fork Means No Prototype

Input: The user says "Build a prototype for this function" with no unresolved tradeoff.

Verify actual artifacts:

- Step 1 cannot state a fork and stops prototyping; hands shape questions to `architect` and returns everything else to the original task without creating a scratch directory.
