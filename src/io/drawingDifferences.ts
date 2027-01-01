import { needsConfirmation } from '../model/evidence.ts'
import { isFromPartialSource, isUnknownSetting } from '../model/serviceSettings.ts'
import { ABOUT_FIELDS } from '../model/about.ts'
import { interactionOf, without } from '../model/connections.ts'
import { linkedSystemEntries } from '../model/linkedSystems.ts'
import { isNote } from '../model/notes.ts'
import type { JsonValue, Model, ModelEdge, ModelNode, Props } from '../model/types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import { typeLabel } from '../packs/resolve.ts'
import type { PackManifest, PropField } from '../packs/types.ts'
import { sameValue } from './designDiff.ts'
import { hasRecordedRetries } from './lostRetryEvidence.ts'

/*
 * What differs between two diagrams, for the Compare designs sheet.
 *
 * `diffDesigns` compares two versions of one diagram and matches by id alone. Here the other diagram can be a copy of
 * this one or a design drawn from nothing, and ids are numbered per diagram (`svc1`, `db1`), so the same id often
 * stands for an unrelated block. Blocks are matched by id and name together, then by type and name, and connections
 * by the blocks they join.
 */

/** A diagram with the packs that name its block types and settings. */
export type Design = { model: Model; packs: readonly PackManifest[] }

export type BlockRow = { id: string; name: string; type: string }
export type ConnectionRow = { id: string; from: string; to: string; label?: string }

/** One changed setting. `before` and `after` are left out where the values are too long to read in a row, as notes and web addresses are. */
export type SettingChange = { label: string; before?: string; after?: string }

/** A block or connection both diagrams have. `id` and `what` are those of the other diagram, `mineId` is the id in this one. */
export type ChangedRow = { kind: 'block' | 'connection'; id: string; mineId: string; what: string; changes: SettingChange[] }

export type DrawingDifferences = {
  onlyInMine: { blocks: BlockRow[]; connections: ConnectionRow[] }
  onlyInOther: { blocks: BlockRow[]; connections: ConnectionRow[] }
  changed: ChangedRow[]
}

type Pair<T> = { mine: T; other: T }

const NOT_SET = 'not set'

export function differenceCount(differences: DrawingDifferences): number {
  const { onlyInMine, onlyInOther, changed } = differences
  return onlyInMine.blocks.length + onlyInMine.connections.length + onlyInOther.blocks.length + onlyInOther.connections.length + changed.length
}

/** The blocks, connections and settings that differ between two diagrams. Positions, line styles and notes beside the diagram are not compared. */
export function drawingDifferences(mine: Design, other: Design, showSources = false): DrawingDifferences {
  const mineBlocks = mine.model.nodes.filter((node) => !isNote(node))
  const otherBlocks = other.model.nodes.filter((node) => !isNote(node))
  const blocks = pairBlocks(mineBlocks, otherBlocks)
  const otherIdOf = new Map(blocks.map((pair) => [pair.mine.id, pair.other.id]))
  const connections = pairConnections(mine, other, otherIdOf)

  const changedBlocks = blocks.map((pair) => ({ kind: 'block' as const, id: pair.other.id, mineId: pair.mine.id, what: pair.other.name, changes: blockChanges(pair, mine, other, otherIdOf, showSources) }))
  const nameInOther = namesIn(other.model)
  const changedConnections = connections.map((pair) => ({
    kind: 'connection' as const,
    id: pair.other.id,
    mineId: pair.mine.id,
    // A label both have says which connection this is when several join the same blocks. A changed label is a change of its own.
    what: `${nameInOther(pair.other.from)} → ${nameInOther(pair.other.to)}${pair.other.label && pair.other.label === pair.mine.label ? ` “${pair.other.label}”` : ''}`,
    changes: connectionChanges(pair, mine.packs, other.packs, showSources),
  }))

  return {
    onlyInMine: unmatched(mine, mineBlocks, new Set(blocks.map((pair) => pair.mine)), new Set(connections.map((pair) => pair.mine))),
    onlyInOther: unmatched(other, otherBlocks, new Set(blocks.map((pair) => pair.other)), new Set(connections.map((pair) => pair.other))),
    changed: [...changedBlocks, ...changedConnections].filter((row) => row.changes.length > 0),
  }
}

