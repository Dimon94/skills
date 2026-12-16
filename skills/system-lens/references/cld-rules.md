# CLD rules

Causal Loop Diagram conventions follow Sterman, *Business Dynamics* (2000), ch. 5, and the system archetypes in Senge, *The Fifth Discipline* (1990), appendix 2.

## Model shape

```json
{
  "lens": "cld",
  "title": "…",
  "goal": "…",
  "selection": {
    "participants": "unitary", "domain": "complicated", "structure": "feedback",
    "evidence": { "participants": "…", "domain": "…", "structure": "…" }
  },
  "variables": [{ "id": "backlog", "label": "Ticket backlog" }],
  "links": [{ "from": "backlog", "to": "outsourced", "polarity": "+", "delay": false, "evidence": "…" }],
  "loops": [{ "id": "B1", "name": "…", "type": "B", "path": ["backlog", "outsourced"], "archetype": "Fixes that Fail" }],
  "interventions": [{ "id": "I1", "target": "R1", "leverage": 6, "action": "…", "falsifiedIf": "…", "stopWhen": "…" }],
  "conclusion": "Top intervention point, one sentence",
  "checklist": []
}
```

## Building it

1. **Variables are quantities** that can rise or fall ("repeat contacts per week"), never actions or events ("hire outsourcing").
2. **Polarity**: `+` means the target moves in the same direction as the source, all else equal; `-` means opposite. Mark `delay: true` when the effect arrives noticeably later — delays are usually why the obvious fix backfires.
3. **Evidence per link**: quote or cite the material that supports the link. A link the material does not state is a hypothesis: start its evidence with `Hypothesis:` and list it to the user as something to verify. `check` does not judge evidence quality.
4. **Declare every loop** the graph contains. `check` lists any undeclared loop; either declare it or remove the link that creates it if the link is not supported.
5. **Name the archetype** on every loop that takes part in it (an archetype is a combination of loops, so several loops carry the same name) when it matches one (Fixes that Fail, Shifting the Burden, Limits to Growth, Eroding Goals, Escalation, Success to the Successful, Tragedy of the Commons, Growth and Underinvestment). Do not force a match.

## Interventions

- `target` is a variable or loop id.
- `leverage` is the place in Meadows' *Leverage Points: Places to Intervene in a System* (1999) list, 12 (constants, parameters) to 1 (power to transcend paradigms). Prefer interventions at 9 or lower (delays, loop strength, information flows, rules) over parameter tweaks, and fill `leverageWhy` if you choose 10–12; `check` rejects a 10–12 without it.
- `falsifiedIf`: an observable result, within a time window, that would show the loop reasoning is wrong.
- `stopWhen`: when to stop or roll back the intervention.

## Switching

If no closed loop survives evidence review, the case is not feedback-dominated: rerun `route` with `structure=single-constraint`. If stakeholders turn out to disagree on the goal, rerun with the corrected `participants`.
