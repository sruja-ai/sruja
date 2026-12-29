import { GROUP_PREFIX, GROUP_SIZE, nextId, startSize, uniqueName } from './defaults.ts'
import { isNote } from './notes.ts'
import type { Point } from './ops.ts'
import type { Layout, Model, ModelNode } from './types.ts'

/*
 * Groups: where they and their contents sit, and how a block moves into or out of one. A block
 * inside a group is stored relative to that group, so its place on the canvas is its own position
 * plus the positions of every group it is inside. Nothing here needs the canvas, so the rules and
 * the file can ask too.
 */

export type Rect = { x: number; y: number; w: number; h: number }

/**
 * What a group stands for, from the widest to the plainest. Each kind has its own colour, and its own name for a new group.
 */
export const GROUP_KINDS = ['region', 'zone', 'cluster', 'project', 'network', 'team', 'generic'] as const
export type GroupKind = (typeof GROUP_KINDS)[number]

/** What each kind is called, which is also the name a new group of that kind starts with. */
export const GROUP_KIND_LABEL: Record<GroupKind, string> = { region: 'Region', zone: 'Zone', cluster: 'Cluster', project: 'Project', network: 'Network', team: 'Team', generic: 'Group' }

/** The size a group's name is drawn at. The name is measured at it to fit the group's top edge, so the canvas and an exported picture break it the same way. */
export const GROUP_NAME_SIZE = 12

/**
 * How far down from a group's top edge its name reaches at full size, badge and all, with air
 * under it: the border, the padding above the name, the badge of its kind (a line of 16 and a pixel
 * over it on each side), and a little air. A group inside it that starts above this stands under
 * the name.
 */
export const GROUP_NAME_REACH = 28

/** Space left between the edge of a group drawn round blocks and the blocks themselves. */
const PADDING = 40

/** What a thing on the canvas is: a block of the system, a group that holds blocks, or a note beside them. */
export type Kind = 'block' | 'group' | 'note'

/** True for a block that is a container for other blocks. */
export function isGroup(node: Pick<ModelNode, 'type'>): boolean {
  return node.type === 'group'
}

/**
 * Which of the three kinds a thing is. Code that treats the kinds differently asks here, in this
 * one place, so that a note is never taken for a block by oversight.
 */
export function kindOf(node: Pick<ModelNode, 'type'>): Kind {
  return isGroup(node) ? 'group' : isNote(node) ? 'note' : 'block'
}

/**
 * True for something a connection can be drawn to or from, as to a block. A group is a frame for
 * other blocks and is not joined itself; one that opens another diagram stands for blocks drawn in
 * full there, such as blocks moved out to a diagram of their own, and is joined in their place.
 * A note is words beside the diagram, and is never joined.
 */
export function joinsLikeBlock(node: ModelNode): boolean {
  return !isNote(node) && (!isGroup(node) || node.opens !== undefined)
}

/**
 * Whether a connection can be drawn from one thing to another: both are in the diagram, they are
 * two different things, and each can be joined. This is the last word on it: the drag from a dot,
 * the connect tool, the inspector and quick add each ask here before a connection is made.
 */
export function canJoin(model: Pick<Model, 'nodes'>, from: string, to: string): boolean {
  const a = model.nodes.find((node) => node.id === from)
  const b = model.nodes.find((node) => node.id === to)
  return a !== undefined && b !== undefined && a.id !== b.id && joinsLikeBlock(a) && joinsLikeBlock(b)
}

/** The kind of a group. One that names no kind, or one this version does not know, is a plain group. */
export function groupKind(node: ModelNode): GroupKind {
  const { kind } = node.props
  return GROUP_KINDS.find((known) => known === kind) ?? 'generic'
}

/**
 * The region a block sits in: the nearest group of kind region round it, through any group inside that region. A block
 * in no region, and a region itself unless it is inside another, has none.
 */
export function regionOf(model: Pick<Model, 'nodes'>, id: string): ModelNode | undefined {
  return regionLookup(model)(id)
}

