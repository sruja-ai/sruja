import { addFlow, nextStepId, stepsOf } from './flows.ts'
import { isNote } from './notes.ts'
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

export function focusLabel(model: Model, step: Step): string {
  const name = (id: string) => model.nodes.find((node) => node.id === id && !isNote(node))?.name ?? 'Missing block'
  const edge = model.edges.find((candidate) => candidate.id === step.edge)
  return [edge && `${name(edge.from)} → ${name(edge.to)}`, ...(step.nodes ?? []).map(name), ...(step.failedNodes ?? []).map(name)].filter(Boolean).join(', ')
}

export function linkWarning(flow: Flow, scene: Scene): string {
  if (scene.purpose !== 'Requirement' || scene.open) return ''
  if (!scene.implementations?.length) return 'Link an implementation or mark this requirement open.'
  return scene.implementations.some((id) => !flow.steps.some((step) => step.id === id && step.scene?.purpose === 'Implementation'))
    ? 'Missing implementation. Reconnect below.' : ''
}

export function outlineOf(model: Model, flow: Flow): string {
  return [flow.name, ...flow.steps.map((step, index) => {
    const scene = step.scene!
    const targets = focusLabel(model, step)
    const links = scene.implementations?.map((id) => flow.steps.findIndex((candidate) => candidate.id === id && candidate.scene?.purpose === 'Implementation') + 1)
    return [`${index + 1}. ${scene.heading || scene.purpose}`, step.caption, targets, scene.open ? 'Open requirement' : links?.length ? `Implementation · ${links.map((n) => n || 'missing').join(', ')}` : ''].filter(Boolean).join('\n')
  })].join('\n\n')
}
