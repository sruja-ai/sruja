import { describe, expect, it } from 'vitest'
import { moveBlocks, resizeBlock, updateBlock, updateConnection, updateEdge } from '../model/ops.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import type { CheckRecord } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import { ACCESS, ANY_FINGERPRINT, RECOVERY, decision, evidence, ledgerModel, proposed, restrictedEvidence } from '../testing/policyRecords.ts'
import { policyRecordStandings, recordFingerprint } from './policyRecordStanding.ts'
import type { CheckSubject } from './policyRecordStanding.ts'
import type { Policy } from './policyFormat.ts'
import type { ConditionRule } from './types.ts'

const TODAY = '2026-12-24'
const POLICIES = [ACCESS, RECOVERY]
const LEDGER: CheckSubject = { policy: 'access', check: 'readers', target: 'ledger' }

const drawing = ledgerModel()
/** What the check and the ledger were when the record was written. */
const about = recordFingerprint(drawing, ACCESS.rules[0]!, 'ledger')!
/** What they were at some earlier time, when everything was different. */
const changed = { about: ANY_FINGERPRINT }
const now = { about }

const standingsOf = (records: CheckRecord[], { model = drawing, policies = POLICIES, today = TODAY, subjects = [LEDGER] }: { model?: Model; policies?: Policy[]; today?: string; subjects?: CheckSubject[] } = {}) =>
  policyRecordStandings({ model, ...readPolicyRecords(records), policies, today, subjects })
const standingOf = (records: CheckRecord[], options = {}) => standingsOf(records, options).standings[0]!

const exception = (patch: object = {}) => decision({ ...now, decision: 'exception', until: '2027-01-31', ...patch })

