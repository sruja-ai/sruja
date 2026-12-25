import { safeHref } from '../model/about.ts'
import { policiesOf } from '../model/appliedPolicies.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import type { CheckRecord } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import { policyRecordStandings } from '../rules/policyRecordStanding.ts'
import type { CheckStanding, CheckSubject, DatedRecord } from '../rules/policyRecordStanding.ts'
import { RECORDS_GUIDANCE, STANDING_REASONS, decisionWords, lapsedWords, notInForceWords, unreadWords } from '../rules/policyRecordWords.ts'
import { detachedRecordName } from './detachedRecordName.ts'
import { escapeMarkdownWords, markdownHref } from './markdownText.ts'
import { namesOfTargets } from './targetName.ts'

const subjectKey = ({ policy, check, target }: CheckSubject): string => JSON.stringify([policy, check, target])

function recordLines(dated: DatedRecord<CheckRecord>): string[] {
  const { record } = dated
  const lapsed = lapsedWords(dated).map((words) => `  ${words}`)
  if (record.kind === 'decision') return [`  Decision by ${escapeMarkdownWords(record.by)} on ${record.at}: ${decisionWords(record)}. ${escapeMarkdownWords(record.reason)}`, ...lapsed]
  const { by } = record
  if (record.restricted === true) return [`  Restricted evidence${typeof by === 'string' ? '' : ', proposed by an agent'}. Ask: ${escapeMarkdownWords(record.ask)}`]
  const author = typeof by === 'string' ? `Evidence by ${escapeMarkdownWords(by)} on ${record.at}` : `Proposed by the agent ${escapeMarkdownWords(by.agent)} on ${record.at}, which read ${escapeMarkdownWords(by.revision)}`
  const href = safeHref(record.link)
  return [`  ${author}: ${record.says}. ${escapeMarkdownWords(record.words)}`, ...(href ? [`  Link: ${markdownHref(href)}`] : []), ...(record.goodUntil === undefined ? [] : [`  Good until ${record.goodUntil}.`]), ...lapsed]
}

/** `decisions` is how many the records hold about the check and target of `one`. */
function standingLines(model: Model, one: CheckStanding, decisions: number): string[] {
  const policy = policiesOf(model).find(({ id }) => id === one.policy)
  const question = policy?.rules.find(({ id }) => id === one.check)?.question ?? one.check
  const beside = one.standing === one.evidenceStanding ? '' : ` Its evidence: ${one.evidenceStanding}.`
  const reason = STANDING_REASONS[one.standing]
  const notInForce = decisions - (one.decision ? 1 : 0)
  return [
    `- **${escapeMarkdownWords(question)}** (${escapeMarkdownWords(policy?.name ?? one.policy)}) — ${escapeMarkdownWords(namesOfTargets(model, [{ targetId: one.target }])[0]!)}: ${one.standing}.${beside}`,
    ...(reason ? [`  ${reason}`] : []),
    ...(one.decision ? recordLines(one.decision) : []),
    ...one.evidence.flatMap(recordLines),
    ...(notInForce > 0 ? [`  ${notInForceWords(notInForce)}`] : []),
    ...(one.unread > 0 ? [`  ${unreadWords(one.unread)}`] : []),
  ]
}

/** Returns the part of the design notes with the evidence and decisions about policy checks, as of the calendar date `today`. No lines for a diagram without records. */
export function policyRecordNotes(model: Model, today: string): string[] {
  const { records, unread, warnings } = readPolicyRecords(model.policyRecords)
  if (records.length + warnings.length === 0) return []
  const decisionsAbout = new Map<string, number>()
  for (const record of records) if (record.kind === 'decision') decisionsAbout.set(subjectKey(record), (decisionsAbout.get(subjectKey(record)) ?? 0) + 1)
  const { standings, detached } = policyRecordStandings({ model, records, unread, policies: policiesOf(model), today })
  return [
    '', '## Evidence and decisions', '', RECORDS_GUIDANCE, '',
    ...standings.flatMap((one) => standingLines(model, one, decisionsAbout.get(subjectKey(one)) ?? 0)),
    ...detached.flatMap(({ record, gone }) => [`- ${escapeMarkdownWords(detachedRecordName(model, { record, gone }))}`, ...recordLines({ record, changed: [] })]),
    ...(warnings.length === 0 ? [] : ['', `Records that could not be read, kept in the file and not used: ${warnings.length}.`]),
  ]
}