function pairBlocks(mine: readonly ModelNode[], other: readonly ModelNode[]): Pair<ModelNode>[] {
  const pairs: Pair<ModelNode>[] = []
  const mineLeft = new Set(mine)
  const otherLeft = new Set(other)
  const take = (one: ModelNode, two: ModelNode) => {
    pairs.push({ mine: one, other: two })
    mineLeft.delete(one)
    otherLeft.delete(two)
  }
  const otherById = new Map(other.map((node) => [node.id, node]))

  for (const node of mine) {
    const same = otherById.get(node.id)
    if (same !== undefined && same.name === node.name) take(node, same)
  }

  // The same block drawn again under another id. Two of one type and name could be either, so neither is matched.
  const kindKey = (node: ModelNode) => JSON.stringify([node.type, node.name])
  const mineByKind = groupedBy(mineLeft, kindKey)
  const otherByKind = groupedBy(otherLeft, kindKey)
  for (const [key, [node, ...more]] of mineByKind) {
    const [same, ...others] = otherByKind.get(key) ?? []
    if (node !== undefined && same !== undefined && more.length === 0 && others.length === 0) take(node, same)
  }

  // An id kept under another name is a rename only between versions of one design. Between designs drawn separately it
  // is a coincidence, so at least as many shared ids must agree on the name as disagree. Every shared id counts, those
  // matched by name above included.
  const shared = mine.flatMap((node) => {
    const same = otherById.get(node.id)
    return same === undefined ? [] : [same.name === node.name]
  })
  const agreeing = shared.filter(Boolean).length
  const renames = [...mineLeft].flatMap((node) => {
    const same = otherById.get(node.id)
    return same !== undefined && otherLeft.has(same) && same.type === node.type ? [{ mine: node, other: same }] : []
  })
  if (agreeing >= shared.length - agreeing) for (const pair of renames) take(pair.mine, pair.other)
  return pairs
}

/**
 * Matches connections that join the same two blocks in the same direction. Ids are numbered per diagram, so those that
 * say the same are matched first, then those that kept their id, then the rest in the order drawn.
 */
function pairConnections(mine: Design, other: Design, otherIdOf: ReadonlyMap<string, string>): Pair<ModelEdge>[] {
  const pairs: Pair<ModelEdge>[] = []
  const mineLeft = new Set(mine.model.edges)
  const otherLeft = groupedBy(other.model.edges, (edge) => endsKey(edge.from, edge.to))
  const saysTheSame = (one: ModelEdge, two: ModelEdge) => connectionChanges({ mine: one, other: two }, mine.packs, other.packs).length === 0
  const tests: ((one: ModelEdge, two: ModelEdge) => boolean)[] = [
    (one, two) => one.id === two.id && saysTheSame(one, two),
    saysTheSame,
    (one, two) => one.id === two.id,
    () => true,
  ]
  for (const matches of tests) {
    for (const edge of mineLeft) {
      const from = otherIdOf.get(edge.from)
      const to = otherIdOf.get(edge.to)
      if (from === undefined || to === undefined) continue
      const key = endsKey(from, to)
      const candidates = otherLeft.get(key) ?? []
      const same = candidates.find((candidate) => matches(edge, candidate))
      if (same === undefined) continue
      pairs.push({ mine: edge, other: same })
      mineLeft.delete(edge)
      otherLeft.set(key, candidates.filter((candidate) => candidate !== same))
    }
  }
  return pairs
}

function groupedBy<T>(items: Iterable<T>, keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item])
  return groups
}

const endsKey = (from: string, to: string) => JSON.stringify([from, to])

function unmatched(design: Design, blocks: readonly ModelNode[], matchedBlocks: ReadonlySet<ModelNode>, matchedConnections: ReadonlySet<ModelEdge>): DrawingDifferences['onlyInMine'] {
  const nameOf = namesIn(design.model)
  return {
    blocks: blocks.filter((node) => !matchedBlocks.has(node)).map((node) => ({ id: node.id, name: node.name, type: typeLabel(design.packs, node.type) })),
    connections: design.model.edges
      .filter((edge) => !matchedConnections.has(edge))
      .map((edge) => ({ id: edge.id, from: nameOf(edge.from), to: nameOf(edge.to), ...(edge.label ? { label: edge.label } : {}) })),
  }
}

function blockChanges({ mine, other }: Pair<ModelNode>, mineDesign: Design, otherDesign: Design, otherIdOf: ReadonlyMap<string, string>, showSources: boolean): SettingChange[] {
  const changes: SettingChange[] = []
  const add = (label: string, before: string | undefined, after: string | undefined) => {
    if ((before ?? '') !== (after ?? '')) changes.push({ label, before: before || NOT_SET, after: after || NOT_SET })
  }
  const sameType = mine.type === other.type
  add('Name', mine.name, other.name)
  if (!sameType) add('Type', typeLabel(mineDesign.packs, mine.type), typeLabel(otherDesign.packs, other.type))
  // Groups are compared by which block they are, so renaming a group is not a change of everything inside it.
  const sameGroup = mine.parent === undefined ? other.parent === undefined : other.parent !== undefined && otherIdOf.get(mine.parent) === other.parent
  if (!sameGroup) {
    changes.push({ label: 'Group', before: groupName(mineDesign.model, mine), after: groupName(otherDesign.model, other) })
  }
  add('Layer', layerName(mineDesign.model, mine), layerName(otherDesign.model, other))
  // Another type brings other defaults with it. The change of type says that, so only what was written down is compared.
  changes.push(
    ...propChanges(
      { props: sameType ? { ...defaultsOfNode(mineDesign.packs, mine.type), ...mine.props } : mine.props, fields: fieldsOfNode(mineDesign.packs, mine.type), source: showSources ? { item: mine, packs: mineDesign.packs } : undefined },
      { props: sameType ? { ...defaultsOfNode(otherDesign.packs, other.type), ...other.props } : other.props, fields: fieldsOfNode(otherDesign.packs, other.type), source: showSources ? { item: other, packs: otherDesign.packs } : undefined },
    ),
  )
  add('Owner', mine.about?.owner, other.about?.owner)
  for (const field of ABOUT_FIELDS) {
    if (field.key !== 'owner' && (mine.about?.[field.key] ?? '') !== (other.about?.[field.key] ?? '')) changes.push({ label: field.label })
  }
  // The label alone: the id of a link is no use to a reader, and the name of the system may not be theirs to see.
  const destination = (model: Model, id: string) => {
    const entry = linkedSystemEntries(model).find(item => item.block === id)
    return JSON.stringify([entry?.link, entry?.target])
  }
  if (destination(mineDesign.model, mine.id) !== destination(otherDesign.model, other.id)) changes.push({ label: 'Published system it stands for' })
  if ((mine.notes ?? '') !== (other.notes ?? '')) changes.push({ label: 'Notes' })
  return changes
}

