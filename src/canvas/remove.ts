import { isGroup } from '../model/groups.ts'
import { descendants } from '../model/groups.ts'
import { removeBlockType as planRemoveBlockType } from '../model/ops.ts'
import { blocksWithInsides, hangingWithBlocks } from '../io/systems.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { editingLocked } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'

/**
 * Removes what is named: the Delete key, cut, the menu and the inspector all come through here.
 * A block that has an inside never goes without the ask that says how many diagrams go with it —
 * however the removal was asked for, and however many blocks ride with it. A group with blocks
 * inside it is not removed at once either: the person is asked whether they go too, or move up a
 * level, so nothing inside a group is ever removed without them saying so.
 */
export function requestRemoval(nodes: readonly string[], edges: readonly string[], options: { withContents?: boolean; cutting?: boolean } = {}): void {
  const ui = useUi.getState()
  // Nothing changes in what is only looked at, and nothing in a talk.
  if (editingLocked(ui) || ui.presenting !== null) return
  const { model } = useDiagram.getState()
  // Everything the removal would take: the blocks named, and, when the contents go with them, everything inside a named group.
  const taken = options.withContents ? [...nodes, ...nodes.flatMap((id) => descendants(model, id))] : [...nodes]
  const openId = useDiagrams.getState().id
  const kept = diagramsKept()
  // A block diagrams hang from — its inside, or its named views (roadmap #199) — cannot leave without them.
  const withInside = blocksWithInsides(openId, taken, kept)
  // A cut keeps nothing behind: a block with an inside cannot leave the canvas without the diagram
  // beneath it going too, and a cut that takes a subtree with it is a deletion, not a cut. The copy
  // stays on the clipboard, the block stays where it is, and the word says so.
  if (options.cutting && withInside.length > 0) {
    ui.toast('info', 'A block with a diagram inside cannot be cut, so it was copied instead. Delete it if you want the inside to go too.')
    return
  }
  if (withInside.length > 0) {
    // Everything named stands in the ask, so the answer takes the whole selection: the plain blocks
    // and the edges with the insides, never around them.
    const blocks = model.nodes
      .filter((node) => taken.includes(node.id))
      .map((node) => ({ id: node.id, name: node.name }))
    // The one list the removal takes, so the ask says what really goes.
    const diagrams = hangingWithBlocks(openId, withInside, kept).length
    ui.setDeleting({ kind: 'blocks', blocks, edges: [...edges], ...(options.withContents ? { withContents: true } : {}), diagrams })
    return
  }

  const holds = model.nodes.some((node) => nodes.includes(node.id) && isGroup(node) && model.nodes.some((block) => block.parent === node.id))

  if (holds && !options.withContents) ui.setRemoving({ nodes: [...nodes], edges: [...edges] })
  else if (options.withContents) useDiagram.getState().removeWithContents(nodes, edges)
  else useDiagram.getState().removeElements(nodes, edges)
}

/**
 * Ungroups the selected groups, refusing when any of them owns an inner diagram so the diagram
 * cannot be left disconnected from its block.
 */
export function requestUngroup(ids: readonly string[]): void {
  const ui = useUi.getState()
  if (editingLocked(ui) || ui.presenting !== null) return
  const { model } = useDiagram.getState()
  const groups = model.nodes.filter((node) => ids.includes(node.id) && isGroup(node)).map((node) => node.id)
  const withInside = blocksWithInsides(useDiagrams.getState().id, groups, diagramsKept())
  if (withInside.length > 0) {
    const first = model.nodes.find((node) => node.id === withInside[0])?.name ?? withInside[0]!
    ui.toast('info', withInside.length === 1
      ? `"${first}" has a diagram inside, so it cannot be ungrouped.`
      : `${withInside.length} groups have diagrams inside, so they cannot be ungrouped.`, {
      detail: 'Open the diagram inside it, or delete the group if you want the diagram to go too.',
    })
    return
  }
  useDiagram.getState().ungroup(ids)
}

/**
 * Removes a custom block type, refusing to delete its blocks when any removed block owns an inner
 * diagram. Returns null when removed, or a refusal message when blocked.
 */
export function requestRemoveBlockType(type: string, withBlocks: 'plain' | 'blocks'): string | null {
  const ui = useUi.getState()
  // A previewed proposal holds the drawing only until it is applied or discarded, and only while no talk holds it: a talk is the surer reason, and the one named.
  if (editingLocked(ui) || ui.presenting !== null) return ui.previewLock && ui.presenting === null ? 'This change is being previewed. Apply or discard it first.' : 'This diagram is read-only right now.'
  if (withBlocks === 'blocks') {
    const { model } = useDiagram.getState()
    const next = planRemoveBlockType(model, type, 'blocks')
    const staying = new Set(next.nodes.map((node) => node.id))
    const removed = model.nodes.map((node) => node.id).filter((blockId) => !staying.has(blockId))
    const withInside = blocksWithInsides(useDiagrams.getState().id, removed, diagramsKept())
    if (withInside.length > 0) {
      const first = model.nodes.find((node) => node.id === withInside[0])?.name ?? withInside[0]!
      const message = withInside.length === 1
        ? `Cannot remove these blocks because "${first}" has a diagram inside.`
        : `Cannot remove these blocks because ${withInside.length} of them have diagrams inside.`
      ui.toast('info', message, { detail: 'Leave them as plain blocks instead, or delete those blocks first.' })
      return `${message} Leave them as plain blocks instead, or delete those blocks first.`
    }
  }
  useDiagram.getState().removeBlockType(type, withBlocks)
  return null
}
