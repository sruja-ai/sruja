import type { PaletteEntry } from '../packs/types.ts'
import { CUSTOM_BLOCK_LIMIT } from './defaults.ts'
import { plural } from './summary.ts'

/** Returns the entries of a file's `blocks` that are shaped like a block type. */
export function wellFormedBlockTypes(entries: readonly object[]): PaletteEntry[] {
  return entries.filter((entry): entry is PaletteEntry => {
    const one = entry as Partial<Record<keyof PaletteEntry, unknown>>
    return typeof one.type === 'string' && typeof one.label === 'string' && typeof one.colour === 'string' && typeof one.category === 'string' && typeof one.extends === 'string'
  })
}

/** Returns a line for each entry that is not shaped like a block type, with its place in the file and what it calls itself. */
export function malformedBlockTypes(entries: readonly object[]): string[] {
  const wellFormed = new Set<object>(wellFormedBlockTypes(entries))
  return entries.flatMap((entry, at) => {
    const { type, label } = entry as Partial<Record<keyof PaletteEntry, unknown>>
    return wellFormed.has(entry) ? [] : [`blocks[${at}]: "${String(type ?? label ?? '?')}" is not shaped like a block type`]
  })
}

/** Returns why a file defines too many block types and how to get it open, or null when it is within the limit. */
export function blockLimitProblem(entries: readonly object[], nodes: readonly { type: string }[]): string | null {
  const types = wellFormedBlockTypes(entries)
  const over = types.slice(CUSTOM_BLOCK_LIMIT)
  if (over.length === 0) return null
  // Every one is named: a block of a type left out of the message could not be found and changed.
  const named = over.map((one) => {
    const used = nodes.filter((node) => node.type === one.type).length
    return `${one.label} (${one.type}), ${used === 0 ? 'not used' : `used by ${plural(used, 'block')}`}`
  })
  const malformed = malformedBlockTypes(entries)
  // What to do comes before the lists, which can be long: a message on a phone shows about five lines before it scrolls.
  return [
    `blocks: ${types.length} custom block types, and ${CUSTOM_BLOCK_LIMIT} at most.`,
    `Keep this file. In a copy, give blocks of the extra types another type, remove ${over.length === 1 ? 'one type' : `${over.length} types`}, and open the copy.`,
    `Over the limit: ${named.join('; ')}.`,
    ...(malformed.length > 0 ? [`Also correct or remove, or it is left out: ${malformed.join('; ')}.`] : []),
  ].join('\n')
}
