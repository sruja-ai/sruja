import { describeConnection } from './connections.ts'
import { cleanExternalLinks } from './externalLinks.ts'
import { isRecord, isText } from './guards.ts'
import { isNote } from './notes.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Flow, Model, ModelEdge, Step, StepType } from './types.ts'

/*
 * Flows: the stories a diagram tells, step by step. Everything here is plain work on the model,
 * with nothing from the canvas in it, so it is tested like the rest of the model and can be reused
 * by an export.
 */

/** Every kind of step, in the order an editor offers them. */
export const STEP_TYPES: readonly StepType[] = ['intro', 'message', 'response', 'process', 'timeout', 'retry', 'fallback', 'note', 'conclusion']
/** The kinds of step, as a set, for telling one that is known. */
const KINDS = new Set<string>(STEP_TYPES)
const isStepType = (value: string): value is StepType => KINDS.has(value)

/** The flows of a diagram, and nothing when it has none. */
export function flowsOf(model: Pick<Model, 'flows'>): Flow[] {
  return model.flows ?? []
}

/**
 * The steps of a flow as they play. A variant starts with the steps of the flow it varies, up to
 * the step it branches after. One whose flow or step is not there plays only its own steps.
 */
export function stepsOf(model: Pick<Model, 'flows'>, flow: Flow): Step[] {
  if (flow.base === undefined) return flow.steps
  const base = flowsOf(model).find((candidate) => candidate.id === flow.base)
  if (!base) return flow.steps

  const until = flow.branchAfter === undefined ? base.steps.length : base.steps.findIndex((step) => step.id === flow.branchAfter) + 1
  return until === 0 ? flow.steps : [...base.steps.slice(0, until), ...flow.steps]
}

