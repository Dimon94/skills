# Premium × Growth × Time Table (`溢价 × 增速 × 时间`)

Answers: given what I overpaid (or underpaid), how fast the value grows and how long I hold, what annual return do I get, and is this long-term choice worth making without a precise valuation?

Status: from the 2021 bonus episode (CX). E112 keeps the conclusion but narrows "growing value" to things with real space; see [Space Before Time](../../system-lens/principles/space-before-time.md). Judgment rule: [Time Flattens The Premium](../../system-lens/principles/time-flattens-the-premium.md).

## Inputs
- True value, set to 1.
- Premium rate (`溢价率`): e.g. 100%, 50%; a discount is a negative premium.
- Annual value growth: profit growth for a company, rent or population inflow for a home.
- Holding years `N`.
- Whose money it is: yours to lock up, or money others can redeem at any time.

## Steps
1. Buy price = value × (1 + premium).
2. End value = start value × (1 + growth)^N (`^` in Excel) (`CX:L30-32`).
3. Assume the market is calm at exit and you sell at end value.
4. Total return = sell ÷ buy − 1.
5. Annual return = (sell ÷ buy)^(1/N) − 1 (`CX:L34`).
6. Build a two-way table of growth × `N`; mark losses red. Run it at 100% premium, 50% premium and at a discount; keep the definitions consistent across runs.
7. Read the table:
   - Short hold with a premium: still negative after the hold → do not buy dear for a short hold, however fast the growth.
   - Find the break-even year for your growth rate.
   - Long hold: annual return converging on value growth → the premium has been flattened.
8. Run the three-factor check for a long-term choice (home, index, career) without precise valuation (`CX:L40-42`):
   - Premium: is it outrageous, e.g. are we in a raging bull market?
   - Value growth: population inflow, customer growth, demand growth.
   - Time: can you really hold long enough (self-occupied, not flipped; stable career; money no one can pull)?
   - Growth and time both good and premium not outrageous → go.
9. If the money can be redeemed by others at any time, valuation matters again: count the premium (`CX:L44`).
10. For the growth input of a listed company, read the stock-price speed from unit-cost decline or value growth: [scale effect](../../demand-chain/references/scale-effect.md) step 9.

## Output
Annual return at each premium / growth / years cell, break-even year, and a go / no-go on the long-term choice.

## Broken when
- The hold is short or the value is not growing: "the premium does not matter" no longer applies.
- The growth input has no source you can name (no space), so time works against you.
- The holder cannot actually wait: redeemable money, forced sale, flipping.

## Pitfalls
- Reading "valuation does not matter" as licence to buy anything (`房住不炒`).
- Calling three, five or even seven years long enough for value investing (`CX:L44-46`).
- Believing more research after the position is built raises the return; it only lets you jump off early if the company breaks (`CX:L46`).

## Worked examples
- Value 1 bought at 2, value +10%/yr, sold after 2 years → −39.5% total, −22.2%/yr — `CX:L24`; 15% growth over 2 years → −18.7%/yr — `CX:L28-30`
- 100% premium, 2-year hold: even 40%/yr value growth still loses — `CX:L34`
- 100% premium break-even: 10% growth → 8 years, 15% → 6 years, 20% → 4 years — `CX:L36`
- 40 years at 40% growth: 37.6% a year despite a 100% premium; at 5% growth, 3.2% — `CX:L38`
- Broad index, 100% premium, 10% growth, 10 years → 2.6%/yr, about a bank demand product; at 50% premium → 5.6%/yr, about a high-net-worth fixed-income product — `CX:L42`
- A house is "the city's stock": buy the first self-occupied home early if family can support it — `CX:L40-42`
