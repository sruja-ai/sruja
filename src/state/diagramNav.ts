import { narrowWindow } from './layout.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { viewToShow } from '../io/diagrams.ts'
import { childOfBlock, stopsTo, wayTo } from '../io/systems.ts'
import { isRef } from '../model/standIn.ts'
import { landingFor } from '../io/navLink.ts'
import { entryOf, existingSelection, remember, restoreJourney, restoredTab, screenOf } from './navHistory.ts'
import { useDiagram } from './store.ts'
import { currentSystemId, useDiagrams } from './diagrams.ts'
import { useUi } from './ui.ts'
import type { Model } from '../model/types.ts'
import type { DiagramsContext, DiagramsState, HistoryLanding } from './diagrams.ts'

type HistoryOptions = HistoryLanding & { stale?: () => boolean }

/*
 * Opening diagrams: from the list, from a block, the way up along the tree, and the browser's own
 * Back and Forward over the visits. Showing a diagram on screen and going back one level are the
 * store's shared machinery (diagrams.ts). Every ask here runs through one coordinator, so the newest
 * ask wins and each caller's promise resolves only once its ask settles or is superseded.
 */

type Queued = {
  key: string
  run: (stale: () => boolean) => Promise<void>
  done: () => void
  refuse: (error: unknown) => void
}
let active = false
let activeKey: string | null = null
let activeDone: Promise<void> | null = null
let queued: Queued | null = null
let popSeq = 0

function coordinate(key: string, run: (stale: () => boolean) => Promise<void>): Promise<boolean> {
  // Pressing the exact same marker or target again while it is already opening does nothing a second time.
  if (active && queued === null && activeKey === key && activeDone !== null) {
    return activeDone.then(() => false)
  }
  return new Promise<boolean>((resolve, reject) => {
    if (queued !== null) queued.done()
    let ran = false
    const entry: Queued = {
      key,
      run: async (stale) => {
        ran = true
        await run(stale)
      },
      done: () => resolve(ran),
      refuse: reject,
    }
    if (active) {
      queued = entry
      return
    }
    active = true
    let finishCurrent!: () => void
    activeDone = new Promise<void>((done) => {
      finishCurrent = done
    })
    void (async () => {
      let current: Queued | null = entry
      try {
        while (current !== null) {
          activeKey = current.key
          try {
            await current.run(() => queued !== null)
            current.done()
          } catch (error) {
            current.refuse(error)
          }
          current = queued
          queued = null
        }
      } finally {
        active = false
        activeKey = null
        queued = null
        finishCurrent()
        activeDone = null
      }
    })()
  })
}

/**
 * Reopens a journey: the flow in the Flows tab, on the step it was left at, or its first when none
 * was named or the named one is gone. The panel is opened for a journey chosen on screen.
 */
export function previewJourney(diagramId: string, flowId: string, options: { stepId?: string } = {}): void {
  const { id, trail } = useDiagrams.getState()
  if (id !== diagramId) return
  const model = useDiagram.getState().model
  const flow = flowsOf(model).find((one) => one.id === flowId)
  if (!flow) return
  const steps = stepsOf(model, flow)
  const kept = options.stepId !== undefined && steps.some((step) => step.id === options.stepId)
  const stepId = kept ? (options.stepId ?? null) : (steps[0]?.id ?? null)
  const ui = useUi.getState()
  if (!ui.panelOpen) ui.togglePanel()
  ui.setTab('flows')
  ui.setFlow(flowId)
  ui.setStep(stepId)
  const settled = useUi.getState()
  const pick = settled.selected.nodes.length === 1 ? settled.selected.nodes[0] : null
  remember(
    {
      id,
      trail,
      systemId: currentSystemId() ?? undefined,
      pick,
      journey: flowId,
      journeyStep: stepId,
      ...screenOf(settled),
    },
    true,
  )
}

/** Restores the tab, panel and selection a history entry was left with, falling back to the single picked block for older entries. */
function restoreScreen(model: Model, pick: string | null | undefined, landing: HistoryOptions): void {
  const ui = useUi.getState()
  if (landing.selected !== undefined) {
    const selected = existingSelection(landing.selected, model)
    ui.select(selected)
    ui.setTab(restoredTab(selected, landing.tab, Boolean(model.challenge)))
  } else {
    if (pick !== undefined) {
      if (pick !== null && model.nodes.some((node) => node.id === pick)) ui.select({ nodes: [pick] })
      else ui.select({})
    }
    if (landing.tab !== undefined) ui.setTab(landing.tab)
  }
  if (landing.panelOpen !== undefined) useUi.setState({ panelOpen: landing.panelOpen })
  // The journey preview is part of the screen the entry kept: put it back, or clear the one
  // there is when the entry kept none, so a later visit's step is never highlighted here.
  if (landing.journey !== undefined) {
    const restored = restoreJourney(ui, model, landing.journey, landing.journeyStep)
    // An older entry kept the journey but not the tab; the journey was read in the Flows tab.
    if (restored && landing.tab === undefined) ui.setTab('flows')
  }
}

