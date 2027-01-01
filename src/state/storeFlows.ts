import { createBrief } from '../model/brief.ts'
import * as flows from '../model/flows.ts'
import type { Step } from '../model/types.ts'
import type { DiagramCore } from './store.ts'

/*
 * The flows: the walks through the diagram, their steps, and the variants a step branches into.
 * All of it is model, so every action here is one lasting change through the store's core.
 */

export type FlowsSlice = {
  addBrief: (source: string | undefined, prompts: boolean) => string
  /** Adds an empty flow and returns its id. */
  addFlow: (name?: string) => string
  renameFlow: (id: string, name: string) => void
  duplicateFlow: (id: string) => void
  /** Takes a flow away. A variant of it keeps its own steps. */
  removeFlow: (id: string) => void
  /** Adds a step to a flow, at the end or at a place among its own steps, and returns its id. */
  addStep: (flowId: string, step: Omit<Step, 'id'>, at?: number) => string
  /** Adds a step that plays at the same time as another, and returns its id. */
  addParallelStep: (flowId: string, stepId: string, step: Omit<Step, 'id'>) => string
  /** Adds a variant of a flow, which plays the same steps up to one of them and then its own, and returns its id. */
  addVariant: (flowId: string, branchAfter?: string) => string
  /** Changes a step. A field set to undefined is taken away. */
  updateStep: (flowId: string, stepId: string, patch: Partial<Step>) => void
  removeStep: (flowId: string, stepId: string) => void
  /** Moves a step one place along the flow. */
  moveStep: (flowId: string, stepId: string, by: -1 | 1) => void
}

export function createFlowsSlice(core: DiagramCore): FlowsSlice {
  return {
    addBrief: (source, prompts) => {
      const model = core.state().model
      const next = createBrief(model, model.flows?.find((flow) => flow.id === source), prompts)
      core.commit(next)
      return next.flows!.at(-1)!.id
    },
    addFlow: (name) => {
      const next = flows.addFlow(core.state().model, name)
      core.commit(next)
      return next.flows?.at(-1)?.id ?? ''
    },
    renameFlow: (id, name) => core.change((model) => flows.renameFlow(model, id, name)),
    duplicateFlow: (id) => core.change((model) => flows.duplicateFlow(model, id)),
    removeFlow: (id) => core.change((model) => flows.removeFlow(model, id)),
    addStep: (flowId, step, at) => {
      const before = core.state().model
      const id = flows.nextStepId(before)
      const next = flows.addStep(before, flowId, step, at)
      if (next === before) return ''
      core.commit(next)
      return id
    },
    addParallelStep: (flowId, stepId, step) => {
      const before = core.state().model
      const id = flows.nextStepId(before)
      const next = flows.addParallelStep(before, flowId, stepId, step)
      if (next === before) return ''
      core.commit(next)
      return id
    },
    addVariant: (flowId, branchAfter) => {
      const before = core.state().model
      const next = flows.addVariant(before, flowId, branchAfter)
      core.commit(next)
      return next.flows?.at(-1)?.id ?? ''
    },
    updateStep: (flowId, stepId, patch) => core.change((model) => flows.updateStep(model, flowId, stepId, patch)),
    removeStep: (flowId, stepId) => core.change((model) => flows.removeStep(model, flowId, stepId)),
    moveStep: (flowId, stepId, by) => core.change((model) => flows.moveStep(model, flowId, stepId, by)),
  }
}
