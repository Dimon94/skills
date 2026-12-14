# Live-Process Runtime Forensics

Deliver a cited diagnosis only — do not modify product code. Collect forensics from the running process instead of guessing from source; hand off to [`bug-fix.md`](bug-fix.md) or [`perf-issue.md`](perf-issue.md) only after confirming the Root Cause. For an existing profile or trace file, use [`trace-forensics.md`](trace-forensics.md) instead.

1. **Capture real signals on the failing surface.** Sample directly via project `verify-*`, browser CDP, or the target runtime profiler: CPU profile for pegged CPU, heap snapshot for steady memory growth, performance trace or CDP trace for UI jank/stutter. Done criteria: real capture artifacts at locatable paths.
2. **Reduce artifacts to the smoking gun.** Isolate the hot function, the retaining chain from leaked objects to GC roots, or the loop firing with no input. Per `principle-guard-the-context-window`, delegate large capture files to a Read-Only Subagent and keep only reduced findings and evidence coordinates in the main thread. Done criteria: a falsifiable candidate mechanism.
3. **Prove the mechanism before trusting the conclusion.** Verify the hypothesis cheaply on the live process (e.g., lightweight instrumentation via CDP eval, or a live probe/temporary observation without reload) to confirm this exact path is the trigger. Done criteria: runtime evidence confirming or refuting the hypothesis.
4. **Attribute back to source.** Map hot frames, retaining chains, or scheduling sources to exact file, symbol, and allocation/scheduling line numbers. Done criteria: every key finding carries exact source coordinates.
5. **Hand off to the fix entrypoint.** Do not apply drive-by fixes without request; hand off with evidence to [`bug-fix.md`](bug-fix.md) or [`perf-issue.md`](perf-issue.md).

Reply with five items: signals captured; reduced findings; how the mechanism was proven; source coordinates (file, symbol, line); capture artifact paths.
