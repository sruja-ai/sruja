import { nextId, idPrefix } from '../../model/defaults.ts'
import { isGroup } from '../../model/groups.ts'
import { isNote } from '../../model/notes.ts'
import { isStandIn } from '../../model/standIn.ts'
import { removeElements, updateBlock } from '../../model/ops.ts'
import { sizeFor } from '../../model/blockText.ts'
import { isUnknownSetting } from '../../model/serviceSettings.ts'
import { blockSummary } from '../../model/summary.ts'
import type { DeployedMemory, JsonValue, Model, ModelEdge, ModelNode } from '../../model/types.ts'
import { core } from '../../packs/core/manifest.ts'
import { defaultsOfNode, fieldsOfNode } from '../../packs/properties.ts'
import { isKindOf } from '../../packs/resolve.ts'
import type { PackManifest } from '../../packs/types.ts'
import { normalizeResourceName } from './resourceName.ts'

export type DeployedEdgeDiff = {
  /** Edge in the deployed model. */
  edge: ModelEdge
  fromName: string
  toName: string
  /** Matching node IDs in the diagram, when both endpoints are already matched or being added. */
  fromKey: string
  toKey: string
}

export type DeployedValueChange = {
  current: ModelNode
  key: string
  label: string
  /** What the diagram has, or its default. Undefined when it is unknown. */
  from: JsonValue | undefined
  to: JsonValue
}

/** Identifies one changed value among those of a comparison. */
export const valueChangeId = ({ current, key }: DeployedValueChange): string => `${current.id}:${key}`

function valueChangesOf(packs: readonly PackManifest[], current: ModelNode, deployed: ModelNode): DeployedValueChange[] {
  const defaults = defaultsOfNode(packs, current.type)
  return fieldsOfNode(packs, current.type).flatMap(({ key, label }) => {
    const to = deployed.props[key]
    if (to === undefined) return []
    const from = isUnknownSetting(packs, current, key) ? undefined : (current.props[key] ?? defaults[key])
    return JSON.stringify(from) === JSON.stringify(to) ? [] : [{ current, key, label, from, to }]
  })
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
  /** Renames worth asking about: one plausible block for each deployed name, confirmed before anything changes (roadmap #171). */
  renameOptions: { current: ModelNode; deployed: ModelNode }[]
  /** Deployed names that could be a rename of more than one block, so none is chosen for you. */
  ambiguous: { deployed: ModelNode; options: ModelNode[] }[]
  /** Settings the file gives for a matched block that the diagram has otherwise. A setting the file leaves out is no difference. */
  changedValues: DeployedValueChange[]
  /** Differences put aside on purpose, still here so they can be seen and brought back. */
  ignored: ModelNode[]
}

/**
 * Compares `current` diagram with a `deployed` model (spec 19, N.6).
 * Matches strictly by normalized name (tie-breaking by kind); never guesses a rename.
 * People, client apps, external systems, groups, notes and stand-ins are excluded from `missingNodes`
 * because compose/Kubernetes/Terraform files never list them.
 */
