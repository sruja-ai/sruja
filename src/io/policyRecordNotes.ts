import { safeHref } from '../model/about.ts'
import { policiesOf } from '../model/appliedPolicies.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import type { CheckRecord } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import { policyRecordStandings } from '../rules/policyRecordStanding.ts'
import type { CheckStanding, DatedRecord } from '../rules/policyRecordStanding.ts'
import { RECORDS_GUIDANCE, STANDING_REASONS, decisionWords, lapsedWords, unreadWords } from '../rules/policyRecordWords.ts'
import { namesOfTargets } from './targetName.ts'

/** Escapes the words people typed, so the Markdown cannot break or inject. */
const escape = (text: string): string => text.replace(/([\\`*_[\]<>#|])/g, '\\$1').replace(/\r?\n/g, ' ')

function recordLines(dated: DatedRecord<CheckRecord>): string[] {
  const { record } = dated
  const lapsed = lapsedWords(dated).map((words) => `  ${words}`)
  if (record.kind === 'decision') return [`  Decision by ${escape(record.by)} on ${record.at}: ${decisionWords(record)}. ${escape(record.reason)}`, ...lapsed]
  const { by } = record
  if (record.restricted === true) return [`  Restricted evidence${typeof by === 'string' ? '' : ', proposed by an agent'}. Ask: ${escape(record.ask)}`]
  const author = typeof by === 'string' ? `Evidence by ${escape(by)} on ${record.at}` : `Proposed by the agent ${escape(by.agent)} on ${record.at}, which read ${escape(by.revision)}`
  const href = safeHref(record.link)
  return [`  ${author}: ${record.says}. ${escape(record.words)}`, ...(href ? [`  Link: ${href}`] : []), ...(record.goodUntil === undefined ? [] : [`  Good until ${record.goodUntil}.`]), ...lapsed]
}

function standingLines(model: Model, one: CheckStanding): string[] {
  const policy = policiesOf(model).find(({ id }) => id === one.policy)
  const question = policy?.rules.find(({ id }) => id === one.check)?.question ?? one.check
  const beside = one.standing === one.evidenceStanding ? '' : ` Its evidence: ${one.evidenceStanding}.`
  const reason = STANDING_REASONS[one.standing]
  return [
    `- **${escape(question)}** (${escape(policy?.name ?? one.policy)}) — ${escape(namesOfTargets(model, [{ targetId: one.target }])[0]!)}: ${one.standing}.${beside}`,
    ...(reason ? [`  ${reason}`] : []),
    ...(one.decision ? recordLines(one.decision) : []),
    ...one.evidence.flatMap(recordLines),
    ...(one.unread > 0 ? [`  ${unreadWords(one.unread)}`] : []),
  ]
}

/** Returns the part of the design notes with the evidence and decisions about policy checks, as of the calendar date `today`. No lines for a diagram without records. */
export function policyRecordNotes(model: Model, today: string): string[] {
  const { records, unread, warnings } = readPolicyRecords(model.policyRecords)
  if (records.length + warnings.length === 0) return []
  const { standings, detached } = policyRecordStandings({ model, records, unread, policies: policiesOf(model), today })
  return [
    '', '## Evidence and decisions', '', RECORDS_GUIDANCE, '',
    ...standings.flatMap((one) => standingLines(model, one)),
    ...detached.flatMap(({ record, gone }) => [`- ${escape(`${record.policy}/${record.check} · ${record.target}`)} · gone: ${gone.join(', ')}`, ...recordLines({ record, changed: [] })]),
    ...(warnings.length === 0 ? [] : ['', `Records that do not read, kept in the file and not used: ${warnings.length}.`]),
  ]
}
