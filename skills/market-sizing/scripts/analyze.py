#!/usr/bin/env python3
import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
URL_PREFIXES = ("http://", "https://", "file://")
ALLOWED_TAGS = {"measured", "estimated", "unknown"}
SCENARIO_KEYS = ("bear", "base", "bull")
FERMI_FACTORS = (
    "som_capture_rate",
    "conversion_rate",
    "arpu_usd",
    "frequency_multiplier",
)
COST_KEYS = ("channel_fee_rate", "variable_cogs_rate", "acquisition_cost_rate")


def validate_provenance_item(item: dict[str, Any], label: str) -> list[str]:
    errors: list[str] = []
    tag = item.get("tag")
    if tag not in ALLOWED_TAGS:
        errors.append(
            f"{label}: invalid tag {tag!r}; allowed: {sorted(ALLOWED_TAGS)}"
        )
        return errors
    if tag in ("measured", "estimated"):
        url = str(item.get("source_url") or "").strip()
        if not url.startswith(URL_PREFIXES):
            errors.append(
                f"{label}: tag={tag!r} requires source_url starting with {URL_PREFIXES}"
            )
        captured_at = str(item.get("captured_at") or "").strip()
        if not DATE_RE.match(captured_at):
            errors.append(
                f"{label}: tag={tag!r} requires captured_at in YYYY-MM-DD format"
            )
    if tag == "estimated":
        formula = str(item.get("formula") or "").strip()
        if not formula:
            errors.append(f"{label}: tag='estimated' requires non-empty formula")
    return errors


