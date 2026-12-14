# Cycle Presentation

Make it immediately clear what requirements the week solves, what users gain, and what counts as done. Applies to candidate proposals, Cycle description rewrites, and Cycle result reports.

## Organize by Requirement

Trace back Issue bodies, original Specs, and parent-child links to group execution tickets for the same requirement under one business goal. Format each goal as `Concrete Requirement Name -> Observable User Change -> Completion Criteria`. Keep `Unknown` and name missing details when a requirement is unverified.

Use concrete requirement names as subjects. When chat or linked docs need traceability, attach Issue links to requirement names or list linked tasks separately; IDs serve only as locators. Readers should understand every goal without clicking links. State the business goal once for multiple tickets under the same requirement; keep standalone bugs and research in their own categories while verifying formal delivery identity per `SKILL.md`.

## Chat Presentation

Lead with one compact structural diagram, then add only necessary notes. Use a text tree for simple goals, Mermaid for dependencies or delivery conditions, or one focused HTML view rendered via the host's preview tool when card layouts or many requirements warrant it. Pick the single format that suffices; never repeat the same content across multiple diagrams.

Minimal structure:

```text
Cycle Theme · Start–End Dates
├─ Concrete Requirement Name
│  ├─ User change: who can now do what
│  └─ Done when: observable, verifiable outcome
└─ Another Concrete Requirement
   ├─ User change: who can now do what
   └─ Done when: observable, verifiable outcome
```

Label candidate proposals as planned goals; label result reports by evidence as completed, in progress, blocked, or `Unknown`. Reuse `SKILL.md`'s `Formal Delivery` verdict—never invent a separate formula for diagrams. Preserve the distinction between deployment and live-platform acceptance where required.

## Linear Description

Write one short plain-text paragraph—ideally 2–3 natural sentences stating concrete requirements and expected outcomes. Use natural punctuation; keep diagrams, Markdown, numbered lists, and arrows in chat or linked docs. Trim to fit field length limits, save completely, and Read-Back to verify sidebar readability.

Put requirement goals first; keep maintenance, delivery, and weekly-report notes to brief phrases while detailed rules stay in `SKILL.md`. When citing weekly report timing, use next Monday's absolute date, `08:00`, and `Asia/Shanghai`. Phrase goals as target outcomes; phrase completion claims only with evidence.

Done when readers can explain every business goal without looking up IDs, linked tasks remain traceable, and plans are clearly separated from actual results. Showing a draft does not mean Linear was updated—updates require a complete post-save Read-Back.
