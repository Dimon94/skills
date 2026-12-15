# Locked UI / Preview Baseline Verification

Trigger when the originating MMF Issue carries `UI: confirmed <ref> sha256:<64-hex>` or a compatibility `Preview:` dual-lock line.

## 1. Confirmed Prototype Baseline (`UI: confirmed`)

Compare the live running UI at `head` against the confirmed `smyw` prototype referenced by `UI: confirmed <ref> sha256:<64-hex>`. Verify layout hierarchy, interactive states, and visual parity per viewport; attach live screenshots to the **Execution Trace Artifact**. Unplanned observable regressions or missing confirmed states without user acceptance are P1 findings with screenshot counterexamples.

## 2. Compatibility Dual-Lock (`Preview:`) -> `ItemVerdict`

When the MMF Dependencies section carries a compatibility `Preview:` dual-lock line, emit structured per-item verdicts instead of free-text UI notes:

1. **Extract change items**: Follow [spec-preview changes](../../spec-preview/SKILL.md#changes) to verify the confirmed dual-lock against the Issue body read back via GraphQL, then pass the locked change-item list to the Independent Verifier Subagent.
2. **Subagent output**: Return `ItemVerdict[]` only, filling `id`, `verdict` (`match` | `deviation` | `missing` | `extra`), and `evidence` (live app screenshot in `evidence.screenshot` for UI changes; code coordinates in `evidence.code` for workflow/backend changes). Record unplanned observable changes as `extra:<short-name>`. For `deviation`, `missing`, and `extra`, construct a P1 counterexample from the change-item id, preview description, and actual screenshot or output.
3. **Script aggregation**: Run `node <this-skill>/scripts/item-verdicts.js <locked-plan-vN.json> <verdicts.json>`, write the returned `verdict` and `findings` into the verifier report, and pass `verdicts` verbatim to [spec-preview compare](../../spec-preview/spec-preview.mjs) for display.
   - Exit code 2 means the review is incomplete; fix the input and rerun the same round.
   - When the user explicitly accepts an item on the compare page or in chat, put their exact words into that item's `accepted` field and rerun; all other unaccepted `deviation`, `missing`, and `extra` items remain P1.