/** Build once per evaluation so every parent walk can see the full diagram, including its groups. */
export function regionLookup(model: Pick<Model, 'nodes'>): (id: string) => ModelNode | undefined {
  const byId = new Map(model.nodes.map((node) => [node.id, node]))
  return (id) => regionOfIndex(byId, id)
}

function regionOfIndex(byId: ReadonlyMap<string, ModelNode>, id: string): ModelNode | undefined {
  const seen = new Set([id])
  let at = byId.get(id)?.parent
  while (at !== undefined && !seen.has(at)) {
    seen.add(at)
    const group = byId.get(at)
    if (group !== undefined && isGroup(group) && groupKind(group) === 'region') return group
    at = byId.get(at)?.parent
  }
  return undefined
}

/**
 * Computes world coordinates for every node in one memoized O(n) pass.
 * Handles missing parents and cycles safely just like `absoluteOf`.
 */
export function absPositionsOf(model: Pick<Model, 'nodes'>, layout: Model['layout']): Map<string, Point> {
  const byId = new Map<string, ModelNode>()
  for (const node of model.nodes) byId.set(node.id, node)
  const resolved = new Map<string, Point>()
  const visiting = new Set<string>()

  const resolve = (id: string): Point => {
    const cached = resolved.get(id)
    if (cached) return cached
    if (visiting.has(id)) return { x: 0, y: 0 }
    visiting.add(id)
    const own = layout[id]
    const parentId = byId.get(id)?.parent
    const parent = parentId && byId.has(parentId) ? resolve(parentId) : { x: 0, y: 0 }
    const point = { x: (own?.x ?? 0) + parent.x, y: (own?.y ?? 0) + parent.y }
    visiting.delete(id)
    resolved.set(id, point)
    return point
  }

  for (const node of model.nodes) resolve(node.id)
  return resolved
}

/** Where a block sits on the canvas, counting in the groups it is inside. */
export function absoluteOf(model: Model, id: string): Point {
  let x = 0
  let y = 0
  // A parent that is missing, or part of a loop, is ignored rather than followed forever.
  const seen = new Set<string>()
  let current: string | undefined = id
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    x += model.layout[current]?.x ?? 0
    y += model.layout[current]?.y ?? 0
    current = model.nodes.find((node) => node.id === current)?.parent
  }
  return { x, y }
}

/** Where and how large a block is stored to be. One with nothing saved is taken to be at its group's corner, at the size a new one starts at. */
export function storedOf(model: Model, id: string): Layout {
  const size = startSize(model.nodes.find((node) => node.id === id)?.type ?? '')
  return model.layout[id] ?? { x: 0, y: 0, ...size }
}

/** The rectangle a block covers on the canvas. */
export function rectOf(model: Model, id: string): Rect {
  const at = absoluteOf(model, id)
  const { w, h } = storedOf(model, id)
  return { x: at.x, y: at.y, w, h }
}

/** True when the two rectangles cover part of the same canvas, edges merely touching not counted. */
function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Every block inside a group, including the blocks in groups within it. */
export function descendants(model: Model, id: string): string[] {
  const found: string[] = []
  const seen = new Set([id])
  for (const node of model.nodes) {
    if (node.parent !== id || seen.has(node.id)) continue
    seen.add(node.id)
    found.push(node.id, ...descendants(model, node.id))
  }
  return found
}

/** True when a group inside the one named starts under its name, where the badge of its kind would touch that group's top edge. */
export function innerGroupUnderName(model: Model, id: string): boolean {
  const own = rectOf(model, id)
  return model.nodes.some((node) => node.parent === id && isGroup(node) && rectOf(model, node.id).y - own.y < GROUP_NAME_REACH)
}

/** How many blocks are inside a group, at any depth. Groups and notes within it are not counted: the question is how much of the system it holds. */
export function blocksInside(model: Model, id: string): number {
  const held = new Set(model.nodes.filter((node) => isGroup(node) || isNote(node)).map((node) => node.id))
  return descendants(model, id).filter((child) => !held.has(child)).length
}

