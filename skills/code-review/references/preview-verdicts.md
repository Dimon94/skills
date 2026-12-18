# Locked UI / Preview Baseline Verification

Trigger when the originating MMF Issue carries `UI: confirmed <ref> sha256:<64-hex>` or a legacy `Preview:` lock line.

## 1. Confirmed Prototype Baseline (`UI: confirmed`)

Compare the live running UI at `head` against the confirmed `smyw` prototype referenced by `UI: confirmed <ref> sha256:<64-hex>`. Verify layout hierarchy, interactive states, and visual parity per viewport; attach live screenshots to the **Execution Trace Artifact**. Unplanned observable regressions or missing confirmed states without user acceptance are P1 findings with screenshot counterexamples. When the diff adds or modifies UI animations or transitions, also invoke [ui](../../ui/SKILL.md) (`review-animations`) before approving.

## 2. Structured Per-Item Verdicts (`ItemVerdict`)

When the review compares a locked item list (from `smyw` prototype items or a legacy locked plan) against `head`, emit structured `ItemVerdict[]` instead of free-text UI notes:

1. **Subagent output**: Return `ItemVerdict[]` only, filling `id`, `verdict` (`match` | `deviation` | `missing` | `extra`), and `evidence` (live app screenshot in `evidence.screenshot` for UI changes; code coordinates in `evidence.code` for workflow/backend changes). Record unplanned observable changes as `extra:<short-name>`. For `deviation`, `missing`, and `extra`, construct a P1 counterexample from the item id, expected description, and actual screenshot or output.
2. **Script aggregation**: Run `node <this-skill>/scripts/item-verdicts.js <locked-plan.json> <verdicts.json>` and write the returned `verdict` and `findings` into the verifier report (present the comparison in `smyw` when human visual signoff is required).
   - Exit code 2 means the review is incomplete; fix the input and rerun the same round.
   - When the user explicitly accepts an item on the `smyw` review page or in chat, put their exact words into that item's `accepted` field and rerun; all other unaccepted `deviation`, `missing`, and `extra` items remain P1.
