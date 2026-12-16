import { childOfBlock } from '../io/systems.ts'
import { isRef } from '../model/standIn.ts'
import { beginBrowserMove, entryOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'

/*
 * Opening diagrams: from the list, from a block, and the way back — the trail the open diagram sits
 * at the end of, and the browser's own Back and Forward over it. The putting of a diagram on screen
 * and the way back to one above it are the store's shared machinery (diagrams.ts).
 */

/** Whether a diagram is being put on screen now, by a marker or by going back. A second click in that time would be taken as opening it once more. */
let switching = false

export function navActions(ctx: DiagramsContext): Pick<DiagramsState, 'open' | 'openFrom' | 'back' | 'up' | 'historyTo' | 'historyStep' | 'historyPop'> {
  return {
    open: async (id) => {
      // A diagram that is only adopted — its canvas never loaded — is put on screen without settling
      // first: settling would write the empty canvas over what is kept. One that is on show already
      // stays as it is.
      const firstLoad = id === ctx.current().id && useDiagram.getState().model.nodes.length === 0
      const saved = firstLoad ? ctx.read() : ctx.settled()
      const target = saved.diagrams.find((diagram) => diagram.id === id)
      if (!target) return
      if (target.id === ctx.current().id && !firstLoad) return
      await ctx.show(target.model, target, saved)
    },

    openFrom: async (blockId, options) => {
      // Opened once, however many clicks arrive while it is being read.
      if (switching) return false
      switching = true
      try {
        const { id, name, trail } = ctx.current()
        const block = useDiagram.getState().model.nodes.find((node) => node.id === blockId)
        const saved = ctx.settled()
        // The diagram a block opens is the one that is the inside of it. A stand-in opens the diagram it stands for.
        const standIn = isRef(block?.standIn) ? block.standIn : undefined
        const target = childOfBlock(id, blockId, saved.diagrams) ?? (standIn ? saved.diagrams.find((diagram) => diagram.id === standIn.diagram) : undefined)
        // The diagram was removed, or was never in this browser: the block opens nothing.
        if (!target || target.id === id) return false

        // One that is already above this diagram is gone back to, not opened again, so the way back never runs in a circle.
        const above = trail.findIndex((stop) => stop.diagram === target.id)
        if (above !== -1) {
          await ctx.goBack(saved, above, options?.keepRecording)
          return true
        }
        await ctx.show(target.model, target, saved, {
          trail: [...trail, { diagram: id, name, block: blockId }],
          whole: true,
          ...(options?.keepRecording ? { keepRecording: true } : {}),
        })
        return true
      } finally {
        switching = false
      }
    },

    back: async (diagram, options) => {
      if (switching) return
      switching = true
      try {
        const trail = ctx.current().trail
        const at = diagram === undefined ? trail.length - 1 : trail.findIndex((stop) => stop.diagram === diagram)
        if (at >= 0) await ctx.goBack(ctx.settled(), at, options?.keepRecording)
      } finally {
        switching = false
      }
    },

    /** The way up one level, to the diagram this one was opened from. Nothing when it is the top. */
    up: async () => {
      await ctx.current().back()
    },

    /** Shows a diagram as the browser's Back or Forward chose it: not written to the history again. */
    historyTo: async (id, trail, pick) => {
      const saved = ctx.settled()
      const target = saved.diagrams.find((diagram) => diagram.id === id)
      // An entry whose diagram has been removed is skipped: the person is told, and nothing is shown twice.
      if (!target) {
        useUi.getState().toast('info', 'That diagram is no longer kept in this browser.')
        return
      }
      if (target.id === ctx.current().id) return
      beginBrowserMove()
      await ctx.show(target.model, target, saved, { trail, pick: pick ?? null })
    },

    /** Asks the browser to go back or forward one diagram, the same as its own buttons. */
    historyStep: (forward: boolean) => {
      if (forward) history.forward()
      else history.back()
    },

    /** Reads a popstate from the browser's Back or Forward and shows the diagram it names. */
    historyPop: async (state: unknown) => {
      const entry = entryOf(state)
      if (!entry) return
      await ctx.current().historyTo(entry.id, entry.trail, entry.pick)
    },


  }
}
