import type { PackManifest } from '../packs/types.ts'
import { isKindOf } from '../packs/resolve.ts'
import { kindPacksOf } from './databaseAccess.ts'
import type { Model } from './types.ts'

/** A block a binding may name for one role: its stable id and the name a person reads, with the id beside it when another block of that role has the same name. */
export type BindingOption = { id: string; name: string }

/**
 * The blocks a person may pick for one role of a binding — the databases, or the services — in the
 * order the drawing carries them. A block counts as a kind when its type is that kind or extends it,
 * over the core pack, active packs, and the block types the drawing defines itself. Two of them with one name are
 * told apart by their ids, since the binding is by id.
 */
export function bindingOptions(model: Model, kind: 'service' | 'database', packs?: readonly PackManifest[]): BindingOption[] {
  const kinds = kindPacksOf(model, packs)
  const blocks = model.nodes.filter((node) => isKindOf(kinds, node.type, kind))
  return blocks.map((node) => ({ id: node.id, name: blocks.filter((one) => one.name === node.name).length > 1 ? `${node.name} (${node.id})` : node.name }))
}
