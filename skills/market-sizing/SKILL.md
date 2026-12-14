---
name: market-sizing
description: 商业大盘测算与全链路证据溯源：用自下而上费米拆解、竞品对标与三档利润池敏感性分析评估赛道天花板，输出带效果、时间与结果估算的可落地建议，交给人做立项或投入决策。
disable-model-invocation: true
---

# Market Sizing & Commercial Ceiling Analysis

Evaluate whether a business line, niche, or product direction has enough commercial scale and allocatable profit pool to match the user's stated goal. Every external number carries verifiable **Data Provenance**; every calculation runs through `scripts/analyze.py`; final go / pivot / stop decisions belong to the human.

Read before starting:
- Structural frameworks, base rates, and anti-patterns: [references/methodology.md](references/methodology.md)
- JSON input contract and provenance rules: [references/provenance-schema.md](references/provenance-schema.md)
- Per-option strategic cadence and roadmap contract: [references/strategic-roadmap.md](references/strategic-roadmap.md)

## Steps

### 1. Lock Scope and User Expectations
Extract from the prompt (and project docs if present):
- **Candidate lines / segments** to evaluate (1–4 distinct lines).
- **User's target expectations**: desired monthly net profit pool or revenue target, acceptable payback window, budget ceiling, and time horizon. Mark missing targets `Unknown` and evaluate against explicit reference tiers instead of inventing a cutoff.
- **Existing project evidence**: reuse upstream research, competitor rollups, traffic sheets, or pricing records before running new lookups.

Done when: every candidate line and target expectation is listed, with missing items explicitly marked `Unknown`.

### 2. Gather Primary Evidence with Strict Data Provenance
Collect raw primary sources for each candidate line: store/pricing pages, ad library records, search/traffic exports, public filings, or unit-cost price sheets.
- Record `source_url`, `captured_at` (`YYYY-MM-DD`), and `tag` (`measured` | `estimated` | `unknown`) for every external fact.
- Triangulate unobservable competitor revenue from at least two independent weak signals (e.g., review velocity × conversion base rate, search volume × CTR × pricing, ad longevity × spend proxy) and state the conversion formula with upper/lower bounds.
- Keep `measured` and `estimated` strictly separate; drop or mark `unknown` any claim that cannot be traced to a clickable URL or explicit formula.

Done when: every competitor benchmark and cost/traffic input has a traceable record ready for the JSON payload.

### 3. Run Structural & Bottom-Up Sizing Model
For each candidate line, assemble a JSON input matching [references/provenance-schema.md](references/provenance-schema.md) covering:
1. **Structural Lens** ([references/methodology.md](references/methodology.md#structural-lens)):
   - **Economies of Scale**: where unit cost drops or data/distribution flywheels compound, and where scale advantage plateaus.
   - **Market Concentration**: CR3 / CR5 structure and realistic obtainable share (SOM) for a new entrant reaching Top 3 vs Top 10.
   - **Multi-Dimensional Market Segmentation & Growth Trajectory**: user task (JTBD) × price tier × demand slope (expanding vs flat vs shrinking).
2. **Comparable Company Analysis (Comps)**: head, mid, and tail benchmarks with triangulated monthly gross revenue and estimated net profit pool intervals.
3. **Bottom-Up Market Sizing (TAM / SAM / SOM)** via **Fermi Decomposition**: 4–6 multiplicative factors (`reachable_demand`, `capture_rate`, `conversion_rate`, `arpu`, `retention_or_frequency`) anchored by **Reference Class Forecasting** base rates across `bear`, `base`, and `bull` scenarios.
4. **Gross Revenue → Net Contribution Profit Pool**: deduct channel/store fee, variable COGS (compute/fulfillment/retries), and acquisition/CAC cost ratio to isolate allocatable monthly profit pool.

Run the deterministic engine:
```bash
python3 <this-skill-dir>/scripts/analyze.py <input.json> --markdown <output.md> --json <output.json>
```
Exit code `0` is required. Non-zero exit means provenance violations (missing URL/date on `measured`/`estimated` claims, missing cost deductions) or schema errors—fix the input and re-run. Never override script arithmetic by hand.

Done when: `scripts/analyze.py` exits `0` and produces verified TAM/SAM/SOM, Gross vs Net Profit Pool, ±30% **Sensitivity Analysis** leverage ranking, and gap-to-target tables.

### 4. Draft Actionable Recommendations for Human Decision
Synthesize the script output into a concise decision memo (or feed into `pyramid-golden-circle-brief` when formal executive reporting is requested). Never issue a unilateral hard kill; present clear options with quantified trade-offs so the user decides:
- **Gap to Target**: compare each line's Base/Bull net profit pool against the user's stated expectation (explicitly flag "small-pool risk" when even Top-3 Comps fall short of the target).
- **2–3 Actionable Options** (only genuinely viable, defensible choices under different risk/capital preferences; omit obviously non-viable strawman options from the candidate set—if a ruled-out direction needs context, state why in one sentence outside the options list rather than padding it as a numbered option). Following [references/strategic-roadmap.md](references/strategic-roadmap.md), every option must specify:
  - **Commercial Model & Benchmarks**: one-sentence explanation of how it makes money plus named comparable benchmarks with verified source URLs.
  - **Strategic Positioning & Trade-offs**: **Porter's Generic Strategies** type, 2 **Value Chain Analysis** heavy-investment activities, 2 deliberate **Strategic Trade-offs** (what it skips to protect **Strategic Fit**), and required **Core Competency**.
  - **Phased Roadmap & Cadence**: 3-stage **Discovery-Driven Planning** roadmap naming the **Critical Path**, per-phase **Time Estimate**, **Resource Allocation** (budget/working-capital peak + role focus), **Leading vs. Lagging Indicators**, and **Phase-Gate Process** Go/Hold/Pivot thresholds.
  - **Expected Effect & Result Estimate**: which top-ranked sensitivity lever it moves, Bear / Base / Bull monthly Gross Revenue and **Contribution Profit (Post-CAC)** (explicitly noting fixed salaries and tax are not yet deducted), plus **Real Options** switching cost if Phase 1 fails its gate.
- **Explicit Decision Prompt**: name the 1–3 choices the human must confirm (go / pivot / resource cap / target adjustment) plus remaining `Unknown` items to verify first.

Done when: every external claim in the final deliverable links to its verified source URL, every figure matches `output.json`, and every recommendation carries concrete execution steps, expected effect, time estimate, and result range.