/** The smallest rectangle that holds all the rectangles given. Nothing, when there are none. */
export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  const [first, ...rest] = rects
  if (!first) return undefined
  return rest.reduce(
    (bounds, rect) => ({
      x: Math.min(bounds.x, rect.x),
      y: Math.min(bounds.y, rect.y),
      w: Math.max(bounds.x + bounds.w, rect.x + rect.w) - Math.min(bounds.x, rect.x),
      h: Math.max(bounds.y + bounds.h, rect.y + rect.h) - Math.min(bounds.y, rect.y),
    }),
    first,
  )
}

/** How many groups a block is inside. A parent that is missing, or part of a loop, is not counted. */
export function depthOf(model: Model, id: string): number {
  const seen = new Set([id])
  let depth = 0
  let parent = model.nodes.find((node) => node.id === id)?.parent
  while (parent !== undefined && !seen.has(parent)) {
    seen.add(parent)
    depth++
    parent = model.nodes.find((node) => node.id === parent)?.parent
  }
  return depth
}

/**
 * The blocks in the order of the file, except that a block whose group comes later in the file
 * waits until its group has been placed. The canvas draws in this order, so a group always comes
 * before what is inside it.
 */
export function parentsFirst(nodes: readonly ModelNode[]): ModelNode[] {
  const placed = new Set<string>()
  const result: ModelNode[] = []
  const waiting = new Map<string, ModelNode[]>()
  const ready: ModelNode[] = []
  for (const node of nodes) {
    if (node.parent !== undefined && !placed.has(node.parent)) {
      const siblings = waiting.get(node.parent) ?? []
      siblings.push(node)
      waiting.set(node.parent, siblings)
      continue
    }
    // Release earlier children as soon as their group appears, including nested groups.
    ready.push(node)
    while (ready.length) {
      const next = ready.pop()!
      result.push(next)
      placed.add(next.id)
      const children = waiting.get(next.id)
      if (children) {
        waiting.delete(next.id)
        for (let i = children.length - 1; i >= 0; i--) ready.push(children[i]!)
      }
    }
  }
  // Missing parents and cycles cannot be ordered. Preserve those nodes in file order.
  if (waiting.size) for (const node of nodes) if (!placed.has(node.id)) result.push(node)
  return result
}

/**
 * The group a block lands in when its middle is at a point on the canvas: the innermost group
 * there. The block named, and everything inside it, are left out, so a group cannot land inside
 * itself or inside one of its own groups.
 */
export function groupAt(model: Model, point: Point, except?: string): ModelNode | undefined {
  const leftOut = new Set(except === undefined ? [] : [except, ...descendants(model, except)])
  let found: ModelNode | undefined
  let foundDepth = -1

  for (const node of model.nodes) {
    if (!isGroup(node) || leftOut.has(node.id)) continue
    const rect = rectOf(model, node.id)
    if (point.x < rect.x || point.y < rect.y || point.x > rect.x + rect.w || point.y > rect.y + rect.h) continue
    // Groups can overlap, so the one that is deepest inside others wins, not the smallest.
    const depth = depthOf(model, node.id)
    if (depth > foundDepth) {
      found = node
      foundDepth = depth
    }
  }
  return found
}

/**
 * Puts a block with its top-left corner at a point on the canvas. When the middle of the block is
 * inside a group, the block becomes part of that group; anywhere else it goes to the top level.
 * Its position is then stored relative to wherever it landed.
 */
export function dropNode(model: Model, id: string, at: Point): Model {
  const node = model.nodes.find((candidate) => candidate.id === id)
  if (!node) return model

  const { w, h } = storedOf(model, id)
  const group = groupAt(model, { x: at.x + w / 2, y: at.y + h / 2 }, id)
  const parent = group?.id
  const origin = group ? absoluteOf(model, group.id) : { x: 0, y: 0 }
  const layout = { x: at.x - origin.x, y: at.y - origin.y, w, h }
  // Already there, in the group it would land in anyway: nothing changed.
  const saved = model.layout[id]
  if (node.parent === parent && saved?.x === layout.x && saved.y === layout.y && saved.w === layout.w && saved.h === layout.h) return model

  const moved: ModelNode = { ...node }
  if (parent === undefined) delete moved.parent
  else moved.parent = parent
  const nodes = model.nodes.map((candidate) => (candidate.id === id ? moved : candidate))

  // A block that changed group may now be listed before its group, so the order is set right.
  return { ...model, nodes: node.parent === parent ? nodes : parentsFirst(nodes), layout: { ...model.layout, [id]: layout } }
}

