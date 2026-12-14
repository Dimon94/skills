# Hook Operations

Purpose: read when installing, checking, uninstalling, or troubleshooting `test-discipline` reminders. Pre-write self-check and initialization live in [SKILL.md](../SKILL.md).

## Claude Entry

Run `node <skill-abs-path>/hooks/entry.cjs claude`, reading Claude Code event JSON from stdin and outputting `hookSpecificOutput.additionalContext`:

- `PreToolUse`: `Edit`, `Write`, and `MultiEdit` read `cwd` and `tool_input.file_path`; `Bash` reads `cwd` and `tool_input.command`, extracting write targets via shared `extractWriteTargets`. Injects when a test or load-test file matches; stays silent on normal source, read-only commands, and plain test runs. Injects once per command, lists all matched files, and resolves standards from the first matched file's repo.
- `SubagentStart`: reads `cwd` only, injecting standards location and the absolute path to `Pre-Write Self-Check` (currently parsed via literal heading `## 写前自检` in `core.cjs`); read on demand only when test basis is insufficient, continue when context suffices, and audit without expanding the checklist in read-only tasks. Emits `SubagentStart` starting with `[test-discipline]` without the matched-files line.

Reminders never deny or rewrite tool calls. Setting `TEST_DISCIPLINE_HOOK=0` exits 0 without reading stdin or producing output; input and read errors write to stderr prefixed with `test-discipline:` and exit 1. Recovery: fix the event fields or restore the checklist section in `../SKILL.md` and retry.

Known limitations: `PreToolUse` additional context enters model view after the tool returns, so reminders guide subsequent edits (see `repo://docs/research/test-discipline/claude.md`). Local default tool lists do not expose `MultiEdit`; availability in other configs is `Unknown`. `Bash` parses literal write targets only—variable paths, indirect writes, and code generation are not detected; skips `*** Begin Patch`..`*** End Patch` blocks without executing commands. Text-based parsing is not a full shell parser; known misses/false positives include: heredocs attach only to the leading command on a line, `python3`/`node` heredocs after `;` or `&&` are missed, `python3 -c … <<'PY'` heredoc data can false-positive; Perl distinguishes `-i`/`-e`/`-f` so attached `i` in flags like `-Mstrict` false-positives; `cp`/`rm` after control words like `then`/`do`/`else` are missed.

## Codex Entry

Run `node <skill-abs-path>/hooks/entry.cjs codex`, reading event JSON from stdin:

- `PreToolUse`: handles `apply_patch` only, reading `cwd` and `tool_input.command` patch text. Parses paths after `*** Add File: `, `*** Update File: `, `*** Delete File: `, and `*** Move to: `, preserving internal spaces and trimming trailing whitespace. Emits one reminder per patch listing all deduplicated matched files; across repos, resolves standards from the first matched file's repo root and displays paths relative to it.
- `PostToolUse`: handles `Bash` only, reading `cwd` and `tool_input.command` via shared `extractWriteTargets` and test-file matching. Emits one reminder per command listing all deduplicated matched files; stays silent on normal commands. Shares the Bash parsing limitations in `Claude Entry`; reminders take effect after the tool call finishes.
- `SubagentStart`: injects standards location and conditional pointer from `cwd`, matching `Claude Entry` without the matched-files line.

All three events output only `hookSpecificOutput.hookEventName` and `additionalContext`, never `systemMessage` or permission decisions. Disable switch and error-exit contracts match `Claude Entry`.

**Inference:** matching-version source `post_tool_use_input` builds `tool_input: {"command": "<command-text>"}` for shell calls, so this entry validates that shape; mismatches write stderr and exit 1, never exit 2 (see `repo://docs/research/test-discipline/codex.md` section 9).

