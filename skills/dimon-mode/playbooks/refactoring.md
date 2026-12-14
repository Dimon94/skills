# Pure Refactoring (Behavior-Preserving)

You own the external behavior contract. **Structure changes; behavior does not.** This playbook covers focused-to-medium refactors (no new features, no drive-by requirement fixes); if refactoring exposes a real bug or missing feature, split it into a separate ticket and land the pure structural change first against the pinned contract. Route large cross-module overhauls to `/figure-it-out`.

1. **Pin the behavior contract first.** Trace the affected subsystem and lock existing observable behavior with a Characterization Test, snapshot, or equivalence harness before moving any structure. Type checks and lint are not behavior pins.
2. **Name the missing structure.** Identify what data shape the code is missing per `principle-model-the-domain`; leave clear, local boring code alone. Refactoring must eliminate branches or invalid states, never add hollow indirection.
3. **Define the target shape.** State target module boundaries, types, and call graph per `principle-foundational-thinking` and `principle-redesign-from-first-principles`; run `architect` first when crossing function boundaries.
4. **Subtract before adding.** Delete dead code, single-caller wrappers, and redundant checks per `principle-subtract-before-you-add` before introducing the new shape; keep only the minimal diff that reaches the target shape per `principle-laziness-protocol`, and revert speculative drive-by cleanups.
5. **Move in small behavior-preserving steps.** Keep behavior pins green at every step; when replacing an internal API, migrate every caller and delete the legacy API in the same wave per `principle-migrate-callers-then-delete-legacy-apis` with no compatibility shims. After renames, spot-check strings, docs, and back-references.
6. **Prove equivalence on the real artifact.** Prove behavior is unchanged on the real artifact per `principle-prove-it-works` (diff old vs. new outputs or replay a recorded baseline for larger refactors), not just "it compiles".
7. **Confirm reader load dropped.** Audit the diff per `principle-minimize-reader-load`; if reader load did not drop anywhere, revert.
8. **Sequence commits as verifiable units.** Order commits per `principle-sequence-verifiable-units` (subtraction → reshape → cleanup), keeping each step green before closeout.

Reply with: what structure changed; what pin locked behavior; equivalence proof; reader-load delta; what was kept and what was reverted (zero new behavior).
