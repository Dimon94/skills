import { oracleProperty, differs, pass } from '@tanstack/oracles'
import fc from 'fast-check'
import lanes from './skills/autopilot/scripts/lanes.js'

const generated = arbitrary => ({ arbitrary, runs: 160, fixedSeeds: [731] })
const check = (_, trace, expected) => differs('result', 'contract', trace[0]?.value, expected) ?? pass
function run(observe, action) {
  try { observe('result', action()) }
  catch (error) { observe('result', { unexpected: error.name }) }
}

const roles = {
  MMF: { launch: 'top', stage: 'mmf', allowed: ['fix', 'mmf', 'merge_confirmed', 'awaiting_merge', 'done'] },
  Fix: { launch: 'top', stage: 'fix', allowed: ['fix', 'mmf', 'awaiting_merge', 'done'] },
  Dev: { launch: 'subagent', stage: 'dev', allowed: ['test', 'repair', 'awaiting_merge', 'done'] },
}
const old = '2020-01-01T00:00:00.000Z'
function pending() {
  return {event_seq: 1, acked_seq: 0, stalled_reported_at: null,
    pending_handoff: {seq: 1, reason: 'blocked', summary: 'retry', at: old, preview: null}}
}
function state(lane) {
  return {stage:lane.stage, status:lane.status, replies:lane.consecutive_replies,
    kind:lane.escalated_kind, reason:lane.escalated_reason, preview:Object.hasOwn(lane,'escalated_preview'),
    updated:Date.parse(lane.updated_at) > Date.parse(old), acknowledged:lane.wake.acked_seq,
    cleared:lane.wake.pending_handoff === null}
}
const reset = { replies:0, kind:null, reason:null, preview:false, updated:true, acknowledged:1, cleared:true }
oracleProperty({
  id: 'stage-transition',
  owns: ['skills/autopilot/scripts/lanes.js#setLaneStage'],
  law: {
    statement: 'Transition within launch topology, reserve merge confirmation for MMFs and consume the handoff only on success.',
    authority: 'Autopilot set-stage policy and lane topology table',
    limits: 'Stage primitive only. The outer delivery gate separately checks approvals and landing.',
  },
  histories: generated(fc.tuple(fc.constantFrom(...Object.keys(roles)),
    fc.constantFrom('fix','mmf','test','repair','awaiting_merge','merge_confirmed','done','unknown','',null))),
  model([tag, stage]) {
    if (!roles[tag].allowed.includes(stage)) return {rejected:true, untouched:true}
    return {...reset, stage, status:['done','awaiting_merge','merge_confirmed'].includes(stage) ? stage : 'active', returned:true}
  },
  driver([tag, stage], observe) {
    const {launch, stage:initial} = roles[tag]
    const lane = {id:'x', tag, launch, stage:initial, status:'escalated', consecutive_replies:3,
      escalated_kind:'scope_drift', escalated_reason:'blocked', escalated_preview:'https://example.org', updated_at:old, wake:pending()}
    const before = JSON.stringify(lane)
    let result
    try {
      const returned = lanes.setLaneStage({lanes:{x:lane}}, 'x', stage === null ? null : ' ' + stage + ' ')
      result = {...state(lane), returned:returned === lane}
    } catch (error) {
      result = {rejected:error.name === 'Error', untouched:JSON.stringify(lane) === before}
    }
    observe('result', result)
  },
  check,
})

oracleProperty({
  id: 'recover-lane',
  owns: ['skills/autopilot/scripts/lanes.js#resolveLanePolicy'],
  law: {
    statement: 'Resolve once, clear stall and escalation state, acknowledge the blocked event and approve only the matching signoff.',
    authority: 'Autopilot circuit breaker and MMF/merge signoff handoff',
    limits: 'Persisted lane state after interruption, without actual worker restart or remote writes.',
  },
  histories: generated(fc.tuple(fc.constantFrom('circuit_breaker','scope_drift','mmf_signoff','merge_signoff','active','done','corrupt'),
    fc.boolean(), fc.integer({min:1,max:4}))),
  model([kind, aligned]) {
    if (kind === 'corrupt') return {rejected:true, untouched:true}
    if (['active','done'].includes(kind)) return {unchanged:true}
    return {...reset, stage:'mmf', status:'active', returned:true, stable:true, stalls:aligned ? 0 : null,
      mmf:kind === 'mmf_signoff', merge:kind === 'merge_signoff', complete:true}
  },
  driver([kind, aligned, times], observe) {
    run(observe, () => {
      const idle = ['active','done'].includes(kind)
      const lane = {id:'x', tag:'M1', stage:kind === 'done' ? 'done' : 'mmf', status:idle ? kind : 'escalated',
        escalated_kind:idle ? null : kind, escalated_reason:idle ? null : 'interrupted', updated_at:old,
        consecutive_replies:3, wake:pending(), ...(aligned && {mmf_align:{stall_count:2}}),
        ...(!idle && {escalated_preview:'https://example.org'}),
        ...(kind === 'mmf_signoff' && {mmf_signoff:{status:'pending',decisions:['ok']}})}
      if (kind === 'scope_drift') lane.mmf_signoff = {status:'pending', decisions:['unrelated']}
      if (kind === 'corrupt') {
        lane.escalated_kind = 'circuit_breaker'
        lane.wake.acked_seq = 2
      }
      const ledger = {lanes:{x:lane}}
      const before = JSON.stringify(lane)
      let returned
      try { returned = lanes.resolveLanePolicy(ledger,'x') }
      catch (error) { return {rejected:error.name === 'Error', untouched:before === JSON.stringify(lane)} }
      const once = JSON.stringify(lane)
      for (let i=0; i<times; i++) lanes.resolveLanePolicy(ledger,'x')
      if (idle) return {unchanged:before === JSON.stringify(lane) && returned === lane}
      const approved = entry => entry?.status === 'approved' && entry.approved_at === lane.updated_at
      return {...state(lane), returned:returned === lane, stable:once === JSON.stringify(lane),
        stalls:lane.mmf_align?.stall_count ?? null, mmf:approved(lane.mmf_signoff), merge:approved(lane.merge_signoff),
        complete:kind !== 'mmf_signoff' || lane.mmf_signoff?.decisions?.[0] === 'ok'}
    })
  },
  check,
})

const fields = ['head','planDigest','specLock','reviews']
const original = {head:'h',planDigest:'p',specLock:'s',reviews:'r'}
oracleProperty({
  id:'invalidate-verification',
  owns:['skills/autopilot/scripts/lanes.js#sameKey'],
  law:{
    statement:'Evidence is reusable only for the same complete revision, plan, specification and review set.',
    authority:'Autopilot submission evidence binding',
    limits:'Compares evidence keys. Does not validate the contents of a review or an attestation.',
  },
  histories:generated(fc.tuple(fc.constantFrom(...fields),
    fc.constantFrom('equal','changed','missing','blank','absent','no-current','unrelated','nontext'))),
  model:([,event]) => ['equal','unrelated'].includes(event),
  driver([field,event],observe) {
    run(observe, () => {
      const a = {...original}, b = {...original}
      if (event === 'changed') b[field] = 'other'
      if (event === 'missing') delete b[field]
      if (event === 'blank') a[field] = b[field] = '  '
      if (event === 'nontext') a[field] = b[field] = 1
      if (event === 'unrelated') b.note = 'updated'
      return lanes.sameKey(event === 'absent' ? null : a, event === 'no-current' ? null : b)
    })
  },
  check,
})