/** The first id of its kind that nothing in the set uses: "flow1", "s1". */
function freshId(taken: ReadonlySet<string>, prefix: string): string {
  let n = 1
  while (taken.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

/** The id the next step added to any flow will have: fresh among every step of every flow. */
export function nextStepId(model: Pick<Model, 'flows'>): string {
  return freshId(stepIdsIn(flowsOf(model)), 's')
}

/** Every id of step in these flows, those inside parallel steps included. */
function stepIdsIn(flows: readonly Flow[]): Set<string> {
  const ids = new Set<string>()
  const visit = (step: Step): void => {
    ids.add(step.id)
    step.parallel?.forEach(visit)
  }
  for (const flow of flows) flow.steps.forEach(visit)
  return ids
}

/** The diagram with one flow changed. A change that leaves the flow as it was leaves the diagram as it was. */
function changeFlow(model: Model, flowId: string, change: (flow: Flow) => Flow): Model {
  let changed = false
  const flows = flowsOf(model).map((flow) => {
    if (flow.id !== flowId) return flow
    const next = change(flow)
    if (next !== flow) changed = true
    return next
  })
  return changed ? { ...model, flows } : model
}

/** The flow's step with this id, and where it is among the steps of the flow. One inside a parallel group is not among them. */
function stepIn(flow: Flow, stepId: string): { step: Step; at: number } | undefined {
  const at = flow.steps.findIndex((step) => step.id === stepId)
  const step = flow.steps[at]
  return step ? { step, at } : undefined
}

/**
 * The flow with one step changed, wherever it is: among the steps of the flow, or inside a
 * parallel group. A step that comes back as it was leaves the flow as it was.
 */
function withStep(flow: Flow, stepId: string, change: (step: Step) => Step): Flow {
  const walk = (step: Step): Step => {
    if (step.id === stepId) return change(step)
    const group = step.parallel
    if (!group) return step
    const parallel = group.map(walk)
    return parallel.every((own, at) => own === group[at]) ? step : { ...step, parallel }
  }
  const steps = flow.steps.map(walk)
  return steps.every((own, at) => own === flow.steps[at]) ? flow : { ...flow, steps }
}

/** The flow without one step. One inside a parallel group leaves the group, and the group goes when nothing is left in it. */
function withoutStep(flow: Flow, stepId: string): Flow {
  if (stepIn(flow, stepId)) return { ...flow, steps: flow.steps.filter((step) => step.id !== stepId) }
  const steps = flow.steps.map((step) => {
    if (!step.parallel?.some((own) => own.id === stepId)) return step
    const { parallel: _group, ...rest } = step
    const parallel = step.parallel.filter((own) => own.id !== stepId)
    return parallel.length > 0 ? { ...rest, parallel } : rest
  })
  return steps.every((own, at) => own === flow.steps[at]) ? flow : { ...flow, steps }
}

/** Adds an empty flow at the end, called "Flow 1", "Flow 2", unless a name is given. */
export function addFlow(model: Model, name?: string): Model {
  const flows = flowsOf(model)
  const flow: Flow = { id: freshId(new Set(flows.map((own) => own.id)), 'flow'), name: name?.trim() || `Flow ${flows.length + 1}`, steps: [] }
  return { ...model, flows: [...flows, flow] }
}

export function renameFlow(model: Model, id: string, name: string): Model {
  const next = name.trim()
  if (next === '') return model
  return changeFlow(model, id, (flow) => (flow.name === next ? flow : { ...flow, name: next }))
}

/** Copies a flow, with new ids, as a flow of its own. A variant is copied with only its own steps. */
export function duplicateFlow(model: Model, id: string): Model {
  const flows = flowsOf(model)
  const flow = flows.find((own) => own.id === id)
  if (!flow) return model

  const stepIds = stepIdsIn(flows)
  let name = `${flow.name} (copy)`
  for (let n = 2; flows.some((own) => own.name === name); n++) name = `${flow.name} (copy ${n})`
  // Every step gets a new id, those inside a parallel group included.
  const copied = (step: Step): Step => {
    const copy: Step = { ...structuredClone(step), id: freshId(stepIds, 's') }
    stepIds.add(copy.id)
    if (copy.parallel) copy.parallel = copy.parallel.map(copied)
    return copy
  }
  const copy: Flow = { id: freshId(new Set(flows.map((own) => own.id)), 'flow'), name, steps: flow.steps.map(copied) }
  if (flow.externalLinks) copy.externalLinks = structuredClone(flow.externalLinks)

  return { ...model, flows: [...flows, copy] }
}

/** Takes a flow away. A variant of it keeps its own steps, and no longer says what it varied. */
export function removeFlow(model: Model, id: string): Model {
  const flows = flowsOf(model)
  if (!flows.some((flow) => flow.id === id)) return model

  const rest = flows
    .filter((flow) => flow.id !== id)
    .map((flow) => {
      if (flow.base !== id) return flow
      const loose = { ...flow }
      delete loose.base
      delete loose.branchAfter
      return loose
    })
  if (rest.length === 0) {
    const { flows: _dropped, ...bare } = model
    return bare
  }
  return { ...model, flows: rest }
}

/**
 * Adds a variant of a flow: it plays that flow's steps up to one of them, then its own. The step
 * to branch after is the last one when none is named.
 */
export function addVariant(model: Model, id: string, branchAfter?: string): Model {
  const flows = flowsOf(model)
  const flow = flows.find((own) => own.id === id)
  if (!flow) return model

  const after = branchAfter ?? flow.steps.at(-1)?.id
  let name = `${flow.name}: what if?`
  for (let n = 2; flows.some((own) => own.name === name); n++) name = `${flow.name}: what if? ${n}`
  const variant: Flow = { id: freshId(new Set(flows.map((own) => own.id)), 'flow'), name, steps: [] }
  if (after !== undefined) {
    variant.base = flow.id
    variant.branchAfter = after
  }
  return { ...model, flows: [...flows, variant] }
}

/** What can be drafted to go wrong from a step. Each preset fits some steps and not others. */
export type WhatIfPreset = 'times-out' | 'is-down' | 'is-slow' | 'cache-misses' | 'messages-pile-up' | 'traffic-x10'

/** Where the traffic comes in: a block nothing feeds, such as a person or an app on their device. */
function isEntryPoint(model: Pick<Model, 'nodes' | 'edges'>, id: string): boolean {
  return !model.edges.some((edge) => edge.to === id && model.nodes.some((node) => node.id === edge.from && !isNote(node)))
}

/**
 * The draft for something going wrong after a step. Each preset fits some steps and not others;
 * nothing where it fits none. The line says what went wrong, in the words a recorded step is
 * given; what happens next is left for the author to write.
 */
export function whatIfStep(model: Pick<Model, 'nodes' | 'edges'>, step: Step | undefined, preset: WhatIfPreset, packs: readonly PackManifest[] = []): Omit<Step, 'id'> | undefined {
  if (!step) return undefined
  const nameOf = (id: string) => model.nodes.find((node) => node.id === id)?.name ?? id
  const edge = step.edge === undefined ? undefined : model.edges.find((own) => own.id === step.edge)
  // The block the flow is on now: where the call lands, or the last block the step lit.
  const arrival = edge ? (step.type === 'response' ? edge.from : edge.to) : (step.nodes ?? []).filter((id) => model.nodes.some((node) => node.id === id && !isNote(node))).at(-1)

  if (preset === 'cache-misses' || preset === 'messages-pile-up') {
    if (arrival === undefined) return undefined
    const wanted = preset === 'cache-misses' ? 'cache' : 'queue'
    // A cache stands beside the caller as often as beside the store, so either end of the call is looked at.
    const beside = preset === 'cache-misses' && edge ? [edge.from, edge.to, arrival] : [arrival]
    const near =
      model.nodes.find((node) => node.id === arrival && !isNote(node) && isKindOf(packs, node.type, wanted)) ??
      model.nodes.find(
        (node) =>
          !isNote(node) &&
          isKindOf(packs, node.type, wanted) &&
          beside.some((where) => model.edges.some((own) => (own.from === where && own.to === node.id) || (own.to === where && own.from === node.id))),
      )
    if (near === undefined) return undefined
    if (preset === 'cache-misses') {
      return { type: 'fallback', caption: `The cache has nothing for ${nameOf(beside[0] ?? arrival)}, so it asks the store.`, nodes: [near.id] }
    }
    return { type: 'note', caption: `Messages pile up on ${nameOf(near.id)}, and the work waits.`, nodes: [near.id] }
  }

  if (preset === 'traffic-x10') {
    if (arrival === undefined || !isEntryPoint(model, arrival)) return undefined
    return { type: 'note', caption: `Ten times the traffic arrives at ${nameOf(arrival)}.`, nodes: [arrival] }
  }

  if (!edge) return undefined
  const from = step.type === 'response' ? edge.to : edge.from
  const to = step.type === 'response' ? edge.from : edge.to
  if (preset === 'times-out') return { type: 'timeout', caption: `The call from ${nameOf(from)} to ${nameOf(to)} times out.`, edge: edge.id }
  if (preset === 'is-slow') return { type: 'timeout', caption: `The call from ${nameOf(from)} to ${nameOf(to)} is slow.`, edge: edge.id }
  return { type: 'timeout', caption: `${nameOf(to)} is down.`, edge: edge.id, failedNodes: [to] }
}

/** Adds a step to a flow, at the end or at a place among its own steps. Its id is fresh among every flow. */
export function addStep(model: Model, flowId: string, step: Omit<Step, 'id'>, at?: number): Model {
  const id = nextStepId(model)
  return changeFlow(model, flowId, (flow) => {
    const steps = [...flow.steps]
    steps.splice(at === undefined ? steps.length : Math.max(0, Math.min(at, steps.length)), 0, { ...step, id })
    return { ...flow, steps }
  })
}

/** Adds a step that plays at the same time as another, inside its parallel group. Its id is fresh among every flow. */
export function addParallelStep(model: Model, flowId: string, stepId: string, step: Omit<Step, 'id'>): Model {
  const id = nextStepId(model)
  return changeFlow(model, flowId, (flow) =>
    withStep(flow, stepId, (found) => ({ ...found, parallel: [...(found.parallel ?? []), { ...step, id }] })),
  )
}

/** Changes a step, inside a parallel group as well. A field set to undefined in the patch is taken away. */
export function updateStep(model: Model, flowId: string, stepId: string, patch: Partial<Step>): Model {
  return changeFlow(model, flowId, (flow) =>
    withStep(flow, stepId, (step) => {
      // Only what the patch changes is written, so a patch that changes nothing is no change.
      const changes = Object.entries(patch).filter(([key, value]) => step[key as keyof Step] !== value)
      if (changes.length === 0) return step
      const next: Step = { ...step }
      for (const [key, value] of changes) {
        if (value === undefined) delete (next as Record<string, unknown>)[key]
        else Object.assign(next, { [key]: value })
      }
      return next
    }),
  )
}

export function removeStep(model: Model, flowId: string, stepId: string): Model {
  return changeFlow(model, flowId, (flow) => withoutStep(flow, stepId))
}

/** Moves a step one place along the flow. At either end it stays where it is. */
export function moveStep(model: Model, flowId: string, stepId: string, by: -1 | 1): Model {
  return changeFlow(model, flowId, (flow) => {
    const found = stepIn(flow, stepId)
    const to = found ? found.at + by : -1
    if (!found || to < 0 || to >= flow.steps.length) return flow
    const steps = [...flow.steps]
    steps.splice(found.at, 1)
    steps.splice(to, 0, found.step)
    return { ...flow, steps }
  })
}

/** The block a step gets to: the far end of its connection, or the last block it names. Nothing when it names what is not in the diagram. */
function arrivedAt(model: Pick<Model, 'nodes' | 'edges'>, step: Step): string | undefined {
  const edge = step.edge === undefined ? undefined : model.edges.find((own) => own.id === step.edge)
  if (edge) return step.type === 'response' ? edge.from : edge.to
  return step.nodes?.filter((id) => model.nodes.some((node) => node.id === id)).at(-1)
}

/** The diagram a flow ends on inside `diagramId`: where the last step belonging to that diagram got to. */
export function endOfIn(homeModel: Pick<Model, 'flows'>, flow: Flow, targetModel: Pick<Model, 'nodes' | 'edges'>, diagramId?: string): string | undefined {
  const steps = stepsOf(homeModel, flow)
  for (let at = steps.length - 1; at >= 0; at--) {
    const step = steps[at]!
    if (step.diagram !== diagramId) continue
    // Only the latest step in this diagram counts: if it lit nothing (such as a note), start fresh.
    for (const part of [step, ...(step.parallel ?? []).reverse()]) {
      if (part.diagram !== diagramId) continue
      const arrival = arrivedAt(targetModel, part)
      if (arrival !== undefined) return arrival
    }
    return undefined
  }
  return undefined
}

/**
 * Returns the connection to a block from the latest block the flow reached before, so a service that calls several
 * others in turn stays their caller. One the flow has travelled is left out: clicking its end again means an answer.
 */
function untravelledEdgeTo(homeModel: Pick<Model, 'flows'>, flow: Flow, targetModel: Pick<Model, 'nodes' | 'edges'>, blockId: string, diagramId?: string): ModelEdge | undefined {
  const steps = stepsOf(homeModel, flow).flatMap((step) => [step, ...(step.parallel ?? [])]).filter((step) => step.diagram === diagramId)
  const travelled = new Set(steps.map((step) => step.edge))
  for (const step of steps.reverse()) {
    const reached = arrivedAt(targetModel, step)
    const edge = targetModel.edges.find((own) => own.from === reached && own.to === blockId && !travelled.has(own.id))
    if (edge) return edge
  }
  return undefined
}

/**
 * The step to add when a block is clicked while recording: along the connection to this block from where the flow
 * ended in that diagram, or from the latest block before it that has one, or back along the connection the other way,
 * or lighting the block on its own when nothing joins it to the flow.
 */
export function recordedStep(model: Model, flow: Flow, blockId: string): Omit<Step, 'id'> {
  return recordedStepIn(model, flow, model, blockId)
}

/**
 * Like `recordedStep`, when the block clicked belongs to `diagramId` (`targetModel`), which may be
 * another diagram entered from `homeModel`'s scenario.
 */
export function recordedStepIn(homeModel: Pick<Model, 'flows'>, flow: Flow, targetModel: Pick<Model, 'nodes' | 'edges'>, blockId: string, diagramId?: string): Omit<Step, 'id'> {
  const nameOf = (id: string) => targetModel.nodes.find((node) => node.id === id)?.name ?? id
  const from = endOfIn(homeModel, flow, targetModel, diagramId)

  const edge = (tail: string | undefined, head: string | undefined) => targetModel.edges.find((own) => own.from === tail && own.to === head)
  const onward = from === undefined ? undefined : (edge(from, blockId) ?? untravelledEdgeTo(homeModel, flow, targetModel, blockId, diagramId))
  const backward = from === undefined ? undefined : edge(blockId, from)

  let base: Omit<Step, 'id'> = { type: 'process', caption: nameOf(blockId), nodes: [blockId] }
  if (onward) {
    // The line on the canvas already says its interaction is unspecified; the audience is told only that the two connect.
    const caption = onward.props.interaction === 'unspecified' ? `${nameOf(onward.from)} connects to ${nameOf(blockId)}` : describeConnection(onward, nameOf(onward.from), nameOf(blockId))
    base = { type: 'message', caption, edge: onward.id }
  } else if (from !== undefined && backward) base = { type: 'response', caption: `${nameOf(from)} answers ${nameOf(blockId)}`, edge: backward.id }
  return diagramId === undefined ? base : { ...base, diagram: diagramId }
}

/**
 * The step to add when the marker of a block is clicked while recording: the flow goes into the
 * diagram that block opens. The caption is a draft in the name of the block, to be rewritten.
 */
export function intoStep(model: Pick<Model, 'nodes'>, blockId: string, diagramId?: string): Omit<Step, 'id'> {
  const name = model.nodes.find((node) => node.id === blockId)?.name ?? blockId
  const base: Omit<Step, 'id'> = { type: 'process', caption: `Inside ${name}.`, nodes: [blockId], into: true }
  return diagramId === undefined ? base : { ...base, diagram: diagramId }
}

/**
 * Takes blocks and connections that are being removed out of every step that names them. A step
 * keeps its caption and its kind, and only loses what pointed at what is gone.
 */
export function forget(model: Model, nodeIds: readonly string[], edgeIds: readonly string[]): Model {
  if (model.flows === undefined || (nodeIds.length === 0 && edgeIds.length === 0)) return model
  const blocks = new Set(nodeIds)
  const connections = new Set(edgeIds)

  const forgetIn = (step: Step): Step => {
    const parallel = step.parallel?.map(forgetIn)
    if (step.diagram !== undefined) {
      return parallel ? { ...step, parallel } : step
    }
    const next: Step = { ...step }
    if (next.nodes) next.nodes = next.nodes.filter((id) => !blocks.has(id))
    if (next.failedNodes) next.failedNodes = next.failedNodes.filter((id) => !blocks.has(id))
    if (next.edge !== undefined && connections.has(next.edge)) delete next.edge
    if (parallel) next.parallel = parallel
    for (const key of ['nodes', 'failedNodes', 'parallel'] as const) {
      if (next[key] !== undefined && next[key]!.length === 0) delete next[key]
    }
    return next
  }

  return { ...model, flows: model.flows.map((flow) => ({ ...flow, steps: flow.steps.map(forgetIn) })) }
}

/** Strips marks and diagram pointer from every step pointing into a diagram that was removed. */
export function dropDiagramSteps(model: Model, diagramId: string): Model {
  if (model.flows === undefined) return model
  let changed = false

  const clean = (step: Step): Step => {
    const parallel = step.parallel?.map(clean)
    const parallelChanged = parallel !== undefined && parallel.some((own, at) => own !== step.parallel![at])
    if (step.diagram !== diagramId) {
      if (!parallelChanged) return step
      changed = true
      return { ...step, parallel }
    }
    changed = true
    const { nodes: _n, failedNodes: _f, edge: _e, diagram: _d, into: _i, ...base } = step
    return parallel ? { ...base, parallel } : base
  }

  const flows = model.flows.map((flow) => {
    const steps = flow.steps.map(clean)
    return steps.some((step, at) => step !== flow.steps[at]) ? { ...flow, steps } : flow
  })
  return changed ? { ...model, flows } : model
}

/**
 * Removes marks on steps pointing at `diagramId` for blocks or connections no longer in `scope`.
 * Returns `model` unchanged when every mark is still there.
 */
export function retainDiagramMarks(model: Model, diagramId: string, scope: FlowScope): Model {
  if (model.flows === undefined) return model
  const blocks = new Set(scope.nodes.map((node) => node.id))
  const connections = new Set(scope.edges.map((edge) => edge.id))
  let changed = false

  const retainIn = (step: Step): Step => {
    const parallel = step.parallel?.map(retainIn)
    const parallelChanged = parallel !== undefined && parallel.some((own, at) => own !== step.parallel![at])
    if (step.diagram !== diagramId) {
      if (!parallelChanged) return step
      changed = true
      return { ...step, parallel }
    }
    const nodes = step.nodes?.filter((id) => blocks.has(id))
    const failedNodes = step.failedNodes?.filter((id) => blocks.has(id))
    const dropEdge = step.edge !== undefined && !connections.has(step.edge)
    const nodesChanged = nodes !== undefined && nodes.length !== step.nodes!.length
    const wrongChanged = failedNodes !== undefined && failedNodes.length !== step.failedNodes!.length
    if (!nodesChanged && !wrongChanged && !dropEdge && !parallelChanged) return step

    changed = true
    const next: Step = { ...step }
    if (nodesChanged) {
      if (nodes.length > 0) next.nodes = nodes
      else delete next.nodes
    }
    if (wrongChanged) {
      if (failedNodes.length > 0) next.failedNodes = failedNodes
      else delete next.failedNodes
    }
    if (dropEdge) delete next.edge
    if (parallel) next.parallel = parallel
    return next
  }

  const flows = model.flows.map((flow) => {
    const steps = flow.steps.map(retainIn)
    return steps.some((step, at) => step !== flow.steps[at]) ? { ...flow, steps } : flow
  })
  return changed ? { ...model, flows } : model
}

/**
 * Has every step that travelled a connection travel another in its place, such as one that two
 * connections were merged into. A step inside a parallel group too. Nothing changes when none did.
 */
export function repointEdges(model: Model, edges: ReadonlyMap<string, string>): Model {
  if (model.flows === undefined || edges.size === 0) return model
  let changed = false
  const repoint = (step: Step): Step => {
    const parallel = step.parallel?.map(repoint)
    const next: Step = step.diagram === undefined && step.edge !== undefined && edges.has(step.edge) ? { ...step, edge: edges.get(step.edge) } : step
    if (parallel && parallel.some((own, at) => own !== step.parallel![at])) changed = true
    return parallel ? { ...next, parallel } : next
  }
  const flows = model.flows.map((flow) => ({ ...flow, steps: flow.steps.map(repoint) }))
  // The map above only marks a change inside a parallel group, so the steps are compared as well.
  return changed || flows.some((flow, at) => flow.steps.some((step, index) => step !== model.flows![at]!.steps[index])) ? { ...model, flows } : model
}

/**
 * Has every step that marked a block that is now another in its place, such as the group left behind when blocks moved
 * to a diagram of their own, mark that one: lit up or shown as down. A block is named once, and a step inside a parallel
 * group too. Nothing changes when none did.
 */
export function repointBlocks(model: Model, blocks: ReadonlyMap<string, string>): Model {
  if (model.flows === undefined || blocks.size === 0) return model
  let changed = false
  const inPlaceOf = (ids: string[] | undefined): string[] | undefined => (ids === undefined ? undefined : [...new Set(ids.map((id) => blocks.get(id) ?? id))])
  const repoint = (step: Step): Step => {
    const parallel = step.parallel?.map(repoint)
    if (step.diagram !== undefined) {
      if (parallel && parallel.some((own, at) => own !== step.parallel![at])) {
        changed = true
        return { ...step, parallel }
      }
      return step
    }
    const nodes = inPlaceOf(step.nodes)
    const failedNodes = inPlaceOf(step.failedNodes)
    if (parallel && parallel.some((own, at) => own !== step.parallel![at])) changed = true
    if (nodes === step.nodes && failedNodes === step.failedNodes && parallel === step.parallel) return step
    return { ...step, ...(nodes === undefined ? {} : { nodes }), ...(failedNodes === undefined ? {} : { failedNodes }), ...(parallel ? { parallel } : {}) }
  }
  const flows = model.flows.map((flow) => ({ ...flow, steps: flow.steps.map(repoint) }))
  // The map above only marks a change inside a parallel group, so the steps are compared as well.
  return changed || flows.some((flow, at) => flow.steps.some((step, index) => step !== model.flows![at]!.steps[index])) ? { ...model, flows } : model
}

export type FlowScope = Pick<Model, 'nodes' | 'edges'>
export type ReadFlowsOptions = {
  /**
   * Resolves a step's `diagram` to its blocks and connections when reading a bundle, `'defer'` to
   * leave foreign-diagram mark checks for a second round, or `undefined` when that diagram is missing.
   */
  around?: (id: string) => FlowScope | 'defer' | undefined
}

type ScopeSets = { blocks: Set<string>; connections: Set<string> }
const scopeSets = (scope: FlowScope): ScopeSets => ({
  blocks: new Set(scope.nodes.map((node) => node.id)),
  connections: new Set(scope.edges.map((edge) => edge.id)),
})

/**
 * Reads the flows of a file, saying each thing that did not hold together in a warning. Nothing is
 * refused: a step that names a block or a connection that is not in its diagram loses that name
 * and keeps the rest, and a kind of step this version does not know is shown as a note. Keys this
 * version does not know are kept.
 */
export function readFlows(value: unknown, model: FlowScope, warnings: string[], options?: ReadFlowsOptions): Flow[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    warnings.push('flows: is not a list, so the flows are ignored')
    return undefined
  }

  const home = scopeSets(model)
  // Ids are unique across every flow, so a step keeps its id when its flow is varied or copied.
  const ids = new Set<string>()
  const flows: Flow[] = []

  value.forEach((entry: unknown, index: number) => {
    const where = `flows[${index}]`
    if (!isRecord(entry) || !isText(entry.id) || !isText(entry.name) || !Array.isArray(entry.steps)) {
      warnings.push(`${where}: needs an id, a name and a list of steps, so it is left out`)
      return
    }
    if (flows.some((flow) => flow.id === entry.id)) {
      warnings.push(`${where}: another flow already has the id "${entry.id}", so it is left out`)
      return
    }
    const { id, name, steps, base, branchAfter, externalLinks, ...rest } = entry
    const flow: Flow = { ...rest, id, name, steps: readSteps(steps, `${where}.steps`, ids, home, warnings, options?.around) }
    if (isText(base)) flow.base = base
    if (isText(branchAfter)) flow.branchAfter = branchAfter
    const links = cleanExternalLinks(externalLinks, `${where}.`, warnings)
    if (links) flow.externalLinks = links
    flows.push(flow)
  })

  const kept = flows.map((flow, index) => {
    if (flow.base === undefined) return flow
    const base = flows.find((own) => own.id === flow.base)
    if (!base) {
      warnings.push(`flows[${index}]: varies "${flow.base}", which is not a flow in the file, so it plays with only its own steps`)
    } else if (flow.branchAfter !== undefined && !base.steps.some((step) => step.id === flow.branchAfter)) {
      warnings.push(`flows[${index}]: branches after "${flow.branchAfter}", which is not a step of "${flow.base}", so it plays with only its own steps`)
    }
    return flow
  })

  return kept.length > 0 ? kept : undefined
}

function readSteps(value: unknown[], where: string, ids: Set<string>, home: ScopeSets, warnings: string[], around?: ReadFlowsOptions['around']): Step[] {
  const steps: Step[] = []

  value.forEach((entry: unknown, index: number) => {
    const at = `${where}[${index}]`
    if (!isRecord(entry) || !isText(entry.id) || !isText(entry.caption) || !isText(entry.type)) {
      warnings.push(`${at}: needs an id, a type and a caption, so it is left out`)
      return
    }
    if (ids.has(entry.id)) {
      warnings.push(`${at}: another step already has the id "${entry.id}", so it is left out`)
      return
    }
    ids.add(entry.id)

    const { id, type, caption, actor, nodes, failedNodes, edge, parallel, diagram, into, out, ...rest } = entry
    // A kind of step this version does not know still has something to say, so it is shown as a note.
    const kind = isStepType(type) ? type : 'note'
    if (kind !== type) warnings.push(`${at}: is of the kind "${type}", which this version does not know, so it is shown as a note`)
    const step: Step = { ...rest, id, type: kind, caption }
    if (isText(actor)) step.actor = actor
    // Whether the step goes into or out of another diagram is true or false; false is left out.
    if (into === true) step.into = true
    else if (into !== undefined && into !== false) warnings.push(`${at}: "into" is not true or false, so it is left out`)
    if (out === true) step.out = true
    else if (out !== undefined && out !== false) warnings.push(`${at}: "out" is not true or false, so it is left out`)

    if (diagram === undefined) {
      applyStepMarks(step, { nodes, failedNodes, edge }, home, at, warnings)
    } else if (!isText(diagram) || diagram === '') {
      warnings.push(`${at}: "diagram" is not a string, so it is left out`)
      applyStepMarks(step, { nodes, failedNodes, edge }, home, at, warnings)
    } else if (around === undefined) {
      // A single-diagram read has no other diagrams to check against, so keep foreign marks as they are.
      step.diagram = diagram
      preserveStepMarks(step, { nodes, failedNodes, edge })
    } else {
      const target = around(diagram)
      if (target === 'defer') {
        step.diagram = diagram
        if (nodes !== undefined) step.nodes = nodes as string[]
        if (failedNodes !== undefined) step.failedNodes = failedNodes as string[]
        if (edge !== undefined) step.edge = edge as string
      } else if (target === undefined) {
        // Missing diagram: keep words, strip marks (including `into` and `diagram`), and warn.
        delete step.into
        warnings.push(`${at}: belongs to "${diagram}", which is not a diagram in the file, so its marks are left out`)
      } else {
        step.diagram = diagram
        applyStepMarks(step, { nodes, failedNodes, edge }, scopeSets(target), at, warnings)
      }
    }

    if (Array.isArray(parallel)) {
      const together = readSteps(parallel, `${at}.parallel`, ids, home, warnings, around)
      if (together.length > 0) step.parallel = together
    }
    steps.push(step)
  })

  return steps
}

/**
 * Validates steps that belong to other diagrams (`step.diagram`) once every diagram in a multi-diagram
 * file has been parsed. A step whose diagram is missing keeps its words and loses its marks.
 */
export function resolveFlowDiagrams(model: Model, around: (id: string) => FlowScope | undefined, warnings: string[]): Model {
  if (!model.flows) return model
  const cache = new Map<string, ScopeSets | null>()
  const scopeOf = (id: string): ScopeSets | null => {
    if (cache.has(id)) return cache.get(id)!
    const found = around(id)
    const sets = found ? scopeSets(found) : null
    cache.set(id, sets)
    return sets
  }

  const resolveStep = (step: Step, at: string): Step => {
    let next = step
    if (step.diagram !== undefined) {
      const target = scopeOf(step.diagram)
      const { nodes, failedNodes, edge, diagram, into, ...base } = step
      if (target === null) {
        warnings.push(`${at}: belongs to "${diagram}", which is not a diagram in the file, so its marks are left out`)
        next = base
      } else {
        next = { ...base, diagram, ...(into === undefined ? {} : { into }) }
        applyStepMarks(next, { nodes, failedNodes, edge }, target, at, warnings)
      }
    }
    if (next.parallel) {
      const parallel = next.parallel.map((part, index) => resolveStep(part, `${at}.parallel[${index}]`))
      next = { ...next, parallel }
    }
    return next
  }

  const flows = model.flows.map((flow, flowIndex) => ({
    ...flow,
    steps: flow.steps.map((step, stepIndex) => resolveStep(step, `flows[${flowIndex}].steps[${stepIndex}]`)),
  }))
  return { ...model, flows }
}

function preserveStepMarks(step: Step, raw: { nodes: unknown; failedNodes: unknown; edge: unknown }): void {
  const textIds = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined
    const kept = value.filter((id): id is string => isText(id) && id !== '')
    return kept.length > 0 ? kept : undefined
  }
  const lit = textIds(raw.nodes)
  if (lit) step.nodes = lit
  const down = textIds(raw.failedNodes)
  if (down) step.failedNodes = down
  if (isText(raw.edge) && raw.edge !== '') step.edge = raw.edge
}

function applyStepMarks(step: Step, raw: { nodes: unknown; failedNodes: unknown; edge: unknown }, scope: ScopeSets, at: string, warnings: string[]): void {
  const lit = keptIds(raw.nodes, scope.blocks, at, warnings)
  if (lit) step.nodes = lit
  const down = keptIds(raw.failedNodes, scope.blocks, at, warnings)
  if (down) step.failedNodes = down
  if (raw.edge !== undefined) {
    if (isText(raw.edge) && scope.connections.has(raw.edge)) step.edge = raw.edge
    else warnings.push(`${at}: travels along "${String(raw.edge)}", which is not a connection in the diagram, so that is left out`)
  }
}

/** The ids in a list that are blocks in the diagram. Each other one is said in a warning. Nothing when none were left. */
function keptIds(value: unknown, blocks: Set<string>, at: string, warnings: string[]): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  for (const id of value) {
    if (!(isText(id) && blocks.has(id))) warnings.push(`${at}: names "${String(id)}", which is not a block in the diagram, so it is left out`)
  }
  const kept = value.filter((id): id is string => isText(id) && blocks.has(id))
  return kept.length > 0 ? kept : undefined
}
