import { dropDiagramSteps } from '../model/flowTargets.ts'
import type { Saved, StoredDiagram } from './storage.ts'
import { childrenOf } from './systems.ts'

/** The diagram named and every diagram beneath it, each once. The one named comes first. */
export function linkedDiagrams(saved: Saved, id: string): StoredDiagram[] {
  const found: StoredDiagram[] = []
  const seen = new Set<string>()
  const queue = [id]
  for (const next of queue) {
    if (seen.has(next)) continue
    seen.add(next)
    const diagram = saved.diagrams.find((own) => own.id === next)
    // One that is named but not kept here is not listed, and does not stop the rest being.
    if (!diagram) continue
    found.push(diagram)
    // The diagrams beneath it are the ones that hang from its blocks (the change, systems).
    queue.push(...childrenOf(next, saved.diagrams).map((child) => child.id))
    // A block's named views may hang in another branch, or from no block at all: follow what it
    // declares too, so the share carries them and everything beneath them (roadmap #199).
    for (const node of diagram.model.nodes) {
      for (const view of node.views ?? []) queue.push(view.diagram)
    }
  }
  return found
}

/** Takes away, from every other diagram, links and flow marks pointing at the diagram named. `lost` is how many blocks opened it. */
export function unlinked(saved: Saved, id: string): { saved: Saved; lost: number } {
  let lost = 0
  let changed = false
  const diagrams = saved.diagrams.map((diagram) => {
    if (diagram.id === id) return diagram
    const opensLost = diagram.model.nodes.filter((node) => node.opens === id).length
    let model = diagram.model
    if (opensLost > 0) {
      lost += opensLost
      model = {
        ...model,
        nodes: model.nodes.map((node) => {
          if (node.opens !== id) return node
          const { opens: _gone, ...rest } = node
          return rest
        }),
      }
    }
    // A named view of the diagram removed says nothing any more, wherever it was named (roadmap #199).
    const hasViewsLost = diagram.model.nodes.some((node) => node.views?.some((view) => view.diagram === id))
    if (hasViewsLost) {
      model = {
        ...model,
        nodes: model.nodes.map((node) => {
          if (node.views === undefined || !node.views.some((view) => view.diagram === id)) return node
          const kept = node.views.filter((view) => view.diagram !== id)
          if (kept.length === 0) {
            const { views: _gone, ...rest } = node
            return rest
          }
          return { ...node, views: kept }
        }),
      }
    }
    model = dropDiagramSteps(model, id)
    if (model === diagram.model) return diagram
    changed = true
    return { ...diagram, model }
  })
  return !changed ? { saved, lost } : { saved: { ...saved, diagrams }, lost }
}
