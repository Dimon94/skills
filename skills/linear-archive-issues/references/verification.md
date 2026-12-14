# Archive Request Verification

Run from the repository root:

```bash
python3 -m unittest discover -s skills/linear-archive-issues/scripts -p 'test_*.py'
python3 skills/linear-archive-issues/scripts/archive_issue.py --help
git diff --check
```

`test_archive_issue.py` stubs responses at the HTTP transport boundary without touching Keychain or Linear. It verifies that a write-only Key submits a single mutation without `trash`; real `data:null + Entity not found` produces a recoverable diagnostic rather than an exception; missing Read scope does not demand a new Key; GraphQL `errors` take precedence over `success`, and non-boolean `success` fails; dropped responses trigger Read-Back only without automatic replay.

Live acceptance must run separately against an authorized target: MCP verifies workspace, Team, UUID, original status, and `archivedAt` → script sends one request → independent MCP Read-Back. Only after the write-only Key + MCP pair succeeds may remaining targets in the same scope proceed. Record per-ticket results and skip already-archived tickets; on recovery, read persisted state first and do not continue subsequent writes until failures are resolved. Synthetic passes do not prove real permissions, and past success on another Team does not prove write access on the current Team.
