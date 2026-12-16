import { viewToShow } from '../io/diagrams.ts'
import { childOfBlock, stopsTo } from '../io/systems.ts'
import { isRef } from '../model/standIn.ts'
import { landingFor } from '../io/navLink.ts'
import { entryOf, remember } from './navHistory.ts'
import type { HistoryPolicy } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'
import type { DiagramsContext, DiagramsState } from './diagrams.ts'

/*
 * Opening diagrams: from the list, from a block, the way up along the tree, and the browser's own
 * Back and Forward over the visits. Showing a diagram on screen and going back one level are the
 * store's shared machinery (diagrams.ts). Every ask here lands through that one funnel, and says
 * what the browser's history is to do about it.
 */

/** True while a diagram is being opened; a second click in that window would open it twice. */
let switching = false

/**
 * The asks that land without a trail of their own — opening from the list, going up — run one after
 * another, and the newest ask is the one that lands: an ask that arrives while another is under way
 * waits, and the one under way steps aside before it writes anything, so a stale landing never
 * covers a newer one and nothing is written twice.
 */
type Ask =
  | { kind: 'open'; id: string; pick: string | null; history?: HistoryPolicy }
  | { kind: 'up' }
  | { kind: 'pop'; state: unknown }
let landing = false
let nextAsk: Ask | null = null

async function land(ask: Ask, run: (ask: Ask) => Promise<void>): Promise<void> {
  if (landing) {
    nextAsk = ask
    return
  }
  landing = true
  try {
    let now: Ask = ask
    for (;;) {
      await run(now)
      if (nextAsk === null) return
      now = nextAsk
      nextAsk = null
    }
  } finally {
    landing = false
    nextAsk = null
  }
}

export function navActions(ctx: DiagramsContext): Pick<DiagramsState, 'open' | 'openFrom' | 'back' | 'up' | 'historyTo' | 'historyStep' | 'historyPop'> {
  const runAsk = async (ask: Ask): Promise<void> => {
    // A newer ask that arrived in the same breath: it is the one that lands, and this one is never written.
    await Promise.resolve()
    if (ask.kind === 'up') {
      const { id } = ctx.current()
      const saved = ctx.settled()
      const here = saved.diagrams.find((diagram) => diagram.id === id)
      const above = here?.parent
      // A diagram at the top of its system has nothing above it, so up is nothing there.
      if (here === undefined || above === undefined || above === null) return
      const parent = saved.diagrams.find((diagram) => diagram.id === above.diagramId)
      if (parent === undefined) return
      if (nextAsk !== null) return
      // The trail is the tree's, so it is left out; the block this one hangs from is picked.
      await ctx.show(parent.model, parent, saved, { pick: above.blockId })
      return
    }
    if (ask.kind === 'pop') {
      const entry = entryOf(ask.state)
      if (!entry) return
      if (nextAsk !== null) return
      const saved = ctx.settled()
      const here = (id: string) => saved.diagrams.some((diagram) => diagram.id === id)
      if (here(entry.id)) {
        await ctx.current().historyTo(entry.id, entry.trail, entry.pick)
        return
      }
      // What the entry names has gone, perhaps with everything beneath it. The nearest survivor on
      // the way it names takes the person in — the diagram deleted is never brought back by the
      // browser's own Back — and the stale address is stood in place of, never pushed again. The
      // word about it comes after the landing, so the landing does not take it back off the screen.
      const above = [...entry.trail].reverse().find((stop) => here(stop.diagram))
      if (above !== undefined) {
        const at = entry.trail.findIndex((stop) => stop.diagram === above.diagram)
        await ctx.current().historyTo(above.diagram, entry.trail.slice(0, at), null, { history: 'replace' })
        useUi.getState().toast('info', "That diagram isn't in this browser.")
        return
      }
      const landing = landingFor({ systemId: entry.systemId ?? null, diagramId: null }, saved)
      if (landing === null) return
      await ctx.current().historyTo(landing.diagramId, stopsTo(landing.diagramId, saved.diagrams), null, { history: 'replace' })
      useUi.getState().toast('info', "That diagram isn't in this browser.")
      return
    }
    const { id, pick, history } = ask
    // A diagram that is only adopted — its canvas never loaded — is put on screen without settling
    // first: settling would write the empty canvas over what is kept. One that is on show already
    // stays as it is.
    const firstLoad = id === ctx.current().id && useDiagram.getState().model.nodes.length === 0
    const saved = firstLoad ? ctx.read() : ctx.settled()
    const target = saved.diagrams.find((diagram) => diagram.id === id)
    if (!target) return
    if (target.id === ctx.current().id && !firstLoad) return
    if (nextAsk !== null) {
      // The very same diagram asked for again while this one was being read: one landing answers both.
      if (nextAsk.kind === 'open' && nextAsk.id === id) nextAsk = null
      else return
    }
    await ctx.show(target.model, target, saved, { ...(pick !== null ? { pick } : {}), ...(history !== undefined ? { history } : {}) })
  }

  return {
    open: async (id, options) => {
      await land({ kind: 'open', id, pick: options?.pick ?? null, history: options?.history }, runAsk)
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
          await ctx.goBack(saved, above, options?.keepRecording, options?.history)
          return true
        }
        await ctx.show(target.model, target, saved, {
          trail: [...trail, { diagram: id, name, block: blockId }],
          // A diagram never seen is fitted anew; one seen before comes back at the view it was left at.
          whole: viewToShow(target) === null,
          ...(options?.keepRecording ? { keepRecording: true } : {}),
          ...(options?.history !== undefined ? { history: options.history } : {}),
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
        if (at >= 0) await ctx.goBack(ctx.settled(), at, options?.keepRecording, options?.history)
      } finally {
        switching = false
      }
    },

    /** Goes up one level, to the diagram the tree names as this one's parent; nothing at the top. */
    up: async () => {
      await land({ kind: 'up' }, runAsk)
    },

    /** Shows the diagram a popstate or a structural step chose. A pop writes nothing; the caller says when a restore stands in the current entry's place. */
    historyTo: async (id, trail, pick, options) => {
      const saved = ctx.settled()
      const target = saved.diagrams.find((diagram) => diagram.id === id)
      // An entry whose diagram has been removed is skipped: the person is told, and nothing is shown twice.
      if (!target) {
        useUi.getState().toast('info', 'That diagram is no longer kept in this browser.')
        return
      }
      if (target.id === ctx.current().id) {
        // A restore that names the diagram already on screen moves only the view, as a structural
        // step's does when the diagram that opened stayed open. One that stands in the place of the
        // current entry still writes itself there: the browser put a stale address back with the
        // pop, and this is what stands the survivor's own in its place.
        if (options?.viewport !== undefined) useDiagrams.setState({ viewport: options.viewport })
        if (options?.history === 'replace') remember({ id: target.id, trail, pick: pick ?? null, systemId: target.systemId }, true)
        return
      }
      await ctx.show(target.model, target, saved, {
        trail,
        pick: pick ?? null,
        ...(options?.viewport !== undefined ? { viewport: options.viewport } : {}),
        history: options?.history ?? 'none',
      })
    },

    /** Steps the browser history one entry, the same as the browser's own buttons. */
    historyStep: (forward: boolean) => {
      if (forward) history.forward()
      else history.back()
    },

    /** Handles a popstate: shows the diagram and trail the history entry names. */
    historyPop: async (state: unknown) => {
      await land({ kind: 'pop', state }, runAsk)
    },
  }
}
