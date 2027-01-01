import { useMemo } from 'react'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { frameAt, frameOf, traceOf } from '../model/playback.ts'
import type { Frame } from '../model/playback.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { diagramsKept, diagramsWithLive, useDiagrams, useDiagramsKept } from './diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { isRef } from '../model/standIn.ts'
import { childOfBlock } from '../io/systems.ts'
import { recordInto } from './recording.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import type { Away, Presentation, UiState } from './ui.ts'

/*
 * The talk: brings the flows of a diagram to the screen, which step the canvas is showing and a
 * presentation moved along. None of it is saved or undone: it is all screen state. What a recording
 * writes is recording.ts's, and what a search opens is search.ts's; their readers go on importing
 * both from here.
 *
 * A presentation can leave the diagram its flow belongs to, by going into the diagram a block
 * opens. It is then away from its own diagram until it moves to another step, which brings it back.
 */

// The recording's steps and the search's opening live beside their own concern; playback keeps the talk.
export { openSearchHit } from './search.ts'
export { recordBackUp, recordBlock, recordDraftStep, recordingHomeModel, stopRecording, updateRecordingHomeModel } from './recording.ts'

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

/** Capture before a tour loads the diagram that owns its scenario. */
export function presentationOrigin() {
  const { selected, tab, flowId, stepId, overview } = useUi.getState()
  const { id: diagramId, trail } = useDiagrams.getState()
  return {
    diagramId,
    trail: [...trail],
    selected: { nodes: [...selected.nodes], edges: [...selected.edges] },
    tab,
    flowId,
    stepId,
    overview,
  }
}

/** The number the next talk is given, so each talk can be told from the ones before it. */
let nextTalk = 0

/** Counts every step asked for, by hand or by the timer, and every scenario chosen, so a step still waiting on a diagram can tell it was not the last. */
let stepsAsked = 0

/** How many steps have been asked for since the page loaded. */
export function stepsAskedSoFar(): number {
  return stepsAsked
}

/**
 * The step under way, when one is waiting on a diagram. A step or a scenario asked for meanwhile waits for it, so that
 * nothing is worked out against a diagram that is about to change.
 */
let stepUnderWay: Promise<void> | null = null

/** What a step says about itself while it runs: whether it has a diagram to wait for. */
type Progress = { waiting: boolean }

/**
 * Runs `run` at once when no step is under way, and once that step has landed otherwise. A step with a diagram to wait
 * for is waited for in turn by whatever is asked for afterwards; a step that lands at once is not.
 */
function whenNoStepUnderWay(run: (progress: Progress) => void | Promise<void>): Promise<void> {
  const progress: Progress = { waiting: false }
  let landed: () => void = () => undefined
  const mine = new Promise<void>((done) => {
    landed = done
  })
  const release = () => {
    landed()
    if (stepUnderWay === mine) stepUnderWay = null
  }
  const settled = (outcome: void | Promise<void>): Promise<void> => outcome ?? Promise.resolve()
  const before = stepUnderWay
  if (before) {
    stepUnderWay = mine
    return before
      .then(() => run(progress))
      .then(settled)
      .finally(release)
  }
  const running = settled(run(progress))
  if (!progress.waiting) return running
  stepUnderWay = mine
  return running.finally(release)
}

/** Whether `current` is still the talk `before` was taken from: the same talk updated, not ended or replaced by a new one. */
export function sameTalk(before: Presentation, current: Presentation | null): boolean {
  if (current === null) return false
  return before.generation === undefined ? current === before : current.generation === before.generation
}