Appends `[test-discipline:files] <JSON array of absolute paths>` to new reminders listing only the matched test files for that invocation. When `transcript_path` is provided, `hooks/codex.cjs` streams the full JSONL transcript and recognizes only paths inside `response_item` / `message` / `developer` / `input_text` entries starting with the real reminder and carrying that marker; already-reminded absolute paths stay silent while multi-file calls still remind remaining files. User/tool quotes and legacy unmarked reminders do not deduplicate. Paths normalize via `path.resolve`; same-named files across repos are tracked separately.

Missing or `null` `transcript_path` reminds normally; non-null values must be absolute regular file paths. Bad paths, read failures, complete malformed records, and invalid path markers write stderr and exit 1; an incomplete trailing line being written is deferred to the next read. The entry reads transcripts read-only with no state file, so read cost grows with log length. Concurrent calls before persistence may still duplicate, and symlink aliases are not merged.

Passive logs observed developer reminders for `tools.apply_patch` inside codemode; `#107` live probes proved shell-redirect `PostToolUse` reminders are visible while plain test runs stay silent (see `repo://docs/research/test-discipline/codex.md` section 10). Codex 0.165.0 live reminders, same-file deduplication, and model recall passed (see `repo://docs/research/test-discipline/2026-11-03-live.md`). Full raw stdin, concurrent persistence timing, exit-code-1 UI display, and cross-version trust remain `Unknown`; reminders are not guaranteed to be seen before the same edit.

### Codex Trust Surface

After installation, the user must trust the `test-discipline` entry in `/hooks`; adding the `PostToolUse` group requires re-trusting. The installer never edits `config.toml` or trust records. **Inference:** Codex trust hashes bind the hook definition rather than script contents, so editing scripts in this repo while keeping the definition unchanged may not trigger re-trust. Anyone able to modify scripts here could therefore gain code execution inside the agent process. Trust persistence and whether script-only edits require re-trust remain `Unknown` (tracked by `#107`). Audit script contents when updating hooks rather than relying on existing trust state; trade-offs and rollback live in `repo://docs/adr/0003-skill-owned-agent-hooks.md`.

## Pi Entry

Registering the symlink per `Installation` lets Pi auto-discover the ESM extension; you can also load it once via `pi -e <skill-abs-path>/hooks/pi.js`. The extension creates `createRequire` from its real file path to reuse `hooks/core.cjs` (module resolution evidence in `repo://docs/research/test-discipline/pi.md`).

Handles only `edit`, `write`, `bash`, and `codemode` tool results in the current Pi process where `isError === false` and `parentToolCallId` is absent; `pi-subagents` standalone processes also route here when loaded. Reads `input.path` for `edit`/`write`, `input.command` for `bash`, and `input.code` for `codemode`, passing command/code text to shared `extractWriteTargets`. `codemode` explicitly selects code scanning covering literal arguments to `tools.edit`/`write({path})` and `tools.bash({command})`. JS comments, strings, and template bodies are not treated as shell commands; only literal `tools.bash` commands enter shell parsing, and template interpolations are ignored.

On test or load-test file hits, appends the pre-write self-check and standards location to `content`, deduplicating and listing all matched files and resolving standards from the first matched file's repo. Within one runtime, each test file reminds only on its first successful hit; `session_compact` and `session_tree` clear the reminded set, and session replacement resets it naturally. The set stays in memory only (no files, no cross-session state); Claude does not deduplicate, and Codex deduplication belongs to `Codex Entry`. Preserves `structuredContent` as-is. Normal source, read-only commands, plain test runs, failed results, and nested calls with `parentToolCallId` return `undefined` untouched.

`TEST_DISCIPLINE_HOOK=0` disables reminders at extension load time; changing it mid-run requires reloading. On exceptions, emits only an error notification prefixed with `test-discipline:` without altering tool results; fix event inputs or restore the checklist section and retry.

