import { decisionHistory, decisionLine, type DecisionChange } from './decisionHistory.ts'
import { isPolicyPack } from '../model/appliedPolicies.ts'
import { withdrawnFindings, withdrawalLine } from './reviewCoverage.ts'
import { policyChanges } from './policyBaseline.ts'
import type { PackManifest } from '../packs/types.ts'
import { questionKey, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { lostRetryEvidenceTest } from './lostRetryEvidence.ts'
import { namesOfTargets } from './targetName.ts'
import type { Model } from '../model/types.ts'
import { changedKeysOf, changedKeysOfBlock, endsMoved, type DesignDiff } from './designDiff.ts'

export * from './designDiff.ts'

/**
 * The case for a change, said by the review itself (story 7): the questions the proposed design
 * settles, the ones both designs are asked, and the ones the change adds. Two drawings, one review,
 * side by side.
 *
 * Questions are matched by their key — the rule that asks, how seriously, and in what words — so a
 * question that reads the same in two separate designs counts as asked by both, whatever its target.
 * They need not share how their blocks were numbered: each question is named from the design the
 * review asked it of, so an id that both drawings gave to different blocks is no confusion.
 *
 * Two versions of one design do share their ids, so there each block and connection counts on its own:
 * a question that was asked about one block and is now asked about another too is added for that other.
 */

/** What a question is about, in the names of the drawing: one name, or several, or the two ends of a connection. */
export function aboutOf(model: Model, question: Question): string {
  return namesOfTargets(model, question.findings).join(', ')
}

export type DesignComparison = {
  /** Questions this design is asked and the other is not: what the change settles. */
  settled: Question[]
  withdrawn?: Question[]
  policies?: string[]
  decisions?: DecisionChange[]
  /** Questions the other design is not asked only because it no longer records a retry count this one does. Nothing shows they were answered. */
  unverified: Question[]
  /** Questions both designs are asked. */
  kept: Question[]
  /** Questions the other design is asked and this one is not: what the change takes on. */
  added: Question[]
}

const comparisonKey = (q: Question) => isPolicyPack({ id: q.packId }) ? JSON.stringify([q.packId, q.ruleId]) : questionKey(q)

export function compareDesigns(mine: Model, other: Model, minePacks: readonly PackManifest[], otherPacks: readonly PackManifest[]): DesignComparison {
  const keysOf = (list: readonly Question[]) => new Set(list.map(comparisonKey))
  // Each design is asked what its own packs make of it, as it would be asked with the drawing open: a block of a
  // pack this design does not read is a kind of nothing, and a review run without the pack asks nothing of it.
  const before = runRules(mine, minePacks)
  const otherFindings = runRules(other, otherPacks)
  const withdrawn = withdrawnFindings(mine, other, before, otherFindings, minePacks)
  const policies = policyChanges(mine, other)
  const decisions = decisionHistory(mine, other)
  const mineAsked = mergeFindings(before.filter(f => !withdrawn.has(f)))
  const otherAsked = mergeFindings(otherFindings)
  const otherKeys = keysOf(otherAsked)
  const mineKeys = keysOf(mineAsked)
  const isUnverified = lostRetryEvidenceTest(mine, other, otherPacks, otherFindings)
  // Of each question, only the findings to keep. A question left with none is dropped.
  const aboutThose = (asked: readonly Question[], keep: (finding: Finding, question: Question) => boolean) =>
    asked.map((question) => ({ ...question, findings: question.findings.filter((finding) => keep(finding, question)) })).filter((question) => question.findings.length > 0)
  const isSameDesign = areVersionsOfOneDesign(mine, other)
  const mineSubjects = subjectsByQuestion(mine, mineAsked)
  const otherSubjects = subjectsByQuestion(other, otherAsked)
  const isInOther = (finding: Finding, question: Question) =>
    isSameDesign ? otherSubjects.get(comparisonKey(question))?.has(subjectOf(mine, finding)) === true : otherKeys.has(comparisonKey(question))
  const isInMine = (finding: Finding, question: Question) =>
    isSameDesign ? mineSubjects.get(comparisonKey(question))?.has(subjectOf(other, finding)) === true : mineKeys.has(comparisonKey(question))
  return {
    ...(withdrawn.size ? { withdrawn: mergeFindings([...withdrawn]) } : {}),
    ...(decisions.length ? { decisions } : {}),
    ...(policies.length ? { policies } : {}),
    settled: aboutThose(mineAsked, (finding, question) => !isInOther(finding, question) && !isUnverified(finding)),
    unverified: aboutThose(mineAsked, (finding, question) => !isInOther(finding, question) && isUnverified(finding)),
    kept: aboutThose(mineAsked, isInOther),
    added: aboutThose(otherAsked, (finding, question) => !isInMine(finding, question)),
  }
}

/** Whether most blocks of the smaller drawing stand in the other under the same id and name. Ids alone do not tell: every drawing numbers its first service `svc1`. */
function areVersionsOfOneDesign(mine: Model, other: Model): boolean {
  const names = new Map(mine.nodes.map((node) => [node.id, node.name]))
  const shared = other.nodes.filter((node) => names.get(node.id) === node.name).length
  return shared * 2 > Math.min(mine.nodes.length, other.nodes.length)
}

/** What a finding is about, the same in every version of a design: the id of a block, or the ends of a connection, since an import numbers connections afresh. */
function subjectOf(model: Model, { targetId }: Finding): string {
  const edge = model.edges.find((one) => one.id === targetId)
  return edge ? JSON.stringify([edge.from, edge.to]) : targetId
}

function subjectsByQuestion(model: Model, asked: readonly Question[]): Map<string, Set<string>> {
  const subjects = new Map<string, Set<string>>()
  for (const question of asked) {
    const key = comparisonKey(question)
    const known = subjects.get(key) ?? new Set<string>()
    for (const finding of question.findings) known.add(subjectOf(model, finding))
    subjects.set(key, known)
  }
  return subjects
}

/**
 * The lines a watcher reads about a change, one change to a line: the blocks first, then the connections, then
 * the questions the change settles and takes on, then the diagrams beneath, then the comments and the flows.
 * Every line is said — keeping the list short with a count of the rest is a matter of where it is shown, not of this.
 */
export function summarizeChanges(diff: DesignDiff, questions: DesignComparison, names: (id: string) => string): string[] {
  // The ends of a connection are named as `aboutOf` names them: from the drawing, or else the id itself.
  const nameOf = (id: string) => names(id) || id
  // `names` gives a renamed block its later name, and where a connection was is said with the earlier one.
  const earlierNames = new Map(diff.blocksRenamed.map(({ before }) => [before.id, before.name]))
  const earlierNameOf = (id: string) => earlierNames.get(id) ?? nameOf(id)
  const lines: string[] = []
  for (const node of diff.blocksAdded) lines.push(`+ ${node.name} (${node.type})`)
  for (const node of diff.blocksRemoved) lines.push(`− ${node.name}`)
  for (const rename of diff.blocksRenamed) lines.push(`${rename.before.name} → ${rename.after.name}`)
  for (const connection of diff.connectionsAdded) lines.push(`+ ${nameOf(connection.from)} → ${nameOf(connection.to)}${connection.label ? ` (${connection.label})` : ''}`)
  for (const connection of diff.connectionsRemoved) lines.push(`− ${nameOf(connection.from)} → ${nameOf(connection.to)}`)
  for (const change of diff.connectionsChanged) {
    const was = endsMoved(change) ? [`was ${earlierNameOf(change.before.from)} → ${earlierNameOf(change.before.to)}`] : []
    lines.push(`${nameOf(change.after.from)} → ${nameOf(change.after.to)}: ${[...was, ...changedKeysOf(change.before, change.after)].join(', ')}`)
  }
  for (const { before, after } of diff.blocksChanged) {
    const type = before.type === after.type ? [] : [`type ${before.type} → ${after.type}`]
    lines.push(`${after.name}: ${[...type, ...changedKeysOfBlock(before, after)].join(', ')}`)
  }
  for (const node of diff.linkedSystemsChanged) lines.push(`${node.name}: the published system it stands for`)
  lines.push(...(questions.policies ?? []), ...(questions.decisions ?? []).map(decisionLine))
  for (const question of questions.withdrawn ?? []) {
    for (const finding of question.findings) lines.push(withdrawalLine(finding, nameOf(finding.targetId)))
  }
  if (questions.settled.length > 0 || questions.added.length > 0) {
    lines.push(`${questions.settled.length} settled · ${questions.added.length} new${questions.added[0] ? `: "${questions.added[0].question}"` : ''}`)
  }
  if (questions.unverified.length > 0) {
    lines.push(`${questions.unverified.length} unverified, a retry count is no longer recorded: "${questions.unverified[0]!.question}"`)
  }
  for (const node of diff.diagramsBeneathAdded) lines.push(`+ "${node.name} inside"`)
  for (const one of diff.commentsAdded) lines.push(`+ comment on ${nameOf(one.target)}`)
  for (const one of diff.commentsRemoved) lines.push(`− comment on ${nameOf(one.target)}`)
  for (const one of diff.commentsChanged) lines.push(`comment on ${nameOf(one.after.target)}: other words`)
  for (const one of diff.flowsAdded) lines.push(`+ flow "${one.name}"`)
  for (const one of diff.flowsRemoved) lines.push(`− flow "${one.name}"`)
  for (const one of diff.flowsChanged) lines.push(`flow "${one.after.name}": the steps moved`)
  return lines
}