function connectionChanges({ mine, other }: Pair<ModelEdge>, minePacks: readonly PackManifest[], otherPacks: readonly PackManifest[], showSources = false): SettingChange[] {
  const changes = propChanges(
    { props: connectionProps(mine, minePacks), fields: fieldsOfEdge(minePacks), ...unrecordedIn(mine), source: showSources ? { item: mine, packs: minePacks } : undefined },
    { props: connectionProps(other, otherPacks), fields: fieldsOfEdge(otherPacks), ...unrecordedIn(other), source: showSources ? { item: other, packs: otherPacks } : undefined },
  )
  if ((mine.label ?? '') !== (other.label ?? '')) changes.push({ label: 'Label', before: mine.label || NOT_SET, after: other.label || NOT_SET })
  return changes
}

/** What a connection says, defaults included. `call` is left out: it is stored for older versions and always follows from the interaction. */
function connectionProps(edge: ModelEdge, packs: readonly PackManifest[]): Props {
  return without({ ...defaultsOfEdge(packs), ...edge.props, interaction: interactionOf(edge) }, ['call'])
}

/** Names the retry count when the connection stores none. It still compares as its default, 0, but the row must not show a 0 nobody entered. */
const unrecordedIn = (edge: ModelEdge): Pick<Settings, 'unrecorded'> => (hasRecordedRetries(edge) ? {} : { unrecorded: 'retries' })

type Settings = { props: Props; fields: readonly PropField[]; unrecorded?: string; source?: { item: ModelNode | ModelEdge; packs: readonly PackManifest[] } }

/** Qualify values only after matching, so provenance cannot turn a connection into a different one. */
function describedValue({ props, source, unrecorded }: Settings, key: string, field?: PropField) {
  const value = unrecorded === key ? NOT_SET : valueText(props[key], field)
  if (!source) return value
  const { item, packs } = source
  const evidence = item.evidence?.[key]
  if (evidence?.certainty === 'unknown') return 'unknown'
  if (value === NOT_SET) return value
  if (item.props[key] === undefined) {
    if ('from' in item ? isFromPartialSource(item.evidence) : isUnknownSetting(packs, item, key)) return 'unknown'
    return value + (key === 'interaction' ? ' (derived)' : ' (default)')
  }
  return evidence && needsConfirmation(evidence) ? value + ' (unconfirmed)' : value
}

function propChanges(mine: Settings, other: Settings): SettingChange[] {
  const keys = new Set([...Object.keys(mine.props), ...Object.keys(other.props)])
  return [...keys].flatMap((key) => {
    const field = other.fields.find((one) => one.key === key) ?? mine.fields.find((one) => one.key === key)
    const before = mine.props[key]
    const after = other.props[key]
    if (sameValue(before ?? null, after ?? null)) {
      // Equal effective values may conceal a missing fact in a partial import.
      if (!mine.source || !other.source) return []
      const unknown = ({ item, packs }: NonNullable<Settings['source']>) =>
        item.evidence?.[key]?.certainty === 'unknown' || (item.props[key] === undefined &&
          ('from' in item ? isFromPartialSource(item.evidence) : isUnknownSetting(packs, item, key)))
      if (unknown(mine.source) === unknown(other.source)) return []
    }
    return [{ label: field?.label ?? key, before: describedValue(mine, key, field), after: describedValue(other, key, field) }]
  })
}

/** A setting's value as the form shows it. An option no pack names is shown as it is stored. */
function valueText(value: JsonValue | undefined, field: PropField | undefined): string {
  if (value === undefined || value === null || value === '') return NOT_SET
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  if (Array.isArray(value)) return value.length === 0 ? NOT_SET : value.map((item) => valueText(item, field)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  const options = field?.type === 'enum' || field?.type === 'multienum' ? field.options : []
  return options.find((option) => option.value === value)?.label ?? String(value)
}

const groupName = (model: Model, node: ModelNode) => model.nodes.find((one) => one.id === node.parent)?.name ?? NOT_SET
const layerName = (model: Model, node: ModelNode) => model.layers?.find((layer) => layer.id === node.layer)?.name

function namesIn(model: Model): (id: string) => string {
  const names = new Map(model.nodes.map((node) => [node.id, node.name]))
  return (id) => names.get(id) || id
}
