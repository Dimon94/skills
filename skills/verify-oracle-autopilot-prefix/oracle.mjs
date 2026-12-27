import { oracleProperty, differs, pass } from '@tanstack/oracles'
import fc from 'fast-check'
import topology from './skills/autopilot/scripts/topology.js'

const states = {
  verified: { verified: true, patchId: 'a', verifiedPatchId: 'a' },
  unchecked: { verified: false, patchId: 'a', verifiedPatchId: 'a' },
  drift: { verified: true, patchId: 'b', verifiedPatchId: 'a' },
  missing: { verified: true, patchId: 'a' },
  legacy: { verified: true },
}
const eligible = state => ['verified', 'legacy'].includes(state)
const ids = history => history.map((_, i) => 'M' + i)

oracleProperty({
  id: 'verified-prefix',
  owns: ['skills/autopilot/scripts/topology.js#contiguousVerifiedPrefix', 'skills/autopilot/scripts/topology.js#canReuseVerification'],
  law: {
    statement: 'Only the maximal contiguous verified prefix with unchanged patch identities can merge. Preserve every ID in order and report the first blocker.',
    authority: 'autopilot merge-prefix contract and adr-0026-gates.test.js',
    limits: 'Valid unique IDs, Boolean verification and five patch states. No Git, actual merge, or concurrency.',
  },
  histories: { arbitrary: fc.array(fc.constantFrom(...Object.keys(states)), {maxLength: 16}), runs: 150, fixedSeeds: [731] },
  model(history) {
    const names = ids(history)
    const allowed = names.filter((_, i) => history.slice(0, i + 1).every(eligible))
    const cut = allowed.length
    const reason = history[cut] === 'unchecked' ? 'unverified' : 'patch_id_changed'
    return { mergeable: allowed, blocked: names.slice(cut).map((id, i) => ({
      id, reason: i ? 'blocked_by_lower_stack:' + names[cut] + ':' + reason : reason
    })) }
  },
  driver(history, observe) {
    const stack = ids(history).map((id, i) => ({id, ...states[history[i]]}))
    let result
    try { result = topology.contiguousVerifiedPrefix(stack) }
    catch (error) { result = { unexpectedError: error.name } }
    observe('prefix', result)
  },
  check(history, trace, expected) {
    return differs('prefix', 'verified-prefix', trace[0]?.value, expected) ?? pass
  },
})

oracleProperty({
  id: 'invalid-stack',
  owns: ['skills/autopilot/scripts/topology.js#contiguousVerifiedPrefix'],
  law: {
    statement: 'Reject non-array stacks and missing or blank IDs with an explicit contract error.',
    authority: 'autopilot topology CLI stack validation',
    limits: 'Does not prescribe localized messages or general schema validation.',
  },
  histories: [null, {}, [null], [{}], [{id:'  '}], [{id:'M1',verified:false},{}]],
  label: value => JSON.stringify(value),
  model: () => 'Error',
  driver(history, observe) {
    let outcome = 'accepted'
    try { topology.contiguousVerifiedPrefix(history) } catch (error) { outcome = error.name }
    observe('validation', outcome)
  },
  check: (_, trace, expected) => differs('validation','invalid-stack',trace[0]?.value,expected) ?? pass,
})

oracleProperty({
  id: 'patch-reuse',
  owns: ['skills/autopilot/scripts/topology.js#canReuseVerification'],
  law: {
    statement: 'Reusing a verdict requires both patch IDs and they must match.',
    authority: 'autopilot verification reuse contract',
    limits: 'Opaque nonempty IDs and absent fields, without Git resolution.',
  },
  histories: [
    {}, {previousPatchId:'a'}, {currentPatchId:'a'},
    {previousPatchId:'undefined'}, {currentPatchId:'undefined'},
    {previousPatchId:'a',currentPatchId:'a'}, {previousPatchId:'a',currentPatchId:'b'},
  ],
  label: value => JSON.stringify(value),
  model: pair => Object.keys(pair).length === 2 && new Set(Object.values(pair)).size === 1,
  driver(pair, observe) { observe('reuse',topology.canReuseVerification(pair)) },
  check: (_, trace, expected) => differs('reuse','patch-reuse',trace[0]?.value,expected) ?? pass,
})
