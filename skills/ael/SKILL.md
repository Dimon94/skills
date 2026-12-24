---
name: ael
description: 新项目冷启动或老项目接入 AEL（Agentic Engineering Language）的自动化操作手册，覆盖能力分流、稳态边界建模、变更态 .ael/changes/ 闭环、Contract Crystallization 溶解与版本升级重跑。
---

# AEL (Agentic Engineering Language)

Use this skill whenever onboarding a new (greenfield) or existing (brownfield) repository to `.ael/`, working inside a repository with `.ael/`, or upgrading `.ael/` after an upstream CLI update.

## Hard Boundaries

- **Minimal surface binding only**: Bind only public module boundaries (`Component.owns`), forbidden dependency edges (`Forbid`), core invariants (`Invariant`), key BDD test anchors (`impl.Bind.verified_by`), and irreducible **Design Rationale** (`Decision` with `rationale` and `rejected_alternatives`). Never bind private internal helpers—avoid dual-write tax during refactoring.
- **UI vs. business-logic separation**: Use `ael serve` (Workbench) only for business-logic topology, module boundaries, and decision history; keep UI prototypes, visual diffs, and human annotations in `smyw`.
- **Never bypass spec protection**: When `.ael/` differs from `--base` (default `HEAD`), `ael check` exits `3` (`spec/readonly`). Never run `ael check --allow-spec-edit` yourself—stop and ask the user to authorize (`git -c ael.allowSpecEdit=true commit`; Claude Code hooks read `AEL_ALLOW_SPEC_EDIT`). After an authorized `.ael/` edit, `.ael/ael.pins` refresh, or MMF closeout deletion of `.ael/changes/<mmf>.k` is committed, `HEAD` matches the working tree so `ael check --no-daemon --strict` validates cleanly without `--allow-spec-edit`.
- **Avoid per-repo skill duplication**: Always pass `--skills none` to `ael setup` so target repos do not accumulate duplicate local `.agents/skills/ael/` copies when this global skill is already linked.

## 0. Capability Triage (Run First)

1. **Check CLI availability**: Run `command -v ael`. If missing, tell the user to install via `curl -fsSL https://ael.sh | sh` (GitHub Release binary into `~/.local/bin`; the npm `@0xff-ai/ael` platform packages can lag behind releases) and fall back gracefully to Elastic Spec + in-code tests.
2. **Check language support**: AEL provides offline Tree-sitter AST and import checking for **TypeScript/JavaScript** (`ts/tsx/mts/cts/js/jsx/mjs/cjs`), **Rust** (`rs`), **Python** (`py`), **Go** (`go`), and **C** (`c/h`). For unsupported languages (such as Swift or Kotlin), skip AEL and use code-native types/tests with Elastic Spec fallback.

## 1. Greenfield Onboarding (New Project, Spec-First)

Run inside a Task Worktree (`git-worktree`):

1. Run `ael setup --non-interactive --skills none --no-daemon` to initialize `.ael/kcl.mod`.
2. Author a lean `.ael/system.k` **before** feature code: declare top-level `Component`s, `Forbid` edges between decoupled layers, and key `Decision`s (`rationale` + `rejected_alternatives`).
3. As production code and BDD tests land, attach `impl.Bind` (`owns` globs and `verified_by` test symbols), run `ael pin --no-daemon` to write `.ael/ael.pins` (activating `drift/signature-changed`, `drift/verifier-modified`, and `drift/label-modified` tamper detection), and run `ael check --no-daemon --strict` until `0 errors` and `0 warnings`.

## 2. Brownfield Onboarding (Existing Project Migration)

Run inside a Task Worktree (`git-worktree`):

