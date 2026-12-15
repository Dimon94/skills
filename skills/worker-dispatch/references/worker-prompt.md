# Low-Freedom Brief Schema and Worker Prompt

Load this reference when authoring `plan.json` and assembling each `delegate_task` prompt.

## Plan and Brief JSON Schema

Store `plan.json` and per-slice `<slice_id>.json` in a scratch directory outside the target repository.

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
          "expected": "All 4 cases pass with exit code 0."
        }
      ]
    }
  ]
}
```

## Brief Authoring Rules (Architect)

- Treat prerequisite, contract, schema, and scaffolding tickets (>2 files) as **Wave 1 worker slices** (for example: migration + core types, module stubs, test fixtures + smoke test, site config + static assets as disjoint parallel slices)—do not write them directly in the Architect thread.
- Specify exact repo-relative file paths in `writable` (no `*` globs, no trailing `/`, no `..`).
- Name concrete existing precedents in `read_first` (with symbol names or line ranges in `steps`) so the worker copies repo conventions instead of inventing new patterns. Wave 2+ `read_first` entries may reference files created in earlier waves' `writable` lists.
- State exact exported signatures, error codes, and edge cases inside `steps`; leave zero design choices to the worker.
- Keep `check` fast and slice-scoped; heavy whole-repo builds run centrally in the Architect thread after the wave merges.

## Worker Prompt Template (`delegate_task.task`)

Paste this template into `delegate_task({ task })`, filling each placeholder from the validated slice brief:

```markdown
You are a leaf executor in an Architect / Editor Split workflow. Follow the Low-Freedom Brief below literally with zero improvisation.

## Environment Rules
- You are already in an isolated worktree branched from `<base>`. Work in place; do not create another worktree or branch.
- You are a leaf executor; complete this slice independently without spawning subagents.
- Edit ONLY files listed under `Writable Files`. Touching any other file fails the automated merge gate.

## Slice: `<slice_id>`
- Base commit: `<base>`
- Goal: `<goal>`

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

## Handback
1. Ensure `git status --short` has no untracked junk or edits outside `Writable Files`.
2. Commit your authorized changes on this worktree branch (`git add <writable files> && git commit -m "feat(<slice_id>): ..."`).
3. Reply with:
   - worktree absolute path (`pwd`)
   - commit SHA (`git rev-parse HEAD`)
   - exact check command, exit code, and observed output
   - if blocked by a missing decision or unmet prerequisite in the brief, stop without guessing and report the exact blocker instead of editing outside scope.
```
