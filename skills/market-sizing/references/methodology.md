# Commercial Market Sizing Methodology

Reference frameworks and calibration rules for `market-sizing`. Consult during Steps 2–4.

## Structural Lens

Combine two complementary lenses before trusting any static market number:

### 1. Endgame Scale & Concentration (Wang Huiwen Framework)
Evaluate three structural questions:
- **Market Size**: total spend willing to flow into the problem, measured bottom-up rather than from top-down industry reports.
- **Economies of Scale**: does growing 10x lower unit cost (compute volume discounts, shared creative/acquisition flywheel, reusable content/templates) or improve product quality? Identify the exact scale band where economies of scale plateau or invert (e.g., rising marginal CPA in narrow ad audiences).
- **Market Concentration**: how much share do the Top 3 / Top 5 players capture (CR3 / CR5)?
  - High concentration + strong scale effects → winner-take-most; entering late requires a wedge or channel arbitrage.
  - Low concentration + weak scale effects → fragmented ceiling; even a strong player caps out at a modest share unless it builds a multi-product portfolio.

### 2. Multi-Dimensional Segmentation & Growth Trajectory (Li Xiang Framework)
Avoid competing inside a single flat price band. Cut the market along at least two axes plus time:
- **Axis 1 (JTBD / User Context)**: what specific task and trigger drives purchase.
- **Axis 2 (Price Tier / Monetization Model)**: impulse one-off, lightweight subscription, pro workflow, or team seat.
- **Axis 3 (Growth Trajectory)**: expanding (new demand/supply catalyst), steady evergreen, or shrinking/commoditizing.
A smaller segment growing 3x/year with weak incumbents often beats a 10x larger stagnant red ocean—always state both current pool size and directional slope with evidence.

## Bottom-Up Market Sizing & Fermi Decomposition

Never multiply a macro report figure by "1% market share". Express each line's monthly gross revenue as a transparent multiplicative chain:

```
Monthly Gross Revenue = Reachable Monthly Demand × Capture Rate × Paid Conversion Rate × ARPU × Active Frequency / Retention Multiplier
```

- **TAM**: total addressable monthly spend if 100% of the target JTBD demand were served.
- **SAM**: portion reachable through the chosen channels, geographies, languages, and compliance boundaries.
- **SOM**: realistic obtainable monthly gross revenue at a stated competitive rank (e.g., Top 10 entry vs Top 3 mature), bounded by **Market Concentration** and **Comparable Company Analysis (Comps)**.

## Comparable Company Analysis (Comps) & Triangulation

When competitors do not publish audited revenue, triangulate from at least two independent public signals:
1. **Store / Web Footprint**: monthly visits, organic search clicks, review count velocity, or active app ratings.
2. **Monetization Anchor**: public pricing page, paywall screenshots, IAP tiers, or subscription cadence.
3. **Acquisition Intensity**: active ad count, creative longevity (days running), or paid traffic estimates.

Always report Comps revenue as an explicit interval (`low–high`) with the conversion formula attached. If the top comparable player in the niche only grosses ~$10K–$20K/month, surface that ceiling immediately before modeling optimistic internal targets.

## Reference Class Forecasting (Base-Rate Anchors)

Constrain unmeasured assumptions with empirical reference classes instead of internal optimism:
- **Cold paid social → Web paywall**: click-to-purchase typically 0.3%–2.5% depending on price and friction.
- **High-intent search / SEO → Web tool**: visit-to-paid typically 1%–5% for self-serve utilities.
- **Mobile subscription App (paid UA)**: install-to-paid typically 2%–8%; Month-2 retention drops sharply without repeat JTBD.
- Always record the reference class used for each estimated factor and run `bear` / `base` / `bull` bands.

## Gross Revenue vs. Net Contribution Profit Pool

Top-line GMV hides viability. Always compute the allocatable monthly profit pool:

```
Net Contribution Margin Rate = 1 - Channel/Store Fee Rate - Variable COGS Rate (compute/fulfillment/retries) - Paid Acquisition (CAC/Ad Spend) Rate
Monthly Net Profit Pool = Monthly Gross Revenue × Net Contribution Margin Rate
```

Note: for AI/compute-heavy products, variable COGS must include retry/failure waste (effective cost = nominal API cost / First-Pass Yield).

## Anti-Patterns to Reject

- **Top-down "1% of $10B" math**: replace with bottom-up Fermi factors.
- **GMV as profit**: never report revenue ceiling without deducting store/payment fees, variable COGS, and acquisition cost.
- **Proxy-as-fact**: never label triangulated competitor revenue as `measured`; tag `estimated` with formula and interval.
- **Single-point optimism**: never output one scenario without Bear / Base / Bull and ±30% sensitivity ranking.
- **Unilateral hard kill**: flag small-pool risks clearly against the user's goal, but leave the final go/pivot/stop decision to the user.
