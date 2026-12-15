import { nextId, defaultProps, defaultConnectionProps, idPrefix } from '../../model/defaults.ts'
import { isGroup } from '../../model/groups.ts'
import { isNote } from '../../model/notes.ts'
import { isStandIn } from '../../model/standIn.ts'
import { removeElements } from '../../model/ops.ts'
import { sizeFor } from '../../model/blockText.ts'
import { blockSummary } from '../../model/summary.ts'
import type { Model, ModelEdge, ModelNode } from '../../model/types.ts'
import { core } from '../../packs/core/manifest.ts'
import { isKindOf } from '../../packs/resolve.ts'
import type { PackManifest } from '../../packs/types.ts'

export type DeployedEdgeDiff = {
  /** Edge in the deployed model. */
  edge: ModelEdge
  fromName: string
  toName: string
  /** Matching node IDs in the diagram, when both endpoints are already matched or being added. */
  fromKey: string
  toKey: string
}

export type DeployedDiff = {
  /** Blocks present in both diagram and deployed, matched by normalized name (never guessed into a rename). */
  matched: { current: ModelNode; deployed: ModelNode }[]
  /** Blocks deployed has that the diagram lacks. */
  addedNodes: ModelNode[]
  /** Blocks in the diagram (excluding notes and groups) not matched in deployed. */
  missingNodes: ModelNode[]
  /** Connections between blocks in deployed that the diagram does not have yet. */
  addedEdges: DeployedEdgeDiff[]
  /** Connections between matched blocks in the diagram that deployed does not declare. */
  missingEdges: { edge: ModelEdge; fromName: string; toName: string }[]
}

/** Normalizes a block name so `orders-db`, `orders_db`, and `Orders DB` match by name. */
export function normalizeResourceName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/**
 * Compares `current` diagram with a `deployed` model (spec 19, N.6).
 * Matches strictly by normalized name (tie-breaking by kind); never guesses a rename.
 * People, client apps, external systems, groups, notes and stand-ins are excluded from `missingNodes`
 * because compose/Kubernetes/Terraform files never list them.
 */
export function diffDeployed(current: Model, deployed: Model, packs: readonly PackManifest[] = [core]): DeployedDiff {
  const isOutsideOrStandIn = (node: ModelNode) =>
    isStandIn(node) ||
    isKindOf(packs, node.type, 'user') ||
    isKindOf(packs, node.type, 'client') ||
    isKindOf(packs, node.type, 'externalSystem')
  const candidates = current.nodes.filter((node) => !isNote(node) && !isGroup(node) && !isOutsideOrStandIn(node))
  const claimedCurrent = new Set<string>()
  const matched: { current: ModelNode; deployed: ModelNode }[] = []
  const deployedToCurrent = new Map<string, ModelNode>()
  const addedNodes: ModelNode[] = []

  for (const dep of deployed.nodes) {
    const targetNorm = normalizeResourceName(dep.name)
    const byName = candidates.filter((node) => !claimedCurrent.has(node.id) && normalizeResourceName(node.name) === targetNorm && targetNorm !== '')
    // Tie-break by exact same block kind when two blocks share a name.
    const hit = byName.find((node) => node.type === dep.type) ?? byName[0]
    if (hit) {
      claimedCurrent.add(hit.id)
      matched.push({ current: hit, deployed: dep })
      deployedToCurrent.set(dep.id, hit)
    } else {
      addedNodes.push(dep)
    }
  }

  const missingNodes = candidates.filter((node) => !claimedCurrent.has(node.id))

  const currentPairs = new Set(current.edges.map((edge) => `${edge.from}->${edge.to}`))
  const currentNameById = new Map(current.nodes.map((node) => [node.id, node.name]))
  const deployedById = new Map(deployed.nodes.map((node) => [node.id, node]))

  const addedEdges: DeployedEdgeDiff[] = []
  const deployedMappedPairs = new Set<string>()
  for (const edge of deployed.edges) {
    const fromCur = deployedToCurrent.get(edge.from)
    const toCur = deployedToCurrent.get(edge.to)
    const fromDep = deployedById.get(edge.from)
    const toDep = deployedById.get(edge.to)
    if (fromCur && toCur) {
      const pair = `${fromCur.id}->${toCur.id}`
      deployedMappedPairs.add(pair)
      if (!currentPairs.has(pair)) {
        addedEdges.push({
          edge,
          fromName: fromCur.name,
          toName: toCur.name,
          fromKey: `cur:${fromCur.id}`,
          toKey: `cur:${toCur.id}`,
        })
      }
    } else if (fromDep && toDep) {
      addedEdges.push({
        edge,
        fromName: fromCur?.name ?? fromDep.name,
        toName: toCur?.name ?? toDep.name,
        fromKey: fromCur ? `cur:${fromCur.id}` : `dep:${fromDep.id}`,
        toKey: toCur ? `cur:${toCur.id}` : `dep:${toDep.id}`,
      })
    }
  }

  const missingEdges: { edge: ModelEdge; fromName: string; toName: string }[] = []
  for (const edge of current.edges) {
    // Only flag missing edges when both ends exist in the deployed system.
    if (!claimedCurrent.has(edge.from) || !claimedCurrent.has(edge.to)) continue
    if (!deployedMappedPairs.has(`${edge.from}->${edge.to}`)) {
      missingEdges.push({
        edge,
        fromName: currentNameById.get(edge.from) ?? edge.from,
        toName: currentNameById.get(edge.to) ?? edge.to,
      })
    }
  }

  return { matched, addedNodes, missingNodes, addedEdges, missingEdges }
}

