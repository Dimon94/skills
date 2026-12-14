# Replicate a Reference Product

When the user names a reference product ("learn from X", "compare against X's code", "like X"), its implementation is the source of expectations. Read it before designing.

1. Locate the source. Search locally first for a clone of the reference product: pointers in project `AGENTS.md`, user-provided paths, local source directories. Use it if found without asking; ask only after stating where you searched.
2. Trace the matching flow. Use `how` in the reference source to trace the same user action: entrypoint, state, data shape, timing, caching and preloading, failure handling. Record file coordinates.
3. List differences. Compare item by item against the same flow in this project across three columns: copy as-is, adapt for project constraints (name the constraint), and skip (state rationale). When the user asks for a 1:1 replica, every "skip" item requires user sign-off.
4. Implement the differences without rewriting already-aligned parts. Fix defects per `playbooks/bug-fix.md`.
5. Side-by-side verification on the same surface: run the same user action in both the reference product and this project, comparing observable behavior and latency. If you only read source without running, write `Unknown`.

Reply with: how the reference product does it (with source coordinates); where this project differs; what was copied vs. adapted; side-by-side verification results.
