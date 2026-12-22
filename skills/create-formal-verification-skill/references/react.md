# React layer

Use [react-tla](https://github.com/kitten/react-tla) (npm `@0no-co/react-tla`) when a promise depends on how React schedules, commits, suspends, hydrates, or replays effects. Its shipped models describe React, not the app: a pass from `react-tla check` alone says nothing about the user's component.

## Decide whether React belongs in the check

Ask whether the promise could still break if the same logic ran without React.

- **Yes**: extract the state logic into a plain function or reducer and verify it as ordinary code. Extraction changes product code, so ask first. If the user declines, model the logic and say that it is a model.
- **No**: continue here. Typical promises are a store that never shows a stale value after a drain, an effect that leaves no listener behind, and an optimistic value that rolls back.

Choose the promise whose break costs users the most. Hook count and file size are not reasons.

## Install apart from the app

The package pins exact React versions, and trace capture refuses any other. Give the skill directory its own `package.json` and lockfile with exact versions of `@0no-co/react-tla` and of the `react` and `react-dom` that its `peerDependencies` name. Leave the app's dependencies alone. Commit the manifest and lockfile, and ignore `node_modules/`.

Then read `node_modules/@0no-co/react-tla/skills/react-tla/SKILL.md`. It matches the installed version and owns the commands, contracts, and recorder options.

## Build the evidence

1. **Run the real Hook or component.** Bundle the app's source file with `react` external, and resolve that import to the React instance the recorder passes to `component(R)`. A copy of the Hook inside the check proves nothing about the app.
2. **Record and replay.** Capture a trace, replay it against the matching public contract, and require both `accepted` and `rejectedTampered`. State the expected text independently of the captured text.
3. **Add a model** when the promise covers interleavings that one recorded schedule cannot show. Bind it to a public contract and grade it with `consumerVerdict`.
4. **Break the app's source** in the way the promise forbids, and confirm that the check fails.

When no public contract covers the behavior, say so and stop at what the recorder observed. The recorder uses a mock host, so it says nothing about browser paint, native views, or a real server.

## Advisory or required

Compare the React version the app resolves, read from its lockfile, with the version the check ran on.

- **Different versions: advisory.** Name the skill `react-evidence-<area>` so that the merge gate does not pick it up. Its `SKILL.md` states both versions, and every report repeats them. A failure is a lead to reproduce on the app's own React, not a proven app bug.
- **Same version, and step 4 caught the break: required.** Name it `formal-verify-<area>` and add the [coverage record](coverage-record.md), with the skill's `node_modules/` in `deps`. Make the check fail when the app's resolved version stops matching.

To promote an advisory skill after the app upgrades, rename its directory and frontmatter `name`, repeat step 4, and add the coverage record.
