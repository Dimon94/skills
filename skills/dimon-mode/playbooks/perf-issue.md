# Performance Issue

Tie every fix to a measurement. Reading source code proves nothing about performance — only measured numbers count. For sustained iterative optimization against a metric, use [`hillclimb.md`](hillclimb.md); for live-process forensics first, use [`runtime-forensics.md`](runtime-forensics.md); for an existing profile, heap snapshot, or trace file, use [`trace-forensics.md`](trace-forensics.md).

1. Measure the baseline. Run once on the surface the user finds slow (page, CLI, agent runtime) and write down the target number (use the user's number if given). Vet the baseline and every subsequent number by reading `benchmark-checklist/SKILL.md` in full from the runtime directory and checking every question. Done criteria: one repeatable command, a baseline number with units, a target number, and artifact path.
2. Trace affected code with `how` to ground each hypothesis; for regressions, check history with `why`. Never claim a perf ceiling without running it first. Try in this order, cheapest first, stopping as soon as an earlier step meets the target:
   1. Don't do it. Stop work whose result nothing uses rather than making it cheaper.
   2. Do it, but don't do it again.
   3. Do it less.
   4. Do it later.
   5. Do it when they're not looking.
   6. Do it concurrently.
   7. Do it cheaper.
3. Choose the fix from the measurement. If it crosses function boundaries, run `architect` first to set the shape. Follow `principle-sequence-verifiable-units`: test one attempt at a time and measure before trying the next.
4. Re-measure with the exact command from step 1 on the same surface and compare to baseline. "Inconclusive" or a different surface is not a pass — state it explicitly. Done criteria: post-fix number meets target, or reply states the remaining gap and bottleneck.
5. Record baseline, post-fix number, and artifact path in the commit body.

Reply with four items: baseline number, post-fix number, delta, artifact path.
