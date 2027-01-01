import type { Model, Step } from './types.ts'

export type FlowScope = Pick<Model, 'nodes' | 'edges'>

/** Detach lost targets while keeping the author's words. Brief scenes need an explicit repair. */
function withoutTargets(blocks: ReadonlySet<string>, connections: ReadonlySet<string>) {
  return function detach(step: Step): Step {
    const parallel = step.parallel?.map(detach)
    if (step.diagram !== undefined) {
      return parallel ? { ...step, parallel } : step
    }
    const next: Step = { ...step }
    if (next.nodes) next.nodes = next.nodes.filter((id) => !blocks.has(id))
    if (next.failedNodes) next.failedNodes = next.failedNodes.filter((id) => !blocks.has(id))
    if (next.edge !== undefined && connections.has(next.edge)) delete next.edge
    if (step.scene && (next.edge !== step.edge || next.nodes?.length !== step.nodes?.length || next.failedNodes?.length !== step.failedNodes?.length)) {
      next.scene = { ...step.scene, missingFocus: true }
    }
    if (parallel) next.parallel = parallel
    for (const key of ['nodes', 'failedNodes', 'parallel'] as const) {
      if (next[key] !== undefined && next[key]!.length === 0) delete next[key]
    }
    return next
  }
}

/**
 * Takes blocks and connections that are being removed out of every step that names them. A step
 * keeps its caption and its kind, and only loses what pointed at what is gone.
 */
export function forget(model: Model, nodeIds: readonly string[], edgeIds: readonly string[]): Model {
  if (model.flows === undefined || (nodeIds.length === 0 && edgeIds.length === 0)) return model
  const blocks = new Set(nodeIds)
  const connections = new Set(edgeIds)

  const forgetIn = withoutTargets(blocks, connections)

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
  const detach = withoutTargets(new Set(), new Set(edges.keys()))
  const repoint = (step: Step): Step => {
    if (step.scene) return detach(step)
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
  const detach = withoutTargets(new Set(blocks.keys()), new Set())
  const repoint = (step: Step): Step => {
    if (step.scene) return detach(step)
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
