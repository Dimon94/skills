---
name: create-oracle-skill
description: Create a project-local verify-oracle-* check for pure JavaScript or TypeScript functions and deterministic state machines. Use TanStack Oracles to compare generated histories with independent rules, shrink failures and test the rules against mutations. For an existing Oracle use maintain-oracle-skill.
---

# Create an Oracle

Choose one public decision with independently known outcomes. Search both Skill roots for an existing owner. For an existing check use [maintenance](../maintain-oracle-skill/SKILL.md). For concurrency proofs use [formal verification](../create-formal-verification-skill/SKILL.md), for live UI or network behavior use [application verification](../create-verification-skill/SKILL.md).

## Setup

Work from the target repository root. Use Node 24 and npm. In this suite set `KIT=skills/create-oracle-skill/assets/kit`. In another repository copy the [kit](assets/kit/run.mjs) directory once to a tracked project path such as `tools/oracle-kit`, and set `KIT=tools/oracle-kit`. Keep all four files together. Reuse a compatible existing kit. Treat a change to shared tooling as a harness change for every consumer.

Install only into the dedicated ignored cache below. Ensure the target ignores `.tmp/oracle-tools/` and that the path is not a symlink or another project's directory. Skip installation if the locked dependencies are already there. No global packages or changes to the app's test runner are needed.

```sh
mkdir -p .tmp/oracle-tools
cp "$KIT/package.json" "$KIT/package-lock.json" .tmp/oracle-tools/
npm ci --prefix .tmp/oracle-tools --ignore-scripts --no-audit --no-fund
```

## Author

1. Choose `DIR=.agents/skills/verify-oracle-<area>` or the project's canonical `skills/verify-oracle-<area>` path. Use a unique lowercase slug. In this suite use `skills/` and link it under `.agents/skills/`. Keep a draft outside discovery until all required files exist.
2. State the source of each expected result and an incorrect implementation the law must catch. Use a decision table, accepted example or independent model. Resolve conflicting expectations before encoding them. One history can be a sequence of actions. Reset state per history and compare observable results at each promised checkpoint.
3. Write `oracle.mjs` using the [working example](../verify-oracle-autopilot-prefix/oracle.mjs). Import source relative to the repository root: the runner materializes this module at the root of a temporary package. Use literal `oracleProperty` calls, unique lowercase hyphenated IDs and literal `owns: ['src/file.ts#functionName']`. Restrict ownership to named functions. The kit copies regular JS/TS files in `covers` preserving paths. Include transitive local imports. External application packages, package aliases, custom transforms, symlinks and live services are outside this kit.
4. In `laws.json` map every ID to the required generated titles (include a fixed seed and `random seed: generated`) or the positive count of enumerated examples, excluding the framework's determinism test. See [inventory](../verify-oracle-autopilot-prefix/laws.json). Start with a known failure and deterministic cases for boundaries that random draws can miss. Treat unexpected throws as observations distinct from expected rejections.
5. Write `SKILL.md` stating the trigger, public behavior, limits, repair and replay commands. Adapt the [Coverage Record](../verify-oracle-autopilot-prefix/coverage.json) using the [shared contract](../create-formal-verification-skill/references/coverage-record.md). Set `run` to the expanded argv for `node "$KIT/run.mjs" "$DIR"`, `harness` to the tracked kit directory with trailing slash, and `deps` to `[".tmp/oracle-tools/node_modules/"]`. Start with a placeholder fingerprint of 64 zeros. Never ship a placeholder.

## Prove and register

Run both checks. Only exit zero with last line `RESULT: PASS` counts. A gap report can exit zero with surviving faults. The runner judges every owned function and blocks missing or provisional evidence.

```sh
node "$KIT/run.mjs" "$DIR"
node "$KIT/run.mjs" "$DIR" gaps
```

Prove that a deliberate breach in an isolated copy fails the intended law. Capture the shrunk history and replay against both versions with `node "$KIT/run.mjs" "$DIR" replay <law-id> <seed> <path>`. Replay applies to generated cases only and never certifies the suite. Do not fix product code or weaken the rule to get green.

Confirm the covered files match committed HEAD, including new files. Only then use the [fingerprint procedure](../create-formal-verification-skill/references/coverage-record.md#set-the-fingerprint) subject to the user's Git permissions. Report the checked revision, commands, gaps, replay and remaining limits. A local pass and an isolated Required Check are distinct evidence.
