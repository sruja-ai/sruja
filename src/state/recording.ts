import { addParallelStep as appendParallelStep, addStep as appendStep, flowsOf, intoStep, recordedStep, recordedStepIn, stepsOf, updateStep as patchStep } from '../model/flows.ts'
import { MAX_INTO_DEPTH } from '../model/playback.ts'
import type { Flow, Model, Step } from '../model/types.ts'
import { diagramsKept, useDiagrams } from './diagrams.ts'
import { openFlowOf } from './playback.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * What a recording does: the clicks and the drafted steps that go into the scenario open in the
 * Flows tab, across the diagrams its markers open, and the way back out of them — all of it screen
 * state, like the talk it walks beside (playback.ts). The scenario open in the Flows tab is that
 * module's `openFlowOf`, which the canvas and the recording share.
 */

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
  if (away && !useDiagrams.getState().updateStoredModel(homeId, next)) return null
  return next
}

export async function recordInto(blockId: string): Promise<void> {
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
  if (!flow || flow.brief) return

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

  const recordedStep = away
    ? { homeId, before: homeModel, after: appendStep(homeModel, flow.id, intoStep(currentModel, blockId, currentId)) }
    : undefined
  if (!away) ui.setStep(useDiagram.getState().addStep(flow.id, intoStep(currentModel, blockId)))

  const fromName = diagrams.name
  const opened = await diagrams.openFrom(blockId, { keepRecording: true, recordedStep, history: 'none' })
  if (!opened) return
  if (recordedStep) ui.setStep(newestStepId(flow, recordedStep.after, flow.id))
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
      if (!diagrams.updateStoredModel(homeId, patchStep(homeModel, flow.id, last.id, { out: true }))) return
    }
  }

  // The visits this leaving ends: everything past the one named, or the deepest one. A diagram above that is no visit
  // on the stack is the scenario's own, so every visit ends.
  const at = to === undefined ? ctx.stack.length - 1 : ctx.stack.findIndex((visit) => visit.diagramId === to)
  const nextStack = at < 0 ? [] : ctx.stack.slice(0, to === undefined ? at : at + 1)
  const targetId = nextStack.at(-1)?.diagramId ?? ctx.homeId
  await diagrams.back(targetId, { keepRecording: true, history: 'none' })
  const after = useDiagrams.getState()
  if (after.id !== targetId) {
    if (!after.trail.some((stop) => stop.diagram === ctx.homeId)) finishRecording()
    return
  }
  useUi.getState().setRecordingContext(nextStack.length === 0 ? null : { ...ctx, stack: nextStack })
}

/** Stops recording, returning to the diagram the scenario belongs to when recording was inside a child diagram. */
export async function stopRecording(): Promise<void> {
  const ui = useUi.getState()
  const ctx = ui.recordingContext
  if (ctx && ctx.stack.length > 0) {
    await useDiagrams.getState().back(ctx.homeId, { history: 'none' })
    const after = useDiagrams.getState()
    // A refused save can be retried. A removed home is pruned from the trail and cannot be revisited.
    if (after.id !== ctx.homeId && after.trail.some((stop) => stop.diagram === ctx.homeId)) return
  }
  finishRecording()
}

function finishRecording(): void {
  useUi.getState().setRecording(false)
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
      if (!diagrams.updateStoredModel(homeId, next)) return
      ui.setStep(newestStepId(flow, next, flow.id))
      return
    }
    const beforeLast = { id: flow.id, name: flow.name, steps: steps.slice(0, -1) }
    const next = appendParallelStep(homeModel, flow.id, last.id, recordedStepIn(homeModel, beforeLast, currentModel, blockId, currentId))
    if (!diagrams.updateStoredModel(homeId, next)) return
    ui.setStep(newestStepId(flow, next, flow.id))
    return
  }

  const diagram = useDiagram.getState()
  // The scenario open in the Flows tab, which is the first one until another is named.
  const flow = openFlowOf(diagram.model, ui.flowId)
  if (!flow || flow.brief) return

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
