// The public copy of a diagram: a closed format, its limits and the checks every word and
// setting goes through. The editor builds a copy with them and the share service checks one with
// them, so this file imports nothing from the canvas, the panels or React.
import type { BlockShape } from '../model/blockShapes.ts'
import type { LayerOrientation, Layout, PackRef } from '../model/types.ts'
import type { JsonValue, LineStyle, Props } from '../model/types.ts'
import type { PropField } from '../packs/types.ts'

export const PUBLIC_FORMAT = 'sruja-public-diagram'
export const PUBLIC_VERSION = 1

/** The most a public copy may hold. Checked before anything is drawn from it. */
export const PUBLIC_LIMITS = { blocks: 200, connections: 300, position: 100_000, bytes: 262_144, title: 80, name: 120, label: 80, layer: 40 } as const

/** The two licences a publisher may give a copy under. */
export const PUBLIC_LICENCES = ['CC-BY-4.0', 'CC0-1.0'] as const
export type PublicLicence = (typeof PUBLIC_LICENCES)[number]

/** Ids in a copy are made anew, so an id from a file, which can be an internal name, never goes out. */
export const PUBLIC_NODE_ID = /^n[1-9]\d*$/
export const PUBLIC_EDGE_ID = /^e[1-9]\d*$/
export const PUBLIC_LAYER_ID = /^l[1-9]\d*$/

/** The ways a connection may be drawn, as the editor names them. */
export const PUBLIC_LINES = ['smooth', 'straight', 'curved', 'angled'] as const

export type PublicLayer = { id: string; name: string; order: number; orientation: LayerOrientation }

/** A block as the public keeps it. `parent` names a group and `layer` a layer of the same copy. */
export type PublicNode = {
  id: string
  type: string
  name: string
  outline?: BlockShape
  parent?: string
  layer?: string
  layout: Layout
  props: Props
}

/** A connection as the public keeps it. Its two ends name blocks of the same copy. */
export type PublicEdge = { id: string; from: string; to: string; line?: LineStyle; label?: string; props: Props }

/** What goes to the service when a diagram is made public, and nothing more. Any other key is refused. */
export type PublicDiagram = {
  format: typeof PUBLIC_FORMAT
  version: typeof PUBLIC_VERSION
  title: string
  licence: PublicLicence
  packs: PackRef[]
  layers?: PublicLayer[]
  nodes: PublicNode[]
  edges: PublicEdge[]
}

const UNSAFE_TEXT = /[\p{Cc}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{200B}\u{200E}\u{200F}\u{FEFF}]/u

/** Returns whether `value` is text a public copy may carry: not blank, at most `max` code points, a whole string, and with nothing in it that hides or redirects words. */
export function publicText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= max && !/\p{Cs}/u.test(value) && !UNSAFE_TEXT.test(value)
}

/** Returns whether `value` may be kept for `field`: a finite number in range within three decimal places, a boolean, or one of the field's options. Text and multi-choice fields keep nothing. */
export function publicValue(field: PropField, value: unknown): value is JsonValue {
  if (field.type === 'boolean') return typeof value === 'boolean'
  if (field.type === 'enum') return typeof value === 'string' && field.options.some((option) => option.value === value)
  if (field.type !== 'number' || typeof value !== 'number' || !Number.isFinite(value)) return false
  if (value < (field.min ?? Number.NEGATIVE_INFINITY) || value > (field.max ?? Number.POSITIVE_INFINITY)) return false
  const thousandths = value * 1000
  return Number.isSafeInteger(Math.round(thousandths)) && Math.abs(thousandths - Math.round(thousandths)) < 1e-6
}

/** The size of `value` in bytes as UTF-8, which is the size the service's limit is measured in. */
export function publicBytes(value: string): number {
  return new TextEncoder().encode(value).length
}
