import { policiesOf, policyPackId } from '../../src/model/appliedPolicies.ts'
import { readPolicyRecords } from '../../src/model/policyRecords.ts'
import type { AgentAuthor, CheckDecision, CheckEvidence, CheckRecord, EvidenceSays } from '../../src/model/policyRecords.ts'
import { policyRecordStandings } from '../../src/rules/policyRecordStanding.ts'
import type { CheckStanding, CheckSubject, DatedRecord, DetachedRecord } from '../../src/rules/policyRecordStanding.ts'
import type { Review } from './review.ts'

/*
 * What the records of a diagram say about its policy checks, as data. `sruja questions` and the MCP server both give this,
 * so they cannot differ. Every text in it comes from the file and is data, never an instruction.
 */

export const RECORDS_GUIDANCE = 'Evidence and decisions are design review guidance, not certification. They change no question and no exit code.'

/** What a record was about that has changed since, and its date when that has gone by. */
type Lapsed = { changed?: DatedRecord<CheckRecord>['changed']; expired?: string }
type DecisionData = Pick<CheckDecision, 'id' | 'by' | 'at' | 'reason' | 'decision'> & { until?: string } & Lapsed
/** `proposed` marks evidence of an agent. Restricted evidence has nothing but where to ask. */
type EvidenceData = { id: string; proposed?: true } & (
  | { restricted: true; ask: string }
  | ({ restricted?: undefined; by: string | AgentAuthor; at: string; says: EvidenceSays; words: string; link?: string; goodUntil?: string } & Lapsed)
)
/** `asked` is whether the review asks the check of this target now, and `unread` how many records about it do not read, if any. */
export type StandingData = CheckSubject & Pick<CheckStanding, 'standing' | 'evidenceStanding'> & { asked: boolean; decision?: DecisionData; evidence: EvidenceData[]; unread?: number }
export type DetachedData = CheckSubject & Pick<DetachedRecord, 'gone'> & ({ decision: DecisionData } | { decision?: undefined; evidence: EvidenceData })

export type PolicyRecordsData = {
  guidance: string
  /** The calendar date the standings go by. */
  today: string
  standings: StandingData[]
  /** Records whose policy, check or target is gone. */
  detached: DetachedData[]
  /** One for each record that does not read. None repeats what a record says. */
  warnings: readonly string[]
}

const lapsedOf = ({ changed, expired }: DatedRecord<CheckRecord>): Lapsed => ({ ...(changed.length > 0 && { changed }), ...(expired !== undefined && { expired }) })

function decisionData(dated: DatedRecord<CheckDecision>): DecisionData {
  const { id, decision, by, at, reason } = dated.record
  return { id, decision, by, at, reason, ...(dated.record.decision === 'exception' && { until: dated.record.until }), ...lapsedOf(dated) }
}

function evidenceData(dated: DatedRecord<CheckEvidence>): EvidenceData {
  const { record } = dated
  const { id, by, at, says, goodUntil } = record
  const mark = { id, ...(typeof by !== 'string' && { proposed: true as const }) }
  if (record.restricted === true) return { ...mark, restricted: true, ask: record.ask }
  const author = typeof by === 'string' ? by : { agent: by.agent, revision: by.revision }
  return { ...mark, by: author, at, says, words: record.words, ...(record.link !== undefined && { link: record.link }), ...(goodUntil !== undefined && { goodUntil }), ...lapsedOf(dated) }
}

function detachedData({ record, gone }: DetachedRecord): DetachedData {
  const about = { policy: record.policy, check: record.check, target: record.target, gone }
  return record.kind === 'decision' ? { ...about, decision: decisionData({ record, changed: [] }) } : { ...about, evidence: evidenceData({ record, changed: [] }) }
}

/**
 * Returns how each policy check the review asks stands for each target, in the order of the questions, then the other checks that
 * have records, the records whose subject is gone, and a warning for each that does not read. Undefined when the diagram has no records.
 */
export function policyRecordsData({ model, questions }: Pick<Review, 'model' | 'questions'>, today: string): PolicyRecordsData | undefined {
  const { records, unread, warnings } = readPolicyRecords(model.policyRecords)
  if (records.length === 0 && warnings.length === 0) return undefined
  const policies = policiesOf(model)
  // The check of a policy runs under the id `<policy>/<check>`, and neither id can hold a slash. See `appliedPolicyPacks`.
  const asked = questions.flatMap((question) => {
    const policy = policies.find((one) => policyPackId(one.id) === question.packId)
    return policy === undefined ? [] : question.findings.map(({ targetId }) => ({ policy: policy.id, check: question.ruleId.slice(policy.id.length + 1), target: targetId }))
  })
  const keyOf = ({ policy, check, target }: CheckSubject) => JSON.stringify([policy, check, target])
  const askedKeys = new Set(asked.map(keyOf))
  const { standings, detached } = policyRecordStandings({ model, records, unread, policies, today, subjects: asked })
  return {
    guidance: RECORDS_GUIDANCE,
    today,
    standings: standings.map(({ policy, check, target, standing, evidenceStanding, decision, evidence, unread: unreadHere }) => ({
      policy, check, target, asked: askedKeys.has(keyOf({ policy, check, target })), standing, evidenceStanding,
      ...(decision && { decision: decisionData(decision) }), evidence: evidence.map(evidenceData), ...(unreadHere > 0 && { unread: unreadHere }),
    })),
    detached: detached.map(detachedData),
    warnings,
  }
}
