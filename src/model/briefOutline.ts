import { isNote } from './notes.ts'
import type { Flow, Model, Scene, Step } from './types.ts'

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