/** What a new group starts with. Both are optional: a plain group called "Group 1". */
export type GroupOptions = { kind?: GroupKind; name?: string }

/** A new, empty group with its top-left corner at a point, inside the group that point is in. */
export function addGroup(model: Model, at: Point, options: GroupOptions = {}): Model {
  const group = newGroup(model, options)
  return dropNode({ ...model, nodes: [...model.nodes, group], layout: { ...model.layout, [group.id]: { x: 0, y: 0, ...GROUP_SIZE } } }, group.id, at)
}

/**
 * A new group drawn round the blocks named. Only the outermost of them move into it: a block that
 * is inside a selected group stays where it is. The group goes inside the group the blocks all
 * share, when they share one, and otherwise at the top level.
 */
export function groupSelection(model: Model, ids: readonly string[], options: GroupOptions = {}): Model {
  const chosen = new Set(ids)
  const outermost = model.nodes.filter((node) => chosen.has(node.id) && (node.parent === undefined || !chosen.has(node.parent)))
  const bounds = boundsOf(outermost.map((node) => rectOf(model, node.id)))
  const [first] = outermost
  if (!bounds || !first) return model

  const parent = outermost.every((node) => node.parent === first.parent) ? first.parent : undefined
  const origin = parent === undefined ? { x: 0, y: 0 } : absoluteOf(model, parent)
  const group: ModelNode = { ...newGroup(model, options), ...(parent === undefined ? {} : { parent }) }

  const inside = new Set(outermost.map((node) => node.id))
  const groupAt = { x: bounds.x - PADDING - origin.x, y: bounds.y - PADDING - origin.y }
  const layout = { ...model.layout, [group.id]: { ...groupAt, w: bounds.w + 2 * PADDING, h: bounds.h + 2 * PADDING } }
  const onCanvas = { x: bounds.x - PADDING, y: bounds.y - PADDING }

  const nodes: ModelNode[] = []
  let added = false
  for (const node of model.nodes) {
    // The group takes the place of the first block that goes into it, so it comes before all of them.
    if (inside.has(node.id) && !added) {
      nodes.push(group)
      added = true
    }
    if (!inside.has(node.id)) {
      nodes.push(node)
      continue
    }
    // Each block keeps its place on the canvas, now written relative to the new group.
    const saved = storedOf(model, node.id)
    const at = node.parent === undefined ? { x: 0, y: 0 } : absoluteOf(model, node.parent)
    layout[node.id] = { x: at.x + saved.x - onCanvas.x, y: at.y + saved.y - onCanvas.y, w: saved.w, h: saved.h }
    nodes.push({ ...node, parent: group.id })
  }
  if (!added) nodes.push(group)

  return straysOutFromUnder({ ...model, nodes, layout }, group.id)
}

/**
 * Resizes and repositions a group tightly around its direct children while keeping every child at its
 * exact world position on the canvas. Does nothing for empty groups or non-groups.
 */
export function fitGroupToContents(model: Model, id: string): Model {
  const group = model.nodes.find((node) => node.id === id)
  if (!group || !isGroup(group)) return model
  const children = model.nodes.filter((node) => node.parent === id)
  if (children.length === 0) return model
  const childRects = children.map((child) => rectOf(model, child.id))
  const bounds = boundsOf(childRects)
  if (!bounds) return model

  const parentOrigin = group.parent === undefined ? { x: 0, y: 0 } : absoluteOf(model, group.parent)
  const nextAbsX = bounds.x - PADDING
  const nextAbsY = bounds.y - Math.max(PADDING, GROUP_NAME_REACH + 12)
  const nextLayout: Record<string, Layout> = {
    ...model.layout,
    [id]: {
      x: Math.round(nextAbsX - parentOrigin.x),
      y: Math.round(nextAbsY - parentOrigin.y),
      w: Math.round(bounds.w + 2 * PADDING),
      h: Math.round(bounds.y + bounds.h + PADDING - nextAbsY),
    },
  }
  for (const child of children) {
    const abs = absoluteOf(model, child.id)
    const size = storedOf(model, child.id)
    nextLayout[child.id] = {
      x: Math.round(abs.x - nextAbsX),
      y: Math.round(abs.y - nextAbsY),
      w: size.w,
      h: size.h,
    }
  }
  return { ...model, layout: nextLayout }
}