export function diffDeployed(current: Model, deployed: Model, packs: readonly PackManifest[] = [core], memory?: DeployedMemory, scope?: string): DeployedDiff {
  const atScope = scope ?? memory?.scope ?? 'deployed'
  // What was confirmed in another scope is not offered here: the key names its scope.
  const confirmedHere = Object.fromEntries(
    Object.entries(memory?.mappings ?? {}).filter(([key]) => key.startsWith(`${atScope}:`)),
  )
  const putAsideHere = new Set((memory?.ignored ?? []).filter((key) => key.startsWith(`${atScope}:`)))
  const identityOf = (dep: ModelNode) => `${atScope}:${dep.type}:${normalizeResourceName(dep.name)}`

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
  const ignored: ModelNode[] = []
  const renameOptions: { current: ModelNode; deployed: ModelNode }[] = []
  const ambiguous: { deployed: ModelNode; options: ModelNode[] }[] = []

  for (const dep of deployed.nodes) {
    const identity = identityOf(dep)
    if (putAsideHere.has(identity)) {
      ignored.push(dep)
      continue
    }
    // A rename confirmed here before anything else: the mapping names the block it is.
    const remembered = confirmedHere[identity]
    const byMemory = remembered ? candidates.find((node) => !claimedCurrent.has(node.id) && node.id === remembered) : undefined
    const targetNorm = normalizeResourceName(dep.name)
    const byName = candidates.filter((node) => !claimedCurrent.has(node.id) && normalizeResourceName(node.name) === targetNorm && targetNorm !== '')
    // Tie-break by exact same block kind when two blocks share a name.
    const hit = byMemory ?? byName.find((node) => node.type === dep.type) ?? byName[0]
    if (hit) {
      claimedCurrent.add(hit.id)
      matched.push({ current: hit, deployed: dep })
      deployedToCurrent.set(dep.id, hit)
    } else {
      addedNodes.push(dep)
    }
  }

  // What is left over on both sides is where a rename may have happened: offer the plausible one,
  // explain the ambiguous one, and never choose for the person. A block that is offered to one
  // deployed name is taken off the table everywhere — out of the candidates of the names still to
  // ask about, and out of the ambiguous lists already written — so one block is never the answer to
  // two names, and an ambiguity left with a single block reads as the rename it has become.
  const openCandidates = candidates.filter((node) => !claimedCurrent.has(node.id))
  for (const dep of addedNodes.slice()) {
    const options = openCandidates.filter((node) => renameCandidate(node.name, dep.name))
    if (options.length === 1) {
      addedNodes.splice(addedNodes.indexOf(dep), 1)
      renameOptions.push({ current: options[0]!, deployed: dep })
      claimCandidate(options[0]!, addedNodes, openCandidates, renameOptions, ambiguous)
    } else if (options.length > 1) {
      addedNodes.splice(addedNodes.indexOf(dep), 1)
      ambiguous.push({ deployed: dep, options })
    }
  }

  const missingNodes = candidates.filter((node) => !claimedCurrent.has(node.id) && !renameOptions.some((option) => option.current.id === node.id) && !ambiguous.some((one) => one.options.some((option) => option.id === node.id)))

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

  const changedValues = matched.flatMap((pair) => valueChangesOf(packs, pair.current, pair.deployed))

  return { matched, addedNodes, missingNodes, addedEdges, missingEdges, renameOptions, ambiguous, changedValues, ignored }
}

/** Takes a claimed block off every list still offering it: the open candidates, and any ambiguous
    row that named it. A row left with one block reads as the rename it has become — and that block is
    claimed here too, so a later name cannot pair with it. A row left with nothing means the deployed
    name is no longer represented anywhere, and goes back to being an unmatched block (both faults
    caught by the review of the pull request: the promoted rename stayed an added node as well, and
    its block stayed open for the next name to claim). */
function claimCandidate(
  claimed: ModelNode,
  addedNodes: ModelNode[],
  openCandidates: ModelNode[],
  renameOptions: { current: ModelNode; deployed: ModelNode }[],
  ambiguous: { deployed: ModelNode; options: ModelNode[] }[],
): void {
  const at = openCandidates.indexOf(claimed)
  if (at >= 0) openCandidates.splice(at, 1)
  for (const entry of ambiguous.slice()) {
    const left = entry.options.filter((option) => option.id !== claimed.id)
    if (left.length === entry.options.length) continue
    ambiguous.splice(ambiguous.indexOf(entry), 1)
    if (left.length === 0) addedNodes.push(entry.deployed)
    else if (left.length === 1) {
      renameOptions.push({ current: left[0]!, deployed: entry.deployed })
      const claimedAt = openCandidates.indexOf(left[0]!)
      if (claimedAt >= 0) openCandidates.splice(claimedAt, 1)
    } else ambiguous.push({ deployed: entry.deployed, options: left })
  }
}

/** One name is the other with something added — every word of the shorter one there, or the whole of one inside the other — and that is worth asking about. A word like `api` alone is not. */
function renameCandidate(a: string, b: string): boolean {
  // A version marker such as `v2` is exactly the word that says a rename happened, so it stays.
  const words = (name: string) => name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2 || /\d/.test(word))
  const aWords = [...new Set(words(a))]
  const bWords = [...new Set(words(b))]
  if (aWords.length === 0 || bWords.length === 0) return false
  if (aWords.length === bWords.length && aWords.length > 0) return false
  const [shorter, longer] = aWords.length < bWords.length ? [aWords, bWords] : [bWords, aWords]
  if (shorter.every((word) => longer.includes(word))) return true
  const norm = normalizeResourceName
  const aNorm = norm(a)
  const bNorm = norm(b)
  return aNorm !== bNorm && (aNorm.includes(bNorm) || bNorm.includes(aNorm))
}

