# SSM rules

Soft Systems Methodology follows Checkland's root definitions, CATWOE and purposeful activity models (Checkland & Scholes, *Soft Systems Methodology in Action*, 1990). It is a Problem Structuring Method: it assumes there is no single uncontested statement of the problem, so it never produces one.

## Model shape

```json
{
  "lens": "ssm",
  "title": "…",
  "goal": "…",
  "selection": {
    "participants": "pluralist", "domain": "complicated", "structure": "unknown",
    "evidence": { "participants": "…", "domain": "…", "structure": "…" }
  },
  "worldviews": [{ "id": "W1", "holder": "Regional ops director", "view": "…", "quote": "<verbatim from the material>" }],
  "rootDefinitions": [{
    "id": "RD1", "worldview": "W1", "statement": "A system owned by … to do X by Y in order to Z",
    "catwoe": { "customers": "…", "actors": "…", "transformation": "…", "weltanschauung": "…", "owners": "…", "environment": "…" }
  }],
  "comparison": [{ "rootDefinition": "RD1", "activity": "…", "inReality": "…", "gap": "…" }],
  "accommodations": [{ "id": "A1", "change": "…", "acceptedBy": ["W1", "W3"], "opposedBy": ["W2"], "status": "pending-confirmation" }],
  "absentParties": [{ "who": "Customers", "stake": "…" }],
  "conclusion": "Preferred accommodation, one sentence",
  "checklist": []
}
```

## Building it

1. **One worldview per party that frames the problem differently**, at least two. `quote` must be verbatim from the material. A party the material does not quote gets no worldview — list it under `absentParties` instead of inventing its position.
2. **One root definition per worldview** at least: "a system to do X by Y in order to Z", with all six CATWOE fields (Customers, Actors, Transformation, Weltanschauung, Owners, Environmental constraints). `Unknown` is a valid field value when the material is silent.
3. **Comparison**: list the activities each root definition implies, and what actually happens today. Activity models describe what the worldview implies, not the real world; the gaps are the material for debate.
4. **Accommodations**: changes that are both desirable to some worldviews and feasible in the situation. Name who would accept and who would still oppose. `status` is always `pending-confirmation`: `check` rejects anything else, because only the parties can confirm.
5. **Absent parties**: people affected by the outcome but missing from the material (customers, franchisees, front-line staff). If truly none, leave the array empty and explain in `absentPartiesWhyNone`.

## Switching

- When the user reports that the parties confirmed an accommodation, the situation is unitary for that accommodation: rerun `route` with `participants=unitary` and set `reroutedFrom` on the next record (see SKILL.md step 3).
- If one party turns out to impose its view and others cannot voice disagreement, rerun with `participants=coercive` (reject).
- When negotiation has to happen live in a room rather than from material, SSM-from-documents is not enough: recommend a facilitated workshop (e.g. SODA or the Strategic Choice Approach) and stop.
