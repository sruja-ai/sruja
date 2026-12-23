import { fieldAccepts } from './changeBlockType.ts'
import type { Model, ModelNode } from './types.ts'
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

/** A value a changed type would no longer take, and who has it: a drawn block, or a type that extends the changed one and starts its blocks with it. */
export type Misfit = { holder: 'block' | 'type'; name: string; field: PropField }

/** Returns the first value that its field would refuse once `entry` replaces the type with its id, or null. `together` are other types replaced at the same time. */
export function findMisfit(nodes: readonly ModelNode[], packs: readonly PackManifest[], entry: PaletteEntry, together: readonly PaletteEntry[] = []): Misfit | null {
  const replaced = [entry, ...together.filter((one) => one.type !== entry.type)]
  const types = new Set(replaced.map((one) => one.type))
  const others = packs.map((pack) => (pack.palette ? { ...pack, palette: pack.palette.filter((one) => !types.has(one.type)) } : pack))
  const changed: PackManifest[] = [...others, { id: 'changed-type', name: entry.label, version: '1.0.0', description: '', palette: replaced }]
  for (const node of drawnOf(nodes, changed, entry.type)) {
    const field = fieldsOfNode(changed, node.type).find((one) => {
      const value = node.props[one.key]
      return value !== undefined && !fieldAccepts(one, value)
    })
    if (field !== undefined) return { holder: 'block', name: node.name, field }
  }
  const subtypes = changed.flatMap((pack) => pack.palette ?? []).filter((one) => one.type !== entry.type && isKindOf(changed, one.type, entry.type))
  for (const { type, label, defaults = {} } of subtypes) {
    const before = fieldsOfNode(packs, type)
    const field = fieldsOfNode(changed, type).find((one) => {
      const value = defaults[one.key]
      if (value === undefined || fieldAccepts(one, value)) return false
      // A start value that was already refused is not the doing of this change.
      const was = before.find((old) => old.key === one.key)
      return was === undefined || fieldAccepts(was, value)
    })
    if (field !== undefined) return { holder: 'type', name: label, field }
  }
  return null
}