export function navActions(ctx: DiagramsContext): Pick<DiagramsState, 'open' | 'openFrom' | 'back' | 'up' | 'historyTo' | 'historyStep' | 'historyPop'> {
  const toHistory = async (
    id: string,
    trail: Parameters<DiagramsState['historyTo']>[1],
    pick?: string | null,
    options?: HistoryOptions,
  ): Promise<void> => {
    if (options?.stale?.()) return
    const saved = ctx.settled()
    const target = saved.diagrams.find((diagram) => diagram.id === id)
    // An entry whose diagram has been removed is skipped: the person is told, and nothing is shown twice.
    if (!target) {
      useUi.getState().toast('info', 'That diagram is no longer kept in this browser.')
      return
    }
    if (target.id === ctx.current().id) {
      // A restore that names the diagram already on screen moves only the view and the way to it,
      // as a structural step's does when the diagram that opened stayed open. One that stands in
      // the place of the current entry still writes itself there: the browser put a stale address
      // back with the pop, and this is what stands the survivor's own in its place.
      useDiagrams.setState({ trail })
      if (options?.viewport !== undefined) useDiagrams.setState({ viewport: options.viewport })
      if (options?.history === 'replace') {
        useUi.getState().setOverview(Boolean(options.overview), options.overview)
        restoreScreen(target.model, pick, options)
        const settled = useUi.getState()
        const recorded = settled.selected.nodes.length === 1 ? settled.selected.nodes[0] : null
        remember(
          {
            id: target.id,
            trail,
            pick: recorded,
            systemId: target.systemId,
            overview: options.overview,
            ...(typeof options.journey === 'string' ? { journey: options.journey, journeyStep: settled.stepId } : {}),
            ...screenOf(settled),
          },
          true,
        )
      }
      return
    }
    await ctx.show(target.model, target, saved, {
      trail,
      pick: pick ?? null,
      ...(options?.tab !== undefined ? { tab: options.tab } : {}),
      ...(options?.selected !== undefined ? { selected: options.selected } : {}),
      ...(options?.panelOpen !== undefined ? { panelOpen: options.panelOpen } : {}),
      ...(options?.journey !== undefined ? { journey: options.journey, ...(options.journeyStep !== undefined ? { journeyStep: options.journeyStep } : {}) } : {}),
      ...(options?.viewport !== undefined ? { viewport: options.viewport } : {}),
      history: options?.history ?? 'none',
      overview: options?.overview,
      ...(options?.stale !== undefined ? { stale: options.stale } : {}),
    })
  }

  const showPop = async (state: unknown, stale: () => boolean): Promise<void> => {
    await Promise.resolve()
    if (stale()) return
    const entry = entryOf(state)
    if (!entry) return
    const saved = ctx.settled()
    const here = (id: string) => saved.diagrams.some((diagram) => diagram.id === id)
    if (here(entry.id)) {
      // The entry was written for the diagram as it stood when it was visited: since, a move may
      // have carried it under another. The way to it and the system it lives in are the tree's now,
      // except a named view's opener, which the visit recorded and the tree cannot know: that stands.
      // The stale entry is stood in place of — never pushed again — with the address that names where
      // the tree stands.
      const returned = saved.diagrams.find(diagram => diagram.id === entry.id)
      const visit = returned && returned.systemId === entry.systemId ? entry.mapVisit : undefined
      if (visit) useUi.getState().setPaletteTab('map')
      await toHistory(entry.id, wayTo(entry.id, saved.diagrams, entry.trail), entry.pick, {
        history: 'replace',
        stale,
        overview: entry.overview,
        ...(entry.tab !== undefined ? { tab: entry.tab } : {}),
        ...(entry.selected !== undefined ? { selected: entry.selected } : {}),
        ...(entry.panelOpen !== undefined ? { panelOpen: entry.panelOpen } : {}),
        journey: entry.journey ?? null,
        ...(entry.journeyStep !== undefined ? { journeyStep: entry.journeyStep } : {}),
      })
      if (!stale() && visit && returned && returned.savedAt > visit.revision) {
        useUi.getState().toast('info', 'This diagram changed since you were here.')
      }
      return
    }
    // What the entry names has gone, perhaps with everything beneath it. The nearest survivor on
    // the way it names takes the person in — the diagram deleted is never brought back by the
    // browser's own Back — and the stale address is stood in place of, never pushed again. The
    // word about it comes after the landing, so the landing does not take it back off the screen.
    const above = [...entry.trail].reverse().find((stop) => here(stop.diagram))
    if (above !== undefined) {
      const at = entry.trail.findIndex((stop) => stop.diagram === above.diagram)
      await toHistory(above.diagram, entry.trail.slice(0, at), null, { history: 'replace', stale })
      useUi.getState().toast('info', "That diagram isn't in this browser.")
      return
    }
    const landing = landingFor({ systemId: entry.systemId ?? null, diagramId: null }, saved)
    if (landing === null) return
    await toHistory(landing.diagramId, stopsTo(landing.diagramId, saved.diagrams), null, { history: 'replace', stale })
    useUi.getState().toast('info', "That diagram isn't in this browser.")
  }

  return {
    open: async (id, options) => {
      // The whole ask is the key: only an identical ask is dropped as a duplicate, so a newer
      // ask with another pick, screen or trail queues behind and lands last instead of being
      // mistaken for the one already opening.
      const trailKey = options?.trail?.map((stop) => stop.diagram).join(',') ?? ''
      const selectedKey = options?.selected === undefined ? '' : `${options.selected.nodes.join(',')}|${options.selected.edges.join(',')}`
      await coordinate(
        `open:${id}:${options?.pick ?? ''}:${options?.history ?? 'push'}:${trailKey}:${options?.tab ?? ''}:${selectedKey}:${options?.panelOpen ?? ''}:${options?.journey ?? ''}:${options?.journeyStep ?? ''}`,
        async (stale) => {
          await Promise.resolve()
          if (stale()) return
          // A diagram that is only adopted — its canvas never loaded — is put on screen without settling
          // first: settling would write the empty canvas over what is kept. One that is on show already
          // stays as it is. What says the canvas was never loaded is that no diagram has been put on it
          // at all, not that it holds nothing: an emptied drawing is an emptied drawing.
          const firstLoad = id === ctx.current().id && useDiagram.getState().putOnScreen !== true
          if (id === ctx.current().id && !firstLoad) {
            const trail = options?.trail ?? ctx.current().trail
            if (options?.trail !== undefined) useDiagrams.setState({ trail })
            const ui = useUi.getState()
            if (options?.selected !== undefined || options?.tab !== undefined || options?.panelOpen !== undefined || options?.journey !== undefined) {
              restoreScreen(useDiagram.getState().model, options.pick, {
                ...(options.tab !== undefined ? { tab: options.tab } : {}),
                ...(options.selected !== undefined ? { selected: options.selected } : {}),
                ...(options.panelOpen !== undefined ? { panelOpen: options.panelOpen } : {}),
                ...(options.journey !== undefined ? { journey: options.journey, ...(options.journeyStep !== undefined ? { journeyStep: options.journeyStep } : {}) } : {}),
              })
            } else if (options?.pick && useDiagram.getState().model.nodes.some((node) => node.id === options.pick)) {
              ui.select({ nodes: [options.pick] })
            }
            if (ui.overview && options?.history !== 'none') {
              // The entry names the block left selected when the caller named none, so Back lands on it.
              ui.setOverview(false)
              const now = useUi.getState()
              const recorded = now.selected.nodes.length === 1 ? now.selected.nodes[0] : null
              remember(
                { id, trail, pick: recorded, systemId: currentSystemId() ?? undefined, ...screenOf(now) },
                options?.history === 'replace',
              )
            }
            return
          }
          const saved = firstLoad ? ctx.read() : ctx.settled()
          const target = saved.diagrams.find((diagram) => diagram.id === id)
          if (!target) return
          // A diagram already above in this visit keeps the way the visit made, a named view's opener
          // among it; a diagram opened from elsewhere takes the tree's way (roadmap #199).
          const above = ctx.current().trail.findIndex((stop) => stop.diagram === id)
          const keptTrail = options?.trail ?? (above === -1 ? undefined : ctx.current().trail.slice(0, above))
          await ctx.show(target.model, target, saved, {
            ...(keptTrail !== undefined ? { trail: keptTrail } : {}),
            ...(options?.pick !== undefined && options.pick !== null ? { pick: options.pick } : {}),
            ...(options?.tab !== undefined ? { tab: options.tab } : {}),
            ...(options?.selected !== undefined ? { selected: options.selected } : {}),
            ...(options?.panelOpen !== undefined ? { panelOpen: options.panelOpen } : {}),
            ...(options?.journey !== undefined ? { journey: options.journey, ...(options.journeyStep !== undefined ? { journeyStep: options.journeyStep } : {}) } : {}),
            ...(options?.history !== undefined ? { history: options.history } : {}),
            stale,
          })
        },
      )
    },

    openFrom: async (blockId, options) => {
      let moved = false
      const didRun = await coordinate(`openFrom:${blockId}`, async (stale) => {
        await Promise.resolve()
        if (stale()) return
        const { id, name, trail } = ctx.current()
        const block = useDiagram.getState().model.nodes.find((node) => node.id === blockId)
        const saved = ctx.settled()
        // The diagram a block opens is the one that is the inside of it. A stand-in opens the diagram
        // it stands for. A named view of the block opens the diagram the view names (roadmap #199).
        const standIn = isRef(block?.standIn) ? block.standIn : undefined
        const target =
          options?.view !== undefined
            ? saved.diagrams.find((diagram) => diagram.id === options.view && diagram.id !== id)
            : childOfBlock(id, blockId, saved.diagrams) ?? (standIn ? saved.diagrams.find((diagram) => diagram.id === standIn.diagram) : undefined)
        // The diagram was removed, or was never in this browser: the block opens nothing.
        if (!target || target.id === id) return

        // One that is already above this diagram is gone back to, not opened again, so the way back never runs in a circle.
        const above = trail.findIndex((stop) => stop.diagram === target.id)
        if (above !== -1) {
          moved = await ctx.goBack(saved, above, options?.keepRecording, options?.history, stale)
          return
        }
        moved = await ctx.show(target.model, target, saved, {
          trail: [...trail, { diagram: id, name, block: blockId, ...(options?.view !== undefined ? { view: true } : {}) }],
          // A diagram never seen is fitted anew; one seen before comes back at the view it was left at.
          // Leave the drawing visible when Properties covers it on a small screen.
          ...(!options?.keepRecording && narrowWindow() ? { panelOpen: false } : {}),
          whole: viewToShow(target) === null,
          recordedStep: options?.recordedStep,
          ...(options?.keepRecording ? { keepRecording: true } : {}),
          ...(options?.history !== undefined ? { history: options.history } : {}),
          stale,
        })
      })
      return didRun && moved
    },

    back: async (diagram, options) => {
      await coordinate(`back:${diagram ?? ''}`, async (stale) => {
        await Promise.resolve()
        if (stale()) return
        const trail = ctx.current().trail
        const at = diagram === undefined ? trail.length - 1 : trail.findIndex((stop) => stop.diagram === diagram)
        if (at >= 0) await ctx.goBack(ctx.settled(), at, options?.keepRecording, options?.history, stale)
      })
    },

    /** Goes up one level, to the diagram the tree names as this one's parent; nothing at the top. */
    up: async () => {
      await coordinate('up', async (stale) => {
        await Promise.resolve()
        if (stale()) return
        const { id, trail } = ctx.current()
        const saved = ctx.settled()
        // A view's way up is the block that named it, which may not be the block it hangs from:
        // two blocks can name the same view (roadmap #199).
        const way = wayTo(id, saved.diagrams, trail)
        const above = way.at(-1)
        // A diagram at the top of its system has nothing above it, so up is nothing there.
        if (above === undefined) return
        const parent = saved.diagrams.find((diagram) => diagram.id === above.diagram)
        if (parent === undefined) return
        await ctx.show(parent.model, parent, saved, { pick: above.block ?? undefined, trail: way.slice(0, -1), stale })
      })
    },

    /** Shows the diagram a popstate or a structural step chose. A pop writes nothing; the caller says when a restore stands in the current entry's place. */
    historyTo: toHistory,

    /** Steps the browser history one entry, the same as the browser's own buttons. */
    historyStep: (forward: boolean) => {
      if (forward) history.forward()
      else history.back()
    },

    /** Handles a popstate: shows the diagram and trail the history entry names. */
    historyPop: async (state: unknown) => {
      await coordinate(`pop:${++popSeq}`, (stale) => showPop(state, stale))
    },
  }
}
