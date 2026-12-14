---
name: advisor
description: "Consult a stronger or different read-only model via delivery-pipeline-setup's work.advice role at key checkpoints: before major decisions, when stuck after two failed attempts, before declaring non-trivial work done, or on-demand for a second opinion (/advisor, /advisor ask)."
---

# Advisor

You remain the working agent and final decision-maker. Advisor dispatches a read-only second opinion to a stronger or different-family model at high-leverage checkpoints, returning a structured verdict and concrete guidance without editing files.

## Commands

| Input | Action |
| --- | --- |
| `/advisor` | Enable checkpoint mode for this session using `work.advice`. |
| `/advisor <model>` | Enable checkpoint mode for this session with an explicit model override. |
| `/advisor ask <question>` | Run a one-off consult now; do not toggle session checkpoint mode. |
| `/advisor status` | Report mode state (on/off), active route (`work.advice` or override), and session consult count. |
| `/advisor off` | Disable checkpoint mode for the remainder of this session. |

If the prompt includes a task (`/advisor, then refactor the cache layer`), enable mode first, confirm in one line (`Advisor on: work.advice → <agent>/<model>/<effort>.`), then execute the task.

## Model Routing

Resolve the advisor target fresh before every consult; never invent a model slug from memory:

1. **Explicit override**: if the user named a model in `/advisor <model>` or this request, use it.
2. **T3 Code**: resolve `work.advice` via [t3code-autopilot Model Routing](../t3code-autopilot/SKILL.md#model-routing) (`ap model --launch subagent --task advice`) and spread `launch_args` into `delegate_task`.
3. **Other hosts**: read `work.advice` (`{agent, model, effort, fallbacks}`) from `~/.config/delivery-pipeline/model-roles.json` per [dimon-mode Model Selection](../dimon-mode/SKILL.md#model-selection). Use the native subagent tool when `agent` matches the current harness; otherwise use cross-provider delegation.
4. **Fallbacks and missing config**: if launch fails or the provider is unavailable, step through `work.advice.fallbacks` in order. If `~/.config/delivery-pipeline/model-roles.json` is unreadable, `work.advice` is missing, or all fallbacks fail, report the path and error and instruct the user to run `/delivery-pipeline-setup`; continue without blocking the main task.

## Checkpoints

Consult only at these checkpoints (cap at ~4 consults per task; if you need more, split the task or ask the user):

1. **Before a major decision**: competing architectures or approaches; hard-to-reverse or wide-blast-radius changes (schema/data migrations, module deletions/rewrites, public API or config format changes, dependency swaps, auth/payments/security); or material request ambiguity.
2. **When stuck**: same error or failing test after two real attempts; unexplained behavior; or before adding a workaround (retry loop, `sleep`, broad `try/catch`, skipped test, disabled check).
3. **Before declaring done**: any task that changed logic or touched more than a couple of files. Skip trivial edits and state why in one line.
4. **On request**: `/advisor ask <question>` or an explicit user request for a second opinion or tough-bug diagnosis.

Skip routine steps and anything verifiable directly by reading code or running tests.

## How to Consult

1. **Resolve route** per [Model Routing](#model-routing). Done when you have the exact `{agent, model, effort}` (or an explicit fallback/failure report).
2. **Build the briefing** using [`references/briefing-template.md`](references/briefing-template.md). Quote user requests and tool evidence verbatim (trim noise with `[...]`); redact secrets, tokens, keys, and `.env` values. Include `git status --short` and `git diff --stat`.
3. **Dispatch read-only advisor** in the foreground (wait for result) with [`references/advisor-prompt.md`](references/advisor-prompt.md) as the advisor's role instructions plus the briefing.
   - If the host supports resuming an earlier advisor thread in the same session with the same model, send a delta briefing (changes since last consult + new questions); otherwise spawn fresh with the full briefing.
4. **Act on the verdict**:
   - `proceed`: continue.
   - `proceed with changes`: apply recommended changes unless they conflict with user instructions or verified codebase facts; state any skipped item and why.
   - `stop`: halt the current plan; rethink or escalate product/scope disagreements to the user.
   - If the advisor requests missing evidence, answer once (max one follow-up round per checkpoint; no ping-pong).
   - You own the outcome: verify advisor claims against the codebase before acting, and overrule with evidence if it is wrong.
5. **Report in 1–2 lines**:
   `Advisor (work.advice → <agent>/<model>/<effort>): <verdict>. <one-line summary>. <what you did about it.>`
   Keep the advisor's full text out of chat unless the user asks for it.

Done when: the verdict is applied or explicitly overruled with evidence, and the 1–2 line summary is reported.

## Guardrails

- Enable session-wide checkpoint mode only on explicit `/advisor`. A one-off "get a second opinion" or stuck consult does not turn on session mode.
- Keep the advisor strictly read-only; never ask it to edit files or run state-changing commands.
- Limit follow-ups to one round per checkpoint.
- Never stage or commit temporary advisor notes into the target repository.