function startTalk(flow: Flow, origin = presentationOrigin(), index = 0): void {
  const generation = ++nextTalk
  useUi.setState({
    presenting: { flowId: flow.id, index, away: null, origin, generation },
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
 * Starts presenting at the chosen step, or the first by default. The page asks to fill the screen; when that is
 * not allowed, the presentation still runs in the window, and its bar has the way to the screen.
 */
export function present(flowId?: string, origin = presentationOrigin(), index = 0): void {
  const model = useDiagram.getState().model
  const flow = flowToTalk(model, flowId)
  if (!flow || stepsOf(model, flow).length === 0) return

  takeOpener()
  startTalk(flow, origin, index)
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

/**
 * Carries on presenting another flow, from its first step. A step still under way is waited for; one that went into
 * another diagram brings the talk back to its own first, as a step asked for by hand does. The view is left where it
 * is, so the difference shows. The promise settles once the other flow is on show.
 */
export function presentFlow(flowId: string): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting) return Promise.resolve()
  takeOpener()
  stepsAsked += 1
  return whenNoStepUnderWay(async (progress) => {
    const now = useUi.getState().presenting
    if (!now || !sameTalk(presenting, now)) return
    const homeId = now.away?.homeId
    if (homeId !== undefined) {
      progress.waiting = true
      await useDiagrams.getState().back(homeId, { history: 'none' })
    }
    const current = useUi.getState().presenting
    if (current && sameTalk(presenting, current)) {
      useUi.getState().setPresenting({ flowId, index: 0, away: null, origin: presenting.origin, generation: presenting.generation })
    }
  })
}

/** A visit made by the camera must not become the next editor destination. */
export async function stopPresenting(): Promise<void> {
  const origin = useUi.getState().presenting?.origin
  // The keyboard goes back only once the diagram the talk left is on screen again: its canvas is
  // remounted for that diagram, so focusing the control now would reach a surface about to go.
  const returnFocus = endPresentation()
  try {
    if (!origin) return
    const { diagramId, trail, ...editor } = origin
    // Go through the navigation queue even at home. A delayed step may still be opening a child.
    await useDiagrams.getState().open(diagramId, { history: 'none', trail })
    if (useDiagrams.getState().id === diagramId && !useUi.getState().presenting) useUi.setState(editor)
  } finally {
    // A talk that began while the landing was under way keeps the keyboard.
    if (!useUi.getState().presenting) returnFocus?.()
  }
}

/**
 * Browser history supplies its own destination when it interrupts playback. The talk ends at
 * once, but the focus restore is returned for the caller to run once the destination the
 * browser chose is on screen: the control it would reach may be about to unmount.
 */
export function dismissPresentation(): (() => void) | null {
  return endPresentation()
}

/**
 * Ends the talk and returns how the keyboard goes back to the control it began from, or null when
 * no talk was running or none was taken (a talk begun by a link on page load). That control usually
 * stands on the bar or a panel, which the page takes away while the talk is on — and a control out
 * of the page cannot take the focus — so the drawing stands in: the one surface a talk leaves in
 * place, and the one the keys are handed to when a box on the canvas is put away. The caller runs
 * the returned restore once the place the talk left is on screen again.
 */
function endPresentation(): (() => void) | null {
  const ui = useUi.getState()
  if (!ui.presenting) return null
  ui.setPresenting(null)
  const opener = presentingOpener
  presentingOpener = null
  if (typeof document !== 'undefined' && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  if (opener === null) return null
  return () => {
    if (opener.isConnected) opener.focus()
    else if (typeof document !== 'undefined') document.querySelector<HTMLElement>('.app__canvas')?.focus()
  }
}

/** Whether a step keeps the talk playing: the talk's own step does, and a step taken by hand pauses it. */
export type StepOptions = { keepPlaying?: boolean }

/** A step asked for: a place in the flow, or so many steps on from wherever the talk is when the step is taken. */
type Asked = number | ((index: number) => number)

/**
 * Moves the presentation to a step: the next one, the one before, the first or the last, or one named. Past the last
 * step the whole diagram is shown. A step still waiting on a diagram is waited for first; a relative step is counted
 * from where that step landed, and is taken only by the talk and the scenario it was asked for.
 */
function moveTo(asked: Asked, keepPlaying = false): Promise<void> {
  const askedOf = useUi.getState().presenting
  if (!askedOf) return Promise.resolve()
  return whenNoStepUnderWay((progress) => {
    // The talk may have ended, been replaced, or changed scenario while the step waited: it is not taken then.
    const now = useUi.getState().presenting
    if (!now || !sameTalk(askedOf, now) || now.flowId !== askedOf.flowId) return
    return moveToStep(typeof asked === 'number' ? asked : asked(now.index), keepPlaying, progress)
  })
}

/** The work of one step of a talk, once no other step is waiting on a diagram. */
async function moveToStep(asked: number, keepPlaying = false, progress: Progress = { waiting: false }): Promise<void> {
  const { setPresenting } = useUi.getState()
  let presenting = useUi.getState().presenting
  if (!presenting) return
  // A step taken by hand pauses the talk. The local copy changes too, so the spread before the first await carries the pause.
  if (!keepPlaying && presenting.playing) {
    presenting = { ...presenting, playing: false }
    setPresenting(presenting)
  }
  stepsAsked += 1
  // Each wait on a diagram is said here, so that what is asked for meanwhile waits for this step.
  const read = <T>(navigation: Promise<T>): Promise<T> => {
    progress.waiting = true
    return navigation
  }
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
    await read(useDiagrams.getState().back(presenting.away.homeId, { history: 'none' }))
    // The presentation may have been stopped while the diagram was being read.
    if (!sameTalk(presenting, useUi.getState().presenting)) return
    // The diagram the flow belongs to was removed from this browser meanwhile, so there is nowhere for the talk to go on.
    if (!homeShowing(presenting)) return stopPresenting()
  }

  // If the step belongs to another diagram directly (for example jumping to a step or moving into a child), open it along its trail.
  if (steps && targetId !== homeId) {
    for (const stop of place?.trail ?? []) {
      if (useDiagrams.getState().id === targetId) break
      const ok = await read(useDiagrams.getState().openFrom(stop.block, { history: 'none' }))
      if (!sameTalk(presenting, useUi.getState().presenting)) return
      if (!ok) break
    }
    if (useDiagrams.getState().id !== targetId) await read(useDiagrams.getState().open(targetId, { history: 'none' }))
    const running = useUi.getState().presenting
    if (!running || !sameTalk(presenting, running)) return
    if (useDiagrams.getState().id === targetId) {
      setPresenting({ ...running, stayed: undefined, index, away: { homeId, steps, flow: presenting.away?.flow ?? flow?.name ?? '', by: 'step' } })
      return
    }
  }

  // A step that goes into another diagram goes in again by itself, once it is on screen. The talk takes the state it is in
  // now: the reader may have played, paused or ended it while a diagram was being read.
  const running = useUi.getState().presenting
  if (!running || !sameTalk(presenting, running)) return
  setPresenting({ ...running, stayed: undefined, index, away: null })
}

/** The relative steps: so many on from the step on show when the step is taken. */
const RELATIVE: Record<'next' | 'back' | 'first' | 'last', Asked> = {
  next: (index) => index + 1,
  back: (index) => index - 1,
  first: 0,
  last: Infinity,
}

export function stepPresentation(to: 'next' | 'back' | 'first' | 'last', options: StepOptions = {}): Promise<void> {
  if (!useUi.getState().presenting) return Promise.resolve()
  return moveTo(RELATIVE[to], options.keepPlaying === true)
}

/** Goes straight to a step of the flow being presented. */
export function goToStep(index: number, options: StepOptions = {}): Promise<void> {
  return moveTo(index, options.keepPlaying === true)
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
  if (opened && running !== null && sameTalk(presenting, running)) useUi.getState().setPresenting({ ...running, away: { homeId, steps, flow: flow.name, by } })
  return opened
}

/** Brings the presentation back from a diagram the presenter went into, to the step it was on. A step that goes in by itself is not brought back. */
export async function leaveDiagram(): Promise<void> {
  const { presenting } = useUi.getState()
  if (!presenting?.away || presenting.away.by !== 'presenter') return
  await useDiagrams.getState().back(undefined, { history: 'none' })
  // The presentation may have been stopped while the diagram was being read.
  const running = useUi.getState().presenting
  if (!running || !sameTalk(presenting, running)) return
  // The way back led nowhere, the diagram having been removed from this browser meanwhile: the talk ends there, as the
  // message on screen says, rather than going on as if it were home.
  if (!homeShowing(running)) return stopPresenting()
  cameBack(running)
}

/** Whether the diagram a presentation's flow belongs to is the one on screen now. */
function homeShowing(presenting: Presentation): boolean {
  return flowWith(useDiagram.getState().model, presenting.flowId) !== undefined
}

/** What the marker of a block that opens another diagram does: while presenting, the talk goes into
    it; while a scenario is recorded, a step that goes into it is written. A named view is a reader's
    way in (roadmap #199), so a talk and a recording go to the inside whatever view was asked for. */
export function openFromMarker(blockId: string, viewId?: string): void {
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
  void useDiagrams.getState().openFrom(blockId, viewId === undefined ? undefined : { view: viewId })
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
  if (!running?.away || !sameTalk(presenting, running)) return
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
  useUi.getState().setPresenting({ ...running, away: null, ...(into ? { stayed: running.index } : {}) })
}

/**
 * The block a step being presented goes into another diagram through. Nothing for a step that stays, and nothing for
 * one the presenter has brought the talk back from: it does not go in again while the presentation stays on it.
 */
export function goingInto(presenting: Presentation, stage: Stage): string | null {
  return presenting.stayed === stage.index ? null : (stage.frame.into ?? null)
}