/**
 * A block that was left out of the selection but sits under the rectangle the new group draws is
 * moved out from under it, straight down to just below, in the same step: the group is what was
 * selected, and the drawing says so, instead of covering what it does not hold and warning about
 * it afterwards. A locked block stays where it is, as everywhere something cannot move; a note
 * laid over the group is words beside it, and stays. The strays keep their places across, and
 * what one stray group holds travels with it once.
 */
function straysOutFromUnder(model: Model, groupId: string): Model {
  const group = model.nodes.find((node) => node.id === groupId)
  if (!group) return model
  const frame = rectOf(model, groupId)
  const strays = straysUnder(frame, model, groupId)
  if (strays.length === 0) return model

  // Where the strays stand is read from the layout as it is being changed, for a stray group that
  // has already been moved carries what it holds with it.
  const layout = { ...model.layout }
  shiftBandClear(model, layout, frame, strays)

  const strayIds = new Set(strays.map((node) => node.id))
  // What the band lands on, it is moved past, the whole band together, until every moved thing is
  // clear: the grouping is not to end in a warning of its own making. Each push goes below the
  // thing hit, which does not move, so this ends.
  const pushBandPast = (_hit: string, ground: Rect): boolean => {
    const bandTop = Math.min(...strays.map((node) => absoluteRect(model, layout, node.id).y))
    const push = ground.y + ground.h + PADDING - bandTop
    if (push <= 0) return false
    for (const node of strays) shiftDown(model, layout, node.id, push)
    return true
  }
  pushClearOfHits(model, layout, strays.map((node) => node.id), (id) => strayIds.has(id), pushBandPast)

  // A stray that belongs to a zone, one that stood clear of the frame itself, keeps its zone: the
  // zone grows to hold it where it now stands, as a group takes the room its members need. The
  // move was straight down, so only the bottom of each holder can have been outgrown.
  const grown = new Set<string>()
  for (const node of strays) growHolders(model, layout, node.id, grown)

  // What a grown zone covers, it is moved past — the whole zone, with what it holds — and the
  // zone grows once more afterwards, for its own holder, if the move asks it. The zone's place is
  // read from the canvas, like the place of whatever it covers: a zone's own coordinates are its
  // holder's, and read in the two ways the check would miss overlaps or invent them. Each move
  // goes below the thing hit, which does not move, so this ends.
  const pushZonePast = (hit: string, ground: Rect): boolean => {
    const spot = absoluteRect(model, layout, hit)
    shiftDown(model, layout, hit, ground.y + ground.h + PADDING - spot.y)
    growHolders(model, layout, hit, grown)
    return true
  }
  pushClearOfHits(model, layout, grown, (id) => grown.has(id) || strayIds.has(id), pushZonePast)

  return { ...model, layout }
}

/**
 * The blocks and groups left out of the selection that the frame covers anyway, the outermost of
 * them only, in the order of the file. A locked block stays where it is, as everywhere something
 * cannot move; a note laid over the frame is words beside it, and stays.
 */
function straysUnder(frame: Rect, model: Model, groupId: string): ModelNode[] {
  const members = new Set(descendants(model, groupId))
  const hits = model.nodes.filter((node) => {
    if (node.id === groupId || members.has(node.id) || isNote(node) || node.locked) return false
    // The group the group sits in is no stray: it holds it.
    if (descendants(model, node.id).includes(groupId)) return false
    return intersects(rectOf(model, node.id), frame)
  })
  // A stray inside another stray travels with it: only the outermost of the strays are moved, or
  // what a group holds would be moved twice, once with its group and once of its own.
  return hits.filter((node) => {
    let above = node.parent
    while (above !== undefined) {
      if (hits.some((other) => other.id === above)) return false
      above = model.nodes.find((candidate) => candidate.id === above)?.parent
    }
    return true
  })
}

