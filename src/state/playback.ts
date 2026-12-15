import { useMemo } from 'react'
import { flowsOf, intoStep, recordedStep, stepsOf } from '../model/flows.ts'
import { frameOf } from '../model/playback.ts'
import type { Frame } from '../model/playback.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import type { Away, Presentation, UiState } from './ui.ts'

/*
 * Brings the flows of a diagram to the screen: which step the canvas is showing, clicks recorded
 * as steps, and a presentation moved along. None of it is saved or undone: it is all screen state.
 *
 * A presentation can leave the diagram its flow belongs to, by going into the diagram a block
 * opens. It is then away from its own diagram until it moves to another step, which brings it back.
 */

/** A step on show, and the flow it belongs to: a flow being presented, or a step chosen in the Flows tab. */
export type Stage = { flow: Flow; index: number; frame: Frame }

/** The flow with this id, when the diagram still has it. */
function flowWith(model: Model, id: string | null): Flow | undefined {
  return id === null ? undefined : flowsOf(model).find((flow) => flow.id === id)
}

/**
 * The scenario open in the Flows tab: the one named, and when none is named, or the one named is gone, the
 * first one. The tab shows that one from the moment it is opened, so the canvas and the recording work on it too.
 * Until 12 December only the tab knew this, and after a reload a step chosen in it showed nothing on the canvas,
 * and nothing came of clicking blocks with the recording on.
 */
export function openFlowOf(model: Model, flowId: string | null): Flow | undefined {
  return flowWith(model, flowId) ?? flowsOf(model)[0]
}

/** The flows that have something to play. */
export function playableOf(model: Model): Flow[] {
  return flowsOf(model).filter((flow) => stepsOf(model, flow).length > 0)
}

/** Where a step is on show in a flow: at its own place, or beside the step it plays with when it is inside a parallel group. */
function shownAt(steps: readonly Step[], stepId: string): number {
  return steps.findIndex((step) => step.id === stepId || step.parallel?.some((own) => own.id === stepId))
}

/**
 * The step the canvas is showing, if any: the one being presented, or the one chosen to be previewed. Nothing while the
 * presentation is in another diagram. `kept` names the diagrams kept here: a step goes into another one only while it is.
 */
export function stageOf(model: Model, view: Pick<UiState, 'flowId' | 'stepId' | 'presenting'>, kept: ReadonlySet<string>): Stage | null {
  if (view.presenting) {
    // In a diagram the presentation went into, that diagram is shown as it is.
    if (view.presenting.away) return null
    const flow = flowWith(model, view.presenting.flowId)
    // A place past either end is that end.
    const index = Math.min(Math.max(view.presenting.index, -1), flow ? stepsOf(model, flow).length : 0)
    return flow ? { flow, index, frame: frameOf(model, flow, index, kept) } : null
  }

  const flow = openFlowOf(model, view.flowId)
  if (!flow || view.stepId === null) return null
  const index = shownAt(stepsOf(model, flow), view.stepId)
  return index < 0 ? null : { flow, index, frame: frameOf(model, flow, index, kept) }
}

export function useStage(): Stage | null {
  const model = useDiagram((state) => state.model)
  const flowId = useUi((state) => state.flowId)
  const stepId = useUi((state) => state.stepId)
  const presenting = useUi((state) => state.presenting)
  // Which diagrams are kept matters as well: a step goes into another one only while that one is here.
  const listing = useDiagrams((state) => state.listing)
  const kept = useMemo(() => new Set(listing.map((diagram) => diagram.id)), [listing])
  return useMemo(() => stageOf(model, { flowId, stepId, presenting }, kept), [model, flowId, stepId, presenting, kept])
}

/**
 * The step on show while the presentation is in a diagram the flow does not belong to: its
 * caption, over the whole of that diagram. Nothing while the presentation is in its own diagram,
 * where the step is read from the diagram itself.
 */
