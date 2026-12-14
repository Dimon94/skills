# Input Schema & Data Provenance Contract

Contract consumed by `scripts/analyze.py`. Every external fact must pass provenance validation before calculations succeed.

## Provenance Rules (Enforced by `scripts/analyze.py`)

Each item in `evidence` (and each entry in `comps`) must declare:
- `id`: unique short identifier (e.g., `ev-01`).
- `claim`: concise statement of the metric or benchmark.
- `tag`: one of `"measured"`, `"estimated"`, or `"unknown"`.
- `source_url`: required non-empty `http://` or `https://` URL whenever `tag` is `"measured"` or `"estimated"` (for pure derived estimates, link the primary upstream source or local research file URI `file://...`).
- `captured_at`: required `YYYY-MM-DD` date whenever `tag` is `"measured"` or `"estimated"`.
- `formula`: required non-empty string when `tag` is `"estimated"` explaining how the figure was derived.

Violations cause `scripts/analyze.py` to exit non-zero and list exact failing item IDs.

## Input JSON Schema

```json
{
  "project": "Project or initiative name",
  "user_goal": {
    "target_monthly_net_profit_usd": 30000,
    "target_monthly_gross_revenue_usd": null,
    "max_payback_months": 3,
    "time_horizon_months": 6,
    "notes": "Optional user expectation notes; use null for Unknown fields"
  },
  "evidence": [
    {
      "id": "ev-01",
      "claim": "Competitor X web pricing starts at $19/mo",
      "tag": "measured",
      "source_url": "https://example.com/pricing",
      "captured_at": "2026-12-13"
    }
  ],
  "lines": [
    {
      "id": "line-a",
      "name": "Segment / Business Line Name",
      "structural": {
        "economies_of_scale": "Moderate: creative flywheel compounds; GPU COGS linear",
        "market_concentration": "Fragmented (CR3 ~25-35%)",
        "growth_trajectory": "Expanding",
        "segmentation_notes": "JTBD x price tier summary"
      },
      "comps": [
        {
          "name": "Competitor A",
          "tier": "head",
          "monthly_gross_usd_low": 80000,
          "monthly_gross_usd_high": 150000,
          "tag": "estimated",
          "source_url": "https://example.com",
          "captured_at": "2026-12-13",
          "formula": "200k monthly visits * 2% conv * $20-$37.5 blended ARPU"
        }
      ],
      "fermi": {
        "tam_monthly_demand": 1000000,
        "sam_share": 0.35,
        "scenarios": {
          "bear": {
            "som_capture_rate": 0.01,
            "conversion_rate": 0.015,
            "arpu_usd": 12.0,
            "frequency_multiplier": 1.1
          },
          "base": {
            "som_capture_rate": 0.03,
            "conversion_rate": 0.025,
            "arpu_usd": 18.0,
            "frequency_multiplier": 1.4
          },
          "bull": {
            "som_capture_rate": 0.06,
            "conversion_rate": 0.04,
            "arpu_usd": 25.0,
            "frequency_multiplier": 1.8
          }
        }
      },
      "cost_structure": {
        "channel_fee_rate": 0.05,
        "variable_cogs_rate": 0.25,
        "acquisition_cost_rate": 0.35
      },
      "reference_class": "Self-serve AI web utility (paid social + search)"
    }
  ]
}
```

## Optional `strategic_options` Section (Validated When Present)

Include `strategic_options` to validate and render each viable option's Porter-style positioning, value-chain trade-offs, 3-stage **Phase-Gate Process** roadmap, and **Real Options** switching boundary:

```json
  "strategic_options": [
    {
      "id": "opt-1",
      "name": "Option 1: Recommended Path",
      "generic_strategy": "Focus + Differentiation -> Scale Wedge",
      "heavy_activities": ["Activity A", "Activity B"],
      "trade_offs": ["Explicitly skip X", "Keep Y lightweight"],
      "core_competency": "SEO/product iteration + compliant paid UA",
      "critical_path": "Entity -> Store approval -> Single-app ROAS proof",
      "real_options": "Shared backend and creatives transfer if Phase 1 pivots; sunk cap <= $3K",
      "phases": [
        {
          "name": "Phase 1: Validation",
          "timeline": "Weeks 1-4",
          "resource_allocation": "$1K-$3K test cap; 1 eng + 0.5 growth",
          "leading_indicators": ["CTR >= 2%", "Indexed pages >= 10"],
          "lagging_indicator": "First paid orders + positive unit contribution",
          "phase_gate": "Go if CAC < target and >= 1 winning creative; else Pivot"
        },
        {
          "name": "Phase 2: Scale Proof",
          "timeline": "Months 2-5",
          "resource_allocation": "$10K-$30K working capital; 1 eng + 1 UA",
          "leading_indicators": ["RD >= 120", "D7 retention >= 20%"],
          "lagging_indicator": "Monthly Post-CAC Contribution Profit $1K-$5K",
          "phase_gate": "Go to Phase 3 only if marginal ROI > 1.0"
        }
      ]
    }
  ]
```

## Deterministic Calculations Performed by `scripts/analyze.py`

For each line and each scenario (`bear`, `base`, `bull`):
1. `sam_monthly_demand = tam_monthly_demand × sam_share`
2. `som_monthly_users = sam_monthly_demand × som_capture_rate`
3. `paid_orders = som_monthly_users × conversion_rate`
4. `monthly_gross_usd = paid_orders × arpu_usd × frequency_multiplier`
5. `net_margin_rate = 1 - channel_fee_rate - variable_cogs_rate - acquisition_cost_rate`
6. `monthly_net_profit_usd = monthly_gross_usd × net_margin_rate`
7. **TAM / SAM ceilings** (using `base` scenario conversion, ARPU, and frequency):
   - `tam_monthly_gross_usd = tam_monthly_demand × base.conversion_rate × base.arpu_usd × base.frequency_multiplier`
   - `sam_monthly_gross_usd = sam_monthly_demand × base.conversion_rate × base.arpu_usd × base.frequency_multiplier`
8. **±30% Sensitivity Analysis** on `base` scenario: perturbs each of `som_capture_rate`, `conversion_rate`, `arpu_usd`, `frequency_multiplier`, `variable_cogs_rate`, and `acquisition_cost_rate` independently by `-30%` and `+30%`, ranking variables by absolute swing in `monthly_net_profit_usd`.
9. **Goal Gap**: compares `base` and `bull` `monthly_net_profit_usd` (and top `comps` ceiling) against `user_goal.target_monthly_net_profit_usd`, flagging `small_pool_warning: true` when even `bull` or the top Comp's implied net profit falls below target.
