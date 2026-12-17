import { useMemo } from 'react'
import { addParallelStep as appendParallelStep, addStep as appendStep, flowsOf, intoStep, recordedStep, recordedStepIn, stepsOf, updateStep as patchStep } from '../model/flows.ts'
import { MAX_INTO_DEPTH, frameAt, frameOf, traceOf } from '../model/playback.ts'
import type { Frame } from '../model/playback.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { diagramsKept, diagramsWithLive, useDiagrams, useDiagramsKept } from './diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { isRef } from '../model/standIn.ts'
import { childOfBlock } from '../io/systems.ts'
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

/** Builds the live map of diagrams for multi-level playback. */
function diagramMap(openId: string, model: Model, kept: readonly StoredDiagram[]): Map<string, Model> {
  return new Map(diagramsWithLive(openId, model, kept).map((diagram) => [diagram.id, diagram.model]))
}

/** Keeps the step's caption and whole-diagram view without lighting blocks on a diagram the step does not belong to. */
function mutedFrame(frame: Frame): Frame {
  return {
    step: frame.step,
    index: frame.index,
    whole: true,
    lit: new Set(),
    down: new Set(),
    travelling: [],
    caption: frame.caption,
    ...(frame.actor === undefined ? {} : { actor: frame.actor }),
    into: null,
  }
}

/**
 * The step the canvas is showing, if any: the one being presented, or the one chosen to be previewed. Nothing while the
 * presentation is in another diagram unless the step belongs to that diagram.
 */
export function stageOf(
  model: Model,
  view: Pick<UiState, 'flowId' | 'stepId' | 'presenting'>,
  kept: ReadonlySet<string>,
  scope?: { openId: string; diagrams: ReadonlyMap<string, Pick<Model, 'nodes' | 'edges' | 'flows'>> },
): Stage | null {
  const resolve = (homeId: string, flow: Flow, index: number): Frame => {
    if (!scope || scope.openId === '' || !scope.diagrams.has(homeId)) return frameOf(model, flow, index, kept)
    const frame = frameAt(homeId, scope.diagrams, flow, index)
    return frame.diagramId === scope.openId ? frame : mutedFrame(frame)
  }

  if (view.presenting) {
    if (view.presenting.away) {
      const away = view.presenting.away
      if (!scope || scope.openId === '' || away.homeId === undefined || !scope.diagrams.has(away.homeId)) return null
      const flow: Flow = { id: view.presenting.flowId, name: away.flow, steps: away.steps }
      const index = Math.min(Math.max(view.presenting.index, -1), away.steps.length)
      const frame = frameAt(away.homeId, scope.diagrams, flow, index)
      return frame.diagramId === scope.openId ? { flow, index, frame } : null
    }
    const flow = flowWith(model, view.presenting.flowId)
    // A place past either end is that end.
    const index = Math.min(Math.max(view.presenting.index, -1), flow ? stepsOf(model, flow).length : 0)
    const homeId = scope?.openId ?? ''
    return flow ? { flow, index, frame: resolve(homeId, flow, index) } : null
  }

  const flow = openFlowOf(model, view.flowId)
  if (!flow || view.stepId === null) return null
  const index = shownAt(stepsOf(model, flow), view.stepId)
  const homeId = scope?.openId ?? ''
  return index < 0 ? null : { flow, index, frame: resolve(homeId, flow, index) }
}

export function useStage(): Stage | null {
  const model = useDiagram((state) => state.model)
  const flowId = useUi((state) => state.flowId)
  const stepId = useUi((state) => state.stepId)
  const presenting = useUi((state) => state.presenting)
  // Which diagrams are kept matters as well: a step goes into another one only while that one is here.
  const openId = useDiagrams((state) => state.id)
  const keptDiagrams = useDiagramsKept()
  const kept = useMemo(() => new Set(keptDiagrams.map((diagram) => diagram.id)), [keptDiagrams])
  const diagrams = useMemo(() => (openId === '' ? undefined : diagramMap(openId, model, keptDiagrams)), [openId, model, keptDiagrams])
  return useMemo(
    () => stageOf(model, { flowId, stepId, presenting }, kept, diagrams ? { openId, diagrams } : undefined),
    [model, flowId, stepId, presenting, kept, openId, diagrams],
  )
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
    searchOpen: false,
  })
}

