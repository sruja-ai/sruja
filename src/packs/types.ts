import type { Clipboard } from '../model/clipboard.ts'
import type { Interaction } from '../model/connections.ts'
import type { Layer, Model } from '../model/types.ts'
import type { JsonValue, Props } from '../model/types.ts'
import type { Rule } from '../rules/types.ts'

export type Option = { value: string; label: string }

type FieldBase = { key: string; label: string; hint?: string; default?: JsonValue; /** A heading of its own in the inspector, such as Numbers, where the fields a block is sized with stand apart from its own. */ section?: string }

/**
 * One property of a block or a connection, and how the inspector should edit it.
 *
 * A block type's own fields take their default from the palette entry. A field that a pack adds
 * to existing blocks carries its own `default`. A field with neither is unset until it is given a value.
 */
export type PropField =
  | (FieldBase & { type: 'number'; min?: number; max?: number; step?: number; nullable?: boolean })
  | (FieldBase & { type: 'boolean' })
  | (FieldBase & { type: 'enum'; options: readonly Option[] })
  | (FieldBase & { type: 'multienum'; options: readonly Option[] })
  | (FieldBase & { type: 'text' })

/** A block type a pack adds to the palette. */
export type PaletteEntry = {
  type: string
  label: string
  /** One line on what this block is for, shown on hover and used by the search. */
  description?: string
  /** The key of an icon the canvas knows how to draw. Left out when the block should use the icon of the block it extends. */
  icon?: string
  /**
   * The line under a block's name, such as "{location} · {storageClass}". Each name in braces is a property;
   * one that is not set leaves its part of the line empty. Left out, the block it extends decides the line.
   */
  summary?: string
  colour: string
  category: string
  /** A kind that can be extended but is left out of the block picker. */
  baseOnly?: boolean
  /** The block this one is a special kind of, such as "database". It gets that block's properties and rules. */
  extends?: string
  /** What this kind of block does, such as "stores-data", so one rule can apply to every block that does it. */
  tags?: readonly string[]
  /** The properties a fresh block of this type starts with. */
  /** Left out when the block takes the defaults of the one it extends. */
  defaults?: Props
  /** Left out when the block offers exactly what the one it extends offers. */
  props?: readonly PropField[]
  /**
   * The address of the page of the provider's own documentation that names this service, shown in
   * the inspector as a way to check what the block says. Left out for the blocks of our own.
   */
  docs?: string
}

/** The properties of connections, and what a fresh connection starts with. */
type PropertySchema = { defaults: Props; props: readonly PropField[] }

/** Extra properties for blocks or connections that already exist. */
export type PropertyExtension = {
  /** Block types, "node" for every block, or "edge" for every connection. */
  targets: readonly string[]
  /** Left out when the block offers exactly what the one it extends offers. */
  props?: readonly PropField[]
}

/** A nudge towards the block that usually comes next, such as a cache after a database. It drives the suggestions in the blocks panel. */
export type Suggestion = {
  /** A block type, or a tag written "#stores-data". A block also gets the suggestions of the block it extends. */
  from: string
  to: string
  /** How likely this is, beside the other suggestions from the same block. 1 when left out. */
  weight?: number
  /** One line on why this block, shown on hover. */
  reason: string
  /** What the connection to the next block does when it is new, where that is not a call. */
  interaction?: Interaction
}

/** A small piece of a diagram that can be dropped in whole, such as a data lake with its zones. */
export type Starter = {
  id: string
  name: string
  description?: string
  /** The blocks, the connections between them and where each sits. A group brings what is inside it. */
  diagram: Clipboard
}

/** A whole diagram that shows what a good one looks like, for the examples gallery. */
export type Example = { id: string; name: string; description?: string; model: Model }

/**
 * A pack is a palette, a connection schema, property extensions and a list of rules. The core
 * building blocks are a pack like any other, so more packs can be added without changing the app.
 * Everything after `rules` is optional help for drawing: what comes next, the usual layers,
 * pieces to drop in whole, and examples.
 */
export type PackManifest = {
  /** The ids of advisory questions of other packs that are not asked while this one is active. Set for a policy a diagram applies. */
  turnsOff?: readonly string[]
  id: string
  name: string
  version: string
  author?: string
  description: string
  licence?: string
  /** The packs that have to be active for this one to make sense, such as "core". */
  requires?: readonly string[]
  /** A fixed line shown with everything this pack raises, such as a notice that it is guidance only. */
  notice?: string
  palette?: readonly PaletteEntry[]
  edges?: PropertySchema
  propertyExtensions?: readonly PropertyExtension[]
  rules?: readonly Rule[]
  /** What usually comes after a block, for the suggestions in the blocks panel. */
  suggestions?: readonly Suggestion[]
  /** The layers a diagram in this domain usually has, offered ready-made in the Layers tab. */
  layers?: readonly Layer[]
  /** Pieces of a diagram to drop in whole. */
  starters?: readonly Starter[]
  /** Whole diagrams that show what a good one looks like. */
  examples?: readonly Example[]
}
