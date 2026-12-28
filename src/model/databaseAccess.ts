import { interactionOf, type Interaction } from './connections.ts'
import type { Model } from './types.ts'

/*
 * One accepted decision bound to the pair of stable ids it speaks about (#1124): the one service
 * that may reach straight into one database, and that database. A lead records the decision first
 * and binds the two ids after; this check then reads the drawing and says what the binding means
 * there, before any code exists. It is pure: nothing is saved, no rule is registered, nothing is
 * drawn, and the model it reads is never changed.
 *
 * The check reads stable ids only, so renaming a block never moves it and reusing a display name
 * never retargets it. A superseded decision is not followed to its successor on its own: a person
 * binds the replacement explicitly. Whatever the drawing does not settle comes back as an unknown,
 * never as a clear result: a reference the drawing does not have or carries twice, a connection
 * into the database that does not say whether it reaches the data, an arrow whose direction names
 * the database as the acting end, an access from a caller no block defines, a binding written for
 * another version, or a check with nothing to cover at all.
 */

/** The connections that say one block reaches into a store's data: a direct data access. */
const DATA_ACCESS: readonly Interaction[] = ['reads', 'writes', 'read-write']

/** The version-1 binding of one accepted decision to the two stable ids it speaks about. */
export type DatabaseAccessBinding = {
  /** The shape of the binding. A binding that names another version is not read as this one. */
  version: 1
  /** The id of the accepted decision the binding speaks for. */
  decisionId: string
  /** The id of the one service the decision permits to reach straight into the database. */
  serviceId: string
  /** The id of the database the decision guards. */
  databaseId: string
}

/** How the binding stands against the drawing, once everything the check can decide has been said. */
export type DatabaseAccessStanding = 'holds' | 'violated' | 'unresolved'

/** One direct data access into the bound database that the check covered, and whose it is. */
export type DatabaseAccessCheck = {
  /** The id of the connection the access runs along. */
  edgeId: string
  /** The id of the block the access starts from. */
  callerId: string
  /** What the connection says it does. */
  interaction: Interaction
  /** `allowed` when the permitted service makes the access, `violated` when any other caller does. */
  standing: 'allowed' | 'violated'
}

/** A direct data access into the bound database from any caller but the permitted one, named by the stable ids a review can point at. */
export type DatabaseAccessViolation = {
  /** The id of the decision the violation speaks for. */
  decisionId: string
  /** The id of the diagram the checked connection is in. */
  diagramId: string
  /** The id of the database the decision guards. */
  databaseId: string
  /** The id of the connection the access runs along. */
  edgeId: string
  /** The id of the caller that makes the access. */
  callerId: string
  /** The id of the caller the decision permits. */
  serviceId: string
}

/** Why one part of the check could not be decided. */
export type DatabaseAccessUnknownReason =
  | 'unsupported-binding-version'
  | 'decision-not-found'
  | 'decision-superseded'
  | 'decision-duplicated'
  | 'service-not-found'
  | 'database-not-found'
  | 'node-duplicated'
  | 'caller-not-found'
  | 'connection-unclassified'
  | 'direction-ambiguous'
  | 'no-applicable-access'

/** One part of the check the drawing does not settle, with the connection or reference it is about. */
export type DatabaseAccessUnknown = {
  reason: DatabaseAccessUnknownReason
  /** The id of the connection the reason is about, when it is about one. */
  edgeId?: string
  /** The id the reason could not find, or that two entries claim, when it is about one. */
  referenceId?: string
}

/** What checking one version-1 binding against one diagram says: how it stands, what it covered, what broke, and what it could not decide. */
export type DatabaseAccessPreview = {
  /** `holds` only when at least one direct access was checked and every one of them is the permitted service's. */
  standing: DatabaseAccessStanding
  /** Every direct data access into the bound database that the check covered, in the order the drawing carries them. */
  coverage: DatabaseAccessCheck[]
  /** The covered accesses that break the binding, each with the stable ids a review can point at. */
  violations: DatabaseAccessViolation[]
  /** What the check could not decide: references first, then the connections, in the order the drawing carries them. */
  unknowns: DatabaseAccessUnknown[]
}