/** Asks for the whole screen for a talk. Where it is not allowed, or a browser has no way to ask, nothing happens. */
export function fillScreen(): void {
  const asked = typeof document === 'undefined' ? undefined : document.documentElement.requestFullscreen?.()
  if (asked) void asked.catch(() => undefined)
}

/** The control a talk was begun from: where the keyboard goes back when the talk ends. */
let presentingOpener: HTMLElement | null = null

/**
 * Remembers the control that asked for the talk, where there is a page to ask (a test, or the
 * server drawing a page, has none) and the page has given it the focus.
 */
function takeOpener(): void {
  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return
  if (document.activeElement instanceof HTMLElement) presentingOpener = document.activeElement
}

/**
 * Starts presenting at the first step of a flow. The page asks to fill the screen; when that is
 * not allowed, the presentation still runs in the window, and its bar has the way to the screen.
 */
export function present(flowId?: string): void {
  const model = useDiagram.getState().model
  const flow = flowToTalk(model, flowId)
  if (!flow || stepsOf(model, flow).length === 0) return

  takeOpener()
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
  if (presenting) {
    takeOpener()
    setPresenting({ flowId, index: 0, away: null })
  }
}

/** Leaves the presentation, and the full screen if the page is filling it. The diagram on screen stays, with the way back above it. */
export function stopPresenting(): void {
  const ui = useUi.getState()
  if (!ui.presenting) return
  ui.setPresenting(null)
  const opener = presentingOpener
  presentingOpener = null
  // The keyboard goes back to the control the talk began from, as a sheet's Escape returns it to
  // its opener. That control usually stands on the bar or a panel, which the page takes away while
  // the talk is on — and a control out of the page cannot take the focus — so the drawing stands
  // in: the one surface a talk leaves in place, and the one the keys are handed to when a box on
  // the canvas is put away. Where no control was taken (a talk begun by a link on page load)
  // nothing is moved.
  if (opener !== null) {
    if (opener.isConnected) opener.focus()
    else if (typeof document !== 'undefined') document.querySelector<HTMLElement>('.app__canvas')?.focus()
  }
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
}