describe('how a check stands for a target', () => {
  // From the first that applies to the last. Each row also has what comes after it, so the order is what is tested.
  it.each<[string, string, CheckRecord[]]>([
    ['a decision about something that has changed, over its expired exception', 'reopened', [exception({ ...changed, until: '2026-12-01' }), evidence(now)]],
    ['an exception whose date has gone by, over conflicting evidence', 'exception expired', [exception({ until: '2026-12-23' }), evidence(now), evidence({ ...now, id: 'r2', says: 'contradicts' })]],
    ['an exception on its last day', 'exception', [exception({ until: TODAY }), evidence({ ...now, says: 'contradicts' })]],
    ['a decision, over evidence that is out of date', 'decided', [decision(now), evidence(changed)]],
    ['a change that is needed', 'decided', [decision({ ...now, decision: 'change needed' })]],
    ['evidence for and against, over evidence that is out of date', 'conflicting', [evidence(now), evidence({ ...now, id: 'r2', says: 'contradicts' }), evidence({ ...changed, id: 'r3' })]],
    ['evidence for, and evidence that it does not apply', 'conflicting', [evidence(now), evidence({ ...now, id: 'r2', says: 'does not apply' })]],
    ['restricted evidence that contradicts what can be read', 'conflicting', [evidence(now), restrictedEvidence({ ...now, id: 'r2', says: 'contradicts' })]],
    ['restricted evidence for and against', 'conflicting', [restrictedEvidence(now), restrictedEvidence({ ...now, id: 'r2', says: 'contradicts' })]],
    ['restricted evidence alone, whatever it says', 'restricted', [restrictedEvidence({ ...now, says: 'does not apply' }), evidence({ ...changed, id: 'r2' })]],
    ['evidence that the check does not apply', 'does not apply', [evidence({ ...now, says: 'does not apply' })]],
    ['evidence that can be read beside restricted evidence that agrees', 'evidence given', [evidence(now), restrictedEvidence({ ...now, id: 'r2' })]],
    ['evidence that is current, over evidence against that is out of date', 'evidence given', [evidence(now), evidence({ ...changed, id: 'r2', says: 'contradicts' })]],
    ['evidence of a person, over what an agent proposes against it', 'evidence given', [evidence(now), proposed({ ...now, id: 'r2', says: 'contradicts' })]],
    ['evidence whose date has gone by', 'out of date', [evidence({ ...now, goodUntil: '2026-12-23' })]],
    ['evidence about something that has changed, for and against', 'out of date', [evidence(changed), evidence({ ...changed, id: 'r2', says: 'contradicts' }), proposed({ ...now, id: 'r3' })]],
    ['what agents propose, for and against', 'proposed only', [proposed(now), proposed({ ...now, id: 'r2', says: 'contradicts' })]],
    ['no record', 'no evidence', []],
  ])('%s: %s', (_what, standing, records) => {
    expect(standingOf(records).standing).toBe(standing)
    expect(standingOf(records.toReversed()).standing).toBe(standing)
  })

  it('says beside a decision how the evidence stands on its own', () => {
    expect(standingOf([decision(now), evidence(now), evidence({ ...now, id: 'r2', says: 'contradicts' })])).toMatchObject({ standing: 'decided', evidenceStanding: 'conflicting' })
    expect(standingOf([decision(now)])).toMatchObject({ standing: 'decided', evidenceStanding: 'no evidence' })
  })

  it('says what changed and which date has gone by, for each record', () => {
    const records = [exception({ until: '2026-12-01', about: { ...about, type: '00000000-1', connections: '00000000-1' } }), evidence({ ...now, goodUntil: '2026-12-02' }), proposed({ ...now, id: 'r2' })]
    expect(standingOf(records)).toEqual({
      ...LEDGER,
      standing: 'reopened',
      evidenceStanding: 'out of date',
      decision: { record: records[0], changed: ['type', 'connections'], expired: '2026-12-01' },
      evidence: [{ record: records[1], changed: [], expired: '2026-12-02' }, { record: records[2], changed: [] }],
      unread: 0,
    })
  })

  it('goes by the latest decision, and by the later in the list of two made at one time', () => {
    const [early, late] = [decision({ ...now, at: '2026-12-02T23:30:00-05:00' }), decision({ ...now, id: 'd2', at: '2026-12-03T05:00:00Z', decision: 'change needed' })]
    for (const records of [[early, late], [late, early]]) expect(standingOf(records).decision?.record.id).toBe('d2')
    expect(standingOf([late, { ...early, at: late.at }]).decision?.record.id).toBe('d1')
  })

  it('does not go back to an earlier decision when the latest is reopened or has expired', () => {
    const early = decision({ ...now, at: '2026-11-01' })
    expect(standingOf([early, decision({ ...changed, id: 'd2' })]).standing).toBe('reopened')
    expect(standingOf([early, exception({ id: 'd2', until: '2026-12-02' })]).standing).toBe('exception expired')
  })

  describe('when a decision does not read', () => {
    const accepted = decision({ ...now, at: '2026-12-01' })
    const withdrawn = decision({ ...now, id: 'd2', at: '2026-12-10', decision: 'change needed' })

    it.each<[string, unknown[]]>([
      ['shares its id with evidence about another block', [withdrawn, evidence({ id: 'd2', target: 'archive' })]],
      ['shares its id with what an agent proposes', [withdrawn, proposed({ ...now, id: 'd2' })]],
      ['has a reason over the limit', [{ ...withdrawn, reason: 'x'.repeat(501) }]],
      ['says what this version does not know', [{ ...withdrawn, decision: 'withdrawn' }]],
      ['is of a kind this version does not know', [{ ...withdrawn, kind: 'revocation' }]],
      ['has no time that reads', [{ ...withdrawn, at: 'last week' }]],
      ['was made at the same time', [{ ...withdrawn, at: accepted.at, reason: '' }]],
    ])('does not go back to an earlier one: it %s', (_what, records) => {
      const standing = standingOf([accepted, ...records] as CheckRecord[])
      expect(standing).toMatchObject({ standing: 'decision unclear', unread: records.length === 1 || (records[1] as CheckRecord).target !== 'ledger' ? 1 : 2 })
      expect(standing.decision).toBeUndefined()
      expect(standingOf(records as CheckRecord[]).standing).toBe('decision unclear')
    })

    it('still goes by a later one that reads', () => {
      expect(standingOf([{ ...accepted, reason: '' }, withdrawn])).toMatchObject({ standing: 'decided', decision: { record: { id: 'd2' } }, unread: 1 })
    })

    it('is not moved by a decision that an agent wrote, or by evidence that does not read, and counts them', () => {
      const byAgent = { ...withdrawn, by: { agent: 'review-agent', revision: 'sha256:0a1b' } } as unknown as CheckRecord
      expect(standingOf([accepted, byAgent, evidence({ ...now, words: '' })])).toMatchObject({ standing: 'decided', decision: { record: { id: 'd1' } }, unread: 2 })
    })

    it('leaves the checks of other targets and policies alone', () => {
      const other = { ...LEDGER, target: 'archive' }
      const { standings } = standingsOf([{ ...withdrawn, reason: '' }], { subjects: [other, { ...LEDGER, policy: 'recovery' }] })
      expect(standings.map(({ policy, target, standing }) => [policy, target, standing])).toEqual([['access', 'archive', 'no evidence'], ['recovery', 'ledger', 'no evidence'], ['access', 'ledger', 'decision unclear']])
    })
  })

  it('does not go by a decision dated after tomorrow, nor back to an earlier one', () => {
    const early = decision(now)
    expect(standingOf([early, decision({ ...now, id: 'd2', at: '2062-12-10' })]).standing).toBe('decision unclear')
    expect(standingOf([early, decision({ ...now, id: 'd2', at: '9999-12-31T23:00:00-05:00' })]).standing).toBe('decision unclear')
    // Today is a date where the reader is, which can be a day behind the one where it was written.
    expect(standingOf([early, decision({ ...now, id: 'd2', at: '2026-12-25T09:00:00+13:00' })]).decision?.record.id).toBe('d2')
  })

  it('goes by the later in the list of two on one day when either has no time', () => {
    const timed = decision({ ...now, at: '2026-12-02T09:00:00Z' })
    const dated = decision({ ...now, id: 'd2', at: '2026-12-02' })
    expect(standingOf([timed, dated]).decision?.record.id).toBe('d2')
    expect(standingOf([dated, timed]).decision?.record.id).toBe('d1')
  })

  it.each<[string, [string, string][], string]>([
    ['a time before a later time, with a date alone on that day', [['a', '2026-12-02'], ['b', '2026-12-02T18:00:00Z'], ['c', '2026-12-02T09:00:00Z']], 'b'],
    ['a date over an evening before it that is the next day in UTC', [['a', '2026-12-01T17:00:00-08:00'], ['b', '2026-12-01']], 'b'],
    ['a date over a morning after it that is the day before in UTC', [['a', '2026-12-02T03:00:00+05:30'], ['b', '2026-12-02']], 'b'],
    ['the later of two dates, though the days overlap around the world', [['a', '2026-12-02'], ['b', '2026-12-01']], 'a'],
    ['a time that is past a date everywhere', [['a', '2026-12-02T12:00:00.001Z'], ['b', '2026-12-01']], 'a'],
    ['a date that is past a time everywhere', [['a', '2026-12-02'], ['b', '2026-12-01T09:59:59Z']], 'a'],
  ])('never goes by one that is surely earlier: %s', (_what, written, latest) => {
    expect(standingOf(written.map(([id, at]) => decision({ ...now, id, at }))).decision?.record.id).toBe(latest)
  })

  it('is unclear when one that does not read may be later on the day it has where it was written', () => {
    const evening = decision({ ...now, at: '2026-12-01T17:00:00-08:00' })
    const unread = (at: string) => decision({ ...now, id: 'd2', at, reason: '' })
    expect(standingOf([evening, unread('2026-12-01')]).standing).toBe('decision unclear')
    expect(standingOf([evening, unread('2026-11-30')]).standing).toBe('decided')
  })

  it('never counts a question put aside or a missing value as a decision', () => {
    const aside: Model = { ...drawing, dismissed: ['access/readers:ledger'], dismissalNotes: { any: 'Not now' } }
    expect(standingOf([], { model: aside }).standing).toBe('no evidence')
  })

  it('refuses a date that is none, which would let an exception hold for ever', () => {
    expect(() => standingOf([exception()], { today: '' })).toThrow(RangeError)
    expect(() => standingOf([exception()], { today: '2026-12-24T10:00:00Z' })).toThrow(RangeError)
  })
})

