import type { PaletteEntry } from '../packs/types.ts'
import { isRecord } from './guards.ts'
import type { BlockSource } from './types.ts'

const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Returns the well-formed sources of the block types given, or undefined when there are none. */
export function cleanBlockSources(raw: unknown, blocks: readonly PaletteEntry[]): Record<string, BlockSource> | undefined {
  if (!isRecord(raw)) return undefined
  const defined = new Set(blocks.map((entry) => entry.type))
  const kept = Object.entries(raw).flatMap(([type, source]): [string, BlockSource][] => {
    if (!defined.has(type) || !isRecord(source)) return []
    const { library, name, version } = source
    return isFilled(library) && isFilled(name) && isFilled(version) ? [[type, { library, name, version }]] : []
  })
  return kept.length > 0 ? Object.fromEntries(kept) : undefined
}
