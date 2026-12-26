import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'

// The library registers its reader at startup so the model store need not import the library.
let children: () => readonly StoredDiagram[] = () => []
export function registerDraftChildren(read: typeof children) {
  children = read
}

/** A proposal changes one drawing. Only the structural editor can update its children and undo them together. */
export function draftStructureProblem(base: Model, next: Model): string | undefined {
  const previous = new Map(base.nodes.map(node => [node.id, node]))
  for (const node of next.nodes) {
    const before = previous.get(node.id)
    if (node.opens !== before?.opens || JSON.stringify(node.views ?? []) !== JSON.stringify(before?.views ?? [])) {
      return `Cannot change the diagrams linked to “${node.name}” in a proposal. Keep its links or edit them on the canvas.`
    }
    previous.delete(node.id)
  }
  if (!previous.size) return
  const child = children().find(d => d.parent && previous.has(d.parent.blockId))
  if (child?.parent) {
    return `Removing “${previous.get(child.parent.blockId)!.name}” would also remove “${child.name}”. Remove the block on the canvas to review its diagrams first.`
  }
  for (const node of previous.values()) {
    if (node.views?.length) return `Remove “${node.name}” on the canvas to review its named views first.`
  }
}
