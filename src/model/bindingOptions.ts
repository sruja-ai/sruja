import { isKindOf } from '../packs/resolve.ts'
import { kindPacksOf } from './databaseAccess.ts'
import type { Model } from './types.ts'

/** A block a binding may name for one role: its stable id and the name a person reads. */
export type BindingOption = { id: string; name: string }

/**
 * The blocks a person may pick for one role of a binding — the databases, or the services — in the
 * order the drawing carries them. A block counts as a kind when its type is that kind or extends it,
 * over the core pack and the block types the drawing defines itself.
 */
export function bindingOptions(model: Model, kind: 'service' | 'database'): BindingOption[] {
  const kinds = kindPacksOf(model)
  return model.nodes.filter((node) => isKindOf(kinds, node.type, kind)).map((node) => ({ id: node.id, name: node.name }))
}
