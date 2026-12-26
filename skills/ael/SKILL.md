---
name: ael
description: "AEL spec work in a repo with `.ael/` or one being onboarded: understand/review, first spec, spec edits, coding under contracts, CLI upgrades."
---

# AEL overlay

Workflows live in the `ael` binary and match its version. Route first, then apply the overlay rules.

## Route

| Task | Read |
| --- | --- |
| Explain, impact, PR review | `ael skill show understand` |
| First spec / onboarding | `ael skill show init` |
| Audit or revise spec, pins | `ael skill show edit` |
| Implement, fix, refactor | `ael skill show code` |
| CLI upgrade | `gh release view <tag> -R 0xff-ai/ael` migration prompt, then `edit` |

Rule meanings come from `ael doc rules`; command options from `ael doc commands`.

## Overlay (where the user's practice differs from upstream)

- **Bind thin**: model facets at upstream depth; `impl.Bind` only public boundaries and key BDD verifiers, never private helpers.
- **Acceptance**: when the user explicitly authorizes a spec or pin change in this session, commit it with `git -c ael.allowSpecEdit=true commit`; `ael check` always runs without acceptance flags.
- **One skill copy**: `ael setup --non-interactive --skills none`; read workflows with `ael skill show`.
- **Workbench vs smyw**: `ael serve` for topology and decisions; UI prototypes and annotations go to `smyw`.
- **MMF closeout**: delete `.ael/changes/<mmf>.k`, re-pin authorized deltas, then `ael check --strict` and `ael diff --base <merge-base> --fail-on-breaking` both exit 0.

## Gotchas

- Install with `curl -fsSL https://ael.sh | sh` (into `~/.local/bin`); npm platform packages lag releases.
- A new binary surfaces stale anchors and verifier drift the old one missed: rebind to the live symbol, re-pin with authorization.
- Worktree Bash hooks can misread relative `.ael/` paths as the main tree; pass absolute paths or `--root`.
