---
name: system-lens
description: Pick the systems-thinking lens that fits a complex business situation before analysing it — route to toc-causal (single binding constraint), a Causal Loop Diagram (feedback-dominated), both, or reject outright when neither fits (conflicting stakeholders, crisis, clear or undiagnosable situations). CLD models are checked for loop polarity and frozen into the toc-causal project knowledge base. Use only when the user explicitly invokes /system-lens or $system-lens.
disable-model-invocation: true
---

# system-lens — Methodology Selection before Systems Analysis

Execute only when explicitly invoked. Decide **which lens** fits before analysing; never force a situation into a lens that does not fit it.

All commands run through `node <skill_dir>/scripts/cli.mjs`. Do not hand-edit frozen knowledge-base files.

## 1. Classify the situation (write evidence first)

Read the user's original material, then write one sentence of evidence for each dimension **before** calling `route`:

| Dimension | Values | Ask |
|---|---|---|
| `participants` | `unitary` / `pluralist` / `coercive` | Do the people who own the outcome agree on what the problem is and what "better" means? Disagreeing-but-negotiable = `pluralist`; one side imposes = `coercive`. (Jackson & Keys SOSM) |
| `domain` | `clear` / `complicated` / `complex` / `chaotic` / `confused` | Is cause–effect obvious (`clear`), knowable by analysis (`complicated`), only visible in retrospect (`complex`), or is the situation out of control right now (`chaotic`)? Cannot tell = `confused`. (Cynefin) |
| `structure` | `single-constraint` / `feedback` / `both` / `unknown` | Is the pain explained by one binding constraint everything waits on — a resource, a policy, or a missing piece of market information (`single-constraint`), or by a fix/effort that comes back to worsen the problem, often after a delay (`feedback`)? Evidence for both = `both`. No observation that discriminates = `unknown`. |

`structure` must cite an observation from the material, not a guess about what is "probably" going on. When a reject row (R1–R4) already matches, record your best reading of the remaining dimensions; they do not change the result.

## 2. Route

```bash
node <skill_dir>/scripts/cli.mjs route --participants <p> --domain <d> --structure <s>
```

The Decision Table is first-match, reject rows first:

| Row | When | Result |
|---|---|---|
| R1 | participants ≠ unitary | **Reject**: align on the problem first (e.g. SSM root definitions); this skill does not provide that lens |
| R2 | domain = chaotic | **Reject**: stabilise first, analyse after |
| R3 | domain = confused | **Reject**: split into sub-problems and route each |
| R4 | domain = clear | **Reject**: apply the known practice |
| R5 | structure = unknown | **Reject**: collect one observation that discriminates constraint vs feedback |
| R6 | single-constraint | `toc` |
| R7 | feedback | `cld` |
| R8 | both | `cld` then `toc` |

On **reject**, tell the user the reason and the `next` step in plain language and stop. Do not produce a partial analysis "anyway".

When `probeOnly` is true (domain = complex), every intervention must be framed as a small, reversible probe with an explicit stop condition, not a committed plan.

Report the route result's `switchTriggers` to the user: they are the observations that would send the case back to step 1.

## 3. Run the selected lens

- **`toc`**: hand over to [toc-causal](../toc-causal/SKILL.md) with the original material. Use the same project slug so both lenses share one knowledge-base project.
- **`cld`**: follow [CLD rules](references/cld-rules.md) to build `model.json`, then:

```bash
node <skill_dir>/scripts/cli.mjs check  <model.json>   # loops, polarity, interventions
node <skill_dir>/scripts/cli.mjs render <model.json>   # Markdown + mermaid view for the user
node <skill_dir>/scripts/cli.mjs freeze <project> <model.json> --criteria "<what result would confirm or refute the intervention>"
node <skill_dir>/scripts/cli.mjs list   <project>
```

`check` fails closed: every elementary loop in the graph must be declared with the type its link polarities imply (even number of `-` links = R, odd = B). Polarity arithmetic only proves internal consistency; whether each link is causally real is carried by its `evidence` field and stays the analyst's claim.

- **`both`**: build the CLD first to find which loop drives the symptom, then run toc-causal inside the loop variable that the CLD names as the intervention target.

## 4. Report

Lead with the selected lens (or the rejection) and its evidence, then the loops or constraint found, then interventions each with leverage level, falsification condition and stop condition. Business effect of any intervention stays `Unknown` until a frozen epoch's criteria are checked against real results.
