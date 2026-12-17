# Cash To Holder (`股息、SBC、市场底`)

Answers: does any cash actually reach me as a shareholder, at which value layer does this asset have a floor, and do I hold it for use (dividends) or exchange (growth)?

Status: from E112 part 3. The value layers and allocation sit at `E3:L541-569`; the investment logic tree and candidate funnel sit after `E3:L610`, his self-declared subjective layer. Judgment rule: [Minority Holders Own Dividends, Not Cash Flow](../../system-lens/principles/minority-holders-own-dividends-not-cash-flow.md).

## Inputs
- Free cash flow (FCF) and stock-based compensation (SBC).
- Net assets, profit, market cap, dividend yield, liquidation and replacement value.
- Demand for the capacity the net assets represent.
- Your temperament and whether you and your spouse can agree on a fixed plan.

## Steps
1. Choose use or exchange first (`用还是换`, `E3:L567`):
   - Use = static balance (`静态平衡`): live on dividends; the holding stands even if the market disappears.
   - Exchange = dynamic balance (`动态平衡`): the company grows users, revenue and profit, and the market converts that into price.
   - Not emotionally steady → pick one road only. Steady → agree a ratio of the two with your spouse (barbell) and keep it; do not switch, do not envy (`E3:L565`).
   - Do not plan to switch between the two as prices move; he rates that harder than either road (`E3:L567`).
2. For US tech, subtract SBC (`E3:L458`): treat options and equity awards as real cost, compute FCF after SBC, and consider the stock only if it is still positive. Zero or negative → shareholders earn nothing and you are just trading the stock.
3. Place the asset on the value layers (`E3:L547-559`):
   - Social value: capacity and liquidation value; resources reallocated (Graham, buy below liquidation).
   - Commercial value: profit and replacement value (Tobin's Q; what rebuilding an equally competitive asset would cost).
   - Financial-market value: discounted future cash flow; PE, PEG and PS are the same question, "is what you pay for the future worth it?"
   - Dividend discount: use value; needs no market at all.
4. Pick the method by intent (`E3:L559`): looking forward at growth → DCF-family multiples. Looking for a floor → the price you would accept even with no market: a dividend yield of at least 4%-5%. Below that, `图什么` (`E3:L555`).
5. Check that net assets still have demand (`E3:L498-500`): net assets are capacity built for social demand; if the market no longer needs the capacity, price-to-book floors fail and below-book can last a long time.
6. Check growth before buying a high-yield name (`E3:L569`): a company that can only live on dividends, with no growth, is a red light, because the margin of safety is the demand gap. Do not overweight a high-dividend strategy.
7. Trace the return through the investment logic tree, left to right (`E3:L786`):
   1. Environment effective: value can be realised by the market, statically or dynamically. If not, do not act here.
   2. The economy has an increment.
   3. The asset's exchange value has market potential.
   4. Use value = social value (volume, revenue, taxes, jobs) + commercial value (profit, shareholder return).
   5. Competitive advantage can compound.
   6. Operating strategy fits.
   7. Right rivals, market, substitutes, profit model, business model, positioning, product.
   8. Root: demand.
   The weakest link is the diagnosis. No competitive advantage → use mean reversion and sell when dear, however good the stock (`E3:L794`).
8. When screening from technology to candidates, shrink the circle (`E3:L766`): which technologies can form network effects → which companies achieve scale effect (Moore or Wright) → who builds competitive advantage, on which side of the product triangle, through which universal formula → what growth in net profit, volume and price that implies.

## Output
Use / exchange / ratio, FCF after SBC, the layer that sets the floor, the floor price (dividend yield ≥ 4%-5%), the growth red-light reading, and the weakest link in the logic tree.

## Broken when
- FCF after SBC ≤ 0, yet you call it a cash-flow holding.
- You look for the floor with DCF multiples (`跌到多少倍就见底`): that is still talking growth and future (`刻舟求剑`, `E3:L559`).
- You buy below book while demand for the capacity is gone.
- The environment cannot realise value; value-investing arguments do not apply there.
- You switch between static and dynamic as the market switches and get slapped on both sides (`E3:L563`).

## Pitfalls
- As a small holder, studying cash flow you can never reach; only controlling holders can take the cash flow, so pick by dividend yield (`E3:L561-563`).
- Price-cost-profit (`价本利`) cash flows discount cleanly; volume-cost-profit (`量本利`) ones do not, so expect more noise in their prices (`E3:L561`).
- Treating your long-term portfolio as picked: it is what survived (`E3:L768`).

## Worked examples
- Silicon Valley must grant options to hire anyone; much US tech has nothing left for holders after SBC, which is why Buffett and Munger hate options — `E3:L456-458`
- The four eras of value: Vanderbilt-era dividend cheques; Graham's liquidation value in the Depression, idle capacity revived by war spending; Tobin's Q and Buffett's "100 billion cannot rebuild Coca-Cola"; cash-flow discounting — `E3:L549-555`
- A-share price-to-book floors broken in 2013-14 and again after 2018: the capacity had no demand — `E3:L494-500`
- His own fund (`望岳`) runs dynamic balance, since clients can buy high-yield stocks themselves — `E3:L766`
