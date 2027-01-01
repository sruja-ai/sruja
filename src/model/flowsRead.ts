import { cleanExternalLinks } from './externalLinks.ts'
import { SCENE_PURPOSES } from './types.ts'
import { isRecord, isText } from './guards.ts'
import type { Flow, Model, Step, StepType } from './types.ts'

export const STEP_TYPES: readonly StepType[] = ['intro', 'message', 'response', 'process', 'timeout', 'retry', 'fallback', 'note', 'conclusion']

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
    const { id, name, steps, brief, base, branchAfter, externalLinks, ...rest } = entry
    const flow: Flow = { ...rest, id, name, steps: readSteps(steps, `${where}.steps`, ids, home, warnings, options?.around) }
    if (brief === true) {
      flow.brief = true
      if (base !== undefined || branchAfter !== undefined) warnings.push(`${where}: a brief cannot branch from another flow`)
      for (const step of flow.steps) {
        if (!step.scene) {
          warnings.push(`${where}: missing scene details, using Implementation`)
          step.scene = { purpose: 'Implementation', heading: '' }
        }
        if (step.diagram !== undefined || step.into || step.out) {
          warnings.push(`${where}: scenes stay in this diagram. Check the focus.`)
          if (step.diagram !== undefined) {
            delete step.nodes
            delete step.edge
            delete step.failedNodes
            step.scene.missingFocus = true
          }
          delete step.diagram
          delete step.into
          delete step.out
        }
      }
    } else if (brief !== undefined) warnings.push(`${where}: invalid brief flag`)
    if (!flow.brief && isText(base)) flow.base = base
    if (!flow.brief && isText(branchAfter)) flow.branchAfter = branchAfter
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

    const { id, type, caption, scene, actor, nodes, failedNodes, edge, parallel, diagram, into, out, ...rest } = entry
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

    if (scene !== undefined) {
      const purpose = SCENE_PURPOSES.find((value) => isRecord(scene) && scene.purpose === value)
      if (isRecord(scene) && purpose && isText(scene.heading)) {
        const { durationMs, implementations, open, missingFocus } = scene
        step.scene = { ...scene, purpose, heading: scene.heading }
        if (durationMs !== undefined && !(typeof durationMs === 'number' && Number.isInteger(durationMs) && durationMs >= 2000 && durationMs <= 60000)) {
          delete step.scene.durationMs
          warnings.push(`${at}: invalid scene duration, using automatic timing`)
        }
        if (implementations !== undefined && !(Array.isArray(implementations) && implementations.every(isText))) {
          delete step.scene.implementations
          warnings.push(`${at}: invalid implementation links`)
        }
        if (open !== undefined && open !== true) {
          delete step.scene.open
          warnings.push(`${at}: invalid open flag`)
        }
        if (missingFocus !== undefined && missingFocus !== true) {
          delete step.scene.missingFocus
          warnings.push(`${at}: invalid missing focus flag`)
        }
        if (edge !== step.edge || (Array.isArray(nodes) && nodes.length !== (step.nodes?.length ?? 0)) || (Array.isArray(failedNodes) && failedNodes.length !== (step.failedNodes?.length ?? 0))) step.scene.missingFocus = true
      } else warnings.push(`${at}: invalid scene details`)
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

// isStepType is used in readSteps; define locally.
const KINDS = new Set<string>(STEP_TYPES)
const isStepType = (value: string): value is StepType => KINDS.has(value)
