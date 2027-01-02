import type { GroupKind } from '../../../src/model/groups.ts'
import { paletteEntry } from '../../../src/packs/resolve.ts'
import type { PackManifest } from '../../../src/packs/types.ts'

/*
 * The colours a card is drawn in: the light theme's values, each beside the token it is the value
 * of in src/styles/tokens.css. A test holds every one to that file. A block's own colour is not
 * among them: it comes from its pack, as it does on the canvas (blockColour below).
 */

export const CARD_COLOURS = {
  canvas: '#fafbfd', // --canvas
  panel: '#ffffff', // --panel
  ink: '#15181e', // --ink-900: the title and the name of every block
  author: '#3b4250', // --ink-700
  quiet: '#667085', // --ink-500: sruja.ai and the names of layers
  link: '#848d9c', // --link
  linkArrow: '#848d9c', // --link-arrow
} as const

/** The token each colour of the card is the value of. */
export const TOKEN_OF: Readonly<Record<keyof typeof CARD_COLOURS, string>> = {
  canvas: '--canvas',
  panel: '--panel',
  ink: '--ink-900',
  author: '--ink-700',
  quiet: '--ink-500',
  link: '--link',
  linkArrow: '--link-arrow',
}

/** Each kind of group in the colour of its kind, as the canvas draws it. */
export const GROUP_COLOURS: Readonly<Record<GroupKind, string>> = {
  region: '#0d8096',
  zone: '#2f9e6e',
  cluster: '#117a8b',
  project: '#4f6bed',
  network: '#7a5af8',
  team: '#8a5200',
  generic: '#64748b',
}

/** A type no pack defines is drawn in this grey, as it is on the canvas (--ink-400). */
const UNKNOWN_TYPE_COLOUR = '#808a9d'
const SIX_HEX_DIGITS = /^#[0-9A-Fa-f]{6}$/

/** The colour a block is drawn in: the one its pack gives its kind, or grey for a type no pack defines. */
export function blockColour(packs: readonly PackManifest[], type: string): string {
  const colour = paletteEntry(packs, type)?.colour
  return colour !== undefined && SIX_HEX_DIGITS.test(colour) ? colour : UNKNOWN_TYPE_COLOUR
}