/**
 * The whole band of strays moves by the one distance that brings its highest stray clear of the
 * frame, so the strays keep their distance from each other on the page.
 */
function shiftBandClear(model: Model, layout: Record<string, Layout>, frame: Rect, strays: readonly ModelNode[]): void {
  const clear = frame.y + frame.h + PADDING
  const by = clear - Math.min(...strays.map((node) => absoluteRect(model, layout, node.id).y))
  if (by > 0) for (const node of strays) shiftDown(model, layout, node.id, by)
}

/**
 * The fixed point both collision loops run: the first of `movers` that still covers another
 * thing, and the first thing it covers, are found, and `past` moves it below that thing. This
 * repeats until nothing covered is left, or until `past` declines to move. `movers` is read
 * afresh each round, so a move may add movers; `moved` names what has been moved already and so
 * is not pushed against.
 */
function pushClearOfHits(
  model: Model,
  layout: Record<string, Layout>,
  movers: Iterable<string>,
  moved: (id: string) => boolean,
  past: (hit: string, ground: Rect) => boolean,
): void {
  // The first thing already in the model that `spot` covers, other than one of the moved party, a
  // note, or a thing that holds it or is held by it.
  const firstUnder = (id: string, spot: Rect): ModelNode | undefined =>
    model.nodes.find((other) => {
      if (moved(other.id) || isNote(other)) return false
      if (descendants(model, id).includes(other.id) || descendants(model, other.id).includes(id)) return false
      return intersects(spot, rectOf(model, other.id))
    })

  for (;;) {
    const hit = [...movers].find((id) => firstUnder(id, absoluteRect(model, layout, id)) !== undefined)
    if (hit === undefined) return
    const spot = absoluteRect(model, layout, hit)
    const under = firstUnder(hit, spot)
    if (under === undefined) return
    if (!past(hit, rectOf(model, under.id))) return
  }
}

/**
 * Grows the holder of `id`, and its holder above that, until each holds it with the usual room,
 * naming every holder grown in `grown`. Only heights change: the move that put `id` where it
 * stands was straight down.
 */
function growHolders(model: Model, layout: Record<string, Layout>, id: string, grown: Set<string>): void {
  let below = id
  let above = model.nodes.find((node) => node.id === below)?.parent
  let drop = 0
  while (above !== undefined) {
    const holder = layout[above] ?? storedOf(model, above)
    const held = layout[below] ?? storedOf(model, below)
    // What the held thing's bottom now is, in the holder's own coordinates.
    const bottom = held.y + held.h + drop
    if (bottom + PADDING > holder.h) {
      layout[above] = { ...holder, h: bottom + PADDING }
      grown.add(above)
      drop = PADDING
    } else break
    below = above
    above = model.nodes.find((candidate) => candidate.id === above)?.parent
  }
}

/** Where a thing stands on the canvas, read from the layout as it is being changed, not from the model alone. */
function absoluteRect(model: Model, layout: Record<string, Layout>, id: string): Rect {
  const saved = layout[id] ?? storedOf(model, id)
  let x = saved.x
  let y = saved.y
  let above = model.nodes.find((node) => node.id === id)?.parent
  while (above !== undefined) {
    const held = layout[above] ?? storedOf(model, above)
    x += held.x
    y += held.y
    above = model.nodes.find((node) => node.id === above)?.parent
  }
  return { x, y, w: saved.w, h: saved.h }
}

/** Moves one thing down by `by`, in the layout as it is being changed. */
function shiftDown(model: Model, layout: Record<string, Layout>, id: string, by: number): void {
  const saved = layout[id] ?? storedOf(model, id)
  layout[id] = { ...saved, y: saved.y + by }
}

function newGroup(model: Model, options: GroupOptions): ModelNode {
  const kind = options.kind ?? 'generic'
  return { id: nextId(model, GROUP_PREFIX), type: 'group', name: options.name ?? uniqueName(model, GROUP_KIND_LABEL[kind]), props: { kind } }
}
