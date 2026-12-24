import { isNote } from '../model/notes.ts'
import type { Interaction } from '../model/connections.ts'
import type { ModelNode } from '../model/types.ts'
import type { Layer } from '../model/types.ts'
import type { Example, PaletteEntry, PackManifest, Starter } from './types.ts'

/** The palette entry for a block type, or undefined when no active pack defines it. A later pack wins. */
export function paletteEntry(packs: readonly PackManifest[], type: string): PaletteEntry | undefined {
  return packs.findLast((pack) => pack.palette?.some((entry) => entry.type === type))?.palette?.find((entry) => entry.type === type)
}

/**
 * The entry for a block type, then the one it extends, and so on. So a pack's "patient record
 * store" comes first and the "database" it builds on after it.
 */
export function lineage(packs: readonly PackManifest[], type: string): PaletteEntry[] {
  const chain: PaletteEntry[] = []
  for (let current = paletteEntry(packs, type); current && !chain.some((entry) => entry.type === current?.type); current = current.extends ? paletteEntry(packs, current.extends) : undefined) {
    chain.push(current)
  }
  return chain
}

/** True when a block is of a type, or a special kind of it: a pack block that extends it. */
export function isKindOf(packs: readonly PackManifest[], type: string, base: string): boolean {
  return lineage(packs, type).some((entry) => entry.type === base)
}

/** The icon key of a block type: its own, or the one of the block it extends. */
export function iconOf(packs: readonly PackManifest[], type: string): string | undefined {
  return lineage(packs, type).find((entry) => entry.icon !== undefined)?.icon
}

/** What a kind of block does, including what the block it extends does. */
function tagsOf(packs: readonly PackManifest[], type: string): ReadonlySet<string> {
  return new Set(lineage(packs, type).flatMap((entry) => entry.tags ?? []))
}

/** Whether a block does what a tag says, such as "stores-data": its own tag, or one of the block it extends. */
export function hasTag(packs: readonly PackManifest[], node: ModelNode, tag: string): boolean {
  return tagsOf(packs, node.type).has(tag)
}

/** Whether a block is part of the inside of a program, as the blocks of a pack for that are tagged. A line between two of them runs in one process. */
export function isInsideAProgram(packs: readonly PackManifest[], node: ModelNode): boolean {
  return hasTag(packs, node, 'in-process')
}

/**
 * Whether a rule that names these applies to a block. A name is a block type, a tag written
 * "#stores-data", "node" for every block that is neither a group nor a note, or "group" for every
 * group. A note is never asked about: it is words beside the diagram, not part of the system.
 */
export function appliesToBlock(packs: readonly PackManifest[], names: readonly string[], node: ModelNode): boolean {
  if (isNote(node)) return false
  const tags = tagsOf(packs, node.type)
  return names.some((name) => {
    if (name === 'group') return isKindOf(packs, node.type, 'group')
    if (name === 'node') return !isKindOf(packs, node.type, 'group')
    return name.startsWith('#') ? tags.has(name.slice(1)) : isKindOf(packs, node.type, name)
  })
}

/** A block suggested as the next one to add: how likely it is, beside the others, why, and what the connection to it does where that is not a call. */
export type NextBlock = { type: string; weight: number; reasons: string[]; interaction?: Interaction }

/**
 * What usually comes after a block of a type, from the suggestions of the active packs. A
 * suggestion may start from a tag, "#stores-data", or from a block this one extends, so a pack's
 * special kind of database is suggested what a database is. Suggestions that lead to the same
 * block are added together, and the likeliest come first. Nothing is suggested that no active
 * pack can add.
 */
export function suggestionsFor(packs: readonly PackManifest[], type: string): NextBlock[] {
  const chain = new Set(lineage(packs, type).map((entry) => entry.type))
  const tags = tagsOf(packs, type)
  const addable = new Set(packs.flatMap((pack) => pack.palette ?? []).map((entry) => entry.type))
  const found = new Map<string, NextBlock>()

  for (const { from, to, weight = 1, reason, interaction } of packs.flatMap((pack) => pack.suggestions ?? [])) {
    if (!addable.has(to) || !(chain.has(from) || (from.startsWith('#') && tags.has(from.slice(1))))) continue
    const seen = found.get(to)
    if (seen) {
      seen.weight += weight
      if (!seen.reasons.includes(reason)) seen.reasons.push(reason)
      seen.interaction ??= interaction
    } else found.set(to, { type: to, weight, reasons: [reason], ...(interaction === undefined ? {} : { interaction }) })
  }
  // A block the drawing defines as a kind of another is offered wherever that other is offered: a
  // payment service sits in the list beside the service it extends. The drawing's own types only —
  // a pack's kinds of a block are offered where the pack says, not everywhere their base is.
  for (const entry of packs.filter((pack) => pack.id === 'custom').flatMap((pack) => pack.palette ?? [])) {
    if (entry.extends === undefined || !addable.has(entry.type) || !found.has(entry.extends)) continue
    const said = found.get(entry.extends)!
    const seen = found.get(entry.type)
    if (seen) {
      seen.weight += said.weight
      for (const reason of said.reasons) if (!seen.reasons.includes(reason)) seen.reasons.push(reason)
      seen.interaction ??= said.interaction
    } else {
      found.set(entry.type, { type: entry.type, weight: said.weight, reasons: said.reasons, ...(said.interaction === undefined ? {} : { interaction: said.interaction }) })
    }
  }
  return [...found.values()].toSorted((a, b) => b.weight - a.weight)
}

