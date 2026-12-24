import { parseIsoDate } from '../model/isoDate.ts'
import { isText } from '../model/guards.ts'
import type { CheckDecision, CheckEvidence, CheckRecord, RecordFingerprint, UnreadRecord } from '../model/policyRecords.ts'
import { contentChecksum, stableText } from '../model/stableText.ts'
import type { Model, Props } from '../model/types.ts'
import { isCalendarDate } from './policyControl.ts'
import type { Policy } from './policyFormat.ts'
import type { Condition } from './conditions.ts'
import type { ConditionRule } from './types.ts'

/*
 * How the checks of policies stand, worked out from the records a diagram keeps and never saved. This is not
 * `src/panels/policyStanding.ts`, which groups the checks of a policy for its sheet. A standing says what was shown and decided.
 * It never says a control is met, and it changes no question, no exit code and no invariant.
 */

/** One check of one policy, and the one block or connection it is about. A finding's key has no policy id, so it cannot name this. */
export type CheckSubject = { policy: string; check: string; target: string }

export type EvidenceStanding = 'no evidence' | 'proposed only' | 'evidence given' | 'out of date' | 'conflicting' | 'restricted' | 'does not apply'
export type Standing = EvidenceStanding | 'decision unclear' | 'decided' | 'exception' | 'exception expired' | 'reopened'

type FingerprintPart = keyof RecordFingerprint
/** A record with what changed since it was written, and its date when that has gone by. */
export type DatedRecord<R extends CheckRecord> = { record: R; changed: FingerprintPart[]; expired?: string }

export type CheckStanding = CheckSubject & {
  standing: Standing
  /** How the evidence stands on its own, whatever was decided. The same as `standing` when there is no decision. */
  evidenceStanding: EvidenceStanding
  /** The latest decision, which is the one in force. None when it is unclear which that is: an earlier one may have been replaced. */
  decision?: DatedRecord<CheckDecision>
  /** All evidence, proposals too, in the order of the file. */
  evidence: DatedRecord<CheckEvidence>[]
  /** How many more records about it are in the file and do not read. */
  unread: number
}

/** A record whose policy, check or target is not in the diagram. */
export type DetachedRecord = { record: CheckRecord; gone: ('policy' | 'check' | 'target')[] }

type Facts = Pick<CheckStanding, 'decision'> & { isUnclear: boolean; given: number; proposals: number; current: CheckEvidence[] }

const says = ({ current }: Facts) => new Set(current.map((one) => one.says))

/**
 * Which standing wins when several apply: the first row that holds. `current` is evidence of people that is in date and about
 * the target and check as they are now. Evidence that is out of date contradicts nothing, and a proposal counts for nothing
 * while a person has given evidence.
 */
const EVIDENCE_PRECEDENCE: readonly [EvidenceStanding, (facts: Facts) => boolean][] = [
  ['conflicting', (facts) => says(facts).size > 1],
  ['restricted', ({ current }) => current.length > 0 && current.every((one) => one.restricted === true)],
  ['does not apply', (facts) => says(facts).has('does not apply')],
  ['evidence given', ({ current }) => current.length > 0],
  ['out of date', ({ given }) => given > 0],
  ['proposed only', ({ proposals }) => proposals > 0],
  ['no evidence', () => true],
]
/** An unclear decision comes first, since anything after it could be what was withdrawn. A decision comes before any evidence, and `evidenceStanding` still tells how that stands. A change comes before an expired date, since an exception for something else cannot just be extended. */
const PRECEDENCE: readonly [Standing, (facts: Facts) => boolean][] = [
  ['decision unclear', ({ isUnclear }) => isUnclear],
  ['reopened', ({ decision }) => decision !== undefined && decision.changed.length > 0],
  ['exception expired', ({ decision }) => decision?.expired !== undefined],
  ['exception', ({ decision }) => decision?.record.decision === 'exception'],
  ['decided', ({ decision }) => decision !== undefined],
  ...EVIDENCE_PRECEDENCE,
]

const firstThatHolds = <S>(rows: readonly [S, (facts: Facts) => boolean][], facts: Facts): S => rows.find(([, holds]) => holds(facts))![0]

/**
 * Returns what a check and its target are now, one checksum for each part, or null when the target is gone.
 * - `check`: the whole check as the policy has it, the test by which the policy sheet calls a check changed. The name and version
 *   of the policy are not in it, so an update that leaves the check alone reopens nothing.
 * - `type`: the type of the block and the types it extends in this diagram, which decide what is asked of it.
 * - `properties`: the values it has, over the defaults of a type the diagram defines. Defaults of the app's packs are left out, so
 *   a new version of the app reopens nothing.
 * - `connections`: for a block, the other end, direction and properties of each connection, whatever its id. For a connection, its two ends.
 *   For a check that asks about the block at the end of a connection, the type and properties of those blocks too.
 *
 * Position, size, colour, notes, owner, layer and the words and shape of a line are not in it. Neither is the name: a new name
 * alone changes nothing that was decided, and records find their target by id. The blocks further away than one connection do not count.
 */
