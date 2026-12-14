---
name: research
description: 面向一手信源开展只读调研并仅在会话内返回带引用结论；禁止向代码仓写入静态调研文档，仅允许将去项目语境的永久原子笔记（Evergreen Note）写入统一 Obsidian 知识库。
---

# Research

Investigate a question against high-trust primary sources in a fresh Read-Only Subagent, without polluting target code repositories with static prose that causes Context Poisoning or Context Clash.

## Hard Boundaries

- **Never write static research files into any code repository.** Do not create or edit `docs/research/`, `research/`, or any standalone Markdown research dump inside a project repo. Raw research findings stay ephemeral in the current session context (Literature Note).
- **Never hardcode machine-local paths.** Resolve the unified Obsidian vault dynamically at runtime through the host's configured Obsidian/wiki skill (such as `wiki-ingest` or `obsidian-markdown`) or user-provided vault config. If no vault is configured in the current environment, keep findings session-only and say so.
- **Obsidian accepts Evergreen Notes only.** Do not dump project decisions, brand names, schedules, tickets, meeting minutes, or volatile vendor facts into Obsidian.

## Steps

1. **Dispatch Read-Only Investigation**: Start a fresh Read-Only Subagent (or investigate directly when subagents are unavailable) against **primary sources only**—official documentation, source code, RFCs, specs, and first-party APIs. Follow every claim back to the owning source and record exact URLs or file coordinates.
2. **Return Session-Scoped Findings**: Deliver a concise, cited answer directly in the conversation (and link to the live Linear Issue only if the user explicitly asks to record an external product constraint).
3. **Evaluate the Obsidian Promotion Gate** (optional—run only when the investigation uncovered durable, cross-project knowledge worth keeping):
   Pass **all 4 criteria** below before writing anything to Obsidian; if any criterion fails, stop and keep the findings session-only:
   - **Atomic & Concept-Oriented**: Captures one reusable concept, mechanism, or architectural pattern—not a multi-topic summary or chronological log.
   - **Project-Agnostic**: Contains zero project-specific brand names, repo paths, ticket IDs, release schedules, or one-off product decisions.
   - **Temporally Stable**: Distills durable principles or mechanisms rather than volatile facts (API pricing tables, temporary quotas, version-pinned SDK quirks, or point-in-time benchmarks).
   - **Deduplicated**: Searches existing notes in the unified Obsidian vault first; merges into or updates an existing concept note instead of creating a parallel duplicate.
4. **Promote via Host Obsidian Entrypoint**: When all 4 criteria pass, write or update the **Evergreen Note** using the host's configured Obsidian/wiki skill (`wiki-ingest` / `obsidian-markdown`) with source citations.

## Done Criteria

- Every factual claim cites a verified primary source (or is marked `Unknown`).
- Zero files were created or modified under the target code repository.
- Any note written to Obsidian passed all 4 Evergreen Note Promotion Gate criteria and contains no hardcoded local paths or project ephemera.
