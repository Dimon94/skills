# Network effect (`网络效应`)

Answers: does demand come looking for the business on its own, at which tier, and can supply keep up?

Network effect is the right-hand leg of the formula: it removes channel and promotion cost. `右侧靠网络效应解决…左侧靠规模效应` — `E2:L390`. It is the central law of going to market: demand comes to find you — `E2:L584-592`.

## Inputs
- How new users arrive (referral vs paid placement), engagement between nodes, and channel and ad spend over time.
- Order growth, the funding source, and the capacity source.

## Steps
1. **Gold standard.** Old users bring new ones and demand arrives unprompted, not through platform placement or burned money. Channel and promotion cost should trend towards zero.
2. **Validity rule.** A new node must not lower the value of old nodes.
3. **Reward connection.** Check that old nodes respond to new ones.
4. **Health traits:** internal consensus, two-way information flow, and big nodes without a centre.
5. **Grade the tier** (`E2:L610-612`):
   - Sarnoff: head count, one-way broadcast.
   - Metcalfe: n², two-way connections.
   - Reed: 2^n, many nodes create and spread across the whole net.
   The health traits map to the tiers in reverse. A centralised network reaches only Sarnoff. Unequal two-way flow cannot reach Metcalfe. No consensus cannot reach Reed.
6. **Classify the topology:** random vs scale-free. Scale-free networks have key nodes, run efficiently, and invite the Matthew effect.
7. **Check supply** (`C07a:L178-182`). Ask whether demand is network-shaped while money (debt) and capacity (one factory, the supplier's plan) grow linearly. Warning signal: `挣的所有的钱都拿去进货`. Fixes: equity or trading-house finance instead of debt, several factories, order fairs with prepayment — `C07b:L18`, `C07b:L86-88`.

## Output
- Yes/no, the tier, the health risks, and a supply-bottleneck map with fixes.

## Broken when
- Growth needs paid placement, or channel and promotion cost does not fall as users grow.
- New users dilute old users' value.
- Centralisation drains small nodes, or consensus is so uniform that it starts the Matthew effect.
- The tier claimed exceeds what the health traits allow.
- Exponential orders meet linear money and capacity, and cash goes entirely to stock.

## Pitfalls
- Equating "has an app" with network effect.
- Treating a marketplace (`淘宝`, a wet market) as the network; it is a node — `E2:L598`.
- Short-form feeds: after 140 characters there is less independent thinking — `E2:L598`.
- A cheque-float chain that breaks (Nike's bounced-cheque episode) — `C07b:L90-92`.
- Reading equal growth of volume, revenue, gross, and net as a network effect. It is resource-driven.

## Worked examples
- WeChat relationships in three tiers — `E2:L614`.
- Nike 1970–1975: network demand against bank debt and one supplier — `C07a:L178-182`, `C07b:L18`, `C07b:L86-88`.

Principles: [demand-finds-you](../../system-lens/principles/demand-finds-you.md), [traffic-cuts-cost-user-raises-value](../../system-lens/principles/traffic-cuts-cost-user-raises-value.md), [build-consensus-before-scale](../../system-lens/principles/build-consensus-before-scale.md), [eliminate-information-gaps](../../system-lens/principles/eliminate-information-gaps.md).