export function recordFingerprint(model: Pick<Model, 'nodes' | 'edges' | 'blocks'>, check: ConditionRule, targetId: string): RecordFingerprint | null {
  const rule = contentChecksum(check)
  const asksOfEnds = check.when !== undefined && asksAboutEnds(check.when)
  /** What the block at the end of a connection is, for a check that asks about it. */
  const endOf = (id: string): unknown[] => {
    const end = asksOfEnds ? model.nodes.find((node) => node.id === id) : undefined
    if (end === undefined) return []
    const { types, defaults } = definedType(model, end.type)
    return [types, { ...defaults, ...end.props }]
  }
  const block = model.nodes.find((node) => node.id === targetId)
  if (block === undefined) {
    const edge = model.edges.find((one) => one.id === targetId)
    if (edge === undefined) return null
    return { check: rule, type: contentChecksum('connection'), properties: contentChecksum(edge.props), connections: contentChecksum([edge.from, edge.to, ...endOf(edge.from), ...endOf(edge.to)]) }
  }
  const { types, defaults } = definedType(model, block.type)
  const connections = model.edges.flatMap(({ from, to, props }) => [...(from === targetId ? [['to', to, props, ...endOf(to)]] : []), ...(to === targetId ? [['from', from, props, ...endOf(from)]] : [])])
  return {
    check: rule,
    type: contentChecksum(types),
    properties: contentChecksum({ ...defaults, ...block.props }),
    connections: contentChecksum(connections.map(stableText).toSorted()),
  }
}

/** Whether a condition tests the block at the end of a connection, in any part of it. */
function asksAboutEnds(condition: Condition): boolean {
  if ('all' in condition) return condition.all.some(asksAboutEnds)
  if ('any' in condition) return condition.any.some(asksAboutEnds)
  if ('not' in condition) return asksAboutEnds(condition.not)
  const { from, to, hasIncoming, hasOutgoing } = condition
  return from !== undefined || to !== undefined || [hasIncoming, hasOutgoing].some((link) => typeof link === 'object' && asksAboutEnds(link))
}

/** A type with those it extends, nearest first, and the defaults the diagram's own types give. */
function definedType({ blocks = [] }: Pick<Model, 'blocks'>, type: string): { types: string[]; defaults: Props } {
  const types: string[] = []
  let own: Props = {}
  let fields: Props = {}
  for (let next: string | undefined = type; next !== undefined && !types.includes(next); ) {
    types.push(next)
    const entry = blocks.find((one) => one.type === next)
    own = { ...entry?.defaults, ...own }
    fields = { ...Object.fromEntries((entry?.props ?? []).flatMap((field) => (field.default === undefined ? [] : [[field.key, field.default]]))), ...fields }
    next = entry?.extends
  }
  // As `defaultsOfNode` reads them: those of a type, its own or inherited, come before those of its fields.
  return { types, defaults: { ...fields, ...own } }
}

const keyOf = ({ policy, check, target }: CheckSubject): string => JSON.stringify([policy, check, target])

export type StandingInput = {
  model: Pick<Model, 'nodes' | 'edges' | 'blocks'>
  /** The records that read. See `readPolicyRecords`. */
  records: readonly CheckRecord[]
  /** What the other records are about, from the same reading. */
  unread: readonly UnreadRecord[]
  policies: readonly Policy[]
  /** The calendar date to go by, such as 2026-12-24. A record is good through its own date. */
  today: string
  /** Checks and targets to give a standing for even when they have no record. */
  subjects?: readonly CheckSubject[]
}

/**
 * Returns one standing for each check and target, those in `subjects` first and then the others that have records, and apart from
 * them the records whose policy, check or target is gone. Throws a RangeError when `today` is not a calendar date.
 */
