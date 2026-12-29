import { core } from '../packs/core/manifest.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { interactionOf, type Interaction } from './connections.ts'
import type { Model, ModelNode } from './types.ts'

/*
 * One accepted decision bound to the pair of stable ids it speaks about (#1124): the one service
 * that may reach straight into one database, and that database. This check reads the drawing and
 * says what the binding means there, before any code exists. It is pure: nothing is saved, no rule
 * is registered, nothing is drawn, and the model it reads is never changed.
 *
 * Stable ids only, so renames and reused display names never move it, and the binding is held to
 * what it names: the permitted caller must be a kind of service, the guarded store a kind of
 * database, and one id cannot be both. Whatever the drawing does not settle comes back as an
 * unknown, never as a clear result — a reference that is missing, blank or claimed twice, a
 * connection that does not say whether it reaches the data, a decision that is not the accepted
 * one, a binding written for another version, or a check with nothing to cover.
 */

/** The connections that say one block reaches into a store's data: a direct data access. */
const DATA_ACCESS: readonly Interaction[] = ['reads', 'writes', 'read-write']

/** The canonical kinds a binding speaks of: the permitted caller is a kind of service, the guarded store a kind of database. */
const SERVICE_KIND = 'service'
const DATABASE_KIND = 'database'

/** The packs block kinds are read from: core, which is always on, any active packs, and the block types the drawing itself defines. */
export function kindPacksOf(model: Pick<Model, 'blocks'>, packs?: readonly PackManifest[]): PackManifest[] {
  const hasCore = packs?.some((pack) => pack.id === core.id) ?? false
  const hasCustom = packs?.some((pack) => pack.id === 'custom') ?? false
  const custom = !hasCustom && model.blocks !== undefined && model.blocks.length > 0
    ? [{ id: 'custom', name: 'Custom blocks', version: '1.0.0', description: 'Block types this drawing defines.', palette: model.blocks }]
    : []
  return [...(hasCore ? [] : [core]), ...(packs ?? []), ...custom]
}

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
  | 'same-service-and-database'
  | 'decision-not-found'
  | 'decision-duplicated'
  | 'decision-not-accepted'
  | 'decision-superseded'
  | 'service-not-found'
  | 'database-not-found'
  | 'unsupported-service-type'
  | 'unsupported-database-type'
  | 'node-duplicated'
  | 'edge-id-blank'
  | 'edge-id-duplicated'
  | 'connection-unclassified'
  | 'direction-ambiguous'
  | 'caller-not-found'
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

/** The one entry of a list that exactly one item belongs to, or undefined when none or two do. */
const soleOf = <T>(entries: readonly T[]): T | undefined => (entries.length === 1 ? entries[0] : undefined)

/**
 * Reads one version-1 binding against the drawing: the direct reads, writes and reads-and-writes
 * into the bound database, and who makes each. Only the permitted service may make one; any other
 * caller's is a violation. Connections that do not run into the bound database — a call to the
 * permitted service, an access into another database, the database reaching outward — are out of
 * scope.
 *
 * Never comes back `holds` while anything a finding would name is missing, blank or claimed twice,
 * the bound decision is not the accepted one, or nothing was checked at all; those come back as
 * unknowns, with nothing covered and nothing violated on their account.
 */
