---
name: best-practice-scout
description: "技术决策时找行业最佳实践 + 跨学科深刻洞见。用于选型、架构决策、未知领域问题；触发词「最佳实践」「业界怎么做」「有类似的吗」「best practice」「cross-domain」「跨学科启发」。"
---

# Best Practice Scout

Surface industry best practices and **vertically deep cross-domain insights** for technical decisions.

## Core Principles

Cross-domain mapping must never be analogy for analogy's sake—it must deliver **deep insight absent from this industry**:
1. Not shallow parallel analogy ("concurrency ≈ traffic"), but **vertical depth** (fine-grained mechanisms targeting a specific blind spot).
2. Must land on **executable detail** (algorithms, models, or decision trees—not slogans).
3. Must pinpoint the **blind spot of existing industry solutions** and explain what gap the cross-domain mechanism fills.

## Step 1. Local Context

Use `investigate` to understand where the problem sits in the codebase and its constraints.

**Done when**: You can state in one sentence "what problem is being solved and under what constraints."

## Step 2. Industry Practice & Blind-Spot Identification

Launch one or more `research` sub-agents (one agent per tech stack):

### Task
1. Search mainstream solutions for this problem in the current tech stack.
2. Prioritize official docs, production cases, and ADRs.
3. **Identify shared limitations**: What do all solutions assume? Which scenarios do none of them cover?

### Output
- 3–5 mainstream solutions with their trade-offs.
- **At least 1 concrete, verifiable blind spot.**

**Done when**: Every solution has a source and at least one trade-off; every blind spot is a **concrete, verifiable limitation** (never vague phrasing like "may not be flexible enough").

## Step 3. Cross-Domain Deep Dive (Targeting Blind Spots)

**After Step 2 finishes**, launch one or more `research` sub-agents for each identified blind spot (one agent per discipline/domain).

### Task
1. **Input**: One concrete blind spot.
2. **Search**: Which discipline has a mature framework, model, or algorithm **built specifically to handle this limitation**?
3. **Extract**: A transferable **concrete mechanism** (not "inspiration").

### Output
Every cross-domain proposal must include:
1. **Blind-spot pinpointing**: What shared limitation of industry solutions this targets.
2. **Deep mechanism**: The discipline's **fine-grained framework/model/algorithm** (with terminology, steps, or formulas).
3. **Transferable mechanism**: Exactly **where in the current problem** this mechanism plugs in.
4. **Differentiated value**: Why this industry lacks it (which industry assumptions/constraints create the blind spot).

**Done when**:
- No parallel analogies ("X and Y both do resource scheduling").
- Provides an **executable mechanism** (algorithm steps, decision tree, or formula).
- Explains **why this industry lacks it**.
- **Novelty verification**: Search back into this industry using its native terminology for the mechanism (docs, papers, mainstream implementations). If an existing implementation is found, downgrade to "already exists in-industry" with sources; if none is found, state search terms and scope and mark the conclusion "inferred."
- Cite sources for all cross-domain terms and mechanisms; never fabricate examples from memory.

### Example Comparison

❌ **Shallow mapping**:
"Both concurrency control and traffic management involve resource scheduling; borrow ideas from traffic management."

❌ **Unverified "deep" mapping** (real terminology, false novelty):
"Traffic management's **dynamic lane allocation** (FHWA: dynamically opening/closing lanes with advance warning) and reversible-lane **clearance intervals** (MUTCD: yellow X → red X until vehicles clear before reversing) transfer to dynamically adjusting lock granularity under high contention. Existing concurrency schemes lack this dimension."

Novelty verification refutes the last sentence: databases already implement lock escalation and finer-grained fallback under contention (SQL Server Lock Escalation docs; Silberschatz, *Database System Concepts*). The honest output is "already exists in-industry," not a novel insight.

✅ **Qualifying output** satisfies all four: evidenced blind spot; sourced cross-domain mechanism with concrete steps; direct plug-in point in the current problem; reverse search in-industry found no equivalent, with search scope stated.

## Step 4. Synthesized Recommendation

Combining local context, industry practice, and cross-domain deep dive, output:

### 1. Mainstream Solutions Summary
| Solution | Best Fit | Limitations | Source |
|----------|----------|-------------|--------|

### 2. Cross-Domain Additions
For each cross-domain proposal:
- **Target blind spot**: [concrete blind spot]
- **Source discipline**: [discipline] / [framework or model]
- **Transferable mechanism**: [concrete steps or algorithm]
- **Best fit**: [edge scenarios / where mainstream solutions break down]

### 3. Scenario-Based Recommendations
- **Mainstream scenarios**: Recommend [Solution A], rationale [...]
- **Edge scenarios**: Recommend [Cross-domain Solution B], rationale [...]

**Done when**: Recommendations are backed by evidence, with trade-offs covering performance, maintainability, and learning curve.

## Boundaries

- Read-only research; never modify code.
- Recommend; never decide on the user's behalf.
- Cross-domain proposals must have **vertical depth**, never parallel analogies.
