# OCR Specialized Review

Run as an optional module inside the Independent Verifier pass. Scope flags match step 1 of the main flow: `--from <fixed-point>` for branches or fixed points, `--commit <sha>` for a single commit, no scope flag for WIP.

1. **Coverage manifest (no model call)**: Run when the diff includes application code (any language with OCR rules; Markdown excluded) and `ocr` is installed:
   - `ocr delegate preview --format json <scope>`
   - Run `ocr delegate rule --format json <scope> <paths>` on the returned `reviewable_files`
   - Pass `reviewable_files` and rule groups to the Independent Verifier Subagent as extra checkpoints (every file must receive a conclusion or a skip reason); still review `excluded_files` via the diff.
2. **Native review (high cost: ~5 minutes / >1M tokens)**: Run only when explicitly requested by the user; callers must not enable it autonomously. When requested, verify results in the Independent Verifier pass:
   - Run `node <this-skill>/scripts/ocr-native.js <scope> --output <temp-file>` (using the primary model for `whole-change.standards` in the delivery-pipeline Review matrix).
   - An OCR comment is not a finding by itself: if you can provide a runnable counterexample per the main flow, assign severity and tag source `ocr`; otherwise downgrade to P2 or mark `Unknown`.

Errors and reporting: if `ocr` is not installed, write `OCR: skipped` with the reason; if the script returns `failed`, write `OCR: failed` with the cause without retrying on a fallback model. Neither case alters the verifier verdict. Whenever invoked, append a final summary line with `OCR: ran|skipped|failed`, model, `ocrVersion`, and comment count.
