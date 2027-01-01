import { addFlow, nextStepId, stepsOf } from './flows.ts'
import { SCENE_PURPOSES } from './types.ts'
import type { Flow, Model, Scene, Step } from './types.ts'

export function blankScene(purpose: Scene['purpose']): Omit<Step, 'id'> {
  return { caption: '', type: 'note', scene: { purpose, heading: '' } }
}

/** Make a standalone snapshot of the author's words and local targets. Expand parallel parts so each remains editable. */
export function createBrief(model: Model, source?: Flow, prompts = true): Model {
  const result = addFlow(model, source ? `${source.name} · Brief` : 'Product brief')
  const flow = result.flows!.at(-1)!
  flow.brief = true
  const append = (purpose: Scene['purpose'], step?: Step) => {
    const scene: Step = { ...blankScene(purpose), id: nextStepId(result) }
    if (step) {
      // Use the editable headline so the speaker also appears in the outline and SVG.
      scene.scene!.heading = step.actor ?? ''
      scene.caption = step.caption
      scene.type = step.type
      if (step.diagram !== undefined) scene.scene!.missingFocus = true
      else {
        if (step.nodes) scene.nodes = [...step.nodes]
        if (step.failedNodes) scene.failedNodes = [...step.failedNodes]
        if (step.edge !== undefined) scene.edge = step.edge
      }
    }
    flow.steps.push(scene)
  }
  const expand = (step: Step): Step[] => [step, ...(step.parallel ?? []).flatMap(expand)]
  const parts = source ? stepsOf(model, source).flatMap(expand) : []
  if (!parts.length) {
    for (const purpose of prompts ? SCENE_PURPOSES : ['Problem'] as const) append(purpose)
  } else {
    if (prompts) {
      append('Problem')
      append('Requirement')
    }
    parts.forEach((step, index) => append(prompts && index === 0 ? 'User action' : 'Implementation', step))
    if (prompts) {
      if (parts.length === 1) append('Implementation')
      append('Decision')
      append('Trade-off')
      append('Outcome')
    }
  }
  return result
}

export function focusPatch(step: Step, nodes?: string[], edge?: string): Partial<Step> {
  const scene = { ...step.scene! }
  delete scene.missingFocus
  return { scene, nodes, edge, failedNodes: undefined, type: edge !== undefined ? 'message' : nodes?.length ? 'process' : 'note' }
}
