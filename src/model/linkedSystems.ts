import { SHARE_ID } from '../io/shareProtocol.ts'
import { isGroup } from './groups.ts'
import { isRecord, isText } from './guards.ts'
import { NOTE_TYPE } from './notes.ts'
import type { LinkedSystem, Model, ModelNode } from './types.ts'

/*
 * Blocks that stand for a system another team published. Only the id of its team link is saved. Its name and team are
 * looked up for the person reading (state/linkedSystemNames.ts), so a diagram never carries a name its reader may not see.
 * The list sits beside the blocks and not on them: a version from before it refuses a block with a field it does not
 * know, but opens and keeps a list it does not know.
 */

/** Whether a block can stand for a published system. A group or a note cannot. */
export const canLinkSystem = (node: Pick<ModelNode, 'type'>): boolean => !isGroup(node) && node.type !== NOTE_TYPE

/** The entry of one saved item, or undefined when it names no block or its link id is not one the share service gives. */
function readEntry(raw: unknown): LinkedSystem | undefined {
  if (!isRecord(raw) || !isText(raw.block) || !isText(raw.link) || !SHARE_ID.test(raw.link)) return undefined
  if (raw.target === undefined) return { block: raw.block, link: raw.link }
  const valid = (id: unknown): id is string => isText(id) && /^[A-Za-z0-9_-]{1,100}$/.test(id)
  if (!isRecord(raw.target) || !valid(raw.target.block)) return undefined
  const { diagram, block } = raw.target
  if (diagram !== undefined && !valid(diagram)) return undefined
  return { block: raw.block, link: raw.link, target: { ...(diagram && { diagram }), block } }
}

/** Reads the saved list: one link for each block that is in the diagram. Warnings say the place and never quote the entry. */
export function cleanLinkedSystems(raw: unknown, nodes: readonly ModelNode[], warnings: string[] = []): LinkedSystem[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    warnings.push('linkedSystems: is not a list, so it is left out')
    return undefined
  }
  const free = new Set(nodes.filter(canLinkSystem).map((node) => node.id))
  const kept = raw.flatMap((item: unknown, at) => {
    const entry = readEntry(item)
    // Taken from the set, so a second link for the same block is left out too.
    if (entry && free.delete(entry.block)) return [entry]
    warnings.push(`linkedSystems[${at}]: does not link a block of this diagram to a published system, so it is left out`)
    return []
  })
  return kept.length > 0 ? kept : undefined
}

/** The entries that can be used. A diagram kept in this browser is not read as a file again, so its list may hold anything. */
export function linkedSystemEntries({ linkedSystems }: Pick<Model, 'linkedSystems'>): LinkedSystem[] {
  const saved: unknown = linkedSystems
  return Array.isArray(saved) ? saved.flatMap((item: unknown) => readEntry(item) ?? []) : []
}

/** The team link of the system a block stands for, or undefined when it stands for none. */
export const linkedSystemOf = (model: Pick<Model, 'linkedSystems'>, block: string): string | undefined =>
  model.linkedSystems === undefined ? undefined : linkedSystemEntries(model).find((entry) => entry.block === block)?.link

/** Whether any block of the diagram stands for a published system. */
export const hasLinkedSystems = (model: Model): boolean => linkedSystemEntries(model).length > 0

/** The links of these blocks only. */
export const linkedSystemsAmong = (model: Pick<Model, 'linkedSystems'>, blocks: ReadonlySet<string>): LinkedSystem[] =>
  linkedSystemEntries(model).filter((entry) => blocks.has(entry.block))

/** The model with this list, and without the key when the list is empty. */
export function withLinkedSystems(model: Model, entries: readonly LinkedSystem[]): Model {
  const { linkedSystems: _before, ...rest } = model
  return entries.length > 0 ? { ...rest, linkedSystems: [...entries] } : rest
}

/** The model without any link to a published system, for a copy anyone can open. */
export const withoutLinkedSystems = (model: Model): Model => (model.linkedSystems === undefined ? model : withLinkedSystems(model, []))

/** Drops the links of blocks that are taken out. Returns the same model when none of them had one. */
export function forgetLinkedSystems(model: Model, blocks: ReadonlySet<string>): Model {
  const entries = linkedSystemEntries(model)
  const kept = entries.filter((entry) => !blocks.has(entry.block))
  return kept.length === entries.length ? model : withLinkedSystems(model, kept)
}

/**
 * Links a block to a published system, in place of the one it had. A `link` of null removes it. Returns the same model
 * when nothing would change, when the id is not one the share service gives, or when the block is gone or cannot have a link.
 */
export function setLinkedSystem(model: Model, block: string, link: string | null, target?: LinkedSystem['target']): Model {
  if (link === null) return forgetLinkedSystems(model, new Set([block]))
  const node = model.nodes.find((one) => one.id === block)
  const entry = readEntry({ block, link, target })
  if (!node || !canLinkSystem(node) || !entry) return model
  const previous = linkedSystemEntries(model).find(item => item.block === block)
  if (JSON.stringify(previous) === JSON.stringify(entry)) return model
  return withLinkedSystems(model, [...linkedSystemEntries(model).filter((entry) => entry.block !== block), entry])
}
