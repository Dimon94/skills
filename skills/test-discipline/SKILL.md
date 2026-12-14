---
name: test-discipline
description: 用户要求建立或补齐项目测试规范、为项目装测试门禁，或明确点名 test-discipline 自检时使用。常规写测试由 hook 提醒。
---

# Test Discipline

When the user explicitly asks to create or complete project testing standards, run `Initialize Standards`. When the user explicitly asks to install test gates, run `Install Gates`. When the user explicitly invokes `test-discipline` self-check, read the target project's testing standards first, then verify actual tests against `Pre-Write Self-Check`. Routine test edits are reminded by hooks; act on arriving reminders directly without reloading this full document.

## Pre-Write Self-Check

Prioritize implementation. Spend the vast majority of time and effort finishing the current feature along the shortest path through existing code and explicit requirements. Validate external input once at the Boundary and reuse validated data and existing contracts internally; do not add defensive branches, fallbacks, or preventive logic for hypothetical risks.

Stop verifying once evidence is sufficient. Reuse already-read project standards and still-valid check results; run additional checks only when relevant code, inputs, or environments change, new failures appear, or a concrete doubt remains. Ship once current acceptance passes—do not re-audit completeness or widen scope.

Add tests only for critical gaps in the current requirement. Reuse existing tests first; when a new test is genuinely needed, verify mentally which concrete buggy implementation makes which assertion fail without writing out a prose checklist for every test. Assert business outcomes through public entry points and place doubles at external Boundaries. When a linter gate blocks a test, apply the diagnostic's suggested fix—never add inline suppression comments or expand allowlists. Consult deeper guidance below only when specific test quality is disputed.

## Locating Project Testing Standards

Hooks first read the first line in root `AGENTS.md` starting with `测试规范：`, split on `、`, and validate each `repo://` path. When valid entries exist, list only valid entries; list invalid entries with their raw value and first failure reason without treating them as standard paths. Check common fallback locations only when no valid indexed entry exists; report "no project testing standards" if both yield nothing. Validation and fallback order live in `indexFailure` and `projectContext` of `repo://skills/test-discipline/hooks/core.cjs`.

Regardless of whether standards exist, list the nearest `AGENTS.md` between the edited file's directory and the repo root; subagents search upward from `cwd`. Determine repo root by walking upward for a `.git` directory or file, falling back to event `cwd`. Hooks supply standard paths only and never copy standard bodies.

## Initialize Standards

Run only when the user explicitly asks to create or complete project testing standards; never initialize during other tasks. Perform initialization manually—do not generate an execution script.

### Five-Step Procedure

Determine the full write plan first before editing any files; step 5 gates all writes.

1. Search per `Locating Project Testing Standards`. If valid standards and a Test Spec Index already exist, report "testing standards already exist" and stop.
2. If no index exists but common fallback files are found, read each body: count only files defining this project's test selection, assertion, or execution rules—exclude generic contribution flows, PR etiquette, or boilerplate upstream guides. If valid standards exist, append one line at the end of root `AGENTS.md`: `测试规范：repo://<path1>、repo://<path2>` in lookup order without generating a second standard. If none qualify, proceed to step 3 and list excluded fallbacks with reasons in the completion report.
3. If nothing is found or no fallback qualifies, detect languages per the rules below, read [Baseline Test Spec Common Body Template](references/baseline-testing-standards.md) and matching language templates, fill them in, and write `docs/agents/testing-standards.md`; append `测试规范：repo://docs/agents/testing-standards.md` to root `AGENTS.md`. The target project owns and maintains the generated file.
4. If root `AGENTS.md` does not exist, create it containing only the index line. Only in this branch—and only if `CLAUDE.md` does not exist—create `CLAUDE.md` with `@AGENTS.md`; leave any existing `CLAUDE.md` untouched and note it in the completion report.
5. Never overwrite an existing target file: report the conflict, stop, and preserve the original. On an existing `AGENTS.md`, only end-of-file appends from steps 2–3 are allowed; if an existing first index line has zero valid entries, report the failure reasons and stop instead of appending a second index line that hooks will never read.

Lookup checks root `AGENTS.md`'s first index line first; valid entries must start with `repo://`, be relative, resolve within the repo, and point to a regular file without symlinks escaping the repo. Fallback order when no valid index exists: `docs/agents/quality-standards.md`, `docs/agents/ui-e2e.md`, `TESTING.md`, `CONTRIBUTING.md`, `CODING_STANDARDS.md`. Hooks check existence only without parsing content; initialization reads bodies per step 2. Never append fallbacks when a valid index already exists.

### Language Detection and Filling

Scan the repo root and two directory levels below it (root depth = 0), excluding `node_modules`, `vendor`, `.git`, `dist`, and `build`, without following symlinks outside the repo. Group hits by directory and language (multiple Python manifests in one directory produce one Python section). Emit one language section per hit labeled with its repo-relative directory; fill each section for multi-language repos.