1. Run `ael setup --non-interactive --skills none --no-daemon` to create `.ael/kcl.mod` with auto-detected ignores.
2. Run `ael scan --no-daemon` to inspect real directory groups, public symbols, and existing import cycles (do not guess module boundaries from stale docs).
3. Author an **ownership-only** `.ael/system.k` mapping every top-level build unit (`apps/*`, `packages/*`, `tools/*`, etc.) to `Component` + `impl.Bind { owns = [...] }`. Add non-source or fixture paths to `[ael] ignore` in `.ael/kcl.mod` if needed.
4. Run `ael check --no-daemon` and resolve all `bind/unowned-file` and `bind/broken-anchor` errors until `0 errors` and `100%` public symbol coverage.
5. Add intent-backed `Forbid` edges and `Decision`s only for real architectural boundaries (e.g., frontend must not import backend internals; domain must not import transport). Leave pre-existing import cycles visible rather than hiding them.
6. Run `ael pin --no-daemon` to pin anchored signatures and verifiers in `.ael/ael.pins`, then verify `ael check --no-daemon --strict` exits `0` with zero `pin/needs-update` warnings and `ael contract <core-file> --no-daemon` returns exact pre-edit guardrails. Use `ael doctor --no-daemon` to diagnose workspace readiness without starting the daemon.

## 3. Steady-State & MMF Change-Delta Loop

Integrate directly with `to-mmf` and `implement`:

1. **Pre-edit**: Orient with `ael map --no-daemon`; before modifying any core file, run `ael contract <file> --no-daemon` and obey its forbidden imports, pinned symbols, and `rejected_alternatives`.
2. **During an MMF (`to-mmf`)**:
   - Declare `AEL: .ael/changes/<mmf>.k` (or `AEL: .ael/`) in the thin Linear MMF Issue `## Dependencies`.
   - Create `.ael/changes/<mmf>.k` (`import ael.change`) only when the MMF needs `deprecates` ratchets or scoped temporary `Waiver`s.
3. **MMF Closeout (`implement`)**:
   - Run all dynamic `Done Means` commands and BDD tests green.
   - Verify **Contract Crystallization**: every cross-PR invariant introduced by this MMF is encoded in in-code tests/Architectural Fitness Functions and `.ael/` public boundaries (`verified_by`).
   - Delete the ephemeral `.ael/changes/<mmf>.k` file so temporary waivers self-expire, refresh `.ael/ael.pins` via `ael pin --no-daemon` whenever authorized bindings or verifiers changed, commit the authorized `.ael/` changes, then rerun `ael check --no-daemon --strict` and `ael diff --base <merge-base> --fail-on-breaking --no-daemon` green before merge (if `ael diff` exits `70` because `<merge-base>` predates an upstream schema upgrade, inspect `git diff <merge-base> -- .ael/` instead).

## 4. Upstream Version Upgrade / Re-Sync

When an upstream `ael` upgrade introduces breaking schema changes:

1. Run `ael check --no-daemon` and consult `ael doc` (`onboarding`, `authoring`, `schema`, `rules`) for the installed binary version.
2. Treat live source code as ground truth: reconcile or regenerate the minimal `.ael/system.k` against live code (`ael vet` / `ael scan`) and re-verify `ael check --no-daemon` green.
3. Follow the release's migration notes (`gh release view <tag> -R 0xff-ai/ael`). 0.2→0.3: `git mv .ael/ael.lock .ael/ael.pins` before any `ael pin`; drop entity `aliases`; `security.Bind`→`security.Label`; rule IDs `model/*`→`spec/*`, `drift/needs-lock`→`pin/needs-update`, `drift/invariant-changed`→`verify/rerun-required`. Expect the new binary to surface stale anchors and verifier drift the old one missed; rebind to the live symbol and re-pin with user authorization.

## 5. Optional Hooks (User-Authorized Only)

Only after explicit user approval, install automatic checks with `ael hook install claude-code` or `ael hook install git-pre-commit`.

## Done Criteria

- `ael check --no-daemon --strict` exits `0` with `0 errors`, `0 warnings` (including an up-to-date `.ael/ael.pins`), and `100%` symbol coverage on the target worktree.
- `ael diff --base <merge-base> --fail-on-breaking --no-daemon` exits `0` (or `exit 70` schema-upgrade fallback documented with `git diff <merge-base> -- .ael/`).
- `ael contract <file> --no-daemon` returns the expected owner, forbidden imports, and decisions for touched core files.
- No ephemeral `.ael/changes/<mmf>.k` file remains after MMF closeout, and no duplicate `.agents/skills/ael/` was left behind in the target repo.
