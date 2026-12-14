---
name: linear-archive-issues
description: 归档 Linear Issue。用户要求归档指定 Issue、批量归档已完成或已取消的 Issue，或核实程序化归档能力时使用；通过 GraphQL issueArchive 执行并回读 archivedAt。
---

# Archive Linear Issues

Archiving preserves issue history and workflow state. Archiving runs via the Linear GraphQL API; success is determined by the persisted `archivedAt` field.

## 1. Lock Targets

Read the caller project's tracker rules to confirm the workspace, team, project, and authorized issue set. Stay read-only if the user only asks to investigate capability.

Query each ticket's UUID, identifier, title, status, `archivedAt`, URL, and project via authorized Linear MCP or API. For batch requests, finish filtering and pagination first and pin targets to a UUID list; clarify before writing if the filter scope has material ambiguity.

Mark already-archived tickets as skipped. Only proceed to writes for remaining tickets covered by user authorization. Archiving does not replace acceptance; keep existing workflow states intact.

Done when: every UUID to write maps to an exact issue within user authorization, and the connected workspace is verified.

## 2. Select Interface and Credentials

Inspect the actual MCP tool schema first. If an explicit issue-archive tool exists, call it per its contract; having `save_issue`, `includeArchived`, or readable `archivedAt` does not imply archive-write support. When MCP exposes no archive tool, call `https://api.linear.app/graphql` directly.

GraphQL uses a Personal API Key placed directly in the `Authorization` header. Do not assume MCP OAuth credentials work for GraphQL. Report missing authorization on authentication failures.

Existing local Refresh credentials live in the macOS Keychain under service `refresh-linear-api-key` and the current login user's account. Read credentials strictly in-process and pass them only to Linear; keep logs, chat, repos, and temporary evidence sanitized.

**Default dual channel: verify targets and perform Read-Back via authorized MCP; execute only the archive mutation via the existing Key.** A GraphQL `read required` error only means the Key lacks read scope—it does not block the dual-channel flow and does not require adding Read scope or re-authorizing MCP.

The write Key must cover the target workspace and Team; a matching Keychain entry name or past success on another Team does not prove access here. Validate writes on one authorized target first, then perform independent Read-Back before continuing the batch. On `Entity not found: Issue`, re-query UUID, workspace, Team, and current archive state via MCP; if the target exists, record the write channel as inaccessible and keep Team scope as `Unknown`—never assert a specific Team is missing without proof. If it still fails, halt remaining writes and preserve the list without retrying the same request.

For credential recovery, check existing service/account entries and past success records first without reading or printing secret values. Only after confirming credentials are missing or lack permission and no existing channel works, state the exact missing capability—do not automatically ask to create a new Team-specific Key. If the user has already declined to provide a key, keep it as a pending item without asking again via another route.

When MCP can read the target but Key writes return `Entity not found`, inspect that Key's Team access under Linear `Security & access`. If the target Team is indeed omitted, explain which Team is missing and, with explicit approval, add only that Team while preserving existing Teams and permissions. After the user adjusts access, retry one authorized target with independent Read-Back, then resume the frozen list on success. Use settings UI only for Key scope management; execute issue archiving via GraphQL.

Done when: an archive credential works and an authorized read channel exists for targets and results.

## 3. Execute Archive

Process one verified UUID at a time. Run the command below only after verifying targets and write authorization, replacing the trailing UUID with the current target; never pass the Key on the command line.

```bash
python3 <this-skill-dir>/scripts/archive_issue.py ISSUE_UUID
```

The script reads credentials from the current user's `refresh-linear-api-key` Keychain entry; when explicitly configured, pass `--keychain-service` and `--keychain-account` to select another local entry. Verify its target scope first—never assume identically named entries across machines or accounts share authorization. Never pass secrets as arguments.

The script reports request outcomes only and never claims "archived": `request_accepted` still requires MCP Read-Back; `target_unavailable` requires re-checking target and write permissions; `read_scope_missing` routes reads to authorized MCP; `outcome_unknown`, `response_unverified`, and HTTP errors require Read-Back before deciding whether to retry. GraphQL `data: null` or coexisting errors and success fields must never crash or masquerade as success.

Omit `trash` from the archive call to preserve the boundary between archiving and deletion. Check GraphQL `errors` and `success` even on HTTP 200. After timeouts, connection drops, or anomalous responses, run Read-Back first and retry only if confirmed unarchived. On an unresolved batch failure, halt subsequent writes and preserve per-ticket results.

## 4. Read-Back and Deliver

Re-query UUID, identifier, status, `archivedAt`, and URL via the read channel chosen in step 2. Report a ticket as archived only when `archivedAt` is non-null and its workflow state matches pre-archive state; if only mutation success is observed, report "request accepted, archive unverified."

Deliver per-ticket results: archived, already archived, failed, or pending verification, with each issue URL. For failures, identify auth, permission, request error, or Read-Back gap and include what the user needs for the next step.

## Verification Anchors

- First-time credential use: verify workspace and target, archive one explicitly authorized ticket, and independently read back `archivedAt` and workflow state.
- Already-archived input: skip writing and report the original archive timestamp.
- Auth failure or uncertain response: never claim success; run Read-Back before choosing recovery.
- Capability check: inspect schema and authorization only; execute no mutations.

See [verification guide](references/verification.md) for diagnostic and rejection-test entrypoints. External permissions, network, and service availability cannot be guaranteed by this skill; archive completion is always governed by live Read-Back.

Empirical basis: GraphQL `issueArchive(id: String!, trash: Boolean)` supports manual archiving; absence of an MCP tool does not imply absence of the GraphQL API. UI auto-archive rules do not constrain this endpoint's capabilities.
