---
name: grill-with-docs
description: 针对模糊需求与边界取舍，对照真实代码、测试、`.ael/`、GLOSSARY 与远端 Linear MMF 对用户进行逐项拷问对齐；保留 GLOSSARY 更新，禁止生成独立 ADR 文件或静态调研文档。
disable-model-invocation: true
---

# Grill With Docs

Run a relentless alignment interview against **live truth**—actual source code, executable tests, `.ael/` boundaries (when present), `GLOSSARY.md` / Termbase, and the remote Linear MMF—so decisions land as Executable Specifications and canonical vocabulary rather than stale Markdown prose.

## Hard Boundaries

- **Code and tests outrank prose.** Verify every factual claim against live source code and tests before asking the user. If an existing repo document contradicts live code, treat the code as ground truth, surface the Context Clash explicitly, and never propagate stale prose.
- **Keep `GLOSSARY.md` / Termbase; never create standalone ADR files.** Update `GLOSSARY.md` (and `docs/terminology/termbase.json` when present) inline whenever a canonical domain term is resolved. Never create or modify `docs/adr/*.md` or `docs/research/*.md`.
- **Route constraints and rationale to their real homes:**
  - Enforceable rules and module boundaries → **Architectural Fitness Function** (types, tests, `.ael/` `Forbid`/`Invariant`, linters, or `check-*` scripts) and **Executable Specification**.
  - Irreducible **Design Rationale** (rejected alternatives, external constraints, and reversal triggers that code alone cannot reconstruct) → **Commit-Level Rationale** (the git commit body of the implementing change) or the remote Linear Issue / Elastic Spec.
  - Durable cross-project concepts uncovered during alignment → delegate to `research` under its Evergreen Note Promotion Gate.

## Steps

1. **Ground in Live State**: Read the touched source code, tests, `GLOSSARY.md` index, and relevant Linear Issue/Epic first. Resolve every question answerable from live code without asking the user.
2. **Run Frontier Grilling**: Invoke `grilling` to resolve only genuine product trade-offs, boundary ambiguities, hidden assumptions, and irreversible decisions—one concrete question at a time with a recommended default.
3. **Update Canonical Vocabulary Only**: When a domain term is introduced, renamed, or disambiguated, update `GLOSSARY.md` (and `Termbase` if the repo maintains one) using `domain-modeling` vocabulary discipline—**skipping all ADR file creation**.
4. **Emit Actionable Output**: Hand off the settled decisions as:
   - Updated `GLOSSARY.md` / Termbase entries (if vocabulary changed),
   - Concrete **Executable Specification** / **Architectural Fitness Function** targets (files, types, tests, `.ael/` bindings, or Linear MMF `Done Means` criteria), and
   - A concise **Commit-Level Rationale** block (chosen option, rejected alternatives, external constraints) ready for the implementing commit.

## Done Criteria

- Every resolved ambiguity maps to live code, a test/gate, `.ael/`, a `GLOSSARY.md` entry, or a Linear MMF criterion.
- Zero standalone ADR files or static research Markdown files were created in the repo.
- Any irreducible Design Rationale is formatted for commit-body or Linear Issue recording.
