import type { PaletteEntry } from '../packs/types.ts'
import { isRecord } from './guards.ts'
import type { BlockSource } from './types.ts'

const FIELDS = ['library', 'name', 'version', 'checksum'] as const

const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Returns the well-formed sources of the block types given, or undefined when there are none. Adds a warning for each malformed one. */
export function cleanBlockSources(raw: unknown, blocks: readonly PaletteEntry[], warnings: string[] = []): Record<string, BlockSource> | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    warnings.push('blockSources: is not an object, so it is left out')
    return undefined
  }
  const defined = new Set(blocks.map((entry) => entry.type))
  const kept = Object.entries(raw).flatMap(([type, source]): [string, BlockSource][] => {
    // An app from before this field leaves the source behind when it removes a type. Nothing is lost with it.
    if (!defined.has(type)) return []
    if (isBlockSource(source)) return [[type, { library: source.library, name: source.name, version: source.version, checksum: source.checksum }]]
    const missing = FIELDS.filter((field) => !isRecord(source) || !isFilled(source[field]))
    warnings.push(`blockSources.${type}: has no text for ${missing.map((field) => `"${field}"`).join(', ')}, so it is left out`)
    return []
  })
  return kept.length > 0 ? Object.fromEntries(kept) : undefined
}

const isBlockSource = (value: unknown): value is BlockSource => isRecord(value) && FIELDS.every((field) => isFilled(value[field]))
