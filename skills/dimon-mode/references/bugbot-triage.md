# Automated Review Comment Triage (Bugbot Triage)

Read this file on demand when [`../playbooks/babysit.md`](../playbooks/babysit.md) handles Bugbot or automated code review comments. The goal is not to ignore automated comments by default, but to avoid treating every comment as a mandatory code change.

## Three-Bucket Classification

Classify each comment before acting:

- `fix`: points to a credible correctness, security, privacy, data loss, auth, billing, migration, idempotency, race, or production-behavior defect. Fix in the lowest owning PR, push, reply with the commit SHA, and resolve.
- `dismiss`: matches a recorded low-risk noise pattern, and current code or runtime output provides concrete counter-evidence. Reply with the brief rationale and resolve.
- `ask`: novel ambiguous issue, high severity, security/privacy/data-related, or unclear intent. Escalate to the human; do not guess.

When unsure, classify as `ask`. Missing a real data or security bug costs far more than asking one question.

## Default `ask` Boundaries

Never auto-dismiss these categories, even if skipped on past PRs:

- Security, privacy, auth, billing, data retention, and permission boundaries.
- High-severity issues.
- Migrations, schemas, idempotency, concurrency, and cross-system behavior.
- Tiny, clearly risk-reducing suggestions that preserve product intent (either `fix` directly or confirm with the human).

## Pattern Recording Format

Append newly stabilized patterns to this file using this schema:

```markdown
### <short pattern name>

- Confidence: candidate | recurring | strong
- Skip when: <conditions that must all hold>
- Do not skip when: <risk boundaries that must not be skipped>
- Example signal: <typical wording or code context>
- Source: <PR/comment coordinates or brief empirical evidence>
```

`candidate` (1–2 instances) → `recurring` (multiple verified skips) → `strong` (narrow boundary, repeatedly verified, low risk).

## Common Low-Risk Skip Patterns

### Intentional UI / Design-System Visual Changes

- Confidence: candidate
- Skip when: PR description, screenshots, design review, or adjacent code explicitly calls out the visual change, and the comment merely restates that a shared visual default changed.
- Do not skip when: points to accessibility, focus visibility, keyboard navigation, contrast, or unintended component API contract changes.
- Example signal: focus outline, button size, or spacing changes explicitly marked intentional by the owner.

### Exports or Helpers Consumed by Upper Stacked PRs

- Confidence: candidate
- Skip when: comment claims an export/component/file is unused, and the diff of an upper PR in the current stack verifiably references it.
- Do not skip when: current PR is not in a stack, the symbol is public API, or the upper reference cannot be verified.
- Example signal: "Exported symbol is never used", actually consumed by an upper stacked PR.

### Temporary Duplication During Parallel Migration

- Confidence: candidate
- Skip when: PR intentionally keeps minor duplication so old and new paths coexist in parallel, with the old path scheduled for removal or replacement.
- Do not skip when: duplicated logic touches security, billing, data access, API contracts, or a long-lived shared abstraction clearly reduces risk.
- Example signal: "Significant duplication / duplicated validation" where the PR explicitly marks the old path for deletion.

### Covered by Existing Framework or Shared Component Invariant

- Confidence: candidate
- Skip when: a shared component, framework contract, type Invariant, or single source of truth in the current diff or adjacent code explicitly enforces the constraint.
- Do not skip when: the Invariant is only a verbal assumption, not enforced, or can diverge across async/state boundaries.
- Example signal: inner popover lacks `max-height`, while the outer shared popover enforces viewport bounds.

### Non-Critical Cleanup Explicitly Deferred by Owner

- Confidence: candidate
- Skip when: PR owner explicitly recorded it as known follow-up cleanup, the current PR does not worsen behavior, and the area is non-critical.
- Do not skip when: no owner statement exists, product behavior is medium/high risk, or deferral merges a new regression.

### Self-Retracted Comments or Clear Rule False Positives

- Confidence: recurring
- Skip when: comment body or follow-up reply self-retracts/declares compliance, and local verification confirms the rule is satisfied.
- Do not skip when: a high-risk issue relies only on a verbal "false positive" without evidence.

## Field Calibration Rules

### Hand-Rolled Browser Native Behavior — Default `fix`

- Confidence: candidate
- Skip when: almost never. When using JS-positioned clones instead of native sticky, manually forwarding wheel/touch events, or simulating occlusion with mask/clip-path, logic-bug alerts have a very high hit rate.
- Do not skip when: involves event-forwarding gaps (`deltaMode`, edge scroll chaining, touch thresholds), hit-testing drift, or Observer vs. framework state races.

### Doc/Contract Test Drift Alerts — Run the Test Before Judging

- Confidence: candidate
- Skip when: never skip the verification step. When a PR contains tests locking doc or protocol wording and an alert claims "test drifted from doc", run that test at PR tip: red proves `fix`, green serves as `dismiss` counter-evidence. Earlier prose-editing rounds are the exact cause of such drift; do not rely on a "later rounds skew toward skip" intuition.

### Stale Security Alerts Already Fixed by Later Commits in the Same PR

- Confidence: candidate
- Skip when: security scan flagged missing auth or validation on an older commit, and current PR tip calls that gate before side effects with test coverage.
- Do not skip when: the check is a no-op for that principal, runs after side effects, or lacks test coverage for that principal.

### Do Not Blindly Widen Intentionally Narrow Error Branches

- Confidence: candidate
- Skip when: alert asks to widen a narrow error code (e.g., falling back to an alternate command only on `ENOENT`) into a catch-all retry, while the narrow condition distinguishes "dependency not installed" from "command execution failed"; blindly widening masks real auth/network/business errors behind the fallback path's error.
- Do not skip when: a sibling "binary unavailable" error code (e.g., `EACCES`) was missed, data loss or half-written state can occur, or the retry is idempotent and still surfaces the original error.
