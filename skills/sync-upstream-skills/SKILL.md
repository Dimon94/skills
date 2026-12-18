---
name: sync-upstream-skills
description: 检查或更新本仓精选的第三方套件 Skill 快照。用于核对上游变化、刷新快照或处理同步漂移；只读检查可直接运行，写入更新必须由用户明确要求。
---

# Sync Upstream Skills

This skill manages only Upstream Snapshots declared in `references/sources.json`. The source manifest owns each repository, ref, selected path, optional `targetPath` (defaults to `skills/<name>`, must stay under `skills/`), pinned commit, and content hash; each target is the snapshot read at agent runtime.
Relative paths listed under top-level `localOverlay` (such as `agents/openai.yaml`) belong to this repository: they are excluded from hashing, preserved on update, and inherited from upstream only when absent locally.

## Check

Read-only by default:

```bash
node skills/sync-upstream-skills/scripts/sync-upstream-skills.js --check
```

Report each entry: `current` (unchanged), `outdated` (upstream moved), `modified` (local content drifted from pinned hash), or `missing` (snapshot absent). The last two require manual resolution and must not be overwritten.

Done when: every source and skill has a verifiable status; checking never writes to the repo.

## Update

Run only when the user explicitly requests an update:

```bash
node skills/sync-upstream-skills/scripts/sync-upstream-skills.js --update
```

The script performs a sparse checkout per source and copies only manifest-listed directories. If any local snapshot has drifted, the entire update fails closed: inspect the diff first, then either convert it to a repo-owned skill or restore the pinned snapshot and retry.
After updating, review the diff to confirm upstream added no unauthorized actions, dependencies, or incompatible frontmatter, then run each affected skill's minimal verification and any available runtime skill validator.

Done when: manifest commits/hashes match all snapshots, `--check` exits green, and no skill outside the manifest was touched.

## Boundaries

- Standalone single-skill repos use upstream clone + symlink and stay out of the source manifest.
- Repo-owned skills adapted from upstream stay out of the source manifest; record provenance in repo://skills/sync-upstream-skills/references/adapted-sources.md for manual comparison.
- This skill never modifies `~/.agents` or `~/.claude`, and never commits, pushes, or publishes.
- Long-term local modifications to an Upstream Snapshot must be converted into a repo-owned skill; snapshot directories may hold only overlay files declared in `localOverlay`.