/** The entries that carry one id, so a second entry under the same id makes the reference ambiguous. */
const withId = <T extends { id: string }>(entries: readonly T[], id: string): T[] => entries.filter((one) => one.id === id)

/**
 * Reads one version-1 binding against the drawing: the direct reads, writes and reads-and-writes
 * into the bound database, and who makes each. Only the permitted service may make one; any other
 * caller's access is a violation. A connection into the database that does not say whether it
 * reaches the data, and one whose direction names the database as the acting end, come back as
 * unknowns instead, as does an access from a caller no block defines. Connections that do not run
 * into the bound database — a call to the permitted service, an access into another database, the
 * database reaching outward — are out of scope and said by nothing here.
 *
 * Never comes back `holds` while a reference is missing or carried twice, the bound decision is
 * superseded, the binding is written for another version, or nothing was checked at all; those
 * come back as unknowns, with nothing covered and nothing violated on their account.
 */
export function previewDatabaseAccess(model: Model, diagramId: string, binding: DatabaseAccessBinding): DatabaseAccessPreview {
  if (binding.version !== 1) {
    return { standing: 'unresolved', coverage: [], violations: [], unknowns: [{ reason: 'unsupported-binding-version' }] }
  }
  const unknowns: DatabaseAccessUnknown[] = []
  const decisions = withId(model.decisions ?? [], binding.decisionId)
  if (decisions.length === 0) unknowns.push({ reason: 'decision-not-found', referenceId: binding.decisionId })
  else if (decisions.length > 1) unknowns.push({ reason: 'decision-duplicated', referenceId: binding.decisionId })
  else if (decisions[0]?.status === 'superseded') unknowns.push({ reason: 'decision-superseded', referenceId: binding.decisionId })
  const services = withId(model.nodes, binding.serviceId)
  if (services.length === 0) unknowns.push({ reason: 'service-not-found', referenceId: binding.serviceId })
  else if (services.length > 1) unknowns.push({ reason: 'node-duplicated', referenceId: binding.serviceId })
  const databases = withId(model.nodes, binding.databaseId)
  if (databases.length === 0) unknowns.push({ reason: 'database-not-found', referenceId: binding.databaseId })
  else if (databases.length > 1) unknowns.push({ reason: 'node-duplicated', referenceId: binding.databaseId })
  if (unknowns.length > 0) return { standing: 'unresolved', coverage: [], violations: [], unknowns }

  const coverage: DatabaseAccessCheck[] = []
  const violations: DatabaseAccessViolation[] = []
  for (const edge of model.edges) {
    // The database reaching outward, a line it holds with itself included, is no access into it.
    if (edge.to !== binding.databaseId || edge.from === binding.databaseId) continue
    const interaction = interactionOf(edge)
    if (!DATA_ACCESS.includes(interaction)) {
      // A takes arrow runs into the database, but the sentence makes the database the one acting.
      const reason = interaction === 'takes' ? 'direction-ambiguous' : 'connection-unclassified'
      unknowns.push({ reason, edgeId: edge.id })
      continue
    }
    if (edge.from === binding.serviceId) {
      coverage.push({ edgeId: edge.id, callerId: edge.from, interaction, standing: 'allowed' })
      continue
    }
    if (withId(model.nodes, edge.from).length === 0) {
      unknowns.push({ reason: 'caller-not-found', edgeId: edge.id, referenceId: edge.from })
      continue
    }
    coverage.push({ edgeId: edge.id, callerId: edge.from, interaction, standing: 'violated' })
    violations.push({ decisionId: binding.decisionId, diagramId, databaseId: binding.databaseId, edgeId: edge.id, callerId: edge.from, serviceId: binding.serviceId })
  }
  if (coverage.length === 0) unknowns.push({ reason: 'no-applicable-access' })
  const standing: DatabaseAccessStanding = violations.length > 0 ? 'violated' : unknowns.length > 0 ? 'unresolved' : 'holds'
  return { standing, coverage, violations, unknowns }
}