export type AcceptedDeployed = {
  addNodes?: ReadonlySet<string>
  addEdges?: ReadonlySet<string>
  removeNodes?: ReadonlySet<string>
  removeEdges?: ReadonlySet<string>
}

/**
 * Applies the accepted differences to `current` in a single pure model transition (one undo step).
 */
export function applyDeployedChanges(
  current: Model,
  diff: DeployedDiff,
  accepted: AcceptedDeployed,
  packs: readonly PackManifest[],
): Model {
  let next: Model = current
  const depToNewId = new Map<string, string>()

  const ensurePacks = [...current.packs]
  const addPackForType = (type: string) => {
    for (const pack of packs) {
      if (pack.palette?.some((entry) => entry.type === type) && !ensurePacks.some((ref) => ref.id === pack.id)) {
        ensurePacks.push({ id: pack.id, version: pack.version })
      }
    }
  }

  // Place new blocks neatly to the right of existing blocks so nothing lands on top of the current diagram.
  const existingLayouts = Object.values(next.layout)
  const startX = existingLayouts.length === 0 ? 40 : Math.max(...existingLayouts.map((l) => l.x + l.w)) + 80
  let cursorY = existingLayouts.length === 0 ? 40 : Math.min(...existingLayouts.map((l) => l.y))

  const addedNodes: ModelNode[] = []
  const nextLayout = { ...next.layout }
  for (const dep of diff.addedNodes) {
    if (!accepted.addNodes?.has(dep.id)) continue
    const id = nextId({ ...next, nodes: [...next.nodes, ...addedNodes] }, idPrefix(packs, dep.type))
    const props = { ...defaultProps(packs, dep.type), ...dep.props }
    const type = dep.type
    addPackForType(type)
    addedNodes.push({ id, type, name: dep.name, props })
    const size = sizeFor(dep.name, blockSummary(packs, type, props))
    nextLayout[id] = { x: startX, y: cursorY, w: size.w, h: size.h }
    cursorY += size.h + 48
    depToNewId.set(dep.id, id)
  }

  if (addedNodes.length > 0) {
    next = { ...next, nodes: [...next.nodes, ...addedNodes], layout: nextLayout, packs: ensurePacks }
  }

  const resolveKey = (key: string): string | undefined => {
    if (key.startsWith('cur:')) return key.slice(4)
    if (key.startsWith('dep:')) return depToNewId.get(key.slice(4))
    return undefined
  }

  const addedEdges: ModelEdge[] = []
  const baseEdgeProps = defaultConnectionProps(packs)
  for (const item of diff.addedEdges) {
    if (!accepted.addEdges?.has(item.edge.id)) continue
    const from = resolveKey(item.fromKey)
    const to = resolveKey(item.toKey)
    if (!from || !to) continue
    if (next.edges.some((e) => e.from === from && e.to === to) || addedEdges.some((e) => e.from === from && e.to === to)) continue
    addedEdges.push({
      id: nextId({ ...next, edges: [...next.edges, ...addedEdges] }, 'e'),
      from,
      to,
      props: { ...baseEdgeProps, ...item.edge.props },
    })
  }
  if (addedEdges.length > 0) {
    next = { ...next, edges: [...next.edges, ...addedEdges] }
  }

  const rmNodes = [...(accepted.removeNodes ?? [])].filter((id) => next.nodes.some((n) => n.id === id))
  const rmEdges = [...(accepted.removeEdges ?? [])].filter((id) => next.edges.some((e) => e.id === id))
  if (rmNodes.length > 0 || rmEdges.length > 0) {
    next = removeElements(next, rmNodes, rmEdges)
  }

  return next
}
