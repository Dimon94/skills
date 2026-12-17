# MVP / MHP (`最小化可行性产品` / `最小化幸福产品`)

Answers: is the first product good enough to put in front of buyers, and if it does not sell, which link failed?

Naming: 2021 calls the user-side version MHP (`C05:L88-92`). E112 calls it MVH (ASR-uncertain, `E2:L432-438`). Treat them as the same tool.

## Inputs
- The insight and the chosen group (`1%` / `9%` / `90%`), from [spw.md](spw.md) and [user-funnel.md](user-funnel.md).
- The triangle X `使用价值`, Y `附加值`, Z `价格`, from [product-power-triangle.md](product-power-triangle.md).
- The `市场替代` and `产品替代`, plus their formulas, from [positioning.md](positioning.md) and [universal-formula.md](universal-formula.md).

## Steps
1. Build the candidate in E112's order (p.14), `E2:L404-412`:
   1. Write the insight: people want to buy this, and there is a group I can connect with.
   2. Shape X/Y/Z from that group's emotional and rational demands.
   3. Decide whether it serves the `1%/9%` or the `90%`.
   4. Investigate, rather than assume, the substitutes and their formulas.
   5. Pick blocks to cut or values to raise.
   6. Shrink the group again: `你能不能再小一点，然后再小点，再小点` — `E2:L408`.
   7. Confirm the product can actually be built.
   8. Confirm the payer's need is the one met: `是问买单的人愿不愿意` — `E2:L412`.
2. Apply the `流量` gate against the `产品替代` on the triangle (`E2:L418`, `C05:L73`). At least one must be obvious to the buyer:
   - use value is about 10× better;
   - switching cost is zero;
   - price is a fraction of the rival's, about 1/10.
   Only 10% cheaper fails. About 30% cheaper earns a short trial. Below the bar you may still ship, but expect no explosive growth.
3. Check both `how` legs of the `流量` gate (`E2:L424-428`). First, demand finds you through direct sales, the internet, or word of mouth, which cuts channel. Second, more buyers lower unit cost, so price can snowball down. Buying heads with spend fails.
4. Judge 10× per layer. Core technology and the gap to the product substitute are separate verdicts. One can be no and the other yes — `C06:L205-213`.
5. Apply the `用户` gate:
   - Confirm the product mainly sells `附加值` (brand, lifestyle, fellow travellers), and maximise how strongly users feel it.
   - Test it on yourself, your family, and your friends first: `如果他们都不开心，为什么用户就会开心呢？` — `C05:L98`.
   - Run the `慕强` test: users stay when a stronger rival appears (`用户不会慕强` — `E2:L434`).
   - Build the combination: `99%的MVP加上1%的MHP` — `C05:L92`.
6. Ship once the product beats both substitutes, even at 60–70 points: `哪怕只有70分，请拿到市场上测试` (`C05:L56`), `请听好，不要再研发了` (`C05:L67`). If it does not beat them, go home and keep developing — `C05:L71`. Carry samples to the street during the rent-free fit-out period — `C05:L54`.
7. Iterate on `流量` feedback: sweetness, strength, pack size, price. Do not iterate on your own taste — `C05:L56`.
8. Mark the `1%` who see your intent in the imperfect version. A perfect product finds no more of them — `C05:L65-69`.
9. Once the MVP wins, expand it at once into a maximum viable product — `C05:L58`.
10. If it does not sell, assign the failure to a tool (`C05:L96-98`):
    - It does not sell → the triangle (product power) is wrong.
    - People look and walk away → the funnel is wrong.
    - Nobody walks in → the positioning (site, market, track, region) is wrong.
    - Buyers stay dissatisfied after long study → the formula is wrong.
    Fix a `流量` product through value-for-money: add use value, cut cost, cut price. Fix a `用户` product by asking whether you and your family enjoy it.

## Output
- A gate verdict per type, naming the criterion met or missed.
- The shipped version, the `1%` list, and, if it is unsold, the tool to fix.

## Broken when
- None of 10× / zero switching cost / ~1/10 price is visible to the buyer, yet the plan assumes explosive growth — `E2:L418`.
- Growth depends on buying heads, or unit price does not fall as buyers grow — `E2:L428`.
- It cannot be built (a PPT product), or the scope aims at `让更多的人喜欢我` rather than the right people — `E2:L408`.
- The user is satisfied but the payer is not. Fish bait sells to the angler, not the fish; tutoring sells on parents' anxiety — `E2:L412`.
- It does not sell and the team waits for the market: `只要卖不掉，就是你的错` — `C05:L96`.
- A `用户` product does not make even the founder's family happy — `C05:L98-100`.

## Pitfalls
- Taking MVP to mean "code that runs" or "shoddy but sellable" — `C05:L73`.
- Holding the launch for perfection (`处女座的精神洁癖` — `C05:L63`).
- Selling `附加值` or founder halo to `流量`: `他们只会问：这个东西对我来讲，划不划算` — `E2:L422`.
- Rejecting a launch because the early 10× is "faked" by VC, war, or bubble money. He says early 10× usually needs one of the three — `E2:L430`.
- Accepting improvement percentages measured against an old generation — `E2:L498`.

## Worked examples
- Milk-tea shop: samples carried to the street during fit-out, then tuned for sweetness and price on passer-by feedback — `C05:L54-73`.
- Model 3 at $40k with subsidy lands 20–30% below new cars. The planned $20k car targets used cars as its substitute — `E2:L420`.
- `理想` ONE: technology 10× no, vs product substitutes yes, shareable yes, MHP weak — `C06:L205-213`.
- A 9-hour course replaced by a free podcast: the large course was the substitute, and a whole block was removed — `E2:L406`.
- Tesla FSD is not feasible as a product but works as an added-value story — `E2:L408`.

Principles: [beat-the-substitute-minimally](../../system-lens/principles/beat-the-substitute-minimally.md), [fit-dont-push](../../system-lens/principles/fit-dont-push.md), [the-core-one-percent-never-moves](../../system-lens/principles/the-core-one-percent-never-moves.md), [test-dont-ask](../../system-lens/principles/test-dont-ask.md), [scout-trial-then-judge](../../system-lens/principles/scout-trial-then-judge.md).
