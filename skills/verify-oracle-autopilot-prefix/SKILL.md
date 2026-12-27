---
name: verify-oracle-autopilot-prefix
description: Check Autopilot stack merge eligibility, blocked reasons, invalid input and patch identity reuse after changes to topology.js. Run the prefix Oracle or replay a failing generated stack.
---

# Autopilot prefix Oracle

Run at the repository root with Node 24. If the tools are absent, follow [setup](../create-oracle-skill/SKILL.md#setup) with the bundled kit. The [check](oracle.mjs) reads the real CommonJS module in a temporary directory. It never calls Git or performs a merge.

```sh
node skills/create-oracle-skill/assets/kit/run.mjs skills/verify-oracle-autopilot-prefix
```

Require exit zero and final line `RESULT: PASS`. Append `gaps` for mutation analysis of the two owned functions. To replay a generated failure append `replay verified-prefix <seed> <path>` using the reported coordinates. Replay checks one history only.

- `verified-prefix` models the longest eligible prefix from the [stack contract](../autopilot/SKILL.md) and the [existing example](../autopilot/tests/adr-0026-gates.test.js). It checks ID conservation, order, first blocker and downstream reasons. Histories have up to 16 unique IDs with matching, missing, changed, unchecked or absent legacy patch data. A verified legacy item lacks both IDs.
- `invalid-stack` rejects malformed stacks and missing or blank IDs, including after a blocker. `patch-reuse` checks direct calls with opaque IDs, including absence versus the literal string `undefined`. These examples do not model Git output.
- Planning, CLI parsing, actual patch computation, concurrent merges and arbitrary input shapes are outside scope. Generated cases are samples.

Use [maintenance](../maintain-oracle-skill/SKILL.md) after drift. The [record](coverage.json) covers the whole module for invalidation. [Laws](laws.json) list campaigns and example counts required to pass.
