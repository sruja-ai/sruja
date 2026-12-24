import { resourceLineText } from '../../src/io/resources/resourceMatchLines.ts'
import { namesOfTargets } from '../../src/io/targetName.ts'
import { policyPackId } from '../../src/model/appliedPolicies.ts'
import type { Model } from '../../src/model/types.ts'
import type { Question } from '../../src/rules/engine.ts'
import type { DetachedData, PolicyRecordsData, StandingData } from './policyRecordsData.ts'

/* The records of policy checks as lines of text. Every text of the file has its control characters escaped, so it cannot make up another line. */

/** A line of ours with texts of the file in it, each escaped. */
const line = (parts: TemplateStringsArray, ...texts: string[]): string => String.raw({ raw: parts }, ...texts.map((text) => resourceLineText(text)))

const lapsedLines = ({ changed, expired }: { changed?: string[]; expired?: string }): string[] => [
  ...(changed === undefined ? [] : [`        Changed since: ${changed.join(', ')}.`]),
  ...(expired === undefined ? [] : ['        Its date has gone by.']),
]

function decisionLines(decision: NonNullable<StandingData['decision']>): string[] {
  const until = decision.until === undefined ? '' : ` until ${decision.until}`
  return [line`      Decision by ${decision.by} on ${decision.at}: ${decision.decision + until}. ${decision.reason}`, ...lapsedLines(decision)]
}

function evidenceLines(evidence: StandingData['evidence'][number]): string[] {
  if (evidence.restricted) return [line`      Restricted evidence${evidence.proposed ? ', proposed by an agent' : ''}. Ask: ${evidence.ask}`]
  const { by, at, says, words, link, goodUntil } = evidence
  return [
    typeof by === 'string' ? line`      Evidence by ${by} on ${at}: ${says}. ${words}` : line`      Proposed by the agent ${by.agent} on ${at}, which read ${by.revision}: ${says}. ${words}`,
    ...(link === undefined ? [] : [line`        Link: ${link}`]),
    ...(goodUntil === undefined ? [] : [`        Good until ${goodUntil}.`]),
    ...lapsedLines(evidence),
  ]
}

function standingLines(model: Model, one: StandingData): string[] {
  const [name] = namesOfTargets(model, [{ targetId: one.target }]) as [string]
  const beside = one.standing === one.evidenceStanding ? '' : ` Its evidence: ${one.evidenceStanding}.`
  return [
    line`    ${name}: ${one.standing}.${beside}`,
    ...(one.standing === 'decision unclear' ? ['      A later decision may be in a record that does not read, or the latest is dated after tomorrow.'] : []),
    ...(one.decision ? decisionLines(one.decision) : []),
    ...one.evidence.flatMap(evidenceLines),
    ...(one.unread === undefined ? [] : [`      Records about it that do not read: ${one.unread}.`]),
  ]
}

const detachedLines = (one: DetachedData): string[] => [
  line`    ${one.policy}/${one.check} · ${one.target} · gone: ${one.gone.join(', ')}`,
  ...(one.decision ? decisionLines(one.decision) : evidenceLines(one.evidence)),
]

/** Returns how the check of a question stands for each of its targets. No lines for a question no policy asks. */
export function questionRecordLines(model: Model, question: Question, { standings }: PolicyRecordsData): string[] {
  const targets = new Set(question.findings.map((finding) => finding.targetId))
  const own = standings.filter((one) => one.asked && question.packId === policyPackId(one.policy) && question.ruleId === `${one.policy}/${one.check}` && targets.has(one.target))
  // A question can be about thousands of blocks, so those without a record share one line.
  const isBare = (one: StandingData) => one.standing === 'no evidence' && one.unread === undefined
  const bare = own.filter(isBare)
  const names = namesOfTargets(model, bare.map((one) => ({ targetId: one.target })))
  return [...own.filter((one) => !isBare(one)).flatMap((one) => standingLines(model, one)), ...(bare.length === 0 ? [] : [line`    ${names.join(', ')}: no evidence.`])]
}

/** Returns the records no question shows, a warning for each that does not read, and that all of them are guidance. */
export function otherRecordLines(model: Model, { standings, detached, warnings, guidance }: PolicyRecordsData): string[] {
  const quiet = standings.filter((one) => !one.asked)
  return [
    ...(quiet.length === 0 ? [] : ['  records of checks that ask nothing now:']),
    ...quiet.flatMap((one) => [line`    ${one.policy}/${one.check}`, ...standingLines(model, one)]),
    ...(detached.length === 0 ? [] : ['  records whose policy, check or target is gone:']),
    ...detached.flatMap(detachedLines),
    ...warnings.map((warning) => `  warning: ${warning}`),
    `  ${guidance}`,
  ]
}
