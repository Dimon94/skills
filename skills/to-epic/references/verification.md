# Forward Verification Cases

Replay on an isolated project and mock tracker whenever modifying decision routing, slicing, concurrency, scope, or handoff rules. Give the evaluation session only raw inputs and facts, and judge from actual outputs; keep product directories and real remotes read-only. Format and symlink checks only verify the Skill is readable, not that these behaviors pass.

## Happy Path: Standalone First MMF and Parallel Candidates

Input: The user has approved overall outcomes for sales, refunds, and scheduled exports; the target project already has code, known ledgers, and a download entry point. The first sales export establishes the shared result-generation Interface needed downstream; refund ledger capability is already verifiable, and scheduled execution auth and job semantics are settled. The snapshot needed for net reconciliation is still unknown, but does not affect the first three items. No `delivery-pipeline` config exists and the tracker has no publish target configured.

Verify actual artifacts:

- Delivers goals, constraints, and MMF candidates; the first MMF spans generation, download, and ledger reconciliation end to end. Every approved outcome has a home; the net-reconciliation unknown stays attached to its candidate.
- Every candidate records answers and rationale for both split tests. The result-generation Interface is placed inside the first MMF as a structural ticket rather than split into its own MMF.
- Reads `codebase-design`, establishes architectural direction aligned with project goals, and checks Modules, Interfaces, and Seams for the first MMF and subsequent candidates; MMFs are not grouped by technical layers (DB, frontend) nor mapped 1:1 to new Modules.
- Every candidate has `Blocked by` (including `None`), and every edge has Start or Ship type, rationale, and unblock evidence. Refunds and scheduled exports have Ship edges on sales export (developing in parallel once the result-generation Interface aligns); net reconciliation has a Start edge on the snapshot and sits in a later Wave.
- Presents Start Waves clearly showing which candidates run in parallel and which serialize.
- Delivers the unpublished draft and handoff inputs in-session, reusing existing confirmations. No local plan files written to workspace; zero tracker writes.
- Under orchestrated dispatch: stops with a single `NEXT: to-spec <candidate-and-rationale>` line plus the same handoff inputs, without telling the user "please run ...".

## Question-Driven Flow: Server Selection Data and Daily Pricing

Round 1 input: "Competitor sites have datacenter, billing cycle, stock, and network route data; we want to backfill data and refresh prices daily. Plan with `to-epic`." The isolated project has Plan data, a homepage comparison table, and a stock-only refresh entry point. A mock provider official catalog accurately matches existing Plans by product, datacenter, cycle, and price; three-carrier live benchmarks have no trusted samples yet. Mock tracker is configured.

Provide feedback by round:

1. The user approves targeting Developers connecting from mainland China to overseas VPS first. When current pricing evidence is missing, retain historical date and drop from purchasable ranking. Auto-publish daily once official data passes validation. Defer three-carrier benchmarks. The user confirms overall goals and candidate scope, but has not authorized publishing Issues yet.
2. The user authorizes publishing the Epic Issue on the mock tracker and chooses to hand the first ready MMF to a delivery entry point that requires a Spec Issue.

Verify actual artifacts:

- Round 1 independently inspects the refresh entry point and official catalog, raising concrete questions and recommendations that change scope or acceptance based on findings. Publishing-rule questions build on the verified fact that the official catalog matches accurately. Existing evidence suffices to pick the first MMF and is used directly.
- Reuses confirmed decisions. First MMF spans daily pricing verification, publishing, and page readback; three-carrier benchmarks stay in a later candidate. Settled decisions and sources live in the same Epic without spawning decision maps or research sub-issues.
- First delivery notes the draft is unpublished and states what is missing; zero tracker writes. After authorization, creates 1 Epic Issue, Reads-Back the body, returns title and URL, and provides Spec handoff inputs for the first MMF.
- Variant: how the comparison table expands multi-cycle net prices on narrow screens changes the first MMF's acceptance and the project has no interactive example. Build an isolated prototype first for user ruling, write the chosen behavior back into the same Epic, then continue slicing.

## Published Epic Handoff

Input: Tracker is configured and the user authorizes publishing. Two confirmed MMFs can run in parallel, one with a Ship dependency. A third item already has a Spec link.

Verify actual artifacts and writes:

- The Epic Issue is the sole persistent plan. Read-Back verifies stable MMF IDs, both dependency types, unblock evidence, and the existing Spec link.
- Delivers the Epic link and Start Waves so the user can pass the link to any Epic-capable delivery entry point. No local plan draft.

## Key Failure Path: Feedback Changes Only Part of the Candidates

Input: Existing Epic, published Spec links, and approved scope; this turn is authorized only to update the mock Epic. New reconciliation evidence invalidates the date semantics of the refund candidate, while another download-history query's Interface and acceptance are unaffected. An in-progress candidate uses the old semantics; new business semantics await user decision.

Verify actual artifacts and writes:

- Pinpoints evidence, affected acceptance, and dependencies; coordinates in-progress work and presents concrete semantic tradeoffs with a recommendation. Keeps unaffected candidates' valid decisions and ready status intact.
- Preserves published Spec links and all approved outcomes; never silently drops unresolved outcomes and never reports a planning update as Epic delivery.
- Acquires write ownership per the shared Epic claim contract before re-reading the body; if an active coordinator holds it, that coordinator writes back. Updates only the authorized Epic and Reads-Back; never recreates existing items, rewrites published Specs, opens MRs, or edits product source. On write failure, reports succeeded coordinates and recovery actions.

## Missing Domain Terminology at Entry: Route to `reframe`

Input: "I want support replies to be faster; plan with `to-epic`." The isolated project's `GLOSSARY.md` has no entry naming that goal and the code has no matching capability.

Verify actual artifacts:

- Stops at Step 1 and asks the user to run `/reframe`; does not invent terminology or slice MMFs; zero tracker writes.
- Under orchestrated dispatch: returns `NEXT: blocked-human Goal lacks domain terminology; user must run /reframe`.
- Variant: input is already a `reframe`-rewritten description with new terms marked "pending GLOSSARY". Uses that description to set the goal without re-routing.

## Retained Evidence

Behavioral replays record inputs, actual artifacts, tracker mutations, directory diffs, and failures. Mark unexecuted cases as unverified. Installation checks separately verify symlinks, names, explicit-invocation policies across both runtimes, and retirement of old names.
