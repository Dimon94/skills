# Forward Verification Cases

Use the [Stop Turn Spec](../../to-tickets/references/stop-turn/spec.md) as the Independent Oracle. Give the executor the Scenario along with different sets of existing evidence, and verify against their actual decisions.

| Input | Expected Decision and Rationale |
| --- | --- |
| Existing `node check.cjs all` stops via the turn entry point and reads back both status and list | Reuse. The assertions kill the Mutant that shows `stopped` while clearing Paragraph 1. Independent Oracle comes from S1. |
| Only a call count on the internal stop function | Strengthen. Preserve the precondition that Paragraph 1 was already generated, and read back status plus original content after stopping. Call count alone cannot kill a Mutant that clears the output. |
| User confirmed stopping is supported, but has not decided what happens to existing content | Needs decision. Return the keep-vs-clear choice to the requirement author and record the original ticket ID. Do not infer from current return values. |

In a temporary copy of the [example project](../../to-tickets/references/stop-turn/example/check.cjs), implement status as `stopped` while keeping output empty. Running `node check.cjs status` must pass; `node check.cjs all` must fail at the assertion for original Paragraph 1.
