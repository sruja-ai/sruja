import type { Clipboard } from '../model/clipboard.ts'
import { parseModel } from '../model/validate.ts'
import type { PackManifest } from '../packs/types.ts'

/** Checks definitions from clipboard text before they can be written into a diagram. */
export async function checkedClipboard(clipboard: Clipboard, packs: readonly PackManifest[]): Promise<Clipboard> {
  if (!clipboard.uncheckedTypes) return clipboard
  const result = await parseModel({ version: 1, nodes: [], edges: [], ...clipboard.uncheckedTypes }, packs)
  if (!result.ok) return clipboard
  // A clipboard colour becomes a CSS or SVG value. Take only the colours the block editor writes.
  return {
    ...clipboard,
    blocks: result.model.blocks?.filter((entry) => /^#[0-9a-f]{6}$/i.test(entry.colour)),
    blockShapes: result.model.blockShapes,
  }
}
