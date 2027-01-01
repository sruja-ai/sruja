import type { Model } from '../model/types.ts'
import { removeElements } from '../model/ops.ts'

// Never replace an owner's document with the redacted wire model. Keep private
// fields on surviving elements and let the editor prune references on deletion.
export function retain(base: Model, view: Model): Model {
  const nodes = new Map(view.nodes.map(n => [n.id, n]))
  const edges = new Map(view.edges.map(e => [e.id, e]))
  const removed = base.nodes.filter(n => !nodes.has(n.id)).map(n => n.id)
  const disconnected = base.edges.filter(e => !edges.has(e.id)).map(e => e.id)
  const kept = removeElements(base, removed, disconnected)
  const old = new Map(kept.nodes.map(n => [n.id, n]))
  const lines = new Map(kept.edges.map(e => [e.id, e]))
  return {
    ...kept,
    layout: view.layout,
    edgeLayout: view.edgeLayout,
    nodes: view.nodes.map(node => {
      const original = old.get(node.id)
      if (!original) return node
      return { ...original, name: node.name, parent: node.parent }
    }),
    edges: view.edges.map(edge => lines.get(edge.id) ?? edge),
  }
}

// Compare only the operations available to the live controller.
export function summary(base: Model, view: Model) {
  const nodes = new Map(base.nodes.map(n => [n.id, n]))
  const lines = new Set(base.edges.map(e => e.id))
  let added = 0, renamed = 0, moved = 0
  for (const node of view.nodes) {
    const old = nodes.get(node.id)
    if (!old) { added++; continue }
    if (old.name !== node.name) renamed++
    if (base.layout[node.id]?.x !== view.layout[node.id]?.x || base.layout[node.id]?.y !== view.layout[node.id]?.y) moved++
    nodes.delete(node.id)
  }
  const connected = view.edges.filter(e => !lines.delete(e.id)).length
  return `Blocks · ${added} added, ${renamed} renamed, ${moved} moved, ${nodes.size} deleted. Connections · ${connected} added, ${lines.size} deleted.`
}
