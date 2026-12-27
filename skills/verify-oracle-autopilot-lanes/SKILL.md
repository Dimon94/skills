---
name: verify-oracle-autopilot-lanes
description: Verify Autopilot lane stage changes, recovery after escalation and invalidation of review evidence. Run when changing setLaneStage, resolveLanePolicy or sameKey, or replay a failing generated case.
---

# Autopilot lane Oracle

From the root use Node 24 and the bundled [setup](../create-oracle-skill/SKILL.md#setup). Run the recorded check with no remote access.

```sh
node skills/create-oracle-skill/assets/kit/run.mjs skills/verify-oracle-autopilot-lanes
```

Require exit zero and final line `RESULT: PASS`. Append `gaps` to audit mutations, or `replay <law-id> <seed> <path>` for a single generated counterexample. Follow [maintenance](../maintain-oracle-skill/SKILL.md) before confirming a new fingerprint.

The [laws](oracle.mjs) use the [Autopilot contract](../autopilot/SKILL.md) and [delivery tests](../autopilot/tests/autopilot.test.js). Each runs 160 generated examples per seed under the [campaign inventory](laws.json).

- `stage-transition` checks the stage primitive against representative MMF, Fix and Dev roles. Rejection must leave state unchanged. Success clears escalation and acknowledges the pending event.
- `recover-lane` exercises recovery from circuit breaker, scope drift and signoff, including repeated resolution, corrupt handoffs and isolation of unrelated approvals.
- `invalidate-verification` compares evidence keys. A change or missing value in head, plan digest, specification lock or reviews prevents reuse. Unrelated metadata is ignored.

The [Coverage Record](coverage.json) includes local imports needed to load the real module in isolation. Only the three named functions are mutation targets. This check does not authorize a merge, restart a worker or contact Linear. Use the delivery tests for interrupted external writes and evidence collection.
