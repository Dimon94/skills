# Scenario Delivery Contract: Spec to Full Acceptance

Using [S1's Spec](stop-turn/spec.md) as an example: the requirement author defines expectations in the Spec; `to-tickets` assigns `T1, R1` to [TURN-1](stop-turn/ticket.md); the Tech Lead fills in the Dispatch Contract from the target project baseline; Developers return per-slice check results; and the Tech Lead collects all slices and verifies the integrated result against the original scenarios.

## Planning Artifacts (A02)

| Location | Handoff Content |
| --- | --- |
| Spec / Business Flow | Defines T and R. Implementation Decisions owns `Interface`, `Ensures`, and Module ownership. |
| Spec / Testing Decisions | Scenario table columns: `id, covers, given, when, then, source, seam`. `id` is unique within the Spec; `covers` lists related T/R; `source` points to the independent authority defining that expectation. |
| Ticket heading and metadata block | `## <id>: <title>`. Keep the tracker id after publishing. `Parent`, `Repo`, `Kind`, `Owns`, `Respects`, `Stories`, `Modules`, and `Blocked by` stay before the first `###`. Each T/R is `Owns`-assigned to one behavior ticket that implements it; `Respects` records rules that must be honored. |
| Ticket / What to build | `Scenarios:` references parent Spec scenario ids; `Interface:` and `Ensures:` point to the originating decision and may excerpt short signatures and guarantees affecting this ticket. State allowed business delta and scope boundaries. |
| Ticket / Acceptance criteria | Each item names its scenario and T/R, specifying who executes what from which entry point, all observable outcomes, and the verification entry point. `Prereq check` stays in its original position. |

When a structural ticket or Contract Ticket genuinely has no behavioral scenarios, write `Scenarios: N/A (<reason>)`, and specify the behavior-preserving entry point or frozen signature to invoke in acceptance criteria. Behavior tickets must trace back to original scenarios. Legacy tickets lacking a `Scenarios:` field are read back by their original id, `Kind`, ownership, and dependencies; claimed tickets continue under their original contract. Legacy readback still outputs the original dependency graph while flagging ownership violations under current rules. Before new dispatch, the ticket splitter moves any T/R mistakenly placed on a Contract Ticket, structural ticket, or spike onto a behavior ticket while keeping required `Respects`. If `prepare` encounters an invalid `Kind`, duplicate field, or ownership conflict directly, it returns `MissingDecision` under the original ticket ID. The Tech Lead fills site details; changing business expectations must go back to the Spec's requirement author.

```ts
type Scenario = { id: string; covers: string[]; given: string; when: string; then: string; source: string; seam: string };
type Ticket = { id: string; body: string }; // persistent tracker id and read-back Markdown body
```

Planning checkers reuse `[rule, message][]` from [checkSpec(text)](../../to-mmf/scripts/check-mmf.js) and `[level, rule, message][]` from [checkTickets(spec, tickets)](../scripts/check-tickets.js). Semantic reconciliation compares ticket expectations item by item against original scenarios. The [broken ticket that dropped result readback](stop-turn/ticket-missing-result.md) differs from the valid ticket only in its acceptance sentence; even with complete IDs and ownership, TURN-1 must be returned.

## Execution Artifacts (A03)

```ts
type Revision = string; // pinned commit in target repo
type Brief = {
  ticket: string; slice_id: string; scenarios: string[]; base: Revision;
  title: string; goal: string; owns: string[]; writable: string[]; read_first: string[];
  check: string[]; expected: string; exclusions: string[];
};
type Decision = { field: string; reason: string; owner: string };
type MissingDecision = { ticket: string; missing: Decision[] };
type Site = {
  slices: Omit<Brief, 'ticket' | 'base'>[];
  decisions?: Decision[];
  dependencies?: { ticket: string; commit: Revision }[];
};
declare function prepare(ticket: Ticket, scenarios: Scenario[], base: Revision, site?: Site): Brief[] | MissingDecision;
```

`delegate-ticket` handles semantic reconciliation, precedent lookup, and populating `site`. `prepare` parses `Blocked by` from the original ticket. `None` (no blockers) can be prepared immediately. For named prerequisite tickets, the lead reads back their completion evidence and places each ticket ID and landed delivery commit into `site.dependencies`; the script verifies every commit is in `base`'s ancestry. `Unknown (<reason>)`, missing dependency evidence, or missing site drafts all return `MissingDecision` under the original ticket ID.

`ticket + slice_id` identifies one slice within a ticket. `scenarios` references original scenarios; `owns` expresses the subset of parent-ticket T/R assigned to this slice. The goals and expectations across slices must cover the whole ticket. `writable` and `read_first` are paths relative to the target repo root. A `writable` entry may also be a directory ending with `/` covering all files beneath it for new files whose exact names cannot be fixed pre-dispatch; entries within the same ticket must not overlap. `check` is a command argv array whose first element is the executable; `expected` states the outcome to observe from that command. The Tech Lead coordinates shared writes and dispatches independent files in the same wave. Upon receiving missing items, obtain decisions from the original owner and re-prepare the contract with the original ticket ID and scenarios.

```ts
type GapKind = 'dirty' | 'stale' | 'tampered' | 'missing-slice' | 'unlanded'
  | 'unbound' | 'not-run' | 'failed' | 'claim-mismatch' | 'no-readback' | 'gate';
type Gap = { kind: GapKind; head?: Revision; scenario?: string; slice?: string;
  expected?: string; actual?: string; rerun: string[] };
type SliceEvidence = {
  ticket: string; slice_id: string; scenarios: string[]; base: Revision;
  commit: Revision | null; check: string[]; observed: string; gaps: Gap[];
};
type Run = { base: Revision; check: string[]; ok: boolean; observed: string };
type SliceRecord = { run?: Run; gaps?: Gap[] };
type Effect = 'local' | 'external';
type ReuseDeclaration = { files: string[]; tools: string[] };
type ReuseMode = 'off' | 'reuse' | 'cold';
type MissReason = 'off' | 'cold' | 'external' | 'undeclared' | 'unknown-key'
  | 'absent' | 'corrupt' | 'poisoned' | 'quarantined' | 'guard-unknown';
type ScenarioCheck = {
  id: string; seam: string; expected: string; covers: string[];
  check: string[]; effect: Effect; sources: string[]; readback?: string[]; timeoutMs: number;
  reuse?: ReuseDeclaration;
};
type Dispatch = { mode: 'split'; briefs: Brief[] } | { mode: 'waived'; decision: string };
type Blob = string; // full Git blob object ID
type MmfPlan = {
  mmf: string; base: Revision; spec?: string; scenarios: Scenario[]; scenarioChecks: ScenarioCheck[];
  frozen: { sources: Record<string, Blob>; at: Revision };
  dispatch: Dispatch; evidence: SliceEvidence[];
};
type Case = { input: unknown; seen: unknown; ok: boolean };
type Observation = {
  id: string; head: Revision; planDigest: string; check: string[]; stdoutSha256: string;
} & (
  | { source: 'executed'; outcome: 'passed' | 'failed' | 'not-run';
      exit: number | null; cases: Case[]; durationMs: number }
  | { source: 'reused'; outcome: 'passed'; exit: 0; cases: Case[]; durationMs: number;
      entry: string; executedAt: string }
  | { source: 'readback'; locator: string; observed: string }
);
type Gate = {
  name: 'E2E' | 'ablation' | 'full' | 'Standards' | 'Spec' | 'Verifier';
  base: Revision; status: string; detail: string;
};
type Claim = (Run & { id: string }) | { id: string; head: Revision; locator: string; observed: string };
type MmfRecord = { observations?: (Claim | Observation)[]; gates?: Gate[]; gaps?: Gap[] };
type ColdComparison = { id: string } & (
  | { agree: null; guard: 'failed' }
  | { agree: null; fresh: 'incomplete'; guard: 'held' }
  | { agree: false; poison: 'failed'; guard: 'held' }
  | { agree: false; poison: 'written'; guard: 'held' | 'released' }
  | (({ agree: true } | { agree: null; entry: 'absent' | 'corrupt' }) &
      ({ guard: 'held' } | { guard: 'released'; stored?: 'stored' | 'skipped' | 'failed' }))
);
type MmfVerdict = {
  mmf: string; head: Revision; planDigest: string; verdict: 'pass' | 'return';
  scenarios: { id: string; expected: string; observation: Observation; evidence: string[] }[];
  checks: { name: Gate['name']; status: string; source: 'receipt' }[]; gaps: Gap[];
  reuse?: { mode: 'reuse' | 'cold'; hits: string[]; misses: { id: string; reason: MissReason }[];
    estimatedSavedMs: number; cold: ColdComparison[] };
};
declare function implement(input: Brief, record?: SliceRecord): SliceEvidence;
declare function implement(input: MmfPlan, record?: MmfRecord, options?: { reuse: ReuseMode }): MmfVerdict;
```

### Freeze and Handback

1. Before collecting observations, the Tech Lead binds one unique check per original scenario, copying `id`, `seam`, full `covers`, and `then` (stored in `expected`), and approving the command argv array, positive integer `timeoutMs`, and repo-relative oracle source paths. Use `local` for local checks safe to rerun; use `external` for checks with external side effects and separately approve a read-only `readback`. Accept frozen plans only from trusted sources: exported copies isolate the worktree but cannot restrict OS permissions of executed commands.
2. Record the freeze commit in `frozen.at`. Each check's `sources` must list at least one oracle source and must include the entry script actually invoked by local `check` or external `readback`. The approver must also list all oracles loaded indirectly by inline code or wrapper commands. Resolve each file's blob via `git rev-parse <freeze-commit>:<path>` and store it by path in `frozen.sources`. An empty list, omitted entry script, or missing blob returns `tampered` without running scenario commands. Store the full list returned by `prepare` in `{mode: 'split', briefs}`. When the MMF thread implements without child tickets (the default), use `{mode: 'waived', decision: '<single-lane note>'}` with an empty `evidence` array; no confirmation is needed. `waived` is kept as the stored value for existing plans.
3. Developers execute slice-level commands on their delivery commit and write the current HEAD, command, result, and actual readback into `record.run`. In a slice receipt, `base` is the dispatch baseline and `commit` is the delivery commit. The Tech Lead collects `evidence`, writes the candidate integration commit into `MmfPlan.base`, and keeps the frozen fields intact.
4. From the target repo root, pass the plan and gate receipts to `implement`. Every gate requires a `pass` receipt and `detail` bound to the integration commit. `E2E` and `ablation` allow `n/a` with rationale. For single-backbone MMF closeout, supply `Verifier` (instead of legacy `Standards` + `Spec`): `Verifier` may be `n/a` when deterministic gates are green and no [code-review Section 1.6](../../code-review/SKILL.md#1-deterministic-gate-and-risk-triage-zero-llm) risk trigger fires, using `deterministic-only | <deterministic-gates-run> | <no-risk-trigger-observation>` in `detail` (paired with `verifierExemption: {kind: "deterministic-only", reason}` in `autopilot`); otherwise `Verifier` requires `pass` with **Verifiable Attestation**. Under legacy two-axis closeout (`docs-only`), `Standards` may be `n/a` per [code-review high-risk surface probe](../../code-review/SKILL.md#2-independent-parent-vs-head-differential-verification): put `code-review: no-risk | <review-scope> | <observation-confirming-no-applicable-risk>` or `code-review: covered(<comma-separated-risks>) | <mechanical-check-or-formal-verification-coordinates> | <coverage-result>` in `detail`. Allowed risk tags: `permissions`, `data-exposure`, `persistent-state`, `external-contract`. When the user explicitly requests OCR native or any risk lacks coverage, `Standards` must be reviewed. Pre-review also checks the independent Standards Review lane on the same head, whose `skipped` reason must match the same exemption condition and risk set. All these checks appear with `source: 'receipt'` in the verdict.

### Evidence Collection and Verdict

`implement` first checks HEAD, workspace cleanliness, and pre-/post-freeze oracle sources, then verifies each contract's unique receipt, changed-file scope, and commit by `ticket + slice_id`. Fast-forwards and merges check ancestry; rewritten commits verify patch paths, modes, and before/after hunks one by one. If any precondition fails, return immediately with zero scenario commands executed.

By default, each check extracts an isolated copy via `git archive` and `tar` and runs once from that copy's root with only `PATH` in the environment. Local checks run `check`; external checks run only `readback` and record that readback command in `observation.check`. No command belonging to an external operation in the plan may double as a local check or readback. Each check writes one JSON object on the final line of stdout. Example external readback:

```json
{"scenario":"S1","cases":[{"input":42,"seen":{"locator":"turn/42","observed":"stopped"},"ok":true}]}
```

- `scenario` must match the scenario id; every case returns `input`, `seen`, and boolean `ok`. Valid reports record failures and actual readbacks per case; success requires all cases passing and exit code 0.
- Each command runs in its own process group with a combined stdout + stderr cap of 1 MiB (1,048,576 bytes). On timeout or output overflow, terminate the entire process group before deleting the temporary copy. Failure to start, timeout, output overflow, protocol error, or zero cases records `not-run` for local checks, or `no-readback` when an external readback fails to obtain a valid readback.
- Every case's `seen` in an external readback must provide the same non-empty `locator` and `observed` pair. Missing independent readback command, unexecuted readback, or invalid readback all record `no-readback`. When no observation exists, return gaps only. `stdoutSha256` hashes full stdout.
- `record.observations` is optional. Claims are used for comparison only: local `Run.observed` holds trimmed stdout; external holds readback locator and content. Mismatches record `claim-mismatch`; passing a partial command as a full scenario records `unbound`. Every real observation is bound to the verdict's `head` and `planDigest`. The digest computes a canonical SHA-256 over scenario checks (including readbacks), the oracle source blob map, and the dispatch manifest, preserving command argv order. Changing either commit or plan triggers re-execution; HEAD changing after execution records `stale`.
- `pass` is returned only when `gaps` is empty. On `return`, handle by `kind` and inspect `scenarios[].evidence` for associated slices and commits. Each gap identifies the tested commit and rerun command (`[]` if none).

[prepare](../../delegate-ticket/scripts/prepare.js) and [implement](../../implement/scripts/implement.js) export CommonJS functions of the same name and also support Node CLI invocation from the target repo root. The CLI reads one JSON object from stdin and writes the result JSON to stdout. Exit 0 on pass, exit 1 on gaps/missing items, and exit 2 takes precedence when cold-run guard writes fail (see below).

| CLI | Stdin | Output |
| --- | --- | --- |
| `node <delegate-ticket>/scripts/prepare.js` | `{ticket, scenarios, base, site}` | `Brief[]` or `MissingDecision` |
| `node <implement>/scripts/implement.js` | `{input: brief, record: {run, gaps}}` | `SliceEvidence` |
| `node <implement>/scripts/implement.js [--reuse \| --cold]` | `{input: plan, record: {observations, gates, gaps}}` | `MmfVerdict` |

### Reuse and Re-Verification on the Same Commit

Default `off` neither reads nor writes the evidence store and omits `reuse` from the verdict. Enable reuse only for local checks with all inputs declared and no external side effects. When freezing the plan, copy the published `Preview: v<N> sha256:<plan-hex> spec-sha256:<spec-hex>` dual-lock line (or `elastic:<sha256>` / `UI: confirmed <ref> sha256:<64-hex>` for AEL thin MMFs and Elastic Specs) verbatim into `spec`. List absolute paths of out-of-repo files in `reuse.files` and dependent tools in `reuse.tools` (the first command executable is included automatically). Explicit empty lists must still be written as `{"files":[],"tools":[]}`. The approver is responsible for confirming that undeclared inputs (network, clock, RNG, `HOME`, etc.) do not affect the result. The verifier checks lock-line syntax only and makes no network calls.

- `--reuse` clears the standard gates first, then verifies the evidence key, execution identity, and cases parsed from stdout item by item. Only a matching-key, complete, unquarantined, unpoisoned local passing entry hits. Misses execute normally; missing declarations or lock lines, unresolvable dependencies, failures, not-run outcomes, and external readbacks are never stored. Claims remain comparison-only, and HEAD plus receipts are still re-read after execution.
- On a hit, `source=reused`, `entry` is the original entry digest, `executedAt` is the original storage timestamp, and `durationMs` is this run's key-computation and verification time. `estimatedSavedMs` equals the sum of hit entries' original runtimes minus verification time (may be negative). Measure full-round wall-clock time separately.
- `--cold` places a quarantine guard on every reusable key before running, then compares the full report verdict and per-case results afterward. On divergence, permanently poison the key before releasing the quarantine. On agreement or no comparable entry, release the quarantine and recheck storage conditions. `guard=held` means quarantine remains active—other processes neither clear nor expire it, and changing commits changes the key. Poisoning, unreadable guard state, or active quarantine all prevent cache hits.
- When `guard=failed` or `poison=failed`, the CLI exits 2 even if the fresh run passed. Fix write permissions on the Git common directory and rerun `--cold`. Failed poison writes retain the quarantine. If quarantine cannot be created, run fresh without comparing or storing; other worktrees may still hit stale entries, so callers must inspect the exit code.

Verify with `node --test skills/implement/tests/*.test.js`. Benchmark full-round cold vs. reuse wall-clock time separately with `node skills/implement/tests/benchmark.cjs`.

## Running the Shared Example

1. From this repo root, run `node skills/to-mmf/scripts/check-mmf.js --require-scenarios skills/to-tickets/references/stop-turn/spec.md`, then `node skills/to-tickets/scripts/check-tickets.js --require-scenarios skills/to-tickets/references/stop-turn/spec.md skills/to-tickets/references/stop-turn/ticket.md`. Expected: `ok`, Wave 1 `TURN-1`. Legacy regression suite: `node --test skills/to-mmf/tests/check-mmf.test.js skills/to-tickets/tests/check-tickets.test.js`.
2. Use the directory containing [the example project's public entry point](stop-turn/example/turn.js) as the target repo root. `require('./skills/to-tickets/references/stop-turn/briefs.cjs')()` loads three `site.slices` drafts from this repo. Call `prepare(ticket, scenarios, base, {slices})` with an actual commit from the example repo: `single` yields one contract, `split` yields two with the same ticket and scenarios, and `missingResult` checks status in both slices so even collecting both still misses R1. Run `node skills/to-tickets/references/stop-turn/verify-contract.cjs`; expected output includes `TURN-1 / S1 ok`. Add `--json` to get a full dispatch input sample from `prepareInput`. `bad`, `verdict`, and `comparisons` show actual verdicts and gaps for the broken integration, fixed version, and control groups. `base` belongs to the temporary example repo—replace with the target repo's commit and adjust file paths and commands for real sites. The example verifies slice delivery and same-Seam scenario observation using real Git and child processes; the weak-ticket case feeds human-reconciled omissions to verify gap return; gates and two-axis reviews use mock receipts.
3. From the example repo root, run `node check.cjs status` and `node check.cjs results`: before implementation they fail at `running` and empty results respectively. Two Developers can independently edit only `status.js` or `results.js` and rerun their slice command. Full-ticket `node check.cjs all` reads back the first segment, alternate text, two segments, and repeated segments, verifying status, order, and repeat count. Reports use scenario IDs S1 (full ticket), S2 (results), and S3 (status); slice IDs `state` and `results` identify Dispatch Contracts only.
4. From this repo root, run `node skills/to-tickets/references/stop-turn/verify-contract.cjs --json` and inspect `ablation` on the same broken commit and plan. Real verification returns `return`. Only after removing real execution in a temporary copy does a positive claim return `pass`, while a negative claim still returns `return`, with zero scenario commands executed across both claim comparisons.
