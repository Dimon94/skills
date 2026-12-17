# Position Sizing (`认知止损 + 以损定量`)

Answers: should I play this instrument at all, how much do I buy, and at what point do I leave?

Status: from E112 part 3. The asymmetry check is at `E3:L462`; the 2% rule and cognitive stop (`E3:L686-700`) sit after `E3:L610`, his self-declared subjective layer. The 2% constant is his rule of thumb, argued by analogy (bank spread, inflation target, Kelly), not derived. Judgment rule: [Size By Loss, Not By Upside](../../system-lens/principles/size-by-loss-not-by-upside.md).

## Inputs
- The instrument or game: stock, ETF, leveraged product, option, pay structure.
- The thing's type from [three circles](three-circles.md) and its stage from [penetration stage](penetration-stage.md).
- Whether you can name where its growth comes from, which scale effect sits behind the increment, and which fact would show the effect is still there or gone.
- The price at which the thing has turned bad (`变质`) in the real world.

## Steps
1. Run the asymmetry check before anything else (`E3:L462`):
   - Do not think about how good the tool feels.
   - Name the asymmetric party (`谁是非对称的人`): who sets the rules, who can renege, who holds the votes or the trigger.
   - Ask whether you sit on the same side of the table as that party or opposite.
   - Opposite → do not play, or at most 2%. If you cannot name the asymmetric party, assume it is you on the wrong side.
2. Test cognition (`E3:L688`): can you state the source of growth, the scale effect behind it, and the falsifying fact? No → buy at most 2% of assets and stop here (`你不懂的事情，你根本就应该只参加2%`, `E3:L690`).
3. Set a cognitive stop, not a price stop (`E3:L696-698`): find the price that corresponds to "the thing has turned bad". For `N1`, that is the point where the two groups driving growth and consensus no longer want to play. Do not use a fixed percentage, a drawn trend line, a range or golden ratio; those only matter to other line-reading traders.
4. Size by loss (`以损定量`, `E3:L688`, `E3:L698`): position = 2% ÷ drop to the stop.
   - Stop 10% below → up to 20% position.
   - Bought at 100, thing is bad at 50 → up to 4%.
5. Leave when the cognitive stop triggers, regardless of your entry price.
6. Count the big swings: a bet worth risking 2% on, sized at 10%-20%, comes along about 20 times in a lifetime (Buffett's punch card, `E3:L696`).

## Output
Play / do not play, position size as a percentage of assets, and the cognitive-stop price with the fact it stands for.

## Broken when
- You cannot name the asymmetric party, yet you play at size.
- No cognition, yet the position exceeds 2%.
- The stop is a fixed price percentage or a chart line instead of a change in the real thing.
- You cannot sleep: the position is too big for your cognition.

## Pitfalls
- Fifty 2% bets is an ETF, with ordinary returns unless you see unusually well (`E3:L700`).
- Without a view you cannot win both ways: size up and you cannot bear the loss; size down and greed makes you resent the small gain (`E3:L700`).
- ETFs swap the risk-return framing: "spread wide" also means you carry the 99 failures (`E3:L444`). See [index DCA](index-dca.md).
- Each short trade looks fair; stretched over time you lose (`E3:L450`).
- Only odds, no probability: a revolution that never crosses the turning point leaves nothing (`E3:L438`).

## Worked examples
- 2x leveraged Nvidia products in Hong Kong: ask who is asymmetric before asking how exciting — `E3:L462`
- US tech ETFs and AB-share voting: you pay staff options pro rata but the controlling vote decides whether you get paid — `E3:L460`
- The 2% analogies: US bank deposit-loan spread 2%, inflation target 2%, savers revolt when yields fall below 2% — `E3:L690-692`
- The host: the rule fixed his habit of bottom-fishing too early; it told him how much to bet, not whether — `E3:L694`
