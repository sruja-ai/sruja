import { unknownReasonSentence, violationWhy } from '../../../rules/decisionBindingWords.ts'
import { decisionCheckOf } from '../../../rules/decisionCheck.ts'
import type { Finding, Rule } from '../../../rules/types.ts'

/*
 * One accepted decision bound to a database and the one service that may reach straight into it
 * (#1124). The rule is the way the bound decisions reach the review and the canvas: every
 * conflicting connection is an invariant proven by the drawing, and a connection into the database
 * the check cannot read is one it cannot settle. What could not be checked as a whole is not a
 * finding — a finding is about a connection — and is read from `decisionCheckOf` by the review and
 * the gate instead. A drawing without a binding is asked nothing.
 */

const id = 'core-decision-database-access'
const question = 'Who may reach straight into this database?'
const suggestion = 'Route the access through the permitted service, or supersede the decision if the team now allows this.'

/** The rule of #1124: an invariant about each connection that contradicts a bound decision, and about each into the bound database that the check cannot read. */
export const decisionDatabaseAccess: Rule = {
  id,
  severity: 'high',
  kind: 'invariant',
  // A line that says one block depends on the other reaches the database as far as the decision is concerned, so this rule asks about it too.
  inside: true,
  question,
  why: 'A team decision says which service may reach straight into a database, usually to limit who touches its data. A connection from any other service contradicts it, and is cheapest to change while it is still only drawn.',
  suggestion,
  evaluate: ({ model }) => {
    const check = decisionCheckOf(model)
    const violated: Finding[] = check.violations.map((violation) => ({
      ruleId: id,
      packId: 'core',
      severity: 'high',
      kind: 'invariant',
      outcome: 'violated',
      targetId: violation.edgeId,
      question,
      why: violationWhy(model, violation),
      suggestion,
      decisionBinding: { decisionId: violation.decisionId, databaseId: violation.databaseId, serviceId: violation.serviceId, callerId: violation.callerId },
    }))
    const unverified: Finding[] = check.edgeUnknowns.map((unknown) => ({
      ruleId: id,
      packId: 'core',
      severity: 'high',
      kind: 'invariant',
      outcome: 'unverified',
      targetId: unknown.edgeId,
      question,
      why: `Decision ${unknown.decisionId} may be contradicted on this connection, but ${continued(unknownReasonSentence(unknown.reason))}`,
      suggestion: 'Say what this connection does, then check the decision again.',
      decisionBinding: { decisionId: unknown.decisionId, databaseId: unknown.databaseId, serviceId: unknown.serviceId, callerId: model.edges.find((edge) => edge.id === unknown.edgeId)?.from ?? '' },
    }))
    return [...violated, ...unverified]
  },
}

/** The same sentence, to follow a comma: its first letter small. */
function continued(sentence: string): string {
  return sentence.charAt(0).toLowerCase() + sentence.slice(1)
}