export function stageWhileAway(presenting: Presentation): Stage | null {
  const away = presenting.away
  if (!away) return null
  // A place past either end is that end.
  const index = Math.min(Math.max(presenting.index, 0), away.steps.length)
  const step = away.steps[index]
  const caption = step ? [step, ...(step.parallel ?? [])].map((part) => part.caption).join('\n') : ''
  return {
    flow: { id: presenting.flowId, name: away.flow, steps: away.steps },
    index,
    frame: { step, index, whole: true, lit: new Set(), down: new Set(), travelling: [], caption, into: null },
  }
}

/** Whether the reader has asked for less motion. Travel is then replaced by a highlight, and the view moves at once. */
function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** How long a move of the view takes: nothing at all when the reader has asked for less motion. */
export function cameraTime(milliseconds: number): number {
  return prefersReducedMotion() ? 0 : milliseconds
}

/** The flow a talk starts on: the one named, or else the one open in the Flows tab, or else the first with something to play. */
function flowToTalk(model: Model, flowId?: string): Flow | undefined {
  return (flowId === undefined ? undefined : flowWith(model, flowId)) ?? flowWith(model, useUi.getState().flowId) ?? playableOf(model)[0]
}

/** Puts the talk of a flow on screen at its first step, and whatever was open over the diagram away: the audience sees the diagram. */
function startTalk(flow: Flow): void {
  useUi.setState({
    presenting: { flowId: flow.id, index: 0, away: null },
    flowId: flow.id,
    stepId: null,
    recording: false,
    contextMenu: null,
    quickAdd: null,
    exporting: false,
    removing: null,
    morePage: null,
  })
}

/** Asks for the whole screen for a talk. Where it is not allowed, or a browser has no way to ask, nothing happens. */
export function fillScreen(): void {
  const asked = typeof document === 'undefined' ? undefined : document.documentElement.requestFullscreen?.()
  if (asked) void asked.catch(() => undefined)
}

/**
 * Starts presenting at the first step of a flow. The page asks to fill the screen; when that is
 * not allowed, the presentation still runs in the window, and its bar has the way to the screen.
 */
export function present(flowId?: string): void {
  const model = useDiagram.getState().model
  const flow = flowToTalk(model, flowId)
  if (!flow || stepsOf(model, flow).length === 0) return

  startTalk(flow)
  fillScreen()
}

/**
 * Starts a talk for a link that asked to open straight into one: to an example, or to a shared diagram. A diagram with
 * nothing to play is left as it is, and that is said: nobody is left waiting for a talk that does not start. The screen is
 * not asked for: a page that has just loaded is never allowed it, since nothing was clicked. The talk runs in the window,
 * and its bar has the way to the screen.
 */
export function presentFromLink(): void {
  const model = useDiagram.getState().model
  const flow = flowToTalk(model)
  if (!flow || stepsOf(model, flow).length === 0) {
    useUi.getState().toast('info', 'This diagram has no flow to play, so it is shown as it is.')
    return
  }
  startTalk(flow)
}

/** Carries on presenting another flow, from its first step. The view is left where it is, so the difference shows. */
export function presentFlow(flowId: string): void {
  const { presenting, setPresenting } = useUi.getState()
  if (presenting) setPresenting({ flowId, index: 0, away: null })
}

/** Leaves the presentation, and the full screen if the page is filling it. The diagram on screen stays, with the way back above it. */
export function stopPresenting(): void {
  const ui = useUi.getState()
  if (!ui.presenting) return
  ui.setPresenting(null)
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
}

/** Moves the presentation to a step: the next one, the one before, the first or the last, or one named. Past the last step the whole diagram is shown. */
async function moveTo(asked: number): Promise<void> {
  const { presenting, setPresenting } = useUi.getState()
  if (!presenting) return
  const model = useDiagram.getState().model
  // A flow the diagram no longer has has nothing to show, so the presentation stays where it is.
  const flow = presenting.away ? undefined : flowWith(model, presenting.flowId)
  const last = presenting.away ? presenting.away.steps.length : flow ? stepsOf(model, flow).length : presenting.index
  const index = Math.min(Math.max(asked, 0), last)

  // Already on that step, in a diagram the presentation went into: there it stays.
  if (presenting.away && index === presenting.index) return
  // Any other move from such a diagram comes back to the presentation's own diagram first.
  if (presenting.away) {
    await useDiagrams.getState().back()
    // The presentation may have been stopped while the diagram was being read.
    if (!useUi.getState().presenting) return
    // The diagram the flow belongs to was removed from this browser meanwhile, so there is nowhere for the talk to go on.
    if (!homeShowing(presenting)) return stopPresenting()
  }
  // A step that goes into another diagram goes in again by itself, once it is on screen.
  setPresenting({ flowId: presenting.flowId, index, away: null })
}

