import { DEFAULT_SIZE } from './defaults.ts'
import { depthOf, descendants, isGroup } from './groups.ts'
import { isNote } from './notes.ts'
import { separateOverlaps } from './overlaps.ts'
import type { Layout, Model, ModelNode } from './types.ts'

/**
 * Tidies a drawing when the person asks for it (spec 09): left to right, or top to bottom, along the
 * connections, with elkjs laying out what moves. Nothing moves until it is asked for, and the whole
 * of it is one undo step in the store.
 *
 * What stays where it is: a note, which is words put beside something by hand; a locked block, and
 * everything a locked block holds; and anything that ends up on one of those is moved out of the way
 * afterwards, which is what separateOverlaps is for.
 *
 * The library is fetched the first time this is called, so the first page load never carries it. It
 * runs on the page here for now: a drawing of a thousand blocks lays out in under a second, and the
 * worker wiring is the next step if bigger drawings than that are asked for.
 */

export type TidyDirection = 'right' | 'down'

const DIRECTION = { right: 'RIGHT', down: 'DOWN' } as const

/** What must not move: notes, and each locked block with everything inside it. */
function pinnedIds(model: Model): Set<string> {
  const pinned = new Set<string>()
  for (const node of model.nodes) {
    if (isNote(node) || node.locked) {
      pinned.add(node.id)
      for (const inside of descendants(model, node.id)) pinned.add(inside)
    }
  }
  return pinned
}

/** One thing as elk draws it, with what it holds beside it, at the size it is now. A group whose
 * place is held but whose members are laid out is walked into rather than given up on, so that a
 * selection inside a group moves. */
function elkNodeOf(node: ModelNode, model: Model, pinned: ReadonlySet<string>): ElkNode | null {
  const size = model.layout[node.id]
  const children = model.nodes
    .filter((child) => child.parent === node.id)
    .map((child) => elkNodeOf(child, model, pinned))
    .filter((child): child is ElkNode => child !== null)
  // A group whose place is held still walks into itself while something inside it is being laid
  // out; one with nothing of the kind inside is left out of the layout altogether, exactly as a
  // pinned block is.
  const held = pinned.has(node.id) && isGroup(node) && children.length > 0
  if (pinned.has(node.id) && !held) return null
  return {
    id: node.id,
    width: size?.w ?? DEFAULT_SIZE.w,
    height: size?.h ?? DEFAULT_SIZE.h,
    ...(children.length > 0 ? { children } : {}),
    ...(held ? { held: true } : {}),
  }
}

type ElkNode = {
  id: string
  x?: number
  y?: number
  width: number
  height: number
  children?: ElkNode[]
  layoutOptions?: Record<string, string>
  /** The group stands where it is while what it holds is laid out inside it. */
  held?: boolean
}

/** The room a group's members took up in it before, on each side: the space the group keeps around them now. */
function paddingOf(model: Model, groupId: string, members: readonly ModelNode[]): { left: number; right: number; top: number; bottom: number } {
  const frame = model.layout[groupId]
  const boxes = members.map((member) => model.layout[member.id]).filter((box): box is Layout => box !== undefined)
  if (!frame || boxes.length === 0) return { left: 24, right: 24, top: 24, bottom: 24 }
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  return {
    left: Math.max(0, left),
    top: Math.max(0, top),
    right: Math.max(0, frame.w - Math.max(...boxes.map((box) => box.x + box.w)) - left + left),
    bottom: Math.max(0, frame.h - Math.max(...boxes.map((box) => box.y + box.h)) - top + top),
  }
}

export async function tidyDiagram(model: Model, direction: TidyDirection = 'right', options: { only?: readonly string[] } = {}): Promise<Model> {
  // With a selection, only what is selected is laid out, each kept in its group and its band, and
  // everything else stands still, exactly as a locked block does.
  const pinned = pinnedIds(model)
  if (options.only !== undefined) {
    const chosen = new Set(options.only)
    for (const node of model.nodes) if (!chosen.has(node.id)) pinned.add(node.id)
  }
  const children = model.nodes
    .filter((node) => !node.parent)
    .map((node) => elkNodeOf(node, model, pinned))
    .filter((node): node is ElkNode => node !== null)
  const present = new Set<string>()
  const walk = (list: readonly ElkNode[]): void => {
    for (const one of list) {
      present.add(one.id)
      walk(one.children ?? [])
    }
  }
  walk(children)
  const edges = model.edges
    .filter((edge) => present.has(edge.from) && present.has(edge.to))
    .map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] }))

  const { default: ELK } = await import('elkjs/lib/elk.bundled.js')
  const elk = new ELK()
  const laid = await elk.layout({
    id: 'root',
    children,
    edges,
    layoutOptions: {
      'elk.direction': DIRECTION[direction],
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      // The room the library leaves between things. Left to its defaults the ranks come out some
      // twenty pixels apart, which has not the room for the two lines a pair of ranks can carry,
      // the words on them and the arrows, so the words and the arrows fight for the same space.
      'elk.layered.spacing.nodeNodeBetweenLayers': '96',
      'elk.spacing.nodeNode': '48',
      'elk.spacing.edgeNode': '24',
    },
  })

  // Elk gives each thing its place in its parent's space, which is how the layout stores them. A
  // group whose place is held keeps the place it had, and takes the room its members now need.
  const layout: Record<string, Layout> = { ...model.layout }
  const read = (list: readonly ElkNode[]): void => {
    for (const one of list) {
      const at = layout[one.id]
      layout[one.id] = {
        x: one.held && at ? at.x : Math.round(one.x ?? 0),
        y: one.held && at ? at.y : Math.round(one.y ?? 0),
        w: Math.round(one.width),
        h: Math.round(one.height),
      }
      read(one.children ?? [])
    }
  }
  read(laid.children ?? [])

  // A moved group takes the room its members need now, with the space it kept around them before.
  // The group inside is sized before the group round it, so that an outer group is sized to hold
  // what its members have become, and nothing sticks out of anything.
  const byDepth = (id: string): number => depthOf(model, id)
  const groups = model.nodes
    .filter((n) => isGroup(n) && !pinned.has(n.id))
    .sort((first, second) => byDepth(second.id) - byDepth(first.id))
  for (const group of groups) {
    const members = model.nodes.filter((n) => n.parent === group.id)
    const boxes = members.map((member) => layout[member.id]).filter((box): box is Layout => box !== undefined)
    if (boxes.length === 0) continue
    const frame = model.layout[group.id]
    const pad = paddingOf(model, group.id, members)
    const right = Math.max(...boxes.map((box) => box.x + box.w))
    const bottom = Math.max(...boxes.map((box) => box.y + box.h))
    layout[group.id] = {
      x: layout[group.id]?.x ?? 0,
      y: layout[group.id]?.y ?? 0,
      w: Math.round(right + pad.right),
      h: Math.round(bottom + pad.bottom),
      // x and y stay as elk placed the group, relative to its own parent.
    }
    if (frame === undefined) continue
  }

  // Anything that landed on something it should not — a locked block, a note, or each other — is moved out of the way.
  // The pinned things are lent a lock while the sweep runs, so that what moves is only what was laid out; the
  // drawing's own flag is given back afterwards.
  const lent = model.nodes.filter((n) => pinned.has(n.id) && !n.locked).map((n) => n.id)
  const guarded = { ...model, layout, nodes: model.nodes.map((n) => (lent.includes(n.id) ? { ...n, locked: true } : n)) }
  const separated = separateOverlaps(guarded)
  return { ...separated, nodes: separated.nodes.map((n) => (lent.includes(n.id) ? { ...n, locked: undefined } : n)) }
}
