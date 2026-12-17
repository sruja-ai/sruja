import { copyOf, pasted } from '../model/clipboard.ts'
import type { Clipboard, Pasted } from '../model/clipboard.ts'
import type { Point } from '../model/ops.ts'
import type { DiagramCore } from './store.ts'

/*
 * The clipboard: reading blocks and connections out of the diagram, and putting them back with new
 * ids as one undo step. The clipboard's shape is the model's own (`../model/clipboard.ts`).
 */

export type ClipboardSlice = {
  /** What is named, ready to be put somewhere else. Reads the diagram and changes nothing. */
  copy: (nodeIds: readonly string[]) => Clipboard
  /** Puts what was copied back with new ids and selects nothing itself. One undo step. With `keepIds`, a cut's ids come back as they were. */
  paste: (clipboard: Clipboard, at?: Point, keepIds?: boolean) => Pasted
  /** Copies the blocks named and pastes them straight back, a little to the side. One undo step. */
  duplicate: (nodeIds: readonly string[], at?: Point) => Pasted
}

export function createClipboardSlice(core: DiagramCore): ClipboardSlice {
  return {
    copy: (nodeIds) => copyOf(core.state().model, nodeIds),
    paste: (clipboard, at, keepIds) => {
      const state = core.state()
      const result = pasted(clipboard, state.model, state.packs, at, keepIds === true)
      core.commit(result.model)
      return result
    },
    duplicate: (nodeIds, at) => {
      const state = core.state()
      const result = pasted(copyOf(state.model, nodeIds), state.model, state.packs, at)
      core.commit(result.model)
      return result
    },
  }
}