export function stepPresentation(to: 'next' | 'back' | 'first' | 'last'): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting) return Promise.resolve()
  return moveTo(to === 'next' ? presenting.index + 1 : to === 'back' ? presenting.index - 1 : to === 'first' ? 0 : Infinity)
}

/** Goes straight to a step of the flow being presented. */
export function goToStep(index: number): Promise<void> {
  return moveTo(index)
}

/**
 * Shows the diagram a block opens while presenting. The step stays as it is, and its caption is
 * read over that diagram, until the presentation moves to another step, which brings it back.
 * `by` says whether a step of the flow asked for it or the presenter did. Says whether it happened.
 */
export async function enterDiagram(blockId: string, by: Away['by']): Promise<boolean> {
  const { presenting } = useUi.getState()
  if (!presenting) return false
  const model = useDiagram.getState().model
  const flow = flowWith(model, presenting.flowId)
  if (!flow) return false

  const opened = await useDiagrams.getState().openFrom(blockId)
  // Only a presentation that is still running is taken into the diagram.
  const running = useUi.getState().presenting
  if (opened && running) useUi.getState().setPresenting({ ...running, away: { steps: stepsOf(model, flow), flow: flow.name, by } })
  return opened
}

/** Brings the presentation back from a diagram the presenter went into, to the step it was on. A step that goes in by itself is not brought back. */
export async function leaveDiagram(): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting?.away || presenting.away.by !== 'presenter') return
  await useDiagrams.getState().back()
  // The presentation may have been stopped while the diagram was being read.
  const running = useUi.getState().presenting
  if (!running) return
  // The way back led nowhere, the diagram having been removed from this browser meanwhile: the talk ends there, as the
  // message on screen says, rather than going on as if it were home.
  if (!homeShowing(running)) return stopPresenting()
  cameBack(running)
}

/** Whether the diagram a presentation's flow belongs to is the one on screen now. */
function homeShowing(presenting: Presentation): boolean {
  return flowWith(useDiagram.getState().model, presenting.flowId) !== undefined
}

/** What the marker of a block that opens another diagram does: while presenting, the talk goes into it; while a scenario is recorded, a step that goes into it is written. */
export function openFromMarker(blockId: string): void {
  const ui = useUi.getState()
  if (ui.presenting) {
    // In a diagram the talk has gone into, only a marker on the way back does anything: it brings the talk back.
    if (ui.presenting.away) void returnByMarker(blockId)
    else void enterDiagram(blockId, 'presenter')
    return
  }
  if (ui.recording) {
    recordInto(blockId)
    return
  }
  void useDiagrams.getState().openFrom(blockId)
}

/**
 * The `O` key: opens the diagram the selected block opens, when one block is selected and it has a marker. Says whether
 * it did, so that otherwise the key goes on to do what it would have done.
 */
export function openSelected(): boolean {
  const { nodes } = useUi.getState().selected
  const block = useDiagram.getState().model.nodes.find((node) => node.id === nodes[0])
  if (nodes.length !== 1 || block?.opens === undefined) return false
  openFromMarker(block.id)
  return true
}

/**
 * A marker clicked while the talk is in another diagram. The talk goes one diagram deep, so a marker that opens one
 * further on does nothing, and says so. One that opens a diagram on the way back brings the talk back to it: to the
 * step it was on, when that is the diagram the flow belongs to; still away otherwise, as if the presenter went there.
 */
