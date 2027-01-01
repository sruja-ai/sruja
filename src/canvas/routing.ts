import { attachToOutline } from '../model/blockOutline.ts'
import { shapeBoxOf } from '../model/blockText.ts'
import { wordsOf } from '../model/connections.ts'
import { isGroup, rectOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import { lineOf } from '../model/lines.ts'
import { isNote } from '../model/notes.ts'
import type { Point } from '../model/ops.ts'
import { paletteEntry } from '../packs/resolve.ts'
import { textWidth, wrapWholeWords } from '../model/text.ts'
import type { EdgeLayout, LineStyle, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { edgeFactState, nodeFactState } from './factState.ts'
import { orthogonalPath, pathClearsBoxes, pointAlongPolyline, simplifyWaypoints } from './manualRouting.ts'
import { routeAround } from './routeAround.ts'
import { clamp, opposite, pieces, thin } from './routeGeometry.ts'
import type { Anchor, Box, Shape } from './routeGeometry.ts'
import { RADIUS, bare, turned, trace, sidewaysStretch, port, attach, turnOut, intoLanes, looped, curve, curveControls, placeBox, overTheBlocks, WORDS, BADGE } from './routeHelpers.ts'
import type { Size, Turn } from './routeHelpers.ts'

export { LINK_GAP } from './routeGeometry.ts'
export type { Shape } from './routeGeometry.ts'
export { WORDS, BADGE, spreadOut } from './routeHelpers.ts'

/*
 * How connections are drawn. Every connection is worked out here together with all the others,
 * from where the blocks sit: where it leaves its block and where it arrives, the corners of its
 * line, and the box its words take up. Nothing of this is stored, and no rule reads any of it.
 */

/** A connection as it is drawn. It carries a badge when there are open questions about it. */
export type Link = { id: string; from: string; to: string; line: LineStyle; label: string; badge?: boolean; assumed?: boolean; unknown?: boolean; manual?: EdgeLayout }

/** A connection's line, ready to draw: its path, the points it runs through, the box its words take up, the lines they are set on and whether those say all of them, and the box of its badge. */
export type Route = { d: string; points: Point[]; label: Rect | null; lines: string[]; whole: boolean; badge: Rect | null }

/** How far the line is cut away beyond the words it is cut away under. */
export const WORDS_MARGIN = 3

/** The name of the mask that cuts the lines of connections under the words on them, so that the words read wherever they land. */
export const LINK_WORDS = 'link-words'

/**
 * Every connection's line, worked out together. Each attaches to the side of its block that faces
 * the other block, at a point of its own; turns with a straight stretch in the middle that gets a
 * lane to itself where other connections would share it; goes round a block it does not join where
 * there is a clear way (routeAround.ts); and has its words put on its line, with the badge of its
 * questions beside them. A connection whose block is missing, or has no size
 * yet, is left out.
 */
export function routeLinks(shapes: readonly Shape[], links: readonly Link[]): Map<string, Route> {
  const byId = new Map(shapes.map((shape) => [shape.id, shape] as const))
  const routes = new Map<string, Route>()
  // A connection that runs into itself is drawn where it is, without a lane.
  for (const link of links) {
    const from = byId.get(link.from)
    if (from && from.w > 0 && from.h > 0 && link.from === link.to) routes.set(link.id, looped(from))
  }
  const live = attach(shapes, links)

  // The connections that turn are drawn once they have all been measured, so that those which
  // would run along the same stretch can be given a lane each. Manually routed connections stay in
  // `live` for label/badge placement and act as obstacles, while keeping their pinned geometry.
  const bending: { link: Link; turn: Turn }[] = []
  const curvedControls = new Map<string, [Point, Point, Point, Point]>()
  for (const { link, a, b, from, to } of live) {
    const orthogonalStyle = link.line !== 'straight' && link.line !== 'curved'
    if (orthogonalStyle && link.manual?.waypoints && link.manual.waypoints.length > 0) {
      const start = attachToOutline(from, a)
      const end = attachToOutline(to, b)
      const wps = [...link.manual.waypoints]
      // Keep terminal legs orthogonal even after one endpoint moves independently.
      const first = wps[0]!
      const last = wps.at(-1)!
      let rawPoints: Point[]
      if (wps.length === 1 && start.x !== first.x && start.y !== first.y && end.x !== last.x && end.y !== last.y) {
        // Single off-axis waypoint detours cleanly orthogonally over/under rather than creating a spike.
        rawPoints = [start, { x: start.x, y: first.y }, first, { x: end.x, y: last.y }, end]
      } else {
        const prefix: Point[] = start.x !== first.x && start.y !== first.y ? [start, { x: first.x, y: start.y }] : [start]
        const suffix: Point[] = end.x !== last.x && end.y !== last.y ? [{ x: last.x, y: end.y }, end] : [end]
        rawPoints = [...prefix, ...wps, ...suffix]
      }
      const points = simplifyWaypoints(rawPoints)
      routes.set(link.id, turned(link, points))
      continue
    }
    if (orthogonalStyle && (link.manual?.from || link.manual?.to)) {
      const start = attachToOutline(from, a)
      const end = attachToOutline(to, b)
      // turnOut assumes opposing facing sides; also verify the lane clears both endpoint blocks.
      const facing = end.side === opposite(start.side)
      const turn = facing ? turnOut(start, end) : undefined
      const turnedCorners = turn ? turn.corners(clamp(turn.stretch.at, turn.stretch.room[0], turn.stretch.room[1])) : null
      const useTurn = turnedCorners !== null && pathClearsBoxes(turnedCorners, [from, to])
      routes.set(link.id, turned(link, useTurn ? turnedCorners : orthogonalPath(start, end, from, to)))
      continue
    }
    const turn = orthogonalStyle ? turnOut(attachToOutline(from, a), attachToOutline(to, b)) : undefined
    if (turn) bending.push({ link, turn })
    else {
      const ends = [attachToOutline(from, a, link.line === 'curved' ? undefined : b), attachToOutline(to, b, link.line === 'curved' ? undefined : a)] as const
      const points = ends.map(bare)
      if (link.line === 'curved') curvedControls.set(link.id, curveControls(...ends))
      routes.set(link.id, { d: link.line === 'curved' ? curve(...ends) : trace(points, 0), points, label: null, lines: [], whole: true, badge: null })
    }
  }
  intoLanes(bending.map(({ turn }) => turn.stretch))
  for (const { link, turn } of bending) {
    routes.set(link.id, turned(link, turn.corners(clamp(turn.stretch.at, turn.stretch.room[0], turn.stretch.room[1]))))
  }

  // A line that runs through a block it does not join goes round it, where there is a clear way.
  const ways = routeAround(shapes, live, routes)
  for (const { link, from, to } of live) {
    const way = ways.get(link.id)
    if (way) routes.set(link.id, turned(link, [attachToOutline(from, way.a), ...way.corners, attachToOutline(to, way.b)]))
  }

  // The words go on last, each keeping clear of the blocks, of the lines and of the words already placed. The badge of a
  // connection's questions goes with its words, as one box, so the two keep clear of everything together.
  const allBlocks = shapes.filter((shape) => !shape.group).map(({ x, y, w, h }) => ({ x, y, w, h }))
  // The 20px badge and its 2px ring extend up to 11px past each edge. Reserve both
  // strips outside the block so a label cannot slide under the top or side of the badge.
  const badgeCorners = shapes.flatMap((shape) => {
    if (shape.group || shape.note) return []
    const corners: Rect[] = []
    const y = shape.y - 11
    if (shape.counted) {
      const right = shape.x + shape.w
      corners.push({ x: right - 13, y, w: 24, h: 11 }, { x: right, y, w: 11, h: 24 })
    }
    if (shape.unproven || shape.untyped) {
      const x = shape.x - 11
      corners.push({ x, y, w: 24, h: 11 }, { x, y, w: 11, h: 24 })
    }
    return corners
  })
  const lines = [...routes].flatMap(([id, route]) => pieces(route.points).map(([from, to]) => ({ id, ...thin(from, to) })))
  const allPlaced: Rect[] = []
  // Place manually positioned labels first so automatic labels route around them.
  const orderedLive = [...live].toSorted((a, b) => Number(b.link.manual?.labelAt !== undefined) - Number(a.link.manual?.labelAt !== undefined))
  for (const { link, from, to } of orderedLive) {
    const route = routes.get(link.id)!
    // The evidence prompt and the question badge each need their own hit area.
    const promptWidth = link.unknown ? 24 : 0
    const assumptionWidth = link.assumed ? textWidth('assumed', WORDS.size) + WORDS.padding : 0
    const extraHeight = link.assumed && link.label ? WORDS.height : 0
    const words = Math.max(assumptionWidth, link.label === '' ? 0 : textWidth(link.label, WORDS.size) + WORDS.padding)
    // The badge keeps a little from the words; with none, it is the whole box.
    const withBadge = promptWidth + (link.badge ? BADGE.size + (words > 0 || promptWidth ? BADGE.gap : 0) : 0)
    if (words + withBadge === 0) continue
    // Only what is within the words' own width of the line, to its left or right, can be in their way, wherever they are put.
    const across = route.points.map((point) => point.x)
    const room = words + withBadge + WORDS.fromArrow
    const [left, right] = [Math.min(...across) - room, Math.max(...across) + room]
    const level = (box: Rect) => box.x < right && box.x + box.w > left
    const others = lines.filter((line) => line.id !== link.id && level(line))
    const blocks = [...allBlocks, ...badgeCorners].filter(level)
    const badges = badgeCorners.filter(level)
    const placed = allPlaced.filter(level)
    let at: { box: Rect; clear: boolean }
    let set: string[] = [link.label]
    let whole = true
    if (link.manual?.labelAt !== undefined && route.points.length >= 2) {
      const boxW = words + withBadge
      const boxH = WORDS.height + extraHeight
      const bezier = curvedControls.get(link.id)
      const center = bezier ? sampleCubic(bezier, link.manual.labelAt) : pointAlongPolyline(route.points, link.manual.labelAt)
      at = { box: { x: center.x - boxW / 2, y: center.y - boxH / 2, w: boxW, h: boxH }, clear: true }
    } else {
      // On one line, where there is a clear place for them, or where the longest stretch of the line, running between the
      // blocks at its two ends, holds them: a word may then go half the padding under a block, which is as far as it reads.
      // Where the stretch does not hold them, they are set on lines no wider than it has room for, so that they do not go
      // under a block.
      const stretch = sidewaysStretch(route)
      // The words that do not fit the longest stretch are folded onto lines no wider than it (below);
      // only where they already fit can their box step over a block it would stand on, since folding
      // keeps the words on their line where the room is tight.
      at = placeBox({ w: words + withBadge, h: WORDS.height + extraHeight }, route, blocks, placed, others, !(stretch > 0 && words + withBadge > stretch + WORDS.padding), badges)
      const sized = (lines: readonly string[]): Size => ({
        w: Math.max(assumptionWidth, Math.max(...lines.map(line => textWidth(line, WORDS.size))) + WORDS.padding) + withBadge,
        h: lines.length * WORDS.height + extraHeight,
      })
      // A steep segment may have no clear place for a single long line.
      // Try narrower boxes near the segment before accepting an overlap.
      // The SVG title keeps the complete text if three lines are insufficient.
      if (link.label && stretch === 0 && !at.clear) {
        for (const em of [18, 12, 8, 5]) {
          const width = em * WORDS.size
          if (width >= words - WORDS.padding) continue
          const folded = wrapWholeWords(link.label, WORDS.size, width, WORDS.mostLines)
          const candidate = placeBox(sized(folded.lines), route, blocks, placed, others, false, badges)
          if (!candidate.clear) continue
          at = candidate
          set = folded.lines
          whole = folded.whole
          break
        }
      }
      if (link.label && stretch > 0 && !at.clear && words + withBadge > stretch + WORDS.padding) {
        const fold = (room: number) => wrapWholeWords(link.label, WORDS.size, room, WORDS.mostLines)
        // As wide as leaves them as far from the blocks as words are kept where there is the room; and, where a word is then
        // too wide for its line, as near as the blocks themselves.
        const far = fold(stretch - 2 * (WORDS.fromBlock + WORDS.padding / 2) - withBadge)
        const near = far.whole ? far : fold(stretch - withBadge)
        if (near.whole) {
          at = placeBox(sized(near.lines), route, blocks, placed, others, false, badges)
          set = near.lines
        } else {
          // No whole word for the gap. Before any is left out, the words stand over the two blocks the line joins, above them
          // or under, as they are or on the lines that leave the least out.
          const ends: [Shape, Shape] = [from, to]
          const asTheyAre = overTheBlocks(sized([link.label]), route, ends, blocks, placed, others)
          const onLines = asTheyAre ? null : overTheBlocks(sized(near.lines), route, ends, blocks, placed, others)
          if (asTheyAre || onLines) {
            at = { box: asTheyAre ?? onLines!, clear: true }
            if (!asTheyAre) {
              set = near.lines
              whole = near.whole
            }
          } else {
            at = placeBox(sized(near.lines), route, blocks, placed, others, false, badges)
            set = near.lines
            whole = near.whole
          }
        }
      }
    }
    route.label = words + promptWidth === 0 ? null : { ...at.box, w: at.box.w - withBadge, h: at.box.h - extraHeight }
    route.lines = set
    route.whole = whole
    // The badge stands level with the middle of the words, be they on one line or more.
    route.badge = link.badge ? { x: at.box.x + at.box.w - BADGE.size, y: at.box.y + (at.box.h - BADGE.size) / 2, w: BADGE.size, h: BADGE.size } : null
    allPlaced.push(at.box)
  }
  return routes
}

/** Evaluates a cubic Bézier curve at parameter `t` in `[0, 1]`. */
function sampleCubic([p0, p1, p2, p3]: readonly [Point, Point, Point, Point], t: number): Point {
  const u = clamp(t, 0, 1)
  const inv = 1 - u
  return {
    x: inv * inv * inv * p0.x + 3 * inv * inv * u * p1.x + 3 * inv * u * u * p2.x + u * u * u * p3.x,
    y: inv * inv * inv * p0.y + 3 * inv * inv * u * p1.y + 3 * inv * u * u * p2.y + u * u * u * p3.y,
  }
}

/**
 * Every connection's line in a diagram, with its blocks and groups as the connections see them.
 * The connections in `asked` carry the badge of their open questions.
 */
export function routesOf(model: Model, asked: ReadonlySet<string> = new Set(), packs?: readonly PackManifest[], showEvidence = false): Map<string, Route> {
  return routeLinks(
    model.nodes.map((node) => ({
      id: node.id,
      ...shapeBoxOf(model, node, packs),
      group: isGroup(node),
      note: isNote(node),
      counted: asked.has(node.id),
      unproven: showEvidence && !isGroup(node) && !isNote(node) && nodeFactState(node, packs ?? []).unknown,
      untyped: packs !== undefined && !isGroup(node) && !isNote(node) && paletteEntry(packs, node.type) === undefined,
    })),
    model.edges.map((edge) => {
      const fact = showEvidence ? edgeFactState(edge) : undefined
      const manual = model.edgeLayout?.[edge.id]
      return {
        id: edge.id,
        from: edge.from,
        to: edge.to,
        line: lineOf(edge),
        label: wordsOf(edge),
        badge: asked.has(edge.id),
        assumed: fact?.assumed,
        unknown: fact?.unknown,
        ...(manual ? { manual } : {}),
      }
    }),
  )
}

/**
 * The x reach of each connection's question badge that may stand where a block's bottom-edge mark
 * hangs, as distances from that block's right edge, from the badge's left edge to its right. The
 * mark that hangs on the bottom edge steps aside for these, so it does not stand on the badge
 * that a connection's questions carry (PR #444 review). A badge is one of these when it lies
 * over the block, and within the band the mark is drawn in at any scale: its top stays
 * MARK_DRAWN_TOP above the bottom edge whatever the scale, and below that the mark hangs at most
 * a drawn mark's width by the greatest scale the block allows.
 */
export type BadgeReach = { left: number; right: number }

/** How far above the bottom edge the drawn mark's top edge stays, whatever its scale (tools.css). */
const MARK_DRAWN_TOP = 11
/** How wide the mark is drawn at 100%, in canvas units (markSize.ts). */
const MARK_DRAWN_SPAN = 20

export function badgeReachesOf(model: Model, routes: ReadonlyMap<string, Route>): Map<string, BadgeReach[]> {
  const blocks = model.nodes
    .filter((node) => !isGroup(node))
    .map((node) => ({ id: node.id, ...rectOf(model, node.id) }))
  const out = new Map<string, BadgeReach[]>()
  for (const route of routes.values()) {
    const badge = route.badge
    if (!badge) continue
    for (const block of blocks) {
      const mostScale = Math.min(block.w, block.h) * 2 / 5 / MARK_DRAWN_SPAN
      // The band the mark is drawn in, from its pinned top to its hang at the greatest scale.
      const bandTop = block.y + block.h - MARK_DRAWN_TOP
      const bandBottom = bandTop + MARK_DRAWN_SPAN * mostScale
      if (
        badge.y < bandBottom &&
        badge.y + BADGE.size > bandTop &&
        badge.x < block.x + block.w &&
        badge.x + BADGE.size > block.x
      ) {
        const list = out.get(block.id) ?? []
        list.push({ left: block.x + block.w - badge.x - BADGE.size, right: block.x + block.w - badge.x })
        out.set(block.id, list)
      }
    }
  }
  return out
}

/**
 * The line that follows the pointer while a connection is being drawn. It leaves its block the
 * way a finished connection does, but does not go round the blocks in its way until it is let go.
 */
export function linkInProgress(shape: Box & Pick<Shape, 'shape'>, towards: Point): string {
  const a = port(shape, { x: towards.x, y: towards.y, w: 0, h: 0 })
  const b: Anchor = { ...towards, side: opposite(a.side) }
  const turn = turnOut(attachToOutline(shape, a), b)
  if (!turn) return trace([attachToOutline(shape, a, b), b], 0)
  return trace(turn.corners(clamp(turn.stretch.at, turn.stretch.room[0], turn.stretch.room[1])), RADIUS)
}

