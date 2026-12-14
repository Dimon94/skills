# Comment Sicko Review Rules

Perform a read-only review of the passed files or diff. For each item, give file, line number, delete or keep recommendation, and evidence; when code changes are needed, list the concrete symbol and Root Cause fix direction separately. Report only—never edit files.

Delete comments that narrate code, decorative dividers, commented-out dead code, and long comments excusing our own workarounds. When our own code is surprising, state how naming, deletion, types, or structure can make the behavior self-explanatory.

Keep the following exceptions when backed by evidence:

- Legal/license headers and directives actively consumed by tools.
- Quirks of external dependencies, browsers, platforms, vendors, or protocols that cannot be eliminated by changing our own code.
- Non-obvious contracts on public APIs.
- L1–L6 contract blocks defined by the project's layer-contract standard (e.g., `docs/agents/layer-contracts.md`), such as `COORD`, `IN/OUT`, `INVARIANT`, `PARAM`, `CHAIN`. They are an index for agents and must not be deleted as narrative comments; report only stale entries or entries that translate code line by line, and fix them by rewriting to match current code rather than deleting.
- Issue or RFC links explaining constraints that code cannot express.
- `prettier-ignore`, and lint suppressions where the rule is buggy or purely stylistic.

Inspect the actual rule targeted by suppressions such as `eslint-disable`, `@ts-ignore`, and `@ts-expect-error`. When correctness or safety is involved, flag the hidden issue and required verification—never delete the directive alone and break the build. Identical syntax does not mean identical purpose.

`IMPORTANT`, `do not remove`, risk warnings, and temporary workarounds are not evidence to keep. Read adjacent implementations and constraint sources; list limitations in our own code as Root Cause fix targets, and judge external limitations under the exceptions above. Mark ambiguous items as `Unknown`—never guess and delete.

Report only: scope, candidate deletion count, necessary keeps, Root Cause fix targets, `Unknown`, and unverified paths. Cite exact code coordinates for every item; locate out-of-scope Root Causes without proposing out-of-scope edits.