/** Moves the presentation to a step: the next one, the one before, the first or the last, or one named. Past the last step the whole diagram is shown. */
async function moveTo(asked: number): Promise<void> {
  const { presenting, setPresenting } = useUi.getState()
  if (!presenting) return
  const model = useDiagram.getState().model
  const currentId = useDiagrams.getState().id
  // A flow the diagram no longer has has nothing to show, so the presentation stays where it is.
  const flow = presenting.away ? undefined : flowWith(model, presenting.flowId)
  const steps = presenting.away ? presenting.away.steps : flow ? stepsOf(model, flow) : undefined
  const last = steps ? steps.length : presenting.index
  const index = Math.min(Math.max(asked, 0), last)

  // Already on that step, in a diagram the presentation went into: there it stays.
  if (presenting.away && index === presenting.index) return

  const homeId = presenting.away?.homeId ?? currentId
  const place = (() => {
    if (!steps || index >= steps.length || homeId === '') return undefined
    const places = traceOf(homeId, steps, diagramMap(currentId, model, diagramsKept()))
    const hit = places[index]
    return hit && !hit.missing ? hit : undefined
  })()
  const targetId = place?.diagramId ?? homeId

  // Stay in the diagram already on screen when the step moves inside that same diagram.
  if (presenting.away && targetId !== homeId && targetId === currentId) {
    setPresenting({ ...presenting, index })
    return
  }

  // Any other move from an entered diagram returns to the presentation's own diagram first.
  if (presenting.away) {
    await useDiagrams.getState().back(presenting.away.homeId, { history: 'none' })
    // The presentation may have been stopped while the diagram was being read.
    if (!useUi.getState().presenting) return
    // The diagram the flow belongs to was removed from this browser meanwhile, so there is nowhere for the talk to go on.
    if (!homeShowing(presenting)) return stopPresenting()
  }

  // If the step belongs to another diagram directly (for example jumping to a step or moving into a child), open it along its trail.
  if (steps && targetId !== homeId) {
    for (const stop of place?.trail ?? []) {
      if (useDiagrams.getState().id === targetId) break
      const ok = await useDiagrams.getState().openFrom(stop.block, { history: 'none' })
      if (!ok) break
    }
    if (useDiagrams.getState().id !== targetId) await useDiagrams.getState().open(targetId, { history: 'none' })
    const running = useUi.getState().presenting
    if (!running) return
    if (useDiagrams.getState().id === targetId) {
      setPresenting({ flowId: running.flowId, index, away: { homeId, steps, flow: presenting.away?.flow ?? flow?.name ?? '', by: 'step' } })
      return
    }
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
  const currentId = useDiagrams.getState().id
  const homeId = presenting.away?.homeId ?? currentId
  const flow = presenting.away ? { id: presenting.flowId, name: presenting.away.flow, steps: presenting.away.steps } : flowWith(model, presenting.flowId)
  if (!flow) return false
  const steps = presenting.away ? presenting.away.steps : stepsOf(model, flow)

  const opened = await useDiagrams.getState().openFrom(blockId, { history: 'none' })
  // Only a presentation that is still running is taken into the diagram.
  const running = useUi.getState().presenting
  if (opened && running) useUi.getState().setPresenting({ ...running, away: { homeId, steps, flow: flow.name, by } })
  return opened
}

/** Brings the presentation back from a diagram the presenter went into, to the step it was on. A step that goes in by itself is not brought back. */
export async function leaveDiagram(): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting?.away || presenting.away.by !== 'presenter') return
  await useDiagrams.getState().back(undefined, { history: 'none' })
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
    void recordInto(blockId)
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
  if (nodes.length !== 1 || block === undefined) return false
  // A stand-in opens the diagram it stands for; any other block opens what is the inside of it.
  const hasSomewhereToGo = isRef(block.standIn) || childOfBlock(useDiagrams.getState().id, block.id, diagramsKept()) !== undefined
  if (!hasSomewhereToGo) return false
  openFromMarker(block.id)
  return true
}

/**
 * The `Space` key with a block selected: the peek card of the diagram the block's marker opens shows (spec 19, N.2b), the
 * same card a rest of the pointer shows. Says whether it did, so that otherwise the key goes on to do what it would have
 * done: with nothing to peek at it pans the view while it is held.
 */
