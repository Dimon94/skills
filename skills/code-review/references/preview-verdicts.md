# Locked Preview Change-Item Verification (ItemVerdict)

When the originating Spec's Dependencies section contains a `Preview:` lock line, emit Spec-axis conclusions per change item instead of free-text Spec output:

1. **Extract change items**: Follow [spec-preview changes](../../spec-preview/SKILL.md#changes) to verify the confirmed dual-lock against the Spec body read back via GraphQL, then pass the locked change-item list to the Spec Subagent.
2. **Subagent output**: Return `ItemVerdict[]` only, filling `id`, `verdict` (`match` | `deviation` | `missing` | `extra`), and `evidence` (live app screenshot in `evidence.screenshot` for UI changes; code coordinates in `evidence.code` for workflow/backend changes). Record unplanned observable changes as `extra:<short-name>`. For `deviation`, `missing`, and `extra`, construct a P1 counterexample from the change-item id, preview description, and actual screenshot or output.
3. **Script aggregation**: Run `node <this-skill>/scripts/item-verdicts.js <locked-plan-vN.json> <verdicts.json>`, write the returned `verdict` and `findings` into the Spec-axis report, and pass `verdicts` verbatim to [spec-preview compare](../../spec-preview/spec-preview.mjs) for display.
   - Exit code 2 means the review is incomplete; fix the input and rerun the same round.
   - When the user explicitly accepts an item on the compare page or in chat, put their exact words into that item's `accepted` field and rerun; all other unaccepted `deviation`, `missing`, and `extra` items remain P1.
