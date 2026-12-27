# Agent Development Workflow

[中文](README.zh-CN.md)

This repository combines requirement shaping, map planning, spec and ticket creation, automated dispatch, and local Git closeout into one resumable development workflow. `skills/` is the canonical runtime source. Third-party suites contribute only curated upstream snapshots; standalone single-Skill projects stay in upstream clones and are consumed through symlinks.

[![Development workflow](docs/assets/development-workflow.en.svg)](docs/assets/development-workflow.en.svg)

[View full-size SVG](docs/assets/development-workflow.en.svg) · [Download PNG](docs/assets/development-workflow.en.png)

Choose the bug, small-change, or MMF route by scope. An MMF moves from an Elastic Spec to a runnable skeleton, then to implementation, independent verification, and authorized delivery. Human audit uses the recorded decisions and evidence. See [Task Routing](#task-routing) for entry points and [dimon-mode](skills/dimon-mode/SKILL.md) for the control and execution gates.

Run `python3 docs/assets/render-development-workflow.py` to rebuild both SVGs from the shared layout, then run `check` and `export-png --width 2080` with [fireworks-tech-graph](https://github.com/yizhiyanhua-ai/fireworks-tech-graph).

## Task Routing

Use `grill-with-docs` first when the scope or trade-offs are unclear. If a bug or small change grows beyond its scope, return to the MMF route.

| Task type | Workflow |
| --- | --- |
| Multiple shippable outcomes | `to-epic` plans the MMFs and their dependencies. Follow the single-MMF route for each one. |
| Single MMF | `to-mmf` writes an Elastic Spec → `architect` and a Walking Skeleton settle the shape → `implement` directly if one lane can finish. When disjoint work can run faster in parallel or work needs a cross-cycle handoff, the Coordinator runs `to-tickets` and dispatches by Wave after approved publication and readback. A human can also run `to-tickets` directly. One MMF ships as one MR. |
| Small change | One verifiable outcome → `git-worktree` → `implement` with `bdd` at the public entry point → confirm the change preview before landing. |
| Refactor or optimization | Analyze with `improve-codebase-architecture`, then route the work by its resulting scope. |
| Bug | `git-worktree` → `diagnosing-bugs` → reproduce the failure and verify the fix on the same surface → confirm the change and land when authorized. |
| Understand existing code | `investigate` runs a read-only investigation: it routes mechanism questions to `how`, adds `why` for motivation, and answers decisions with a recommendation and tradeoffs |
| Create or update a personal working-style Skill | run `/automate-me`: gather cross-session evidence, calibrate preferences, then write an independent `<handle>-mode` |
| Assess a change's blast radius | `blast-radius` proves what a change breaks beyond the diff by running real code; foggy, wide impact goes to `wayfinder` |
| No scripted way to prove a project works | Run `create-verification-skill` once per project to generate a local `verify-<app>` skill; `maintain-verification-skill` keeps its feature map honest |
| Check a JS/TS decision against independent rules | Use `create-oracle-skill` for generated examples and mutation checks, then `maintain-oracle-skill` after drift. See [Autopilot prefix](skills/verify-oracle-autopilot-prefix/SKILL.md). |

Every row that writes files starts in its own tree from `git-worktree`, even a one-line doc fix; the main checkout only integrates. `git-worktree` supports any number of task trees, symlinks `node_modules`/`.env`/`.venv` from main instead of reinstalling, and reclaims merged, clean, idle trees before creating a new one.

Refactor and optimization analysis is also a pre-routing step, not an independent delivery path. Pushes, pull requests, and remote merges always require separate authority.

When a pull request reaches review, `gh-merge-pr` freezes one Review Packet, runs `code-review` as the main Standards and Spec review, and adds specialist reviews only when the request, changed paths, or main findings provide evidence. The current-head verdict must pass before a separately authorized merge and parity readback.

## Install the Skill Bundle Once

```bash
git clone https://github.com/Dimon94/skills.git \
  "$HOME/.local/share/dimon-agent-workflow/skills"
cd "$HOME/.local/share/dimon-agent-workflow/skills"
./scripts/install-development-workflow.sh
./scripts/install-development-workflow.sh --check
```

The script clones or fast-forwards standalone dependency repositories, then links repository-owned Skills, curated snapshots, and standalone Skills into `~/.agents/skills` and `~/.claude/skills`. It refuses to replace a real directory with a symlink. A dependency checkout with local changes is preserved and not updated.

To let an AI Agent inspect the environment, install runtime dependencies, and verify the result, paste the prompt from the [one-paste Agent bootstrap guide](docs/agent-bootstrap.md).

To deliver work with several coordinated agents after installing, follow the [multi-agent onboarding guide](docs/onboarding.md) (Chinese) from ticket slicing to merging back into main.

## Dependency Repositories

| Repository | Workflow responsibility | Standalone install |
| --- | --- | --- |
| [Dimon94/skills](https://github.com/Dimon94/skills) | `delegate-ticket`, `implement`, `bdd`, `code-review`, `to-mmf`, and local delivery Skills such as `git-commit` and `git-rebase-main` | [`scripts/link-skills.sh`](scripts/link-skills.sh) |
| [mattpocock/skills](https://github.com/mattpocock/skills) | Research, grilling, architecture analysis, Wayfinder, and tickets | [Installation](https://github.com/mattpocock/skills#installation-30-second-setup) |
| [cursor/plugins](https://github.com/cursor/plugins) | Upstream source for the `thermo-nuclear-code-quality-review` snapshot and the adapted `how`, `why`, `blast-radius`, `investigate`, `reframe`, `sharpen`, `correct`, and verification-skill pair | Included by this repository's installer |
| [humanlayer/skills](https://github.com/humanlayer/skills) | Upstream source for the curated `show-me` snapshot | Included by this repository's installer |
| [Kappaemme-git/codex-complexity-optimizer](https://github.com/Kappaemme-git/codex-complexity-optimizer) | Standalone `complexity-optimizer` Skill | Linked directly by this repository's installer |
| [Dimon94/delivery-pipeline](https://github.com/Dimon94/delivery-pipeline) | Automated dispatch, integration, testing, and review from a Map or Spec | [Install](https://github.com/Dimon94/delivery-pipeline#install) |
| [Dimon94/brainstorming-only](https://github.com/Dimon94/brainstorming-only) | `brainstorming-only` and `office-hours-only` | [Quick Install](https://github.com/Dimon94/brainstorming-only#quick-install) |
| [fireworks-tech-graph](https://github.com/yizhiyanhua-ai/fireworks-tech-graph) | Generate and validate architecture, flow, and technical diagrams | [Installation](https://github.com/yizhiyanhua-ai/fireworks-tech-graph#installation) |
| [Second Opinion](https://github.com/Dimon94/codex-with-chatgpt) | Optional high-level planning and independent review | [One-paste install](https://github.com/Dimon94/codex-with-chatgpt#one-paste-install--一段话安装) |
| [Herdr](https://github.com/thinkerisme/herdr) | Terminal multi-agent runtime used by `delivery-pipeline` | [Install](https://herdr.dev/install) |

`delivery-pipeline` also needs at least one installed worker CLI: pi, Codex CLI, or Claude CLI. Codex App uses native Tasks and Worktrees and does not require Herdr.

## Repository Boundary

- `AGENTS.md`: repository working contract.
- `GLOSSARY.md`: canonical vocabulary.
- `docs/architecture/current-system-map.md`: modules, dependencies, and verification entry points.
- `skills/`: the canonical source for repository-owned Skills and curated upstream snapshots.
- `scripts/link-skills.sh`: links repository-owned Skills and upstream snapshots from `skills/`. It also targets `~/.codex/skills` (override with `CODEX_SKILLS_DIR`). It preserves KitMesh v1 projections in Claude and Codex, reports them as skipped, and rejects other conflicting directories.
- `scripts/install-development-workflow.sh`: installs the complete development-workflow Skill Bundle.
- `skills/sync-upstream-skills/references/sources.json`: source, path, commit, and content hash for every upstream snapshot, plus `knownBrokenLinks` for links inside a snapshot that this repo does not import.
- `skills/sync-upstream-skills/references/adapted-sources.md`: upstream source and base commit for repo-owned Skills adapted from upstream.

Run `$sync-upstream-skills` to check curated snapshots; it writes only after an explicit update request. Standalone single-Skill projects still update through their upstream clone, and symlinks consume the result immediately.

Both installers link [the repository-owned smyw fork](skills/smyw/SKILL.md) from `skills/smyw`. Review upstream changes manually using the base recorded in [adapted sources](skills/sync-upstream-skills/references/adapted-sources.md). Reinstalling uses the fork included in the checkout.

## Principle Leaves

`skills/principle-*` are pstack principle snapshots, locked by the `cursor-pstack` source in `sources.json`. Host Skills and docs point to a leaf at the decision it governs and never copy its text. `dimon-mode` is the explicit-only working-style entry that lists every leaf.

| Leaf | Host |
| --- | --- |
| `principle-model-the-domain` | `to-mmf` (Implementation Decisions) |
| `principle-redesign-from-first-principles` | `to-mmf` (Implementation Decisions) |
| `principle-fix-root-causes` | `docs/agents/debugging.md` §4 |
| `principle-separate-before-serializing-shared-state` | `to-tickets` (step 4, dependency edges) |
| `principle-migrate-callers-then-delete-legacy-apis` | `to-tickets` (step 3, structure tickets; exception mode: check 6 in `references/release-per-ticket.md`) |
| `principle-laziness-protocol` | `implement` (step 2, subtract first) |
| `principle-subtract-before-you-add` | `implement` (step 2, subtract first) |
| `principle-minimize-reader-load` | `implement` (step 4, ablation before reconciliation) |
| `principle-test-behavior-not-implementation` | `bdd` (check observable outcomes at a public seam) |
| `principle-prove-it-works` | `implement` (step 3 exit, results read from the real artifact) |
| `principle-build-the-lever` | `implement` (step 2, non-trivial slice gets a rerunnable script) |
| `principle-encode-lessons-in-structure` | `retro` (step 1 recurrence, step 4 structural pass) |
| `principle-never-block-on-the-human` | `dimon-mode` (自主权) |
| `principle-boundary-discipline` | `AGENTS.md` `<principle_index>` (replaces the boundary line in `<constraints>`) |
| `principle-sequence-verifiable-units` | `AGENTS.md` `<principle_index>` (replaces the minimal-slice line in `<principles>`) |
| `principle-type-system-discipline` | `dimon-mode` (原则·架构) |
| `principle-make-operations-idempotent` | `dimon-mode` (原则·架构) |
| `principle-outcome-oriented-execution` | `dimon-mode` (原则·核心) |
| `principle-explain-the-number` | `dimon-mode` (原则·验证) |
| `principle-attack-the-premise` | `dimon-mode` `playbooks/bug-fix.md` (step 5, two failed fixes on one premise) |
| `principle-foundational-thinking` | `dimon-mode` (原则·核心) |
| `principle-exhaust-the-design-space` | `AGENTS.md` `<principle_index>` (index line carries the rule; upstream 08bd59b cut the body) |
| `principle-experience-first` | `dimon-mode` (原则·核心) |
| `principle-guard-the-context-window` | `dimon-mode` (子代理; `session-pickup` step 2) |

Adding a leaf changes four places: the `cursor-pstack` source, the principle section of `dimon-mode`, the `<principle_index>` block in `AGENTS.md`, and this table. Import a leaf only when a host points to it.
