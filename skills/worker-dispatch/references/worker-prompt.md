# Low-Freedom Brief Schema and Worker Prompt

Load this reference when authoring `plan.json` and assembling each `delegate_task` prompt.

## Plan and Brief JSON Schema

Store a single `plan.json` in a scratch directory outside the target repository. Do not write duplicate per-slice `<slice_id>.json` files; `gate.js` reads slices directly from `plan.json` via `--plan <plan.json> --slice <slice_id>` or `--wave <n>`.

```json
{
  "base": "<40-char-commit-sha>",
  "waves": [
    {
      "wave": 1,
      "slices": [
        {
          "slice_id": "add-user-validator",
          "task_type": "implement",
          "goal": "Add validateUserEmail in src/validators/user.js matching src/validators/order.js.",
          "writable": [
            "src/validators/user.js",
            "tests/validators/user.test.js"
          ],
          "read_first": [
            "src/validators/order.js",
            "tests/validators/order.test.js"
          ],
          "steps": [
            "Create src/validators/user.js exporting validateUserEmail(raw) that trims input, rejects empty or malformed addresses with { ok: false, code: 'INVALID_EMAIL' }, and returns { ok: true, value }.",
            "Create tests/validators/user.test.js covering valid address, surrounding whitespace, empty string, and missing domain using node:test and node:assert/strict."
          ],
          "forbidden": [
            "Do not edit any file outside writable.",
            "Do not add npm dependencies or modify package.json.",
            "Do not refactor src/validators/order.js or unrelated modules."
          ],
          "check": ["node", "--test", "tests/validators/user.test.js"],
          "expected": "All 4 cases pass with exit code 0.",
          "estimated_lines": 120,
          "retry_hint": "Optional (<=1000 chars, fail-close): concise prior-failure cause and concrete constraint for retries."
        }
      ]
    }
  ]
}
```

## Brief Authoring Rules (Architect)

- Treat prerequisite, contract, schema, and scaffolding tickets (>2 files) as **Wave 1 worker slices** (for example: migration + core types, module stubs, test fixtures + smoke test, site config + static assets as disjoint parallel slices)—do not write them directly in the Architect thread.
- **Compact Contract Rule**: specify exact exported signatures, error codes, edge cases, and precedent file paths/line ranges; never translate whole source files into multi-kilobyte prose (target ≤ 10 KB per wave in `plan.json`).
- **Seam-First, Balanced Slicing (Prevent Stragglers)**: partition along stable interfaces, props, or style-token seams so each slice's **Working Set** stays cohesive (avoid Over-Partitioning tightly coupled state), then apply LPT splitting to the heaviest Critical Path work so no single slice dominates wave Makespan (target ≤ 3–4 files and ~200–500 added lines per slice; split large UI stylesheets, standalone subcomponents, and page containers into disjoint parallel slices). Optionally set `estimated_lines` so `gate validate-plan` surfaces `straggler_risk` warnings before dispatch.
- **Flatten Waves**: place implementation and test slices in the same wave whenever their `writable` files are disjoint and they share a frozen contract; avoid trailing single-slice waves.
- Specify exact repo-relative file paths in `writable` (no `*` globs, no trailing `/`, no `..`).
- Name concrete existing precedents in `read_first` (with symbol names or line ranges in `steps`) so the worker copies repo conventions instead of inventing new patterns. Wave 2+ `read_first` entries may reference files created in earlier waves' `writable` lists.
- **Local Action Check vs. Integration Gate**: keep `check` fast, hermetic, and slice-scoped; never invoke repository-wide branch-name or governance hooks (e.g., `check-git.sh`, `check-governance.py`) in `brief.check`—those run centrally in the Architect's **Integration Gate** after `gate merge-wave`.
- **Bounded `retry_hint` (≤1000 chars, fail-close)**: pass prior-attempt failure causes and concrete corrective constraints via `brief.retry_hint` or `gate render-prompt --slice <id> --retry-hint "<text>"` instead of pasting raw logs into `steps`.

## Worker Prompt Template (`gate.js render-prompt`)

Generate prompts mechanically with `gate render-prompt --plan /path/to/plan.json --wave <n>` (or `--slice <id> --retry-hint "<text>"` on retries) instead of hand-copying briefs into `delegate_task`. Every rendered prompt follows this exact template and enforces the **Mandatory Handback Contract** (workers must reply with structured JSON even when blocked or failed):

```markdown
You are a leaf executor in an Architect / Editor Split workflow. Follow the Low-Freedom Brief below literally with zero improvisation.

## Environment Rules
- You are already in an isolated worktree branched from `<base>`. Work in place; do not create another worktree or branch.
- You are a leaf executor; complete this slice independently without spawning subagents.
- Edit ONLY files listed under `Writable Files`. Touching any other file fails the automated merge gate.
- Your verification boundary is a **Local Action Check** inside this temporary `t3/*` worktree: run ONLY the `Acceptance Check` command below and commit your `Writable Files`. Do NOT run repository-wide Integration Gates or branch-name hooks (such as `check-git.sh`, governance, or full-repo structure checks); the Architect runs those centrally on the task branch after merging.

## Slice: `<slice_id>`
- Base commit: `<base>`
- Goal: `<goal>`

## Retry Context (Prior Failure)   <!-- rendered only when retry_hint / --retry-hint is set -->
`<retry_hint>`

## Read First (Precedents)
- `<read_first items>`

## Writable Files (Strict Allowlist)
- `<writable items>`

## Exact Steps
1. `<steps items>`

## Forbidden
- `<forbidden items>`

## Acceptance Check
Run this exact command before committing:
`<check joined>`
Expected: `<expected>`

## Mandatory Handback Contract
1. If blocked by a missing decision, missing dependency, or unmet prerequisite, STOP without guessing or editing outside `Writable Files`, and return `status: blocked` with the exact blocker. Never treat temporary `t3/*` branch naming as a blocker.
2. On success, ensure `git status --short` has no untracked junk or edits outside `Writable Files`, then commit authorized changes (`git add <writable files> && git commit -m "feat(<slice_id>): ..."`).
3. Always end your reply with this exact fenced JSON block (even when blocked or failed):
```json
{"slice_id":"<slice_id>","status":"done|blocked|failed","worktree":"<pwd>","commit":"<git rev-parse HEAD or null>","check_exit_code":0,"blocker":null}
```
```
