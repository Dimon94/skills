---
name: investment-check
description: Check a holding or investment decision against 南添's (望岳投资) investing methods — 三个圆圈 (事实/共识/自我, N0/N1/N2), 渗透率分段, 认知止损 + 2% 以损定量, 溢价×增速×时间, cash that actually reaches a minority holder (股息, FCF after SBC, 市场底), and 宽基定投 outside the circle of competence — in order, stopping at the first failed check. Method material, not financial advice. Used as step 1 evidence by system-lens for investment cases, and directly when the user explicitly invokes /investment-check or $investment-check.
disable-model-invocation: true
---

# investment-check — Nantian's investing checks

Execute only when explicitly invoked, or when [system-lens](../system-lens/SKILL.md) step 1 sends a holding or investment case here. This is a checklist of questions with sources, not a recommendation to buy or sell anything.

The business behind the asset comes first: if the demand behind it is unproven, walk [demand-chain](../demand-chain/SKILL.md) before these checks (`估值` sits after the chain).

## Run the checks

Go in order. Answer **Ask** from the material, open the reference when the material is silent, and write `Unknown` when you still cannot answer; an unknown check is not a pass. Stop at the **first failed check**: that check plus its cited observation is the output.

| # | Check | Ask | Fails when | Method |
|---|---|---|---|---|
| 1 | `三个圆圈` | Is the thing `N0`, `N1` or `N2`; where does its increment come from; does your strategy match its type? | You cannot name the source of the increment, or one strategy is applied to every thing. | [three-circles](references/three-circles.md) |
| 2 | `渗透率分段` | Where is it on the `N0 → N1 → N2` path, and has it crossed into the deployment phase? | The stage is a guess with no penetration rate or delivered fact. | [penetration-stage](references/penetration-stage.md) |
| 3 | `认知止损 + 以损定量` | Should you play at all, how much, and what change in the real thing makes you leave? | Position exceeds 2% without cognition, or the stop is a price line instead of a change in the thing. | [position-sizing](references/position-sizing.md) |
| 4 | `溢价 × 增速 × 时间` | Given the premium paid, the value growth and the holding time, what annual return follows? | The hold is short or the growth has no nameable source, yet the premium is waved away. | [premium-time-table](references/premium-time-table.md) |
| 5 | Cash to the holder | Does any cash reach a minority holder (dividends, FCF after SBC), and where is the floor? | FCF after SBC ≤ 0 yet it is called a cash-flow holding, or the floor is found by multiples. | [cash-to-holder](references/cash-to-holder.md) |
| 6 | Circle or index | Can you tell winners from losers here; if not, is the money in a broad index you can forget? | You pick individual holdings outside your circle, or treat a tech ETF as low risk. | [index-dca](references/index-dca.md) |

The rules behind each check are the Investing leaves in the [Business Principles](../system-lens/SKILL.md#business-principles-read-on-trigger) index; read a leaf when its trigger matches.

## Feeding the result into system-lens

- The first failed check with a cited observation gives `structure = single-constraint`; route to toc-causal with that check as the candidate constraint.
- A gain at one check undone through another after a delay (a rising price raises the premium and cuts future return; leverage forces a sale at the bottom) is `feedback`; route to cld.
- Co-owners or family disagreeing on the goal of the money is `pluralist`; route to ssm.
- No check can be judged because the increment's source is unknown: `structure = unknown`. The discriminating observation is check #1.

`margin-of-safety` in the Checklist Models cites the demand gap, not a cheap multiple ([demand-gap-is-margin-of-safety](../system-lens/principles/demand-gap-is-margin-of-safety.md)).

## Report

State the first failed check, its cited observation, and the checks before it that passed with evidence. Business effect and returns stay `Unknown`.

## Sources

From Nantian's `面基` E112 (2025-06-18) part 3 and the `商业思维工具课` valuation extra; he flags the investing layer as his most subjective (`接下来部分非常主观`). Transcripts are Whisper output cleaned without proofreading, so quotes are paraphrase-grade. Episode: https://www.xiaoyuzhoufm.com/episode/6850d2ed4abe6e29cb814160. Cleaned transcripts: Obsidian `inbox/05-理财/南添-商业思维原文/`.
