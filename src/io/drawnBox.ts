import { blockHeight, blockLines, shapeBoxOf } from '../model/blockText.ts'
import { isGroup } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { blockSummary } from '../model/summary.ts'
import type { Model, ModelNode } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'

/*
 * The exporter's own part of laying a block out. It lives beside the exporter, not in the startup
 * module the canvas reads, so the picture can be drawn without a cost at startup.
 */

/**
 * The box a block is drawn with: its stored rectangle, grown to hold its words when they need more
 * room than it was saved with — a card included, which the outline’s box alone does not grow. A
 * group and a note keep the height they were saved with. The outlines of the animated export read
 * it, so the outline is the box that was drawn.
 */
export function drawnBoxOf(model: Model, node: ModelNode, packs: readonly PackManifest[], statedOnly = false) {
  const box = shapeBoxOf(model, node, packs)
  if (isGroup(node) || isNote(node)) return box
  const lines = blockLines(node.name, blockSummary(packs, node.type, node.props, node.evidence, statedOnly ? 'stated' : 'full'), box.w, box.shape)
  return { ...box, h: Math.max(box.h, blockHeight(lines, box.shape, node.locked)) }
}