describe('what a record reaches', () => {
  const others: CheckSubject[] = [LEDGER, { ...LEDGER, target: 'archive' }, { ...LEDGER, policy: 'recovery' }]

  it('is its own policy, check and target, so an exception covers no other block and no other policy', () => {
    expect(standingsOf([exception()], { subjects: others }).standings.map((one) => one.standing)).toEqual(['exception', 'no evidence', 'no evidence'])
  })

  it('gives one standing for each check and target, those asked for first, then those that have records', () => {
    const { standings } = standingsOf([evidence({ ...now, target: 'archive' }), evidence({ ...now, id: 'r2', target: 'archive' }), evidence({ ...now, id: 'r3' })], { subjects: [LEDGER, LEDGER] })
    expect(standings.map((one) => [one.target, one.evidence.length])).toEqual([['ledger', 1], ['archive', 2]])
  })

  it('lists apart a record whose policy, check or target is gone, and gives it no standing', () => {
    const records = [evidence({ policy: 'removed' }), evidence({ id: 'r2', check: 'removed' }), evidence({ id: 'r3', target: 'removed' }), decision({ policy: 'removed', target: 'removed' })]
    expect(standingsOf(records, { subjects: [] })).toEqual({
      standings: [],
      detached: [{ record: records[0], gone: ['policy'] }, { record: records[1], gone: ['check'] }, { record: records[2], gone: ['target'] }, { record: records[3], gone: ['policy', 'target'] }],
    })
    expect(standingsOf([], { subjects: [{ ...LEDGER, target: 'removed' }] }).standings).toEqual([])
  })
})