export function previewDatabaseAccess(model: Model, diagramId: string, binding: DatabaseAccessBinding, packs?: readonly PackManifest[]): DatabaseAccessPreview {
  if (binding.version !== 1) {
    return { standing: 'unresolved', coverage: [], violations: [], unknowns: [{ reason: 'unsupported-binding-version' }] }
  }
  // One index of the drawing's blocks and one of its connection ids, so nothing is answered by a scan.
  const nodesById = new Map<string, ModelNode[]>()
  for (const node of model.nodes) {
    const same = nodesById.get(node.id)
    if (same === undefined) nodesById.set(node.id, [node])
    else same.push(node)
  }
  const nodesWithId = (id: string): readonly ModelNode[] => nodesById.get(id) ?? []
  const edgeIds = new Map<string, number>()
  for (const edge of model.edges) edgeIds.set(edge.id, (edgeIds.get(edge.id) ?? 0) + 1)
  const kinds = kindPacksOf(model, packs)

  const unknowns: DatabaseAccessUnknown[] = []
  const decisions = withId(model.decisions ?? [], binding.decisionId)
  const decision = soleOf(decisions)
  if (decisions.length === 0) unknowns.push({ reason: 'decision-not-found', referenceId: binding.decisionId })
  else if (decision === undefined) unknowns.push({ reason: 'decision-duplicated', referenceId: binding.decisionId })
  else if (decision.status !== 'accepted') {
    unknowns.push(decision.status === 'superseded'
      ? { reason: 'decision-superseded', referenceId: binding.decisionId }
      : { reason: 'decision-not-accepted', referenceId: binding.decisionId })
  }

  // One id bound to both roles is one block asked to guard and reach into itself; its kind is not asked.
  const shared = binding.serviceId === binding.databaseId
  if (shared) unknowns.push({ reason: 'same-service-and-database', referenceId: binding.serviceId })
  const services = nodesWithId(binding.serviceId)
  const service = soleOf(services)
  if (services.length === 0) unknowns.push({ reason: 'service-not-found', referenceId: binding.serviceId })
  else if (service === undefined) unknowns.push({ reason: 'node-duplicated', referenceId: binding.serviceId })
  else if (!shared && !isKindOf(kinds, service.type, SERVICE_KIND)) unknowns.push({ reason: 'unsupported-service-type', referenceId: binding.serviceId })
  if (!shared) {
    const databases = nodesWithId(binding.databaseId)
    const database = soleOf(databases)
    if (databases.length === 0) unknowns.push({ reason: 'database-not-found', referenceId: binding.databaseId })
    else if (database === undefined) unknowns.push({ reason: 'node-duplicated', referenceId: binding.databaseId })
    else if (!isKindOf(kinds, database.type, DATABASE_KIND)) unknowns.push({ reason: 'unsupported-database-type', referenceId: binding.databaseId })
  }
  if (unknowns.length > 0) return { standing: 'unresolved', coverage: [], violations: [], unknowns }

  const coverage: DatabaseAccessCheck[] = []
  const violations: DatabaseAccessViolation[] = []
  for (const edge of model.edges) {
    // The database reaching outward, a line it holds with itself included, is no access into it.
    if (edge.to !== binding.databaseId || edge.from === binding.databaseId) continue
    // A finding names the connection it is about, so an id that is blank or claimed twice names nothing.
    if (typeof edge.id !== 'string' || edge.id.trim() === '') {
      unknowns.push({ reason: 'edge-id-blank' })
      continue
    }
    if ((edgeIds.get(edge.id) ?? 0) > 1) {
      unknowns.push({ reason: 'edge-id-duplicated', edgeId: edge.id })
      continue
    }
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
    // A caller two blocks claim is not one caller to name in a finding.
    const callers = nodesWithId(edge.from).length
    if (callers === 0) unknowns.push({ reason: 'caller-not-found', edgeId: edge.id, referenceId: edge.from })
    else if (callers > 1) unknowns.push({ reason: 'node-duplicated', edgeId: edge.id, referenceId: edge.from })
    else {
      coverage.push({ edgeId: edge.id, callerId: edge.from, interaction, standing: 'violated' })
      violations.push({ decisionId: binding.decisionId, diagramId, databaseId: binding.databaseId, edgeId: edge.id, callerId: edge.from, serviceId: binding.serviceId })
    }
  }
  if (coverage.length === 0) unknowns.push({ reason: 'no-applicable-access' })
  const standing: DatabaseAccessStanding = violations.length > 0 ? 'violated' : unknowns.length > 0 ? 'unresolved' : 'holds'
  return { standing, coverage, violations, unknowns }
}