export function peekSelected(): boolean {
  const { nodes } = useUi.getState().selected
  const block = useDiagram.getState().model.nodes.find((node) => node.id === nodes[0])
  if (nodes.length !== 1 || block?.opens === undefined) return false
  useUi.getState().restOnMarker(block.id)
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
  await useDiagrams.getState().back(opens, { history: 'none' })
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

/** Finds the newest step id in a flow after appending a step to a model. */
function newestStepId(before: Flow, after: Model, flowId: string): string | null {
  const next = flowsOf(after).find((own) => own.id === flowId)
  if (!next) return null
  const known = new Set(before.steps.flatMap((step) => [step.id, ...(step.parallel ?? []).map((part) => part.id)]))
  for (const step of next.steps) {
    if (!known.has(step.id)) return step.id
    for (const part of step.parallel ?? []) {
      if (!known.has(part.id)) return part.id
    }
  }
  return next.steps.at(-1)?.id ?? null
}

/** Reads the model that owns the scenario currently being recorded (stored when inside a child diagram, live otherwise). */
export function recordingHomeModel(): { homeId: string; model: Model; away: boolean } {
  const ctx = useUi.getState().recordingContext
  const diagrams = useDiagrams.getState()
  if (ctx && ctx.stack.length > 0 && ctx.homeId !== diagrams.id) {
    const stored = diagramsKept().find((own) => own.id === ctx.homeId)?.model
    if (stored) return { homeId: ctx.homeId, model: stored, away: true }
  }
  return { homeId: diagrams.id, model: useDiagram.getState().model, away: false }
}

/** Applies a change to the model that owns the scenario currently being recorded. */
export function updateRecordingHomeModel(change: (model: Model) => Model): Model | null {
  const { homeId, model, away } = recordingHomeModel()
  const next = change(model)
  if (next === model) return model
  if (away) {
    useDiagrams.getState().updateStoredModel(homeId, next)
    return next
  }
  return next
}

async function recordInto(blockId: string): Promise<void> {
  const ui = useUi.getState()
  const diagrams = useDiagrams.getState()
  const ctx = ui.recordingContext
  if (ctx && ctx.stack.length >= MAX_INTO_DEPTH) {
    ui.toast('info', 'Scenarios go up to three levels deep.')
    return
  }

  const currentModel = useDiagram.getState().model
  const currentId = diagrams.id
  const { homeId, model: homeModel, away } = recordingHomeModel()
  const flowId = away && ctx ? ctx.flowId : ui.flowId
  const flow = openFlowOf(homeModel, flowId)
  if (!flow) return

  const opens = currentModel.nodes.find((node) => node.id === blockId)?.opens
  const target = opens === undefined ? undefined : diagrams.listing.find((own) => own.id === opens)
  // A marker that opens nothing kept here, or one that opens the diagram already on screen, records nothing: the click does nothing on screen either.
  if (!target || target.id === currentId) return
  // A marker that leads back up the way here (a diagram above on the trail) is the way out of the visit, not a way into
  // another diagram: it is recorded as the leaving, the way Back up records it — all the way to the diagram it opens.
  if (diagrams.trail.some((stop) => stop.diagram === target.id)) {
    await recordBackUp(target.id)
    return
  }

  if (away) {
    const next = appendStep(homeModel, flow.id, intoStep(currentModel, blockId, currentId))
    diagrams.updateStoredModel(homeId, next)
    ui.setStep(newestStepId(flow, next, flow.id))
  } else {
    ui.setStep(useDiagram.getState().addStep(flow.id, intoStep(currentModel, blockId)))
  }

  const fromName = diagrams.name
  const opened = await diagrams.openFrom(blockId, { keepRecording: true, history: 'none' })
  if (!opened) return
  const entered = useDiagrams.getState()
  const visit = { diagramId: entered.id, diagramName: entered.name, blockId }
  useUi.getState().setRecordingContext(
    ctx && ctx.stack.length > 0
      ? { ...ctx, stack: [...ctx.stack, visit] }
      : { homeId, homeName: fromName, flowId: flow.id, stack: [visit] },
  )
}

/**
 * Ends the current child-diagram visit while recording, marking the leaving step with `out` and stepping back up: one
 * level, or to the diagram named, when a marker opens one further up the way. A step whose diagram is the scenario's
 * own clears the whole visit, so what playback reads still agrees with the way here.
 */
export async function recordBackUp(to?: string): Promise<void> {
  const ui = useUi.getState()
  const ctx = ui.recordingContext
  if (!ui.recording || !ctx || ctx.stack.length === 0) return

  const diagrams = useDiagrams.getState()
  const currentId = diagrams.id
  const { homeId, model: homeModel, away } = recordingHomeModel()
  if (away) {
    const flow = openFlowOf(homeModel, ctx.flowId)
    const last = flow?.steps.at(-1)
    if (flow && last && last.diagram === currentId && last.out !== true) {
      diagrams.updateStoredModel(homeId, patchStep(homeModel, flow.id, last.id, { out: true }))
    }
  }

  // The visits this leaving ends: everything past the one named, or the deepest one. A diagram above that is no visit
  // on the stack is the scenario's own, so every visit ends.
  const at = to === undefined ? ctx.stack.length - 1 : ctx.stack.findIndex((visit) => visit.diagramId === to)
  const nextStack = at < 0 ? [] : ctx.stack.slice(0, to === undefined ? at : at + 1)
  const targetId = nextStack.at(-1)?.diagramId ?? ctx.homeId
  await diagrams.back(targetId, { keepRecording: true, history: 'none' })
  useUi.getState().setRecordingContext(nextStack.length === 0 ? null : { ...ctx, stack: nextStack })
}

/** Stops recording, returning to the diagram the scenario belongs to when recording was inside a child diagram. */
export async function stopRecording(): Promise<void> {
  const ui = useUi.getState()
  const ctx = ui.recordingContext
  if (ctx && ctx.stack.length > 0) {
    await useDiagrams.getState().back(ctx.homeId, { history: 'none' })
  }
  useUi.getState().setRecording(false)
  useUi.getState().setRecordingContext(null)
  useUi.getState().setStep(null)
}

/**
 * A step drafted in the Flows tab while recording: it goes to the scenario where it lives, which
 * while the recording is inside a child diagram is the model at home, not the diagram on screen.
 * Says the id of the step added, when the scenario was known.
 */
export function recordDraftStep(flowId: string, step: Omit<Step, 'id'>): string | null {
  const { model: homeModel, away } = recordingHomeModel()
  if (!away) return useDiagram.getState().addStep(flowId, step)
  const flow = flowsOf(homeModel).find((own) => own.id === flowId)
  if (!flow) return null
  const next = updateRecordingHomeModel((m) => appendStep(m, flowId, step))
  return next === null ? null : newestStepId(flow, next, flowId)
}

/**
 * A click on a block while recording: a step is added to the open flow, and that step is the one
 * shown. With `together`, it plays at the same time as the last step instead of after it, and
 * starts where that step started.
 */
export function recordBlock(blockId: string, together = false): void {
  const ui = useUi.getState()
  const diagrams = useDiagrams.getState()
  const ctx = ui.recordingContext
  if (ctx && ctx.stack.length > 0 && ctx.homeId !== diagrams.id) {
    const { homeId, model: homeModel, away } = recordingHomeModel()
    if (!away) return
    const flow = openFlowOf(homeModel, ctx.flowId)
    if (!flow) return
    const currentModel = useDiagram.getState().model
    const currentId = diagrams.id
    const steps = stepsOf(homeModel, flow)
    const last = steps.at(-1)
    if (!together || !last) {
      const next = appendStep(homeModel, flow.id, recordedStepIn(homeModel, flow, currentModel, blockId, currentId))
      diagrams.updateStoredModel(homeId, next)
      ui.setStep(newestStepId(flow, next, flow.id))
      return
    }
    const beforeLast = { id: flow.id, name: flow.name, steps: steps.slice(0, -1) }
    const next = appendParallelStep(homeModel, flow.id, last.id, recordedStepIn(homeModel, beforeLast, currentModel, blockId, currentId))
    diagrams.updateStoredModel(homeId, next)
    ui.setStep(newestStepId(flow, next, flow.id))
    return
  }

  const diagram = useDiagram.getState()
  // The scenario open in the Flows tab, which is the first one until another is named.
  const flow = openFlowOf(diagram.model, ui.flowId)
  if (!flow) return

  const steps = stepsOf(diagram.model, flow)
  const last = steps.at(-1)
  if (!together || !last) {
    ui.setStep(diagram.addStep(flow.id, recordedStep(diagram.model, flow, blockId)))
    return
  }
  // The new step sets off where the last one did, so the two are one hop each.
  const beforeLast = { id: flow.id, name: flow.name, steps: steps.slice(0, -1) }
  ui.setStep(diagram.addParallelStep(flow.id, last.id, recordedStep(diagram.model, beforeLast, blockId)))
}

/**
 * Opens a diagram and chooses a block in it, as a search result or "Appears in" link asks (spec 19, N.3):
 * the diagram goes on screen, the block is selected, and the canvas brings it into view once drawn.
 */
export async function openSearchHit(hit: { diagramId: string; blockId: string }): Promise<void> {
  const diagrams = useDiagrams.getState()
  if (hit.diagramId !== diagrams.id) await diagrams.open(hit.diagramId)
  if (useDiagrams.getState().id !== hit.diagramId) return
  const model = useDiagram.getState().model
  if (!model.nodes.some((node) => node.id === hit.blockId)) return
  useUi.getState().select({ nodes: [hit.blockId] })
  useUi.getState().setFocusRequest({ diagramId: hit.diagramId, blockId: hit.blockId })
}
