# Coverage record

`coverage.json` sits beside a verify skill's `SKILL.md`. The merge gate, `scripts/required-checks.js` in the [`autopilot`](../../autopilot/SKILL.md) skill, reads it to decide which checks a change must pass. The gate finds skills named `formal-verify-*` or `verify-*` under `.agents/skills/` and `skills/`. One such skill without a valid record blocks every merge the gate judges, including changes that touch none of its code.

```json
{
  "fingerprint": "<64 hex characters>",
  "covers": ["src/payments/attempt.ts"],
  "harness": ["tests/fake-gateway.ts"],
  "deps": [".agents/skills/formal-verify-payments/node_modules/"],
  "run": ["node", ".agents/skills/formal-verify-payments/check.mjs"],
  "pass": "formal-verify-payments: PASS"
}
```

Every path is relative to the repo root, without a leading `./` or any `..`. A directory ends in `/`.

- `covers`: product code whose change can make the verification wrong. Include every file that writes the guarded state.
- `harness`: supporting files outside the skill directory that the check trusts, such as fakes. Omit when there are none.
- `deps`: untracked paths the command needs, such as `node_modules/`. The gate runs the command in a clean export of the commit and links only these paths in. Omit when there are none.
- `run`: the command as an argument array, run from the repo root.
- `pass`: the exact last line of stdout on success. The command must also exit 0. Print this line only after every property has been checked, so a skipped or partial run cannot pass.
- `fingerprint`: a digest of the committed content of `covers`. It means "someone confirmed that the verification describes this code".

## Set the fingerprint

1. Commit the covered code. The digest reads the commit, not the working tree.
2. Write `coverage.json` with any 64 hex characters as `fingerprint`.
3. From the repo root, run `node <autopilot skill directory>/scripts/required-checks.js fingerprint --skill <skill name>` and write the output to `fingerprint`.
4. Commit the skill, then run the same script with `solve --base <commit before the skill>`. The record is ready when the check's `status` is `due`.

Later, move `fingerprint` only after confirming that the verification describes the new code. A covered change with an old fingerprint is `stale` and blocks.

## Change the verification itself

Once the target branch holds a valid record, the gate reports `invalid` for any change to the skill directory or `harness` other than `fingerprint`. A person must confirm that change and commit it to the target branch on its own; task branches then rebase onto it.