describe('what reopens a decision', () => {
  const partsChanged = (model: Model, policies = POLICIES, target = 'ledger') => {
    const made = recordFingerprint(drawing, ACCESS.rules[0]!, target)!
    const { standing, decision: inForce } = standingOf([decision({ about: made, target })], { model, policies, subjects: [{ ...LEDGER, target }] })
    expect(standing).toBe(inForce!.changed.length > 0 ? 'reopened' : 'decided')
    return inForce!.changed
  }
  const withType = (patch: object): Model => ({ ...drawing, blocks: [{ ...drawing.blocks![0]!, ...patch }] })
  const withCheck = (patch: object, policy: object = {}) => [{ ...ACCESS, ...policy, rules: [{ ...ACCESS.rules[0]!, ...patch }] }, RECOVERY]
  const withNode = (patch: object): Model => ({ ...drawing, nodes: drawing.nodes.map((one) => (one.id === 'ledger' ? { ...one, ...patch } : one)) })

  it.each<[string, Model]>([
    ['moved', moveBlocks(drawing, [{ id: 'ledger', x: 900, y: 900 }])],
    ['resized', resizeBlock(drawing, 'ledger', { w: 500, h: 500 })],
    ['renamed', updateBlock(drawing, 'ledger', { name: 'Orders ledger' })],
    ['locked, in a layer, with notes and an owner', withNode({ locked: true, layer: 'storage', notes: 'Soon', about: { owner: 'Payments' } })],
    ['of a type with another colour, label and icon', withType({ colour: '#654321', label: 'Book', icon: 'box' })],
    ['with its properties written in another order', withNode({ props: { backups: true } })],
    ['joined by a line drawn and labelled differently', updateEdge(drawing, 'e1', { line: 'curved', label: 'reads' })],
    ['joined by the same line, drawn again', { ...drawing, edges: drawing.edges.map((one) => ({ ...one, id: `${one.id}-again` })).toReversed() }],
    ['beside a block that changed', updateBlock(drawing, 'archive', { props: { backups: false } })],
  ])('is not a target that was %s', (_what, model) => {
    expect(partsChanged(model)).toEqual([])
  })

  it.each<[string, Model, string[]]>([
    ['a changed property', updateBlock(drawing, 'ledger', { props: { backups: false } }), ['properties']],
    ['a new property', updateBlock(drawing, 'ledger', { props: { retentionDays: null } }), ['properties']],
    ['a changed default of its type', withType({ defaults: { replicas: 3 } }), ['properties']],
    ['another type', withNode({ type: 'database' }), ['type']],
    ['a type that now extends another', withType({ extends: 'service' }), ['type']],
    ['a removed connection', { ...drawing, edges: drawing.edges.slice(1) }, ['connections']],
    ['a changed connection', updateConnection(drawing, 'e1', { interaction: 'writes' }), ['connections']],
    ['a connection turned around', updateEdge(drawing, 'e1', { from: 'ledger', to: 'api' }), ['connections']],
  ])('is %s', (_what, model, parts) => {
    expect(partsChanged(model)).toEqual(parts)
  })

  it('is what the other block is too, for a check that asks about it', () => {
    const asksOfReader: ConditionRule = { ...ACCESS.rules[0]!, when: { any: [{ prop: 'backups', eq: false }, { hasIncoming: { from: { prop: 'public', eq: true } } }] } }
    const opened = updateBlock(drawing, 'api', { props: { public: true } })
    const connectionsOf = (model: Model, check: ConditionRule) => recordFingerprint(model, check, 'ledger')!.connections
    expect(connectionsOf(opened, asksOfReader)).not.toBe(connectionsOf(drawing, asksOfReader))
    expect(connectionsOf(opened, ACCESS.rules[0]!)).toBe(connectionsOf(drawing, ACCESS.rules[0]!))
    // A new name for that block alone is no change here either.
    expect(connectionsOf(updateBlock(drawing, 'api', { name: 'Orders API' }), asksOfReader)).toBe(connectionsOf(drawing, asksOfReader))
  })

  it('is not the order the connections are written in', () => {
    const two = { ...drawing, edges: [...drawing.edges, { id: 'e3', from: 'archive', to: 'ledger', props: {} }] }
    const fingerprint = (model: Model) => recordFingerprint(model, ACCESS.rules[0]!, 'ledger')
    expect(fingerprint({ ...two, edges: two.edges.toReversed() })).toEqual(fingerprint(two))
  })

  it('is any change to what the check says, and not the name or version of its policy', () => {
    for (const patch of [{ question: 'Who may read this?' }, { severity: 'high' }, { when: { prop: 'owner', isEmpty: true } }, { control: { source: 'Standard 5' } }]) {
      expect(partsChanged(drawing, withCheck(patch))).toEqual(['check'])
    }
    expect(partsChanged(drawing, withCheck({}, { name: 'Access rules', version: '2.0.0' }))).toEqual([])
  })

  it('is, for a connection, its own properties and the two blocks it joins', () => {
    expect(partsChanged(updateConnection(drawing, 'e1', { interaction: 'writes' }), POLICIES, 'e1')).toEqual(['properties'])
    expect(partsChanged(updateEdge(drawing, 'e1', { to: 'archive' }), POLICIES, 'e1')).toEqual(['connections'])
    expect(partsChanged(updateBlock(drawing, 'ledger', { props: { backups: false } }), POLICIES, 'e1')).toEqual([])
  })

  it('has no fingerprint for a target that is gone, and ends for types that extend each other', () => {
    expect(recordFingerprint(drawing, ACCESS.rules[0]!, 'removed')).toBeNull()
    expect(partsChanged(withType({ extends: 'ledger' }))).toEqual(['type'])
  })
})