async function returnByMarker(blockId: string): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting?.away) return
  const opens = useDiagram.getState().model.nodes.find((node) => node.id === blockId)?.opens
  const trail = useDiagrams.getState().trail
  // The diagram the flow belongs to is the last one on the way back: the talk set out from it.
  const at = opens === undefined ? -1 : trail.findIndex((stop) => stop.diagram === opens)
  // Nothing opens, and nothing is said: no message is on show during a talk, and the caption bar already says how a diagram is left.
  if (at < 0) return
  await useDiagrams.getState().back(opens)
  // The presentation may have been stopped while the diagram was being read.
  const running = useUi.getState().presenting
  if (!running?.away) return
  // It did not open, having been removed from this browser between the look and the way back: the talk ends there.
  if (useDiagrams.getState().id !== opens) return stopPresenting()
  if (at === trail.length - 1) cameBack(running)
  else useUi.getState().setPresenting({ ...running, away: { ...running.away, by: 'presenter' } })
}

/**
 * The talk is back in the diagram its flow belongs to by the presenter's doing, from a step marked to go in by itself:
 * that step does not go in again while the presentation stays on it. The mark stays, and coming back to the step later goes in.
 */
function cameBack(running: Presentation): void {
  const into = running.away?.steps[running.index]?.into === true
  useUi.getState().setPresenting({ flowId: running.flowId, index: running.index, away: null, ...(into ? { stayed: running.index } : {}) })
}

/**
 * The block a step being presented goes into another diagram through. Nothing for a step that stays, and nothing for
 * one the presenter has brought the talk back from: it does not go in again while the presentation stays on it.
 */
export function goingInto(presenting: Presentation, stage: Stage): string | null {
  return presenting.stayed === stage.index ? null : (stage.frame.into ?? null)
}

function recordInto(blockId: string): void {
  const diagram = useDiagram.getState()
  const { flowId, setStep } = useUi.getState()
  const flow = openFlowOf(diagram.model, flowId)
  if (!flow) return
  setStep(diagram.addStep(flow.id, intoStep(diagram.model, blockId)))
}

/**
 * A click on a block while recording: a step is added to the open flow, and that step is the one
 * shown. With `together`, it plays at the same time as the last step instead of after it, and
 * starts where that step started.
 */
export function recordBlock(blockId: string, together = false): void {
  const diagram = useDiagram.getState()
  const { flowId, setStep } = useUi.getState()
  // The scenario open in the Flows tab, which is the first one until another is named.
  const flow = openFlowOf(diagram.model, flowId)
  if (!flow) return

  const steps = stepsOf(diagram.model, flow)
  const last = steps.at(-1)
  if (!together || !last) {
    setStep(diagram.addStep(flow.id, recordedStep(diagram.model, flow, blockId)))
    return
  }
  // The new step sets off where the last one did, so the two are one hop each.
  const beforeLast = { id: flow.id, name: flow.name, steps: steps.slice(0, -1) }
  setStep(diagram.addParallelStep(flow.id, last.id, recordedStep(diagram.model, beforeLast, blockId)))
}

/**
 * Opens a diagram and chooses a block in it, as a search result asks (spec 19, N.3): the diagram
 * goes on screen, the block is selected, and the view is brought to it.
 */
export async function openSearchHit(hit: { diagramId: string; blockId: string }, flow?: { fitView: (options: unknown) => unknown; getZoom: () => number }): Promise<void> {
  const diagrams = useDiagrams.getState()
  if (hit.diagramId !== diagrams.id) await diagrams.open(hit.diagramId)
  const model = useDiagram.getState().model
  useUi.getState().select({ nodes: [hit.blockId] })
  // Where the canvas is in hand, the view is brought to the block; otherwise choosing it is enough.
  if (flow && 'fitView' in flow) {
    const at = model.nodes.find((node) => node.id === hit.blockId)
    if (at) void flow.fitView({ nodes: [{ id: at.id }], padding: 80, maxZoom: flow.getZoom(), duration: 250 })
  }
}