export function policyRecordStandings({ model, records, unread, policies, today, subjects = [] }: StandingInput): { standings: CheckStanding[]; detached: DetachedRecord[] } {
  // Compared as text below, where a blank or malformed date would let every exception hold.
  if (!isCalendarDate(today)) throw new RangeError('today must be a calendar date written YYYY-MM-DD')
  const targets = new Set([...model.nodes, ...model.edges].map((one) => one.id))
  const goneFrom = (subject: CheckSubject): DetachedRecord['gone'] => {
    const policy = policies.find((one) => one.id === subject.policy)
    const lacksCheck = policy !== undefined && !policy.rules.some((rule) => rule.id === subject.check)
    return [...(policy === undefined ? ['policy' as const] : []), ...(lacksCheck ? ['check' as const] : []), ...(targets.has(subject.target) ? [] : ['target' as const])]
  }

  const found = new Map<string, { subject: CheckSubject; records: CheckRecord[] }>()
  for (const { policy, check, target } of subjects) {
    const subject = { policy, check, target }
    if (goneFrom(subject).length === 0) found.set(keyOf(subject), { subject, records: [] })
  }
  const detached: DetachedRecord[] = []
  for (const record of records) {
    const { policy, check, target } = record
    const known = found.get(keyOf(record))
    const gone = known === undefined ? goneFrom(record) : []
    if (gone.length > 0) detached.push({ record, gone })
    else if (known === undefined) found.set(keyOf(record), { subject: { policy, check, target }, records: [record] })
    else known.records.push(record)
  }

  for (const { policy, check, target } of unread) {
    const subject = { policy, check, target }
    if (!found.has(keyOf(subject)) && goneFrom(subject).length === 0) found.set(keyOf(subject), { subject, records: [] })
  }

  const standings = [...found.values()].map(({ subject, records: own }) => {
    const rule = policies.find((one) => one.id === subject.policy)!.rules.find((one) => one.id === subject.check)!
    const unreadHere = unread.filter((one) => keyOf(one) === keyOf(subject))
    return standingOf(subject, own, unreadHere, recordFingerprint(model, rule, subject.target)!, today)
  })
  return { standings, detached }
}

/** The UTC date of a time, and how it is ordered on that date. A date alone has no order on its day. */
const dayOf = (at: string): string => new Date(parseIsoDate(at)!).toISOString().slice(0, 10)
const DAY = 24 * 60 * 60 * 1000

/** Returns the latest decision. Of two at one time, or on one day when either has no time, it is the later in the list. */
function latestDecision(records: readonly CheckRecord[]): CheckDecision | undefined {
  const decisions = records.filter((one) => one.kind === 'decision')
  const lastDay = decisions.map((one) => dayOf(one.at)).toSorted().at(-1)
  const onLastDay = decisions.filter((one) => dayOf(one.at) === lastDay)
  if (!onLastDay.every((one) => one.at.includes('T'))) return onLastDay.at(-1)
  return onLastDay.toSorted((one, other) => parseIsoDate(one.at)! - parseIsoDate(other.at)!).at(-1)
}

/** Whether a record that does not read was surely written before a decision. */
function isBefore({ at }: UnreadRecord, decision: CheckDecision): boolean {
  if (at === undefined) return false
  if (dayOf(at) !== dayOf(decision.at)) return dayOf(at) < dayOf(decision.at)
  return at.includes('T') && decision.at.includes('T') && parseIsoDate(at)! < parseIsoDate(decision.at)!
}

function standingOf(subject: CheckSubject, records: readonly CheckRecord[], unread: readonly UnreadRecord[], now: RecordFingerprint, today: string): CheckStanding {
  const dated = <R extends CheckRecord>(record: R, date: string | undefined): DatedRecord<R> => ({
    record,
    changed: (['check', 'type', 'properties', 'connections'] as const).filter((part) => record.about[part] !== now[part]),
    ...(date !== undefined && date < today ? { expired: date } : {}),
  })
  // The latest is in force even when it is reopened or has expired: an earlier one was replaced by it. So it is also not gone back
  // to when a later one may not have been read, or when the latest is dated after tomorrow, which is today somewhere at most.
  const latest = latestDecision(records)
  const tomorrow = dayOf(new Date(parseIsoDate(today)! + DAY).toISOString())
  const isUnclear = unread.some((one) => one.mayDecide && !(latest && isBefore(one, latest))) || (latest !== undefined && dayOf(latest.at) > tomorrow)
  const decision = latest && !isUnclear ? dated(latest, latest.decision === 'exception' ? latest.until : undefined) : undefined
  const evidence = records.filter((one) => one.kind === 'evidence').map((one) => dated(one, one.goodUntil))
  const given = evidence.filter(({ record }) => isText(record.by))
  const facts: Facts = {
    isUnclear,
    ...(decision && { decision }),
    given: given.length,
    proposals: evidence.length - given.length,
    current: given.filter((one) => one.changed.length === 0 && one.expired === undefined).map((one) => one.record),
  }
  return { ...subject, standing: firstThatHolds(PRECEDENCE, facts), evidenceStanding: firstThatHolds(EVIDENCE_PRECEDENCE, facts), ...(decision && { decision }), evidence, unread: unread.length }
}
