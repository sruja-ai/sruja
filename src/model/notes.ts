import { wrapText } from './text.ts'
import type { ModelNode } from './types.ts'

/*
 * A note: a few words on the canvas, beside the blocks they are about. A question to bring to the
 * review, a decision taken, a caveat, who owns a part. Its text is its name, and it may run over
 * several lines. It is drawn in the picture and left out of Mermaid, and the rules, the layers and
 * every count of blocks leave it out too, since it is not part of the system.
 */

/** The type of a note, as the palette names it. */
export const NOTE_TYPE = 'note'

/** True for a note. */
export function isNote(node: Pick<ModelNode, 'type'>): boolean {
  return node.type === NOTE_TYPE
}

/** How many blocks and how many notes are among things on the canvas. A group counts as a block, and a note does not. */
export function counted(nodes: readonly Pick<ModelNode, 'type'>[]): { blocks: number; notes: number } {
  const notes = nodes.filter(isNote).length
  return { blocks: nodes.length - notes, notes }
}

/** The size a new note starts at, in flow units. */
export const NOTE_SIZE = { w: 200, h: 64 }

/** The least a note can be made by hand. */
export const NOTE_LEAST = { w: 120, h: 48 }

/** The room a note keeps around its words: either side of them, and above and below. */
export const NOTE_PADDING = { x: 12, y: 12 }

/** The size a note's words are drawn at, and the height of one line. tokens.css repeats the size for the screen, and a test holds the two together. */
export const NOTE_TEXT = { size: 13, line: 17 }

/**
 * The lines a note's text takes at a width. Each line written in it, as Enter makes one, wraps
 * where it has to; a blank line is a line of its own. Nothing is cut short: the note is made
 * taller for its words instead.
 */
export function noteLines(text: string, width: number): string[] {
  const room = Math.max(1, width - 2 * NOTE_PADDING.x)
  return text.split('\n').flatMap((written) => {
    const wrapped = wrapText(written, NOTE_TEXT.size, room)
    return wrapped.length > 0 ? wrapped : ['']
  })
}

/** How tall a note has to be to show its lines. Never less than the smallest a note is. */
export function noteHeight(lines: readonly string[]): number {
  return Math.max(NOTE_SIZE.h, 2 * NOTE_PADDING.y + lines.length * NOTE_TEXT.line)
}
