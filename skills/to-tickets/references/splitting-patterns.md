# Splitting Patterns

Purpose: provide slicing patterns for behavior and structure tickets in `to-tickets` Step 3, and hiding techniques for [Exception Mode](release-per-ticket.md). Source summaries and links: [research notes](../../../docs/research/2026-10-20-vertical-slicing-heuristics.md).

## Meta-Pattern

Identify the core complexity, list its variations, then collapse variations into one complete path. That path becomes the first behavior ticket; each remaining variation becomes its own behavior ticket depending only on the Contract Ticket.

## Variation Patterns

Choose from SPIDR and Humanizing Work splitting patterns; stack multiple patterns on the same requirement as needed.

| Pattern | First Slice Takes | Subsequent Slices Add |
| --- | --- | --- |
| Paths / Business Rule Variations | Most common path, e.g., single payment method | Other paths, e.g., Apple Pay, refunds |
| Rules | Relaxed rules, e.g., skip inventory check | Add rules back one by one |
| Data / Data Variations | One data shape, e.g., CNY only | Other shapes/currencies |
| Interfaces / Data Entry Methods | Simplest UI or single client | Additional clients, richer input UX |
| Workflow Steps | End-to-end start and finish with hardcoded middle | Fill in intermediate steps one by one |
| Operations (CRUD) | One closed-loop pair, e.g., Create + Read | Remaining operations |
| Simple/Complex | "What is the simplest version?" | Add complex cases one by one |
| Defer Performance | Slow-but-correct version | Optimization slice (only if performance is not in this slice's acceptance contract) |
| Spike | Only when no other pattern resolves an unknown; output is an answer | Behavior slices cut from the answer |

CRUD tickets must let a human observe the write outcome. Workflow slices must connect start and end rather than building the middle first.

## Hiding Techniques

Under Exception Mode, incomplete work merges into `main` and deploys; use these techniques to control visibility or phase migrations. Default-mode tickets stay on the MMF's MR branch and need no hiding.

| Technique | Use When | Switch to Another Technique When | Closeout Slice |
| --- | --- | --- | --- |
| Release toggle | User-visible new feature built across multiple slices; toggle lives only until its milestone rolls out (1-2 weeks is a heuristic, not a gate) | Replacing internal implementation or changing an Interface | Flip toggle on, delete toggle and old path |
| Dark launch | New backend behavior needs load validation before exposure; enhances existing interaction | Feature requires user opt-in (use canary); call has irreversible side effects (charging, messaging) | Public release, delete dark-path switch |
| Branch by abstraction | Replacing an internal Module (library, storage, framework) with many callers taking multiple days | Few callers changeable in a single day | Delete old Adapter; consider deleting the seam if only one Adapter remains |
| Expand-contract | Backward-incompatible Interface or schema change requiring gradual caller migration | Single caller modifiable atomically | Delete old Interface or column once zero callers remain |

Combinations: use branch by abstraction for internal swaps; use expand-contract for Interface or schema changes; both keep user-visible behavior unchanged. Use release toggle for new user-visible features, layering dark launch when load validation is needed first.

Keep toggle checks in one place on the seam rather than scattered across callers. Slice expand-contract migrations by blast radius into batches, each blocked by the expand slice; the contract slice is blocked by all migration batches.
