# Learning Record Format

Store learning records in `./learning-records/` with sequential numbering: `0001-slug.md`, `0002-slug.md`. Create the directory on demand when writing the first record.

A learning record is a teaching ADR: it captures non-obvious insights, key breakthroughs, and declared prior knowledge that steer future sessions and gauge the zone of proximal development.

## Template

```md
# {Short title of what was learned or confirmed}

{1-3 sentences: what was learned (or what prior knowledge was confirmed) and why it shapes future lessons.}
```

That is the entire required format. A record can be a single paragraph. Its value is recording **what is now known** and **how it changes what to teach next**, not filling sections.

## Optional Sections

Add only when genuinely useful; most records need none:

- **Status** frontmatter (`active | superseded by LR-NNNN`): use when an earlier understanding was proven wrong or replaced.
- **Evidence**: how the user demonstrated understanding (answered quiz, completed exercise, stated prior experience). Useful when a conclusion may be revisited. When sourced from lesson feedback, cite the lesson file, question ID, and feedback timestamp.
- **Implications**: what this record unlocks or rules out for future sessions. Include only when non-obvious.

## Numbering

Scan `./learning-records/` for the highest number and increment by one.

## When to Write One

Write a record when any of the following occurs:

1. **The user demonstrates real understanding of something non-trivial**: not mere exposure, but evidence they can apply the concept accurately. This raises the starting bar for future lessons.
2. **The user states prior knowledge**: "I already know X." Record it so you do not re-teach it, along with their claimed depth.
3. **A misconception is corrected**: the user held a wrong mental model and now sees why. High-value signal—it predicts the next stumbling block on related topics. Diagnosed first-attempt misses from lesson feedback belong here.
4. **The mission shifts as learning progresses**: the user discovers they care about something different than expected. Link `[[MISSION.md]]` and update it.

### What Not to Write

- Material merely covered. Covered does not mean learned—wait for evidence.
- Per-session activity logs. Learning records are decision-shaping insights, not a diary.

## Superseding

When a later record overturns an earlier one (deeper understanding or correction), mark the old record `Status: superseded by LR-NNNN` rather than deleting it. How understanding evolved is itself useful signal.
