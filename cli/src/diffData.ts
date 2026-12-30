import { compareDesigns, reviewDiff, summarizeChanges } from '../../src/io/compare.ts'
import { laterTargetOf, lostRetryEvidenceTest } from '../../src/io/lostRetryEvidence.ts'
import type { UnresolvedCheck } from '../../src/rules/decisionCheck.ts'
import type { Finding } from '../../src/rules/types.ts'
import type { Review } from './review.ts'
import { retryBoundChanges, retryBoundLine, type RetryBoundChange } from './retryBounds.ts'

/** What changed between two reviews of a drawing: the lines a watcher reads, and the questions settled, unverified, added or kept, and the retry bounds that grew or are no longer known. */
export function diffData(before: Review, after: Review): { lines: string[]; settled: string[]; unverified: string[]; added: string[]; kept: string[]; retryBounds: RetryBoundChange[] } {
  const changes = reviewDiff(before.model, after.model)
  // The earlier drawing is "mine" here: what it asks and the later one does not is what the change settles.
  const questions = compareDesigns(before.model, after.model, before.packs, after.packs)
  const nameOf = (id: string) => after.model.nodes.find((node) => node.id === id)?.name ?? before.model.nodes.find((node) => node.id === id)?.name ?? id
  const retryBounds = retryBoundChanges(before, after)
  return {
    lines: [...summarizeChanges(changes, questions, nameOf), ...retryBounds.map(retryBoundLine)],
    settled: questions.settled.map((question) => question.question),
    unverified: questions.unverified.map((question) => question.question),
    added: questions.added.map((question) => question.question),
    kept: questions.kept.map((question) => question.question),
    retryBounds,
  }
}

/**
 * What one blocking finding is known by to the gate diff: its rule, its subject and its property,
 * kept apart however their names read — an id may carry a colon, so a joined text would call two
 * different findings the same — and the bound decision it speaks for, so two decisions about one
 * connection are two. Its outcome is left out, so a change that only confirms a number is
 * not read as a new invariant: the invariant was already there, waiting to be proven.
 */
const identityOf = (finding: Finding, target: string | null = finding.targetId): string => JSON.stringify([finding.ruleId, target, finding.propertyKey ?? null, finding.decisionBinding?.decisionId ?? null])

/**
 * The same invariant as the gate names it, in the text of a diff and in `addedInvariants`: the rule, what
 * it is about, how it came out, and which property it is about when it is about one — as every release
 * since v0.2.0 has named it — then, after a #, the bound decision it speaks for when it speaks for one.
 * The name is for reading, and for a CI that matches it; which invariants are
 * new is decided by `identityOf`, which leaves the outcome out.
 */
const saidInvariant = (finding: Finding): string =>
  `${finding.ruleId}@${finding.targetId}:${finding.outcome ?? 'violated'}${finding.propertyKey === undefined ? '' : `:${finding.propertyKey}`}${finding.decisionBinding === undefined ? '' : `#${finding.decisionBinding.decisionId}`}`

/** What one unresolved decision check is known by to the gate diff: its source, the decision or the record it is about, and the connection when it is about one. */
export function unresolvedIdentity(check: UnresolvedCheck): string {
  return JSON.stringify([check.source, check.decisionId ?? null, check.at ?? null, check.edgeId ?? null])
}

/** The unresolved decision checks the later drawing has and the earlier one did not. One that was already there does not fail the gate. */
export function newUnresolved(before: Review | undefined, after: Review): UnresolvedCheck[] {
  const had = new Set((before?.unresolved ?? []).map(unresolvedIdentity))
  return after.unresolved.filter((check) => !had.has(unresolvedIdentity(check)))
}

function newInvariants(before: Review | undefined, after: Review): string[] {
  // The gate reads only what the change made worse: an invariant the later drawing has and the
  // earlier one did not. One that was already there, or one the change settles, does not fail it.
  const had = new Set<string>()
  if (before) {
    const target = laterTargetOf(before.model, after.model)
    for (const finding of before.blocking) had.add(identityOf(finding, target(finding)))
  }
  return [...new Map(after.blocking.filter((finding) => !had.has(identityOf(finding))).map((finding) => [identityOf(finding), finding] as const)).values()].sort(
    (one, other) => saidInvariant(one).localeCompare(saidInvariant(other)),
  ).map(saidInvariant)
}

/** The invariants the earlier drawing had that ended only because a retry count is no longer recorded, named as `saidInvariant` names an unverified one. */
function unverifiedInvariants(before: Review, after: Review): string[] {
  const isUnverified = lostRetryEvidenceTest(before.model, after.model, after.packs, after.blocking, { includeDismissed: true })
  return before.blocking.filter(isUnverified).map((finding) => saidInvariant({ ...finding, outcome: 'unverified' })).sort((one, other) => one.localeCompare(other))
}

export function compareFiles(oldReviews: Review[], newReviews: Review[]) {
  const [first] = oldReviews
  const [last] = newReviews
  if (first && last && oldReviews.length === 1 && newReviews.length === 1) {
    return { ...diffData(first, last), addedInvariants: newInvariants(first, last), unverifiedInvariants: unverifiedInvariants(first, last) }
  }

  const before = new Map(oldReviews.map((review) => [review.name, review]))
  const after = new Map(newReviews.map((review) => [review.name, review]))
  const result: Omit<ReturnType<typeof diffData>, 'retryBounds'> & { retryBounds: (RetryBoundChange & { diagram?: string })[]; addedInvariants: string[]; unverifiedInvariants: string[] } = {
    lines: [], settled: [], unverified: [], added: [], kept: [], retryBounds: [], addedInvariants: [], unverifiedInvariants: [],
  }
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(name)
    const current = after.get(name)
    const label = name === undefined ? '(unnamed)' : JSON.stringify(name)
    const qualify = (line: string) => `${label}: ${line}`
    if (!current) {
      result.lines.push(`removed diagram ${label}`)
      continue
    }
    result.addedInvariants.push(...newInvariants(previous, current).map(qualify))
    if (!previous) {
      result.lines.push(`added diagram ${label}`)
      continue
    }
    result.unverifiedInvariants.push(...unverifiedInvariants(previous, current).map(qualify))
    const changes = diffData(previous, current)
    for (const key of ['lines', 'settled', 'unverified', 'added', 'kept'] as const) {
      for (const line of changes[key]) result[key].push(qualify(line))
    }
    result.retryBounds.push(...changes.retryBounds.map((change) => (name === undefined ? change : { diagram: name, ...change })))
  }
  return result
}
