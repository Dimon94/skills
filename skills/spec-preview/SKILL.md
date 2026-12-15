---
name: spec-preview
description: 通过同一契约脚本接入 Spec 预览校验、归档锁定、改动项提取、对比方案、变更预览和附件恢复。
---

# Spec Preview

Invoke the [Contract Script](spec-preview.mjs) from the target project root. Pass positional arguments per subcommand and read results from exit code and stdout. The first field on stderr is the error code. On `BLOCKED`, stop at the current step and return the error verbatim to the caller. `init-design` / `refresh-design` operate as standalone `DESIGN.md` baseline utilities; `build` / `confirm` / `changes` / `compare` / `rekey` serve compatibility `Preview:` dual-lock flows (new UI MMFs prefer `prototype/UI.md` + `smyw` with `UI: confirmed`).

`init-design [app-dir]` generates a minimal zero-dangling-reference `DESIGN.md` skeleton when missing in the target project, either at the single-app repo root or in a multi-app directory (for multi-app directories, it also appends a single-line `设计基线：repo://...` pointer to repo-root `AGENTS.md`). To initialize full cross-platform **Design Intent**, taste standards, and platform idioms inside `DESIGN.md`, use [atelier](../atelier/SKILL.md).

`refresh-design [app-dir]` is invoked only during post-merge closeout: it refreshes the three managed As-Built UI Baseline coordinates sections of `DESIGN.md` from the target repo's live UI source, design tokens, and page routes, preserves all non-managed sections (including `## Design Intent` and `## 视觉与交互约束`) byte-for-byte, and runs zero-dangling-reference checks both before and after writing (checking `repo://` and relative Markdown links across the full file, and backtick paths inside the three managed sections). Any dangling or out-of-bounds reference raises `DesignBaselineError` without overwriting the file.

`build` reads `spec-draft.md` in the same directory, verifies zero dangling references in the target project's `DESIGN.md` (raising `DesignBaselineError` on dangling or out-of-bounds paths), checks `plan.json` copy against the target project's `GLOSSARY.md` body and Git-tracked non-test text, validates the plan and Wireflow via smyw's `serve.mjs --check`, atomically archives `plan-v<N>.json` and `spec-draft-v<N>.md`, and prints the absolute path of `plan.json` on success. Avoid terms absent from the glossary body are treated as forbidden; on `CopyLint`, fix copy using the reported field path and canonical term.

Live reverse-proxy preview, read-only Spec contract side-by-side projection, and feedback entrypoints belong to [smyw](../smyw/SKILL.md). The dev-workflow installer links this repo's fork into the agent runtime. Set `SMYW_DIR` to point to a readable smyw directory when needed.

`confirm` validates the current version's smyw live approval file (`approved-v<N>.md`) or exported feedback header and annotation section (rejecting unresolved `[必须改]` items), and returns the dual-lock line `Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>` over the raw bytes of `plan-v<N>.json` and `spec-draft-v<N>.md`. After `confirm`, `corpus <repo> <issue>` performs a non-blocking read-only scan of `v1..v<N>` dual-archive diffs, `.live-inbox/` annotations, and `smyw-edit@1` edit operations, returning structured `RetroCorpus` JSON (external text tagged `trust: "untrusted"`) without mutating the archives.

The pre-merge [Preview Gate](../git-rebase-main/references/closeout.md#preview-gate) and post-merge attachment verification and cache cleanup belong to the shared closeout contract.

For traceability, download the confirmed and as-built JSON files from the Spec Issue and run `restore <repo> <issue> <files-json>` (a JSON array of the two downloaded paths, any filename or order). The script validates the version pair, rebuilds `compare/`, and prints the absolute path of `compare/plan.json`.

## changes

Publish Read-Back, ticket splitting, and Spec review all use the same command from the target project root to verify the published body and obtain confirmed change items. `preview` points to this skill's `spec-preview.mjs`; `repo` and `issue` are the project directory name and Spec identifier of the confirmed version. Extract the version number `version`, plan digest `sha256`, and spec digest `specSha256` (value of `spec-sha256`) from the `Preview:` dual-lock line in the published body's Dependencies section. `published_body` is the file holding the raw Markdown Spec description read back via tracker GraphQL. If the lock line or either digest is missing, stop and ask the requirement author to re-confirm.

```sh
node "$preview" changes "$repo" "$issue" "$version" "$sha256" "$specSha256" < "$published_body"
```

Check the command's exit code separately; consume the change-items JSON from stdout only on success. On failure, stop at the current step and handle by the first field on stderr:

- `BLOCKED`: missing argument, missing digest, or empty stdin. Supply the missing input and rerun.
- `PreviewLockMismatch`: lock line disagrees with the dual archive, current `spec-draft.md`, or published body. Have the requirement author re-confirm.
- `SpecBodyDrift`: published body differs from the confirmed spec text; the error names line numbers, sections, and Scenario IDs. Restore the body to the confirmed text, or re-confirm and republish.
- `MissingEvidence`: local preview cache lacks the confirmed archive. Run on the machine whose preview cache issued the lock.
- `WrongChannel`: body came from a rendered channel such as MCP. Switch to the raw description read back via GraphQL.
