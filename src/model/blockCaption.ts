import { typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { BlockShape } from './blockShapes.ts'
import { blockLines, linesUnderName } from './blockText.ts'
import { blockSummary } from './summary.ts'
import type { ModelNode } from './types.ts'

export type BlockCaption = { text: string; lines: string[] }

/**
 * Returns the line under a block's name while review marks are off: the first sentence of its notes,
 * then the settings someone entered, then its type. A candidate that needs more lines than the block
 * has room for is skipped, so the caption is never cut short and never makes a saved block taller.
 */
export function blockCaption(packs: readonly PackManifest[], node: ModelNode, size: { w: number; h: number }, shape: BlockShape = 'card'): BlockCaption {
  const { name } = blockLines(node.name, '', size.w, shape)
  const most = linesUnderName(name, size.h, shape, node.locked)
  const type = node.type === 'unclassified' ? '' : typeLabel(packs, node.type)
  const candidates = [
    firstSentence(node.notes ?? ''),
    blockSummary(packs, node.type, node.props, node.evidence, 'stated'),
    type.toLowerCase() === node.name.trim().toLowerCase() ? '' : type,
  ]
  for (const text of candidates) {
    const lines = blockLines(node.name, text, size.w, shape).summary
    if (lines.length > 0 && lines.length <= most && !lines.at(-1)?.endsWith('…')) return { text, lines }
  }
  return { text: '', lines: [] }
}

/** A stop ends the sentence only before a capital letter or the end, so "e.g. orders" stays whole. */
function firstSentence(notes: string): string {
  const line = notes.trim().split('\n', 1)[0] ?? ''
  const sentence = /^.+?[.!?](?=\s+\p{Lu}|\s*$)/u.exec(line)?.[0] ?? line
  return sentence.trim().replace(/\.$/, '')
}
