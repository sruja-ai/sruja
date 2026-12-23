import { fieldAccepts } from '../model/changeBlockType.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest, PaletteEntry, PropField } from '../packs/types.ts'

/* What the drawn blocks of a custom type hold, so that changing the type cannot leave a value its field does not take. */

/** What the blocks drawn of a type hold, so the form can keep a change from unsetting it. */
export type HeldValues = {
  /** The keys that hold a value. */
  keys: ReadonlySet<string>
  /** For a choice, the values chosen, by key. */
  options: ReadonlyMap<string, ReadonlySet<string>>
}

/** Returns the drawn blocks of a type, and of every type that extends it. */
export function drawnOf(nodes: readonly ModelNode[], packs: readonly PackManifest[], type: string): ModelNode[] {
  return type === '' ? [] : nodes.filter((node) => node.type === type || isKindOf(packs, node.type, type))
}

/** Returns the keys the drawn blocks of a type have a value under and, for a choice, the values chosen. The type's own defaults count when a block is drawn. */
export function heldValuesOf(model: Model, packs: readonly PackManifest[], entry: PaletteEntry | undefined): HeldValues {
  const keys = new Set<string>()
  const options = new Map<string, Set<string>>()
  const drawn = entry === undefined ? [] : drawnOf(model.nodes, packs, entry.type)
  for (const props of [...drawn.map((node) => node.props), ...(drawn.length > 0 ? [entry?.defaults ?? {}] : [])]) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined) continue
      keys.add(key)
      if (typeof value === 'string') options.set(key, (options.get(key) ?? new Set<string>()).add(value))
    }
  }
  return { keys, options }
}

/** Returns the first value on the canvas that its field would refuse once `entry` replaces the type with its id, or null. */
export function findMisfit(nodes: readonly ModelNode[], packs: readonly PackManifest[], entry: PaletteEntry): { blockName: string; field: PropField } | null {
  const changed = packs.map((pack) => (pack.palette ? { ...pack, palette: pack.palette.map((one) => (one.type === entry.type ? entry : one)) } : pack))
  for (const node of drawnOf(nodes, changed, entry.type)) {
    const field = fieldsOfNode(changed, node.type).find((one) => {
      const value = node.props[one.key]
      return value !== undefined && !fieldAccepts(one, value)
    })
    if (field !== undefined) return { blockName: node.name, field }
  }
  return null
}