Known gaps: deduplication uses normalized absolute paths without merging symlink aliases; nested results with `parentToolCallId` are not appended directly; `codemode` writes rely on literal parsing of `input.code` rather than nested results. Variable paths, non-literal commands, indirect writes, and code generation are undetected; shell parsing shares `Claude Entry` limits. `codemode` scanning does not distinguish regex literals from comments, so calls after a same-line regex containing `//` (e.g., `/\//`) are missed. Reminders enter model view after tool success to guide subsequent edits; live observations for `bash`/`codemode` and `pi-subagents` live in `repo://docs/research/test-discipline/pi.md` and `repo://docs/research/test-discipline/2026-11-03-live.md`; remaining call patterns are tracked by `#107`.

Verification: `tests/pi.test.cjs` verifies seam 2 through the registered `tool_result` entry using temporary repos and isolated processes. Run `node --test skills/test-discipline/tests/pi.test.cjs`. This entry never installs or modifies user global configs.

## Installation

`scripts/install-hooks.cjs` owns hook registration, status checks, and uninstallation for the target table; Claude/Codex entries remain read-only. Check first, then install or uninstall only after explicit user authorization to write target configs:

```sh
node skills/test-discipline/scripts/install-hooks.cjs --check
node skills/test-discipline/scripts/install-hooks.cjs
node skills/test-discipline/scripts/install-hooks.cjs --uninstall
```

The `targets` table includes Claude, Codex, and Pi. `CLAUDE_SETTINGS` overrides `~/.claude/settings.json`; `CODEX_HOOKS` overrides `~/.codex/hooks.json`. Both Claude and Codex register `PreToolUse` and `SubagentStart`; Codex also registers a `PostToolUse` group matching `Bash`. `PI_EXTENSIONS_DIR` overrides Pi's extensions directory (default `~/.pi/agent/extensions`), where the installer creates a `test-discipline.js` symlink pointing to this repo's `hooks/pi.js`. Argument and event contracts live in `repo://skills/test-discipline/scripts/install-hooks.cjs`. After Codex install, prompt the user to trust it in `/hooks` (noting that adding `PostToolUse` requires re-trust); never write `config.toml` or trust records.

`--check` outputs `installed`, `missing`, or `drift` per target without writing files, exiting 0 only when all are `installed` and 1 otherwise. Repo relocation, legacy Claude matcher `Edit|Write|MultiEdit`, or missing Codex `PostToolUse`/`Bash` group reports `drift`; re-running install after authorization fixes it. Install preserves all other configs and hook entries, backs up changed files to `<original>.test-discipline.bak-<YYYYMMDDHHMMSS>`, and replaces atomically; unchanged files are not written, and missing files are created directly. For Pi, missing symlink reports `missing`, link to current extension reports `installed`, and anything else reports `drift`; non-symlink conflicts exit 1 without overwriting—remove the conflicting file and retry. Existing Pi symlinks are backed up before atomic replacement. Invalid JSON or config structure exits 1 without writing; fix the reported path and retry.

`--uninstall` applies to all targets in the table, printing `uninstalled` and exiting 0 on success. Removes only this skill's entries and any matcher groups emptied by their removal, preserving other hooks in mixed groups, pre-existing empty groups, event keys, and other configs. JSON targets reuse entry detection, pre-change backup, and atomic replacement; Pi backs up and removes only symlinks resolving to this repo's current extension, leaving other links and non-symlinks untouched. Already-uninstalled or missing targets write nothing and create no backups. Trade-offs, trust surface, and full rollback live in `repo://docs/adr/0003-skill-owned-agent-hooks.md`.

Installation tests live in `tests/install.test.cjs`, reading back configs through the real CLI using temporary `HOME` plus `CLAUDE_SETTINGS`, `CODEX_HOOKS`, and `PI_EXTENSIONS_DIR` overrides. Run `node --test skills/test-discipline/tests/install.test.cjs`. Before restoring a backup, diff it against subsequent changes from other tools and obtain user approval rather than blindly overwriting newer configs.
