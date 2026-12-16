import type { PackManifest } from '../packs/types.ts'
import { isKindOf, suggestionsFor } from '../packs/resolve.ts'
import { withCall } from './connections.ts'
import { defaultConnectionProps } from './defaults.ts'
import type { Props } from './types.ts'

/**
 * What a fresh connection says, before anyone has said anything about it: what the packs say
 * usually comes after the block at the tail, on top of the defaults every connection starts with.
 * The outline builder and a line drawn by hand say the same thing of the same two ends, so a queue
 * is sent to whichever way it was drawn, and a store is written to only once the person says so.
 */
export function freshConnectionProps(packs: readonly PackManifest[], tailType: string | undefined, headType: string | undefined): Props {
  const defaults = defaultConnectionProps(packs)
  if (tailType === undefined || headType === undefined) return defaults
  const suggested = suggestionsFor(packs, tailType).find((next) => isKindOf(packs, headType, next.type))?.interaction
  return suggested === undefined ? defaults : withCall({ ...defaults, interaction: suggested })
}