| Marker File | Language Template | Source Basis |
| --- | --- | --- |
| `package.json` | [TS/JS](references/typescript-javascript.md) | `scripts.test` and CI test steps; preserve existing naming or default to `*.test.ts` |
| `pyproject.toml`, `requirements*.txt` | [Python](references/python.md) | CI test steps and `[tool.pytest]` config; naming `test_*.py` |
| `go.mod` | [Go](references/go.md) | CI test steps; if absent, run `go test <package-path>` for modified packages (never repo-wide `./...`); naming `*_test.go` |

Commands must come from real manifest or CI entries with working directory and source coordinates; write `Unknown` if missing—never fabricate a command from pytest config. Go without CI uses the template's per-modified-package command. List only isolation mechanisms supported by already-installed runtimes/frameworks; never install test dependencies during initialization. Choose mechanical gate tools per language from [Test Landmines Catalog](references/test-landmines.md), preferring existing project linters and marking un-installed packages as "to install". For other languages, write one line `<Language>: language section Unknown`; if no language is detected, write `Project language: Unknown`.

### Completion Report

List written files, command source coordinates (file + field or line number) per language section, all `Unknown` items, and any note about preserving an existing `CLAUDE.md`. If nothing was written, report existing standards or exact conflicts. Do not stage or commit.

## Install Gates

Run only when the user explicitly asks to install test gates for a project. `Initialize Standards` manages the standards document; `Install Gates` manages linter configuration and works on projects that already have standards. Rules come from [Test Landmines Catalog](references/test-landmines.md).

1. Locate valid standards via `Locating Project Testing Standards`. If missing, report "no project testing standards" and stop—initialize standards first.
2. Within the `Language Detection and Filling` scan scope, inspect each language directory's existing linter config and the CI step coordinates running it. If CI does not run that linter, report a wiring gap and do not install: rules outside CI are not gates.
3. Select rules for each landmine class from the catalog's language table. Use only installed tools; for rules requiring new dependencies, list package names and rationales and wait for user confirmation before installing.
4. Run the new rules against existing tests, count baseline violations, and write the config plus baseline allowlist using that tool's exemption mechanism. Never add inline suppression comments.
5. Prove gates work: write each landmine into a temporary new test file, confirm the linter reports red, then delete the temporary file and verify local lint is completely green.
6. Write the Rule Table in the project standards' `Mechanical Gates` section with one row per rule: landmine, enforcing rule, config coordinates, allowlist coordinates, and current baseline count. Never duplicate this table in project `AGENTS.md`.

In the completion report, list installed rules per directory, baseline counts, red-proof commands and outputs, and uninstalled rules with reasons. Do not stage or commit.

The Rule Table is the single registry for project testing rules. When agents repeatedly make the same test Mistake Class later, promote it into a new rule via [correct](../correct/SKILL.md) and register it in this table; feed project-agnostic landmines back into the Test Landmines Catalog.

## Components and Verification

- `hooks/core.cjs`: exports `extractWriteTargets(command)` returning deduplicated literal write targets in source order for host adapters to pass to `buildContext`; owns patch path parsing, test/load-test file detection, repo-root lookup, Test Spec Index validation and fallback, nearest `AGENTS.md` lookup, section reading, and injected text assembly. Stateless, local read-only, no network, no child processes.
- `hooks/entry.cjs`: owns Claude/Codex event validation, stdin/stdout, and error mapping; `hooks/codex.cjs` reads transcripts read-only to deduplicate Codex reminders by absolute path.
- `tests/hook.test.cjs`: verifies seam 1 through the real CLI using temporary git repos. Run `node --test skills/test-discipline/tests/hook.test.cjs`.
- `references/baseline-testing-standards.md`: Baseline Test Spec common body; the other three templates provide TS/JS, Python, and Go sections. Read and fill during initialization; verify via manual dry runs in temporary git repos (append index only when standards exist; generate baseline when absent; do not stage or commit).
- `references/test-landmines.md`: single rule catalog for mechanical test gates, listing five landmine classes, per-language tools, and exemption mechanisms; referenced by initialization and `test-review`.
- Deeper principles live in `repo://skills/test-review/references/test-heuristics.md`; hooks resolve its absolute path from their own location and omit the line if absent.

This skill owns the initialization procedure and templates plus hook registration/checking in `scripts/install-hooks.cjs`. It does not own project stage, ongoing maintenance of generated project standards, or other user global configs. All hook entry points are strictly read-only.

## Hook Operations

Read [Hook Operations](references/hooks.md) to install, check, uninstall, modify event adapters, or troubleshoot reminders. That file owns Claude, Codex, and Pi entry points and installation contracts; during normal test writing, act directly on arriving reminders.
