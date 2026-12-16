import { childOfBlock } from '../io/systems.ts'
import { isRef } from '../model/standIn.ts'
import { beginBrowserMove, entryOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'

/*
 * Opening diagrams: from the list, from a block, and the way back along the trail, plus the browser's
 * own Back and Forward over it. Showing a diagram on screen and going back one level are the store's
 * shared machinery (diagrams.ts).
 */

/** True while a diagram is being opened; a second click in that window would open it twice. */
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

    /** Goes back one trail level, to the diagram this one was opened from; nothing at the top. */
    up: async () => {
      await ctx.current().back()
    },

    /** Shows the diagram a popstate chose, without pushing a new history entry. */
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

    /** Steps the browser history one entry, the same as the browser's own buttons. */
    historyStep: (forward: boolean) => {
      if (forward) history.forward()
      else history.back()
    },

    /** Handles a popstate: shows the diagram and trail the history entry names. */
    historyPop: async (state: unknown) => {
      const entry = entryOf(state)
      if (!entry) return
      await ctx.current().historyTo(entry.id, entry.trail, entry.pick)
    },


  }
}
