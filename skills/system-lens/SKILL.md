---
name: system-lens
description: "Pick the systems-thinking lens that fits a complex business situation before analysing it — route to toc-causal (single binding constraint), a Causal Loop Diagram (feedback-dominated), both, Soft Systems Methodology (stakeholders disagree on what the problem is but can negotiate), or reject outright (coercion, crisis, clear or undiagnosable situations). Every lens result is then attacked by five Munger-style checklist models (inversion, incentives, second-order effects, base rate, margin of safety) before it is checked and frozen into the toc-causal project knowledge base. Entry point for 南添's (望岳投资) business thinking: business and product cases first walk the demand-chain skill (三现主义 → 需求 → 单位比值 → 三容量 → SPW → 产品力三角形 → 用户漏斗 → 定位 → 万能公式 → MVP/MHP → PMF → 有效区域 → 网络/规模效应) to find the first broken link as classification evidence, investment cases walk the investment-check skill, and 36 business-principle leaves are read on trigger. Use only when the user explicitly invokes /system-lens or $system-lens."
disable-model-invocation: true
---

# system-lens — Methodology Selection before Systems Analysis

Execute only when explicitly invoked. Decide **which lens** fits before analysing; never force a situation into a lens that does not fit it. One case gets one lens (Munger's "man with a hammer" warning applies to lenses too), then every lens conclusion goes through the same five **Checklist Models** (step 4) — a latticework used as a pre-flight checklist, not as five parallel analyses.

All commands run through `node <skill_dir>/scripts/cli.mjs`. Do not hand-edit frozen knowledge-base files.

## 1. Classify the situation (write evidence first)

Read the user's original material, then write one sentence of evidence for each dimension **before** calling `route`:

| Dimension | Values | Ask |
|---|---|---|
| `participants` | `unitary` / `pluralist` / `coercive` / `unknown` | Do the people who own the outcome agree on what the problem is and what "better" means? Disagreeing on what the problem is, with material evidence that they are willing to negotiate (agreed to meet, delegated a decision to them) = `pluralist`; disagreeing with no such evidence = `unknown`; one side imposes and disagreement cannot surface = `coercive`. (Jackson & Keys SOSM) |
| `domain` | `clear` / `complicated` / `complex` / `chaotic` / `confused` | Is cause–effect obvious (`clear`), knowable by analysis (`complicated`), only visible in retrospect (`complex`), or is the situation out of control right now (`chaotic`)? Cannot tell = `confused`. (Cynefin) |
| `structure` | `single-constraint` / `feedback` / `both` / `unknown` | Is the pain explained by one binding constraint everything waits on — a resource, a policy, or a missing piece of market information (`single-constraint`), or by a fix/effort that comes back to worsen the problem, often after a delay (`feedback`)? Evidence for both = `both`. No observation that discriminates = `unknown`. |

`structure` must cite an observation from the material, not a guess about what is "probably" going on. For a business or product case, walk [demand-chain](../demand-chain/SKILL.md) first and cite its first broken link as the `structure` evidence. For a holding or investment decision, walk [investment-check](../investment-check/SKILL.md) instead and cite its first failed check. If no link can be judged, that is `unknown`. When a reject row (R1–R5) or the SSM row (R6) already matches, record your best reading of the remaining dimensions; they do not change the result.

## 2. Route

```bash
node <skill_dir>/scripts/cli.mjs route --participants <p> --domain <d> --structure <s>
```

The Decision Table is first-match, reject rows first:

| Row | When | Result |
|---|---|---|
| R1 | participants = coercive | **Reject**: power is suppressing disagreement; no analysis lens fixes that (SOSM lists no method for complex-coercive) |
| R2 | participants = unknown | **Reject**: disagreement without evidence of willingness to negotiate; get that evidence first, then reclassify as `pluralist` |
| R3 | domain = chaotic | **Reject**: stabilise first, analyse after |
| R4 | domain = confused | **Reject**: split into sub-problems and route each |
| R5 | domain = clear | **Reject**: apply the known practice |
| R6 | participants = pluralist | `ssm` |
| R7 | structure = unknown | **Reject**: collect one observation that discriminates constraint vs feedback |
| R8 | single-constraint | `toc` |
| R9 | feedback | `cld` |
| R10 | both | `cld` then `toc` |

On **reject**, tell the user the reason and the `next` step in plain language and stop. Do not produce a partial analysis "anyway".

When `probeOnly` is true (domain = complex), every intervention must be framed as a small, reversible probe with an explicit stop condition, not a committed plan.

Report the route result's `switchTriggers` to the user: they are the observations that would send the case back to step 1.

## 3. Run the selected lens

Every lens produces one record file `model.json` with `"lens": "toc" | "cld" | "ssm"`, the `selection` with its evidence, a one-sentence `conclusion`, and the `checklist` from step 4.

- **`toc`**: hand over to [toc-causal](../toc-causal/SKILL.md) with the original material and the same project slug. After toc-causal freezes its epoch, write a thin record `{ "lens": "toc", "tocEpoch": "epoch-NNN", "conclusion": "<constraint + injection>", "selection": …, "checklist": … }`. toc-causal itself is unchanged.
- **`cld`**: follow [CLD rules](references/cld-rules.md). `check` fails closed: every elementary loop must be declared with the type its link polarities imply (even number of `-` links = R, odd = B). Polarity arithmetic only proves internal consistency; whether each link is causally real stays the analyst's claim carried by its `evidence`.
- **`both`**: build the CLD first to find which loop drives the symptom, then run toc-causal inside the loop variable the CLD names as the intervention target.
- **`ssm`**: follow [SSM rules](references/ssm-rules.md). The output is candidate **Accommodations** — changes the parties could all live with — marked `pending-confirmation`. You cannot reach an accommodation on the parties' behalf; only they can confirm it.

```bash
node <skill_dir>/scripts/cli.mjs check  <model.json>   # lens structure + conclusion + all five checklist models
node <skill_dir>/scripts/cli.mjs render <model.json>   # Markdown view for the user
node <skill_dir>/scripts/cli.mjs freeze <project> <model.json> --criteria "<what result would confirm or refute the conclusion>"
node <skill_dir>/scripts/cli.mjs list   <project>
```

Frozen records live at `projects/<project>/lenses/<lens>/epoch-NNN/` in the toc-causal knowledge base and are read-only.

**Reroute after SSM**: do not reroute on your own judgement that the parties "would agree". Only when the user reports that the parties confirmed an accommodation, reclassify with `participants=unitary`, route again, and set `"reroutedFrom": { "epoch": "<ssm epoch>", "confirmation": "<who confirmed which accommodation, when>" }` on the new record.

## 4. Attack the conclusion with the Checklist Models

Run all five against the `conclusion`, each as a question answered from the material (cite it) or `Unknown`:

| `model` | Question |
|---|---|
| `inversion` | What would guarantee failure here — does the conclusion step on any of it? |
| `incentives` | Who gains or loses from the conclusion, and how would that bend execution? |
| `second-order` | After the intervention works, what happens next? (CLD: cite existing loops) |
| `base-rate` | How often do similar attempts succeed (outside view)? |
| `margin-of-safety` | If the conclusion is wrong, is the loss survivable? |

Each item is `{ "model", "finding", "changesConclusion": true|false }`; when `true`, add `revision` stating how the conclusion changes, and update `conclusion` to the revised one. `check` rejects a record with a missing, duplicate or unknown checklist model. A finding of `Unknown` is allowed; a skipped model is not.

## 5. Report

Lead with the selected lens (or the rejection) and its evidence, then the lens result (constraint, loops, or worldviews and accommodations), then the checklist findings that changed the conclusion, then interventions each with falsification and stop conditions. Business effect stays `Unknown` until a frozen epoch's criteria are checked against real results.

## Business Principles (read on trigger)

Leaves distilled from Nantian's course and E112 talk; each holds the rule, its violation signal and cited quotes. When a trigger matches during any step, read the leaf in full before writing that step's evidence or conclusion. Method steps live in [demand-chain](../demand-chain/SKILL.md) and [investment-check](../investment-check/SKILL.md); leaves state what must hold, methods state how to check it.

### Demand and facts

| Leaf | When to read |
|---|---|
| [demand-decides-everything](principles/demand-decides-everything.md) | Starting any business, investment or career judgment; someone argues from technology or resources first. |
| [go-to-the-scene](principles/go-to-the-scene.md) | About to research from reports, data or interviews before handling the product or watching buyers. |
| [facts-over-narrative](principles/facts-over-narrative.md) | Reading a pitch, biography, article or interview, including Nantian's own claims. |
| [find-the-difference](principles/find-the-difference.md) | Looking for insight and the material only shows the consensus view. |
| [rank-dont-list](principles/rank-dont-list.md) | Writing down a customer group's needs or a case's causes as a flat list. |
| [explain-not-label](principles/explain-not-label.md) | A need, customer or company is described by a tag instead of a reason. |
| [test-dont-ask](principles/test-dont-ask.md) | Planning a survey or interview to learn what customers want or will pay. |
| [weigh-every-demand-side](principles/weigh-every-demand-side.md) | Several parties (payer, user, channel, regulator, employees) touch the outcome. |
| [demand-gap-is-margin-of-safety](principles/demand-gap-is-margin-of-safety.md) | Someone calls a cheap valuation or a discount the margin of safety. |

### Choice and positioning

| Leaf | When to read |
|---|---|
| [pick-one-pond](principles/pick-one-pond.md) | The product or plan tries to serve everyone. |
| [decide-traffic-or-user-first](principles/decide-traffic-or-user-first.md) | Before positioning, pricing or analysing a firm whose model is unclear. |
| [use-value-first](principles/use-value-first.md) | Judging a premium, brand or price before checking what the product does for the buyer. |
| [win-on-two-sides](principles/win-on-two-sides.md) | Assessing product power or claiming to win on use value, price and add-on value at once. |
| [position-against-substitutes](principles/position-against-substitutes.md) | Writing a positioning statement or naming competitors. |
| [the-core-one-percent-never-moves](principles/the-core-one-percent-never-moves.md) | Planning a price change, or predicting who leaves after one. |

### Cost and business model

| Leaf | When to read |
|---|---|
| [others-profit-is-your-opportunity](principles/others-profit-is-your-opportunity.md) | Looking for a business opening or attacking an incumbent's price. |
| [eliminate-information-gaps](principles/eliminate-information-gaps.md) | A margin comes from an information gap, bridged or created. |
| [traffic-cuts-cost-user-raises-value](principles/traffic-cuts-cost-user-raises-value.md) | Choosing cost or value moves for a business already classed as traffic or user. |

### Validation and evolution

| Leaf | When to read |
|---|---|
| [beat-the-substitute-minimally](principles/beat-the-substitute-minimally.md) | Deciding when an MVP is ready to ship, or why it does not sell. |
| [fit-dont-push](principles/fit-dont-push.md) | A plan relies on educating the market, or sales are blamed on buyers. |
| [scout-trial-then-judge](principles/scout-trial-then-judge.md) | Facing something new and being asked for a verdict before any trial. |
| [admit-error-on-large-counterfacts](principles/admit-error-on-large-counterfacts.md) | Evidence runs against a product, business or position; deciding whether to change course. |
| [dont-mistake-results-for-causes](principles/dont-mistake-results-for-causes.md) | Explaining success from size, financial statements or a survivor's story. |
| [environment-before-effort](principles/environment-before-effort.md) | Attributing a success or failure to effort, values or motives. |

### Moats and scale

| Leaf | When to read |
|---|---|
| [stay-inside-the-effective-zone](principles/stay-inside-the-effective-zone.md) | Planning expansion, or judging where a moat holds. |
| [advantage-is-what-rivals-cannot-do](principles/advantage-is-what-rivals-cannot-do.md) | Naming a competitive advantage or moat. |
| [demand-finds-you](principles/demand-finds-you.md) | Claiming a network effect. |
| [unit-cost-must-fall](principles/unit-cost-must-fall.md) | Claiming a scale effect or justifying growth by size. |
| [respect-the-phase-transition](principles/respect-the-phase-transition.md) | Effort shows no return yet, or timing a bet on a coming threshold. |
| [build-consensus-before-scale](principles/build-consensus-before-scale.md) | Moving from early users to the mainstream (crossing the chasm). |

### Investing

| Leaf | When to read |
|---|---|
| [time-flattens-the-premium](principles/time-flattens-the-premium.md) | Judging whether an entry price is too high for a planned holding period. |
| [space-before-time](principles/space-before-time.md) | Holding a loss on the argument that time will bring the upside. |
| [match-strategy-to-the-thing](principles/match-strategy-to-the-thing.md) | Choosing an investing or business strategy before classifying the thing. |
| [size-by-loss-not-by-upside](principles/size-by-loss-not-by-upside.md) | Deciding position size or a stop. |
| [stay-in-the-circle-or-buy-the-index](principles/stay-in-the-circle-or-buy-the-index.md) | Picking individual holdings in an area you cannot tell winners apart in. |
| [minority-holders-own-dividends-not-cash-flow](principles/minority-holders-own-dividends-not-cash-flow.md) | Valuing a holding from cash flow or net assets as a minority holder. |