/** Something a pack offers, with the pack it comes from. */
export type Offered<T> = T & { packId: string }

/** The pieces the active packs offer to drop in whole, each with the pack it comes from. */
export function startersOf(packs: readonly PackManifest[]): Offered<Starter>[] {
  return packs.flatMap((pack) => (pack.starters ?? []).map((starter) => ({ ...starter, packId: pack.id })))
}

/** The whole diagrams the active packs offer as examples, each with the pack it comes from. */
export function examplesOf(packs: readonly PackManifest[]): Offered<Example>[] {
  return packs.flatMap((pack) => (pack.examples ?? []).map((example) => ({ ...example, packId: pack.id })))
}

/** The layers the active packs offer ready-made, in their order, each with the pack it comes from. */
export function offeredLayers(packs: readonly PackManifest[]): Offered<Layer>[] {
  return packs.flatMap((pack) => (pack.layers ?? []).map((layer) => ({ ...layer, packId: pack.id })))
}

/** What to call a block type: the pack's label, or the type name broken into words. */
export function typeLabel(packs: readonly PackManifest[], type: string): string {
  return paletteEntry(packs, type)?.label ?? inWords(type)
}

function inWords(type: string): string {
  const spaced = type.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

type PaletteGroup = [category: string, entries: PaletteEntry[]]

function placeableBlocks(packs: readonly PackManifest[]): PaletteEntry[] {
  return packs.flatMap((pack) => pack.palette?.filter((entry) => !entry.baseOnly) ?? [])
}

/**
 * The blocks of the active packs grouped by category, in the order each category first appears.
 * The blocks used lately, most recent first, get a group of their own at the end, so that the categories above it stay where
 * they are.
 */
export function groupPalette(packs: readonly PackManifest[], recent: readonly string[] = []): PaletteGroup[] {
  const entries = placeableBlocks(packs)
  const groups = new Map<string, PaletteEntry[]>()
  for (const entry of entries) {
    const group = groups.get(entry.category)
    if (group) group.push(entry)
    else groups.set(entry.category, [entry])
  }

  const used = recent.flatMap((type) => entries.filter((entry) => entry.type === type))
  return used.length > 0 ? [...groups, ['Recently used', used]] : [...groups]
}

/** A word of the search that nothing but the description holds, or that nothing holds at all. */
const ONLY_DESCRIBED = 5
const NOWHERE = 6

/**
 * How well a word of the search suits a block: the lower, the better. A name that begins with the
 * word suits it best, then a word of the name that begins with it, then a name that holds it, then
 * the type and the category. What the block is for comes last, so that "q" offers Queue before
 * Service, whose description says it answers requests.
 */
function suitOf(entry: PaletteEntry, word: string): number {
  const label = entry.label.toLowerCase()
  if (label.startsWith(word)) return 0
  if (label.split(/\s+/).some((part) => part.startsWith(word))) return 1
  if (label.includes(word)) return 2
  if (entry.type.toLowerCase().includes(word)) return 3
  if (entry.category.toLowerCase().includes(word)) return 4
  return (entry.description ?? '').toLowerCase().includes(word) ? ONLY_DESCRIBED : NOWHERE
}

/** Which of two blocks suits a search better: by its worst word once the words are each as good as they can be, so that a name that begins with a word is not undone by another found only in a description. */
function bySuit(a: readonly number[], b: readonly number[]): number {
  for (const [at, suit] of a.entries()) {
    const other = b[at]
    if (other !== suit) return suit - (other ?? NOWHERE)
  }
  return 0
}

/**
 * The blocks whose name, type or description holds every word of what was typed, in any casing.
 * The best matches come first, and of matches as good as each other the palette's order stands.
 */
export function searchPalette(packs: readonly PackManifest[], query: string): PaletteEntry[] {
  const entries = placeableBlocks(packs)
  const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return entries

  return entries
    .map((entry) => ({ entry, suits: words.map((word) => suitOf(entry, word)).toSorted((a, b) => a - b) }))
    .filter(({ suits }) => suits.every((suit) => suit < NOWHERE))
    .toSorted((a, b) => bySuit(a.suits, b.suits))
    .map(({ entry }) => entry)
}
