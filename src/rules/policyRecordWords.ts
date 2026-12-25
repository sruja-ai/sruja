import type { CheckDecision, CheckRecord } from '../model/policyRecords.ts'
import type { DatedRecord, Standing } from './policyRecordStanding.ts'

/* The words for evidence, decisions and how a check stands, the same on screen, in exports and on the command line. None says a control is met. */

export const RECORDS_GUIDANCE = 'Evidence and decisions are design review guidance, not certification. They do not change what the review asks.'
export const DECISION_UNCLEAR = 'A later decision may be in a record that could not be read, or the latest is dated after tomorrow.'

/** Why a check stands as it does, for each standing that asks for something. */
export const STANDING_REASONS: Partial<Record<Standing, string>> = {
  'decision unclear': DECISION_UNCLEAR,
  reopened: 'What was decided about has changed since the decision, so it needs another look.',
  'exception expired': 'The date of the exception has gone by.',
  conflicting: 'Current evidence says different things.',
  'out of date': 'None of the evidence is current: its date has gone by, or what it was about has changed.',
  restricted: 'All current evidence is restricted.',
  'proposed only': 'Only agents gave evidence. A person has given none yet.',
}

export const decisionWords = (record: CheckDecision): string => (record.decision === 'exception' ? `exception until ${record.until}` : record.decision)

/** Returns what has changed since a record was written, and whether its date has gone by. */
export const lapsedWords = ({ changed, expired }: Pick<DatedRecord<CheckRecord>, 'changed' | 'expired'>): string[] => [
  ...(changed.length === 0 ? [] : [`Changed since: ${changed.join(', ')}.`]),
  ...(expired === undefined ? [] : ['Its date has gone by.']),
]

export const notInForceWords = (count: number): string => `Decisions not in force: ${count}`
export const unreadWords = (count: number): string => `Records about it that could not be read: ${count}.`
