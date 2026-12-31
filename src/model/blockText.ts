import { typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { CYLINDER_RIM } from './blockOutline.ts'
import { outlineOf, shapeOf } from './blockShapes.ts'
import type { BlockShape } from './blockShapes.ts'
import { DEFAULT_SIZE, freshBlockProps, GROUP_SIZE, uniqueName } from './defaults.ts'
import { isGroup, rectOf } from './groups.ts'
import { isNote, NOTE_SIZE, NOTE_TYPE } from './notes.ts'
import { blockSummary } from './summary.ts'
import { textWidth, wrapText } from './text.ts'
import type { Model, ModelNode } from './types.ts'

/*
 * How a block's name, and the line under it, fit inside the block. A block is never cut short:
 * its words wrap, and it is as tall as they need. The canvas and the exported picture both lay a
 * block out from here, so they agree on where every line goes.
 */

/** The room a block keeps around its words: its edge either side, the icon, and the air between them. */
const AROUND = 66

/** Above and below the words when a block is at its smallest. */
const PADDING = 15.5

const NAME = { size: 13, line: 17, most: 3 }
const SUMMARY = { size: 11.5, line: 15, most: 3 }

/** Between the name and the line under it. */
const BETWEEN = 1

/** The widest a block starts, so that a long name wraps instead of running across the canvas. */
export const WIDEST_START = 320

/** The width a new block starts at goes up in steps, so that blocks made one after another line up. */
const STEP = 10

/** What a block shows: its name on one or more lines, then the line under it. */
export type BlockLines = { name: string[]; summary: string[] }

/** The sizes a block's words are drawn at. tokens.css repeats them for the screen, and a test holds the two together. */
export const BLOCK_TEXT = { name: NAME.size, summary: SUMMARY.size } as const

/** The lines a block shows when it is this wide. */
export function blockLines(name: string, summary: string, width: number, shape: BlockShape = 'card'): BlockLines {
  const room = width - AROUND - (shape === 'card' ? 0 : 2)
  return {
    name: wrapText(name, NAME.size, room, NAME.most),
    summary: summary === '' ? [] : wrapText(summary, SUMMARY.size, room, SUMMARY.most),
  }
}

/** How much height the lines of a block's words take up, without the room above and below them. */
export function wordsHeight(lines: BlockLines): number {
  return lines.name.length * NAME.line + (lines.summary.length > 0 ? BETWEEN + lines.summary.length * SUMMARY.line : 0)
}

/** How tall a block has to be to show these lines. Never less than the smallest a block is. */
export function blockHeight(lines: BlockLines, shape: BlockShape = 'card', locked = false): number {
  return Math.max(DEFAULT_SIZE.h, Math.ceil((2 * PADDING + wordsHeight(lines)) / 2) * 2 + 2 * insetOf(shape, locked))
}

/** How many lines fit under the name in a block of this height without making it taller. */
export function linesUnderName(name: readonly string[], height: number, shape: BlockShape = 'card', locked = false): number {
  const room = height - 2 * insetOf(shape, locked) - 2 * PADDING - name.length * NAME.line - BETWEEN
  return Math.min(SUMMARY.most, Math.max(0, Math.floor(room / SUMMARY.line)))
}

function insetOf(shape: BlockShape, locked: boolean): number {
  return shape !== 'card' && (locked || shape === 'cylinder') ? CYLINDER_RIM : 0
}

/** The width a new block starts at: wide enough for its longest line on one line, and no wider than the widest. */
export function startWidth(name: string, summary: string): number {
  const longest = Math.max(textWidth(name, NAME.size), summary === '' ? 0 : textWidth(summary, SUMMARY.size))
  const width = Math.ceil((AROUND + longest) / STEP) * STEP
  return Math.min(WIDEST_START, Math.max(DEFAULT_SIZE.w, width))
}

/** The size a block needs to show a name and the line under it, each on one line: as wide as the wider of them, and as tall as they come to. */
export function sizeFor(name: string, summary: string, shape: BlockShape = 'card'): { w: number; h: number } {
  const w = startWidth(name, summary)
  return { w, h: blockHeight(blockLines(name, summary, w, shape), shape) }
}

/**
 * The size a new block of a type starts at. A group and a note are always the same; a block has
 * room for the name it is given and for the line under it.
 */
export function startSizeOf(model: Model, packs: readonly PackManifest[], type: string, name?: string): { w: number; h: number } {
  if (type === 'group') return GROUP_SIZE
  // A note starts empty, and is made tall enough for its words as they are written.
  if (type === NOTE_TYPE) return NOTE_SIZE
  return sizeFor(name ?? uniqueName(model, typeLabel(packs, type)), blockSummary(packs, type, freshBlockProps(packs, type)), shapeOf(model, type))
}

/** The outline’s box, including the room for text in a custom shape before the canvas has measured it. */
export function shapeBoxOf(model: Model, node: ModelNode, packs?: readonly PackManifest[]) {
  const box = rectOf(model, node.id)
  const shape = isGroup(node) || isNote(node) ? 'card' : outlineOf(model, node)
  if (shape === 'card' || !packs) return { ...box, shape }
  const lines = blockLines(node.name, blockSummary(packs, node.type, node.props, node.evidence), box.w, shape)
  return { ...box, shape, h: Math.max(box.h, blockHeight(lines, shape, node.locked)) }
}

/**
 * The box a block is drawn with: its stored rectangle, grown to hold its words when they need more
 * room than it was saved with — a card included, which the outline’s box alone does not grow. A
 * group and a note keep the height they were saved with. The canvas and the outlines of the
 * animated export both read it, so the outline is the box that was drawn.
 */
export function drawnBoxOf(model: Model, node: ModelNode, packs: readonly PackManifest[], statedOnly = false) {
  const box = shapeBoxOf(model, node, packs)
  if (isGroup(node) || isNote(node)) return box
  const lines = blockLines(node.name, blockSummary(packs, node.type, node.props, node.evidence, statedOnly ? 'stated' : 'full'), box.w, box.shape)
  return { ...box, h: Math.max(box.h, blockHeight(lines, box.shape, node.locked)) }
}
