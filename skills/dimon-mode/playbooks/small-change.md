# Small Change

The Issue is the ticket — no Spec, no upfront preview.

1. Follow [`bdd`](../../bdd/SKILL.md) red-then-green at the public entrypoint to implement the Issue's checkable outcome. Before starting, write the 4-item [Throughput Checkpoint](../SKILL.md#throughput-checkpoint) into the todo list.
2. Self-check item by item against the Issue's checkable outcome. If scope spills over during implementation, escalate immediately per [Scope Triage](../SKILL.md#scope-triage).
3. Before integrating, generate a change preview with [`spec-preview`](../../spec-preview/SKILL.md) `delta` and wait for user confirmation per [preview gate](../../git-rebase-main/references/closeout.md#preview-gate).

Reply in three sections: what changed, how it was verified at the public entrypoint, and change preview coordinates with confirmation status.