/** The record one reconciliation leaves behind (roadmap #171): confirmed renames by identity, the differences put aside, and what the input saw. */
export function deployedRecordOf(diff: DeployedDiff, accepted: AcceptedDeployed, previous: DeployedMemory | undefined, at: { scope: string; at: string }): DeployedMemory {
  const mappings = { ...(previous && previous.scope === at.scope ? previous.mappings : {}) }
  for (const option of diff.renameOptions) {
    if (accepted.renames?.has(option.deployed.name)) {
      mappings[`${at.scope}:${option.deployed.type}:${normalizeResourceName(option.deployed.name)}`] = option.current.id
    }
  }
  // What a yes was still wanted for: the additions and removals nobody accepted (roadmap #171).
  const unresolved =
    diff.addedNodes.filter((dep) => !accepted.addNodes?.has(dep.id)).length +
    diff.missingNodes.filter((node) => !accepted.removeNodes?.has(node.id)).length +
    diff.addedEdges.filter((item) => !accepted.addEdges?.has(item.edge.id)).length +
    diff.missingEdges.filter((item) => !accepted.removeEdges?.has(item.edge.id)).length +
    diff.renameOptions.filter((option) => !accepted.renames?.has(option.deployed.name)).length +
    diff.changedValues.filter((change) => !accepted.values?.has(valueChangeId(change))).length +
    diff.ambiguous.length
  return {
    scope: at.scope,
    mappings,
    ignored: previous && previous.scope === at.scope ? previous.ignored : [],
    // A snapshot that names fewer blocks than the drawing has is a partial reading: it cannot say the missing ones are gone.
    last: { at: at.at, unresolved, partial: diff.missingNodes.length > 0 },
  }
}

export type AcceptedDeployed = {
  addNodes?: ReadonlySet<string>
  addEdges?: ReadonlySet<string>
  removeNodes?: ReadonlySet<string>
  removeEdges?: ReadonlySet<string>
  /** Changed values to take from the file, by `valueChangeId`. */
  values?: ReadonlySet<string>
  /** Renames confirmed: the deployed names, since a reader gives a snapshot new ids each time. */
  renames?: ReadonlySet<string>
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

  // A confirmed rename keeps the block exactly as it is — id, place, about, decisions — and says its new
  // name. A block already renamed stands where its first ask put it: one block cannot be two names.
  if (accepted.renames && accepted.renames.size > 0) {
    const renamed = new Set<string>()
    for (const option of diff.renameOptions) {
      if (!accepted.renames.has(option.deployed.name)) continue
      if (renamed.has(option.current.id)) continue
      renamed.add(option.current.id)
      next = updateBlock(next, option.current.id, { name: option.deployed.name })
    }
  }

  for (const change of diff.changedValues) {
    if (accepted.values?.has(valueChangeId(change))) next = updateBlock(next, change.current.id, { props: { [change.key]: change.to } })
  }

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
    const { type, props, evidence } = dep
    addPackForType(type)
    addedNodes.push({ id, type, name: dep.name, props, ...(evidence && { evidence }) })
    const size = sizeFor(dep.name, blockSummary(packs, type, props, evidence))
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
      props: item.edge.props,
      ...(item.edge.evidence && { evidence: item.edge.evidence }),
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

/**
 * Confirms which block a deployed name really is, when the diff could not choose (roadmap #171):
 * the pair moves from ambiguous to a rename to confirm, and nothing has changed on the canvas yet.
 */
export function confirmAmbiguous(diff: DeployedDiff, deployedName: string, currentId: string): DeployedDiff {
  const pair = diff.ambiguous.find((one) => one.deployed.name === deployedName)
  if (!pair) return diff
  const current = pair.options.find((option) => option.id === currentId)
  if (!current) return diff
  // A block that is already the answer to another name cannot be the answer here too. The row keeps
  // asking — with that block off its list — rather than recording a rename of some other block the
  // person did not choose (residual from the review of the pull request).
  if (diff.renameOptions.some((option) => option.current.id === currentId)) {
    const left = pair.options.filter((option) => option.id !== currentId)
    const ambiguous = left.length > 0
      ? [...diff.ambiguous.filter((one) => one.deployed.name !== deployedName), { deployed: pair.deployed, options: left }]
      : diff.ambiguous.filter((one) => one.deployed.name !== deployedName)
    return { ...diff, ambiguous }
  }
  return {
    ...diff,
    ambiguous: diff.ambiguous.filter((one) => one.deployed.name !== deployedName),
    renameOptions: [...diff.renameOptions, { current, deployed: pair.deployed }],
  }
}

/** Puts a difference aside, or brings it back, by the identity it stands under (roadmap #171). */
export function toggleIgnoredIdentity(memory: DeployedMemory, key: string): DeployedMemory {
  const ignored = memory.ignored.includes(key) ? memory.ignored.filter((one) => one !== key) : [...memory.ignored, key]
  return { ...memory, ignored }
}
