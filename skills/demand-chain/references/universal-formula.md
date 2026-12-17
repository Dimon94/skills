# Universal Formula (`万能公式`)

Answers: where does the buyer's money go, and on which link can you beat the substitute?

## Inputs
- The `市场替代选择` and `产品替代选择` from [positioning.md](positioning.md). Draw no formula before the rival is fixed: `当我们明确了我们的对手之后，马上就可以画出这样一张图` — `E2:L348`.
- Price and cost data for every block (resources, manufacturing, distribution/channel, rent, labour, marketing, profit, tax).
- The business type: `流量` or `用户` (see [user-funnel.md](user-funnel.md)).

## Steps
1. Walk the whole chain on site and list every role: resource firms, manufacturing firms, distribution firms. Get the substitutes and their formulas by investigation, not by assumption: `调查了解了，不是我以为` — `E2:L406`.
2. Set price = 100 and split it into enterprise cost = `资源` + `制造` + `传播` (each with its own profit), plus `社会摩擦` = `信息差` + `品牌溢价` + `智商税`. Leave tax aside at first — `C04:L110`, `E2:L356`.
3. Calibrate against his benchmarks for consumer goods: raw materials 1–10% of price, channel close to 50%, advertising 5–15%, markup ≈ 4× over raw + manufacturing — `C04:L45-56`. Domestic cosmetics: raw 2.4, tax ~25, channel 50, ads 5.6. Asian sports shoes: raw 7.7, tax ~20, channel 50, ads ~15 — `C04:L24-41`. Shoes cost under 1/8 to make, clothing raw materials under 1/10 — `E2:L376`.
4. Label the overflow above cost:
   - Rent, slotting fees, agent fees, channel cuts, most ad spend → `信息差` (buyer and seller cannot find each other). Market position decides who pays it — `E2:L366-372`.
   - Extra paid for the same spec → `品牌溢价`. It is legitimate when real `附加值` backs it — `C04:L123`, `C05:L42`.
   - Premium backed by neither `使用价值` nor `附加值`, or profit from *creating* an information gap → `智商税` — `C05:L42`, `E2:L378`.
   E112 change: 2021 defined `智商税` as unbacked premium. 2025 adds `制造信息差的本质就是智商税`. Apply both tests.
5. Mark each block hard/soft and fixed/variable. Manufacturing is hard with high fixed cost and low variable cost. Channel is soft and mostly variable.
6. Price channels by type, cheapest to dearest: `流量渠道` (department store, supermarket) < `流量网络` (Taobao, 20–30% take) < `用户渠道` (high-end malls) < `用户网络` (elite education, social networks). The scarcer the high-end crowd, the dearer its only high-end channel — `C04:L82-86`.
7. Lay the rival's formula next to yours block by block. For a `流量` rival, compare raw materials, manufacturing unit cost, and channel spend and find one block where you are lower. For a `用户` rival, knock out its premium or prove more value another way — `C04:L143-147`.
8. Choose between improving (shrinking a block) and surpassing (removing a whole block). Prefer to surpass: `改进是……每个颜色块都在，只让它变小一点。什么叫超越？把一个块直接拿掉` — `E2:L398`. Prefer the block only you can change (raw materials or manufacturing), because anyone can copy an expense cut — `E2:L386`. Avoid links where the rival can outspend you, such as channel — `C04:L190`.
9. Point the improvement where your society is expensive. In China, improve the left side (resources, manufacturing). In the West, improve the right side (channel, labour) — `E2:L396`. Network effect and Moore fix the right side. Scale effect and Wright fix the left — `E2:L390`.
10. Write the four actions: what to delete, what to reduce, what value to raise, what value to create — `E2:L556`. Include at least one delete. Ask customers which value to raise or create.
11. Check that the triangle survives the cut: `你不能让产品三角形的威力下降……砍过头就一个销售者都不来了` — `E2:L394`.
12. Decide whether the saving becomes profit or passes to the buyer as a lower price.
13. Close from the buyer's side: value (`使用价值` + `附加值`) must exceed price — `E2:L364`. Ask a cost-oriented buyer whether each firm's charge is reasonable. Ask a value-oriented buyer whether the `附加值` moves them.

## Output
- A colour-block price chart for you and for the substitute.
- The profit source: `信息差`, `品牌溢价`, or `智商税`.
- One named link where you win, and the delete/reduce/raise/create list.

## Broken when
- A `流量` founder cannot tell their spouse `你的成本为什么比别人低` with honest materials — `C02:L121`.
- No block is found where you beat the rival. Then do not start — `C04:L192`.
- Any `智商税` is present: premium maps to no use value or added value, or profit comes from creating an information gap or making buyers bid for it (`坏中坏`) — `E2:L378`.
- Every block is still there, only shaved (`他50%我50.25%`, working until 12 because the rival stops at 11). That is `卷`, not a win — `E2:L382`.
- The "cost cut" removes necessary cost: aluminium swapped for steel to take a 200k car to 150k — `E2:L380`, `E2:L384`.
- A `流量` business is chasing brand premium, or a `用户` business is chasing cost cuts — `C04:L155-176`. A value-for-money edge comes only from `科技，规模效应，或者骗`. Ask which one it is — `C06:L69`.

## Pitfalls
- Comparing discounts instead of rebuilding cost: `几折可以是挂羊头卖狗肉` — `E2:L384`.
- Assuming the money goes to raw materials or advertising. In consumer goods it mostly goes to channel — `C04:L52`, `C04:L67`.
- Treating `信息差` and `品牌溢价` as illegitimate, or mixing channel income with brand premium — `C04:L121-123`.
- Keeping a block after the environment changed, out of sunk cost (the `酸菜鱼` shop that kept dine-in) — `E2:L560-562`.

## Worked examples
- Costco puts warehouses in the suburbs and removes rent instead of comparing shop rents — `E2:L388`. Retail removes one link per generation: Walmart → Costco → Amazon → Taobao → Pinduoduo — `E2:L400`.
- Delivery-only `酸菜鱼`: delete labour and rent, raise portion size, create handoff efficiency for riders, price only 1–2 yuan below the rival, maximise turnover — `E2:L556-558`.
- Domestic cosmetics attack the raw-material block rather than outspend on channel — `C04:L188-190`.
- Two phones with the same specs at 5000 vs 2000: the 3000 gap is `品牌溢价`, and it is `智商税` unless added value backs it — `C05:L42`.
- Custom-furniture showroom rent exists to close the `信息差` — `E2:L366`.

Principles: [others-profit-is-your-opportunity](../../system-lens/principles/others-profit-is-your-opportunity.md), [eliminate-information-gaps](../../system-lens/principles/eliminate-information-gaps.md), [traffic-cuts-cost-user-raises-value](../../system-lens/principles/traffic-cuts-cost-user-raises-value.md), [position-against-substitutes](../../system-lens/principles/position-against-substitutes.md).
