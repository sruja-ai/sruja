import type { PackManifest } from '../packs/types.ts'
import type { Props } from './types.ts'
import type { Model, PackRef } from './types.ts'
import { core } from '../packs/core/manifest.ts'
import { defaultsOfEdge } from '../packs/properties.ts'
import { lineage } from '../packs/resolve.ts'
import { isServiceSetting } from './serviceSettings.ts'
import { NOTE_SIZE, NOTE_TYPE } from './notes.ts'
import { isRecord, isText } from './guards.ts'
import { linkedSystemEntries } from './linkedSystems.ts'
import { boundElementIds } from './decisionBindings.ts'

/** Maximum number of custom block types kept when a diagram reopens. */
export const CUSTOM_BLOCK_LIMIT = 20

/** The size a block starts at, in flow units. */
export const DEFAULT_SIZE = { w: 200, h: 64 }

/** The size a new group starts at: room for a few blocks inside it. */
export const GROUP_SIZE = { w: 480, h: 320 }

/** The prefix of a group's id, so ids read like "grp1". */
export const GROUP_PREFIX = 'grp'

/** The size a block of a type starts at. A group starts larger, to hold other blocks. */
export function startSize(type: string): { w: number; h: number } {
  return type === 'group' ? GROUP_SIZE : type === NOTE_TYPE ? NOTE_SIZE : DEFAULT_SIZE
}

/** A diagram with nothing in it yet, listing the pack that is always on. */
export function emptyModel(): Model {
  return { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [{ id: core.id, version: core.version }] }
}

/**
 * Whether nothing has been drawn in a diagram: no connection, no flow, no comment, no policy record, and nothing but
 * groups on the canvas — the labelled frame a new inside begins with counts as nothing, so a child
 * nobody has worked in can still be taken back whole. Notes and blocks of the packs are something.
 */
export function isBlank(m: Model): boolean {
  return (
    m.edges.length === 0 &&
    (m.flows ?? []).length === 0 &&
    (m.comments ?? []).length === 0 &&
    m.policyRecords === undefined &&
    m.nodes.every((node) => node.type === 'group')
  )
}

/** Core's entry in a diagram's list of packs, taking the version already listed if there is one. */
export function coreRef(model: Pick<Model, 'packs'>): PackRef {
  return model.packs.find((ref) => ref.id === core.id) ?? { id: core.id, version: core.version }
}

/** Short prefixes, so ids read like "svc1" and "db2" in the file. Other types use their own name. */
const ID_PREFIX: Record<string, string> = { service: 'svc', database: 'db', loadBalancer: 'lb', externalSystem: 'ext', client: 'app', fileStore: 'files', job: 'job', group: GROUP_PREFIX }

/** A pack block with no prefix of its own borrows the one of the block it extends. */
export function idPrefix(packs: readonly PackManifest[], type: string): string {
  const named = lineage(packs, type).find((entry) => entry.type in ID_PREFIX)
  return named ? ID_PREFIX[named.type]! : type
}

/** Gives ids that nothing already uses: the prefix and the first number from 1 that is free. */
export function freshId(taken: Set<string>): (prefix: string) => string {
  return (prefix) => {
    let n = 1
    while (taken.has(`${prefix}${n}`)) n++
    const id = `${prefix}${n}`
    taken.add(id)
    return id
  }
}

/** The target inside a dismissal key, which is written "ruleId:targetId". */
export function targetOf(key: string): string {
  return key.slice(key.lastIndexOf(':') + 1)
}

/** Returns each entry of a diagram's `policyRecords` with the id it names as its target, if any. An entry that does not read counts too, since it is kept. */
export function recordTargets({ policyRecords }: Pick<Model, 'policyRecords'>): { record: unknown; target: unknown }[] {
  return Array.isArray(policyRecords) ? policyRecords.map((record: unknown) => ({ record, target: isRecord(record) ? record.target : undefined })) : []
}

/**
 * Ids that must not be given to anything new: those in use, and those something in the diagram
 * still refers to, such as a question dismissed, or a resource match or policy record, for a block that is gone.
 */
export function takenIds(model: Pick<Model, 'nodes' | 'edges' | 'dismissed' | 'comments' | 'resourceMatches' | 'policyRecords' | 'linkedSystems' | 'decisionBindings'>): Set<string> {
  const taken = new Set([...model.nodes, ...model.edges].map((element) => element.id))
  // A drawing saved before it kept a dismissed list has none: nothing of it is referred to.
  for (const key of model.dismissed ?? []) taken.add(targetOf(key))
  for (const comment of model.comments ?? []) taken.add(comment.id)
  for (const { block } of model.resourceMatches ?? []) taken.add(block)
  // An older version keeps the entry of a block it deletes, and a new block must not take that link over.
  for (const { block } of linkedSystemEntries(model)) taken.add(block)
  for (const { target } of recordTargets(model)) if (isText(target)) taken.add(target)
  // A decision binding names its service and database by id, so a new block under a deleted one's id would silently become what the check guards (#1124).
  for (const id of boundElementIds(model)) taken.add(id)
  return taken
}

/** A fresh id that nothing in the diagram uses or refers to. */
export function nextId(model: Model, prefix: string): string {
  return freshId(takenIds(model))(prefix)
}

/** The label followed by the first number from 1 that no block already has. */
export function uniqueName(model: Model, label: string): string {
  const taken = new Set(model.nodes.map((node) => node.name))
  let n = 1
  while (taken.has(`${label} ${n}`)) n++
  return `${label} ${n}`
}

/** What a fresh block starts with: the defaults of its type, on top of those of the block it extends. */
export function defaultProps(packs: readonly PackManifest[], type: string): Props {
  return Object.assign({}, ...lineage(packs, type).toReversed().map((entry) => entry.defaults))
}

/** Service defaults remain implicit until someone enters or confirms them. */
export function freshBlockProps(packs: readonly PackManifest[], type: string): Props {
  return Object.fromEntries(Object.entries(defaultProps(packs, type)).filter(([key]) => !isServiceSetting(packs, type, key)))
}

/** What a fresh connection starts with. */
export function defaultConnectionProps(packs: readonly PackManifest[]): Props {
  return defaultsOfEdge(packs)
}