def validate_payload(data: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    if not isinstance(data.get("project"), str) or not data["project"].strip():
        errors.append("project: required non-empty string")

    evidence = data.get("evidence")
    if not isinstance(evidence, list) or not evidence:
        errors.append("evidence: required non-empty list")
    else:
        seen_ids: set[str] = set()
        for idx, item in enumerate(evidence):
            if not isinstance(item, dict):
                errors.append(f"evidence[{idx}]: must be an object")
                continue
            eid = str(item.get("id") or f"evidence[{idx}]")
            if eid in seen_ids:
                errors.append(f"evidence[{idx}]: duplicate id {eid!r}")
            seen_ids.add(eid)
            if not str(item.get("claim") or "").strip():
                errors.append(f"evidence.{eid}: required non-empty claim")
            errors.extend(validate_provenance_item(item, f"evidence.{eid}"))

    lines = data.get("lines")
    if not isinstance(lines, list) or not lines:
        errors.append("lines: required non-empty list")
        return errors

    for idx, line in enumerate(lines):
        if not isinstance(line, dict):
            errors.append(f"lines[{idx}]: must be an object")
            continue
        lid = str(line.get("id") or f"lines[{idx}]")
        if not str(line.get("name") or "").strip():
            errors.append(f"lines.{lid}: required non-empty name")

        comps = line.get("comps")
        if not isinstance(comps, list) or not comps:
            errors.append(f"lines.{lid}.comps: required non-empty list")
        else:
            for cidx, comp in enumerate(comps):
                cname = str(comp.get("name") or f"comp[{cidx}]")
                errors.extend(
                    validate_provenance_item(comp, f"lines.{lid}.comps.{cname}")
                )
                low = comp.get("monthly_gross_usd_low")
                high = comp.get("monthly_gross_usd_high")
                if not isinstance(low, (int, float)) or not isinstance(
                    high, (int, float)
                ):
                    errors.append(
                        f"lines.{lid}.comps.{cname}: monthly_gross_usd_low and high must be numbers"
                    )
                elif low < 0 or high < low:
                    errors.append(
                        f"lines.{lid}.comps.{cname}: require 0 <= low <= high"
                    )

        fermi = line.get("fermi")
        if not isinstance(fermi, dict):
            errors.append(f"lines.{lid}.fermi: required object")
        else:
            tam = fermi.get("tam_monthly_demand")
            sam_share = fermi.get("sam_share")
            if not isinstance(tam, (int, float)) or tam <= 0:
                errors.append(f"lines.{lid}.fermi.tam_monthly_demand: must be > 0")
            if not isinstance(sam_share, (int, float)) or not (0 < sam_share <= 1):
                errors.append(f"lines.{lid}.fermi.sam_share: must be in (0, 1]")
            scenarios = fermi.get("scenarios")
            if not isinstance(scenarios, dict):
                errors.append(f"lines.{lid}.fermi.scenarios: required object")
            else:
                for skey in SCENARIO_KEYS:
                    sc = scenarios.get(skey)
                    if not isinstance(sc, dict):
                        errors.append(f"lines.{lid}.fermi.scenarios.{skey}: required")
                        continue
                    for fkey in FERMI_FACTORS:
                        val = sc.get(fkey)
                        if not isinstance(val, (int, float)) or val < 0:
                            errors.append(
                                f"lines.{lid}.fermi.scenarios.{skey}.{fkey}: must be >= 0"
                            )

        costs = line.get("cost_structure")
        if not isinstance(costs, dict):
            errors.append(f"lines.{lid}.cost_structure: required object")
        else:
            for ckey in COST_KEYS:
                val = costs.get(ckey)
                if not isinstance(val, (int, float)) or not (0 <= val <= 1):
                    errors.append(
                        f"lines.{lid}.cost_structure.{ckey}: must be in [0, 1]"
                    )

    options = data.get("strategic_options")
    if options is not None:
        errors.extend(validate_strategic_options(options))

    return errors


def validate_strategic_options(options: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(options, list) or not options:
        return ["strategic_options: must be a non-empty list when provided"]

    required_str_fields = (
        "name",
        "generic_strategy",
        "core_competency",
        "critical_path",
        "real_options",
    )
    phase_str_fields = (
        "name",
        "timeline",
        "resource_allocation",
        "lagging_indicator",
        "phase_gate",
    )

    for idx, opt in enumerate(options):
        if not isinstance(opt, dict):
            errors.append(f"strategic_options[{idx}]: must be an object")
            continue
        oid = str(opt.get("id") or f"option[{idx}]")
        for field in required_str_fields:
            if not str(opt.get(field) or "").strip():
                errors.append(f"strategic_options.{oid}.{field}: required non-empty string")
        for list_field in ("heavy_activities", "trade_offs"):
            vals = opt.get(list_field)
            if not isinstance(vals, list) or len(vals) < 2 or any(not str(v).strip() for v in vals):
                errors.append(
                    f"strategic_options.{oid}.{list_field}: required list of >= 2 non-empty strings"
                )
        phases = opt.get("phases")
        if not isinstance(phases, list) or len(phases) < 2:
            errors.append(f"strategic_options.{oid}.phases: required list of >= 2 phases")
            continue
        for pidx, phase in enumerate(phases):
            if not isinstance(phase, dict):
                errors.append(f"strategic_options.{oid}.phases[{pidx}]: must be an object")
                continue
            for pfield in phase_str_fields:
                if not str(phase.get(pfield) or "").strip():
                    errors.append(
                        f"strategic_options.{oid}.phases[{pidx}].{pfield}: required non-empty string"
                    )
            leading = phase.get("leading_indicators")
            if not isinstance(leading, list) or not leading or any(not str(v).strip() for v in leading):
                errors.append(
                    f"strategic_options.{oid}.phases[{pidx}].leading_indicators: required non-empty list of strings"
                )
    return errors


def compute_net_margin(costs: dict[str, float]) -> float:
    return (
        1.0
        - float(costs["channel_fee_rate"])
        - float(costs["variable_cogs_rate"])
        - float(costs["acquisition_cost_rate"])
    )


def compute_scenario(
    sam_demand: float, sc: dict[str, float], costs: dict[str, float]
) -> dict[str, float]:
    som_users = sam_demand * float(sc["som_capture_rate"])
    paid_orders = som_users * float(sc["conversion_rate"])
    gross = paid_orders * float(sc["arpu_usd"]) * float(sc["frequency_multiplier"])
    net_margin = compute_net_margin(costs)
    net_profit = gross * net_margin
    return {
        "som_monthly_users": round(som_users, 2),
        "paid_orders": round(paid_orders, 2),
        "monthly_gross_usd": round(gross, 2),
        "net_margin_rate": round(net_margin, 4),
        "monthly_net_profit_usd": round(net_profit, 2),
    }


def compute_sensitivity(
    sam_demand: float, base_sc: dict[str, float], costs: dict[str, float]
) -> list[dict[str, Any]]:
    base_profit = compute_scenario(sam_demand, base_sc, costs)["monthly_net_profit_usd"]
    rows: list[dict[str, Any]] = []

    for factor in FERMI_FACTORS:
        low_sc = dict(base_sc)
        high_sc = dict(base_sc)
        low_sc[factor] = float(base_sc[factor]) * 0.7
        high_sc[factor] = float(base_sc[factor]) * 1.3
        low_profit = compute_scenario(sam_demand, low_sc, costs)[
            "monthly_net_profit_usd"
        ]
        high_profit = compute_scenario(sam_demand, high_sc, costs)[
            "monthly_net_profit_usd"
        ]
        rows.append(
            {
                "variable": factor,
                "minus_30_net_profit_usd": low_profit,
                "base_net_profit_usd": base_profit,
                "plus_30_net_profit_usd": high_profit,
                "swing_usd": round(abs(high_profit - low_profit), 2),
            }
        )

    for cost_key in ("variable_cogs_rate", "acquisition_cost_rate"):
        low_costs = dict(costs)
        high_costs = dict(costs)
        low_costs[cost_key] = max(0.0, float(costs[cost_key]) * 0.7)
        high_costs[cost_key] = min(1.0, float(costs[cost_key]) * 1.3)
        low_profit = compute_scenario(sam_demand, base_sc, low_costs)[
            "monthly_net_profit_usd"
        ]
        high_profit = compute_scenario(sam_demand, base_sc, high_costs)[
            "monthly_net_profit_usd"
        ]
        rows.append(
            {
                "variable": cost_key,
                "minus_30_net_profit_usd": low_profit,
                "base_net_profit_usd": base_profit,
                "plus_30_net_profit_usd": high_profit,
                "swing_usd": round(abs(high_profit - low_profit), 2),
            }
        )

    rows.sort(key=lambda item: item["swing_usd"], reverse=True)
    return rows


def analyze(data: dict[str, Any]) -> dict[str, Any]:
    goal = data.get("user_goal") or {}
    target_net = goal.get("target_monthly_net_profit_usd")
    target_gross = goal.get("target_monthly_gross_revenue_usd")
    evidence = data["evidence"]
    tag_counts = {t: 0 for t in sorted(ALLOWED_TAGS)}
    for item in evidence:
        tag_counts[item["tag"]] += 1

    analyzed_lines: list[dict[str, Any]] = []
    for line in data["lines"]:
        fermi = line["fermi"]
        costs = line["cost_structure"]
        tam_demand = float(fermi["tam_monthly_demand"])
        sam_demand = tam_demand * float(fermi["sam_share"])
        base_sc = fermi["scenarios"]["base"]

        scenarios = {
            skey: compute_scenario(sam_demand, fermi["scenarios"][skey], costs)
            for skey in SCENARIO_KEYS
        }
        tam_gross = (
            tam_demand
            * float(base_sc["conversion_rate"])
            * float(base_sc["arpu_usd"])
            * float(base_sc["frequency_multiplier"])
        )
        sam_gross = (
            sam_demand
            * float(base_sc["conversion_rate"])
            * float(base_sc["arpu_usd"])
            * float(base_sc["frequency_multiplier"])
        )
        net_margin = compute_net_margin(costs)

        comp_ceiling_high = max(
            float(c["monthly_gross_usd_high"]) for c in line["comps"]
        )
        comp_implied_net_high = round(comp_ceiling_high * net_margin, 2)

        small_pool_warning = False
        warning_reasons: list[str] = []
        if isinstance(target_net, (int, float)) and target_net > 0:
            if scenarios["bull"]["monthly_net_profit_usd"] < target_net:
                small_pool_warning = True
                warning_reasons.append(
                    f"Bull monthly net profit (${scenarios['bull']['monthly_net_profit_usd']:,.2f}) < target (${target_net:,.2f})"
                )
            if comp_implied_net_high < target_net:
                small_pool_warning = True
                warning_reasons.append(
                    f"Top Comp implied net profit (${comp_implied_net_high:,.2f}) < target (${target_net:,.2f})"
                )
        if isinstance(target_gross, (int, float)) and target_gross > 0:
            if scenarios["bull"]["monthly_gross_usd"] < target_gross:
                small_pool_warning = True
                warning_reasons.append(
                    f"Bull monthly gross (${scenarios['bull']['monthly_gross_usd']:,.2f}) < target (${target_gross:,.2f})"
                )
        if net_margin <= 0:
            small_pool_warning = True
            warning_reasons.append(
                f"Non-positive net contribution margin ({net_margin:.1%})"
            )

        sensitivity = compute_sensitivity(sam_demand, base_sc, costs)
        analyzed_lines.append(
            {
                "id": line["id"],
                "name": line["name"],
                "reference_class": line.get("reference_class") or "Unknown",
                "structural": line.get("structural") or {},
                "tam_monthly_gross_usd": round(tam_gross, 2),
                "sam_monthly_gross_usd": round(sam_gross, 2),
                "net_margin_rate": round(net_margin, 4),
                "scenarios": scenarios,
                "top_comp_gross_high_usd": round(comp_ceiling_high, 2),
                "top_comp_implied_net_high_usd": comp_implied_net_high,
                "small_pool_warning": small_pool_warning,
                "warning_reasons": warning_reasons,
                "sensitivity_ranked": sensitivity,
                "comps": line["comps"],
            }
        )

    return {
        "project": data["project"],
        "user_goal": goal,
        "provenance_summary": {
            "evidence_count": len(evidence),
            "tag_counts": tag_counts,
            "validated": True,
        },
        "lines": analyzed_lines,
        "strategic_options": data.get("strategic_options") or [],
        "evidence": evidence,
    }


def fmt_usd(val: float | None) -> str:
    if val is None:
        return "Unknown"
    return f"${val:,.0f}"


def render_markdown(result: dict[str, Any]) -> str:
    goal = result["user_goal"]
    out: list[str] = [
        f"# Market Sizing Analysis: {result['project']}",
        "",
        "## User Target & Provenance Summary",
        f"- Target Monthly Contribution Profit (Post-CAC): {fmt_usd(goal.get('target_monthly_net_profit_usd'))}",
        f"- Target Monthly Gross Revenue: {fmt_usd(goal.get('target_monthly_gross_revenue_usd'))}",
        f"- Max Payback Months: {goal.get('max_payback_months') or 'Unknown'}",
        f"- Time Horizon Months: {goal.get('time_horizon_months') or 'Unknown'}",
        f"- Provenance Check: PASSED ({result['provenance_summary']['evidence_count']} items; {result['provenance_summary']['tag_counts']})",
        "",
        "## Cross-Line Summary (Monthly USD; Post-CAC Contribution Profit Before Fixed Overhead & Tax)",
        "",
        "| Line | TAM Gross | SAM Gross | Post-CAC Margin | Bear Contrib | Base Contrib | Bull Contrib | Top Comp Implied Contrib | Pool Risk |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ]

    for line in result["lines"]:
        sc = line["scenarios"]
        risk = "WARNING" if line["small_pool_warning"] else "Within Ceiling"
        out.append(
            f"| {line['name']} | {fmt_usd(line['tam_monthly_gross_usd'])} | {fmt_usd(line['sam_monthly_gross_usd'])} "
            f"| {line['net_margin_rate']:.1%} | {fmt_usd(sc['bear']['monthly_net_profit_usd'])} "
            f"| {fmt_usd(sc['base']['monthly_net_profit_usd'])} | {fmt_usd(sc['bull']['monthly_net_profit_usd'])} "
            f"| {fmt_usd(line['top_comp_implied_net_high_usd'])} | {risk} |"
        )

    for line in result["lines"]:
        out.extend(
            [
                "",
                f"## {line['name']}",
                f"- Reference Class: {line['reference_class']}",
            ]
        )
        structural = line["structural"]
        if structural:
            for key in (
                "economies_of_scale",
                "market_concentration",
                "growth_trajectory",
                "segmentation_notes",
            ):
                if structural.get(key):
                    out.append(f"- {key}: {structural[key]}")
        if line["warning_reasons"]:
            out.append("- Pool Risk Flags:")
            for reason in line["warning_reasons"]:
                out.append(f"  - {reason}")

        out.extend(
            [
                "",
                "### Top Sensitivity Levers (±30% on Base)",
                "",
                "| Variable | -30% Net Profit | Base Net Profit | +30% Net Profit | Abs Swing |",
                "| --- | ---: | ---: | ---: | ---: |",
            ]
        )
        for row in line["sensitivity_ranked"][:4]:
            out.append(
                f"| `{row['variable']}` | {fmt_usd(row['minus_30_net_profit_usd'])} "
                f"| {fmt_usd(row['base_net_profit_usd'])} | {fmt_usd(row['plus_30_net_profit_usd'])} "
                f"| {fmt_usd(row['swing_usd'])} |"
            )

        out.extend(
            [
                "",
                "### Comparable Benchmarks (Comps)",
                "",
                "| Competitor | Tier | Monthly Gross Range | Tag | Date | Source | Formula |",
                "| --- | --- | --- | --- | --- | --- | --- |",
            ]
        )
        for comp in line["comps"]:
            url = comp.get("source_url") or ""
            link = f"[source]({url})" if url else "Unknown"
            formula = comp.get("formula") or "-"
            out.append(
                f"| {comp['name']} | {comp.get('tier', '-')} "
                f"| {fmt_usd(comp['monthly_gross_usd_low'])}–{fmt_usd(comp['monthly_gross_usd_high'])} "
                f"| `{comp['tag']}` | {comp.get('captured_at', '-')} | {link} | {formula} |"
            )

    strategic_options = result.get("strategic_options") or []
    if strategic_options:
        out.extend(
            [
                "",
                "## Strategic Options Positioning & Value Chain Trade-Offs",
                "",
                "| Option | Generic Strategy | Heavy Value-Chain Activities | Deliberate Trade-Offs | Core Competency | Real Options / Switching Boundary |",
                "| --- | --- | --- | --- | --- | --- |",
            ]
        )
        for opt in strategic_options:
            heavy = "; ".join(opt["heavy_activities"])
            trade_offs = "; ".join(opt["trade_offs"])
            out.append(
                f"| {opt['name']} | {opt['generic_strategy']} | {heavy} | {trade_offs} | {opt['core_competency']} | {opt['real_options']} |"
            )

        for opt in strategic_options:
            out.extend(
                [
                    "",
                    f"### Roadmap: {opt['name']}",
                    f"- Critical Path: {opt['critical_path']}",
                    "",
                    "| Phase | Timeline | Resource Allocation | Leading Indicators | Lagging Indicator | Phase Gate (Go / Hold / Pivot) |",
                    "| --- | --- | --- | --- | --- | --- |",
                ]
            )
            for phase in opt["phases"]:
                leading = "; ".join(phase["leading_indicators"])
                out.append(
                    f"| {phase['name']} | {phase['timeline']} | {phase['resource_allocation']} | {leading} | {phase['lagging_indicator']} | {phase['phase_gate']} |"
                )

    out.extend(
        [
            "",
            "## Evidence Provenance Ledger",
            "",
            "| ID | Tag | Captured At | Claim | Source |",
            "| --- | --- | --- | --- | --- |",
        ]
    )
    for item in result["evidence"]:
        url = item.get("source_url") or ""
        link = f"[source]({url})" if url else "Unknown"
        out.append(
            f"| {item['id']} | `{item['tag']}` | {item.get('captured_at', '-')} | {item['claim']} | {link} |"
        )

    return "\n".join(out) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Deterministic market-sizing, profit-pool, sensitivity, and provenance analyzer."
    )
    parser.add_argument("input_json", type=Path, help="Path to input JSON payload")
    parser.add_argument(
        "--markdown", type=Path, help="Optional output path for Markdown report"
    )
    parser.add_argument(
        "--json", dest="json_out", type=Path, help="Optional output path for JSON output"
    )
    args = parser.parse_args()

    try:
        payload = json.loads(args.input_json.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"error: failed to read {args.input_json}: {exc}", file=sys.stderr)
        return 1

    errors = validate_payload(payload)
    if errors:
        print("provenance/schema validation failed:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    result = analyze(payload)
    md = render_markdown(result)

    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    if args.markdown:
        args.markdown.parent.mkdir(parents=True, exist_ok=True)
        args.markdown.write_text(md, encoding="utf-8")
    if not args.markdown and not args.json_out:
        sys.stdout.write(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
