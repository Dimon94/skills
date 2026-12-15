---
name: refresh-package
description: Build and verify a local desktop Preview for Dimon94/refresh. Use when asked to package Refresh, build the latest version, make an internal test build, or produce a macOS DMG or ZIP. For Stable and Nightly requests, check distribution prerequisites and use the Refresh release runbook.
---

# Package Refresh

## Select the source

- For the latest version, confirm that `git remote get-url origin` points to `Dimon94/refresh` and record the full SHA from `git ls-remote --exit-code --heads origin refs/heads/main`. Fetch if needed and confirm that `git rev-parse HEAD` in the clean build checkout matches that SHA. When the user specifies a ref, build its selected commit.
- Follow Refresh's `AGENTS.md`. Use a separate worktree with its own dependencies if the current worktree has unrelated changes. Use the Node version pinned in `package.json` and the setup in `docs/operations/00_development.md`. If a Rust dependency requires a newer toolchain, select a compatible version for the build command.

## Build and verify

Default to a local macOS Apple Silicon Preview. For other targets, check the available commands in `package.json` and the “Refresh builds and releases” section of `docs/operations/03_release.md`.

```bash
vp run dist:desktop:dmg:arm64 --local-preview --output-dir "$HOME/Downloads/Refresh-previews"
```

Set `version_dir` to the directory printed by this build, `source_sha` to the full SHA recorded before it, and `skill_dir` to the directory containing this Skill. The verifier requires macOS and `jq` and runs the CLI inside the locally built package.

```bash
bash "$skill_dir/scripts/verify-macos-preview.sh" "$version_dir/release.json" "$source_sha"
```

Report the commit, packaged CLI version, and paths to the DMG, ZIP, and `release.json` after verification passes. Report any failed checks. Preview builds have no automatic update feed, and verification uses a temporary profile.

## Choose a distribution channel

- **Preview** serves on-demand internal testing. A packaging request defaults to this local path.
- **Stable** is the first public channel. With release authorization, follow the Refresh release runbook to select the version and commit and publish to `Dimon94/refresh`. Use Developer ID signing and Apple notarization for public macOS builds. Provide the desktop packages, standalone CLI archives for supported platforms, and `SHA256SUMS` for the same version. Verify clean install, upgrade, and recovery after a failed server update before enabling the Refresh update feed. [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
- **Nightly** is an opt-in prerelease from a tested main commit. With release authorization, publish it on demand when testers need fresher builds. Use Refresh's repository, release credentials, and update feeds.
