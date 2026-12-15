---
name: ael
description: 新项目冷启动或老项目接入 AEL（Agentic Engineering Language）的自动化操作手册，覆盖能力分流、稳态边界建模、变更态 .ael/changes/ 闭环、Contract Crystallization 溶解与版本升级重跑。
---

# AEL (Agentic Engineering Language)

Use this skill whenever onboarding a new (greenfield) or existing (brownfield) repository to `.ael/`, working inside a repository with `.ael/`, or upgrading `.ael/` after an upstream CLI update.

## Hard Boundaries

- **Minimal surface binding only**: Bind only public module boundaries (`Component.owns`), forbidden dependency edges (`Forbid`), core invariants (`Invariant`), key BDD test anchors (`impl.Bind.verified_by`), and irreducible **Design Rationale** (`Decision` with `rationale` and `rejected_alternatives`). Never bind private internal helpers—avoid dual-write tax during refactoring.
- **UI vs. business-logic separation**: Use `ael serve` (Workbench) only for business-logic topology, module boundaries, and decision history; keep UI prototypes, visual diffs, and human annotations in `smyw`.
- **Never bypass spec protection**: If hooks block an edit to committed `.ael/` with `model/readonly-spec`, never run `ael check --yes` yourself—stop and ask the user to authorize (`AEL_ARCHITECT=1` or `git -c ael.architect=true commit`).
- **Avoid per-repo skill duplication**: Always pass `--skills none` to `ael setup` so target repos do not accumulate duplicate local `.agents/skills/ael/` copies when this global skill is already linked.

## 0. Capability Triage (Run First)

1. **Check CLI availability**: Run `command -v ael`. If missing, tell the user to install `@0xff-ai/ael` (with platform optional binary, e.g., `@0xff-ai/ael-darwin-arm64`, or `curl -fsSL https://ael.sh | sh`) and fall back gracefully to Elastic Spec + in-code tests.
2. **Check language support**: AEL provides offline Tree-sitter AST and import checking for **TypeScript/JavaScript** (`ts/tsx/mts/cts/js/jsx/mjs/cjs`), **Rust** (`rs`), **Python** (`py`), **Go** (`go`), and **C** (`c/h`). For unsupported languages (such as Swift or Kotlin), skip AEL and use code-native types/tests with Elastic Spec fallback.

## 1. Greenfield Onboarding (New Project, Spec-First)

Run inside a Task Worktree (`git-worktree`):

1. Run `ael setup --yes --skills none --no-daemon` to initialize `.ael/kcl.mod`.
2. Author a lean `.ael/system.k` **before** feature code: declare top-level `Component`s, `Forbid` edges between decoupled layers, and key `Decision`s (`rationale` + `rejected_alternatives`).
3. As production code and BDD tests land, attach `impl.Bind` (`owns` globs and `verified_by` test symbols) and run `ael check --no-daemon` until `0 errors`.

## 2. Brownfield Onboarding (Existing Project Migration)

Run inside a Task Worktree (`git-worktree`):

1. Run `ael setup --yes --skills none --no-daemon` to create `.ael/kcl.mod` with auto-detected ignores.
2. Run `ael scan --no-daemon` to inspect real directory groups, public symbols, and existing import cycles (do not guess module boundaries from stale docs).
3. Author an **ownership-only** `.ael/system.k` mapping every top-level build unit (`apps/*`, `packages/*`, `tools/*`, etc.) to `Component` + `impl.Bind { owns = [...] }`. Add non-source or fixture paths to `[ael] ignore` in `.ael/kcl.mod` if needed.
4. Run `ael check --no-daemon` and resolve all `bind/unowned-file` and `bind/broken-anchor` errors until `0 errors` and `100%` public symbol coverage.
5. Add intent-backed `Forbid` edges and `Decision`s only for real architectural boundaries (e.g., frontend must not import backend internals; domain must not import transport). Leave pre-existing import cycles visible rather than hiding them.
6. Optionally verify with `ael contract <core-file> --no-daemon` to confirm agents receive exact pre-edit guardrails.

## 3. Steady-State & MMF Change-Delta Loop

Integrate directly with `to-mmf` and `implement`:

1. **Pre-edit**: Orient with `ael map --no-daemon`; before modifying any core file, run `ael contract <file> --no-daemon` and obey its forbidden imports, locked symbols, and `rejected_alternatives`.
2. **During an MMF (`to-mmf`)**:
   - Declare `AEL: .ael/changes/<mmf>.k` (or `AEL: .ael/`) in the thin Linear MMF Issue `## Dependencies`.
   - Create `.ael/changes/<mmf>.k` (`import ael.change`) only when the MMF needs `deprecates` ratchets or scoped temporary `Waiver`s.
3. **MMF Closeout (`implement`)**:
   - Run all dynamic `Done Means` commands and BDD tests green.
   - Verify **Contract Crystallization**: every cross-PR invariant introduced by this MMF is encoded in in-code tests/Architectural Fitness Functions and `.ael/` public boundaries (`verified_by`).
   - Delete the ephemeral `.ael/changes/<mmf>.k` file so temporary waivers self-expire, then rerun `ael check --no-daemon` green before merge.

## 4. Upstream Version Upgrade / Re-Sync

When an upstream `ael` upgrade introduces breaking schema changes:

1. Run `ael check --no-daemon` and consult `ael doc` (`onboarding`, `authoring`, `schema`, `rules`) for the installed binary version.
2. Treat live source code as ground truth: reconcile or regenerate the minimal `.ael/system.k` against live code (`ael reconcile` / `ael scan`) and re-verify `ael check --no-daemon` green.

## 5. Optional Hooks (User-Authorized Only)

Only after explicit user approval, install automatic checks with `ael hook install claude-code` or `ael hook install git-pre-commit`.

## Done Criteria

- `ael check --no-daemon` exits `0` with `0 errors` and `100%` symbol coverage on the target worktree.
- `ael contract <file> --no-daemon` returns the expected owner, forbidden imports, and decisions for touched core files.
- No ephemeral `.ael/changes/<mmf>.k` file remains after MMF closeout, and no duplicate `.agents/skills/ael/` was left behind in the target repo.
