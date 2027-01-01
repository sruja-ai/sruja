import { nothingTravels } from '../../model/connections.ts'
import { isGroup } from '../../model/groups.ts'
import { isNote } from '../../model/notes.ts'
import { TRAVEL_MS, type Travel } from '../../model/playback.ts'
import { timelineOf, TRAVEL_CURVES, EXPORT_MAX_MS, PLAYER_HOLD_FLOOR_MS } from '../../model/scenarioTimeline.ts'
import type { Flow, Model, ModelNode, ModelEdge } from '../../model/types.ts'
import { actor, amber, blue, dot, g, green, ink, path, rect, short, text } from './art.ts'
import { clock, picture } from './frame.ts'

type Point = { x: number; y: number }
type Link = { edge: ModelEdge; d: string }
type Stage = { height: number; scale: number; links: Link[]; blocks: string }
export const visibleBlocks = (model: Model) => model.nodes.filter((n) => !isGroup(n) && !isNote(n))

// Project a square grid onto the isometric floor. Preserve the canvas reading
// order where possible, but give every block its own cell, even on top of a peer.
function arrange(nodes: ModelNode[], edges: ModelEdge[], down: ReadonlySet<string> = new Set()): Stage {
  const positions = new Map<string, Point>()
  const wide = nodes.length > 3
  const cols = Math.ceil(Math.sqrt(nodes.length))
  const rows = Math.ceil(nodes.length / cols)
  const scale = wide ? 1000 / (300 + (cols + rows - 2) * 230) : 1
  const height = wide ? Math.ceil(228 + (210 + (cols + rows - 2) * 120) * scale) : 560
  const blocks = nodes
    .map((node, i) => {
      const row = Math.floor(i / cols),
        col = i % cols
      const x = wide
        ? 500 / scale + (col - row - (cols - rows) / 2) * 230
        : 500 + (i - (nodes.length - 1) / 2) * (nodes.length === 2 ? 480 : 345)
      const y = wide ? 84 / scale + 152 + (row + col) * 120 : 330 - (nodes.length === 1 ? 42 : i % 2 ? 106 : 0)
      positions.set(node.id, { x, y: y - 45 })
      return g(x, y, actor(node) + (down.has(node.id) ? g(74, -107, dot(0, 0, 20, amber) + text(0, 8, '×', 26, 'white')) : ''))
    })
    .join('')
  const links: Link[] = []
  for (const edge of edges) {
    const a = positions.get(edge.from),
      b = positions.get(edge.to)
    if (!a || !b) continue
    const dx = b.x - a.x,
      dy = b.y - a.y
    let d: string
    if (a === b) d = `M${a.x + 65} ${a.y - 25}c116 -110 116 70 30 30`
    else {
      // Leave room for arrowheads on both sides of the raised plinths.
      const gap = Math.min(78 / Math.abs(dx), 108 / Math.abs(dy))
      const start = `M${a.x + dx * gap} ${a.y + dy * gap}`
      const end = `${b.x - dx * gap} ${b.y - dy * gap}`
      // Bend long diagonals around intervening blocks.
      if ((Math.abs(dx) > 450 && Math.abs(dy) >= 240) || (Math.abs(dy) > 240 && dx === 0) || (Math.abs(dx) > 480 && dy === 0)) {
        const bend = dy === 0 ? 0 : Math.sign(dy) * 155
        d = `${start}Q${(a.x + b.x) / 2 + bend} ${(a.y + b.y) / 2 + (dy === 0 ? 115 : 0)} ${end}`
      } else d = start + 'L' + end
    }
    links.push({ edge, d })
  }
  return { height, scale, links, blocks }
}

function projected(stage: Stage, content: string) {
  return `<g transform="scale(${stage.scale})">${content}</g>`
}

function drawing(stage: Stage) {
  return (
    stage.links.map(({ d }) => `<path d="${d}" fill="none" stroke="#7589b2" stroke-width="3" marker-end="url(#arrow)"/>`).join('') +
    stage.blocks
  )
}
const arrow =
  '<defs><marker id="arrow" viewBox="0 0 10 10" markerWidth="4" markerHeight="4" refX="9" refY="5" orient="auto"><path d="M0 0L10 5 0 10Z" fill="#506796"/></marker></defs>'

/** Display only the names and connections in the selected view. Do not serialize
 * the editor model, its notes, custom SVG, metadata or review evidence. */
export function illustrateDiagram(model: Model, home: string, title: string, flow?: Flow, animate = true) {
  const all = visibleBlocks(model)
  if (!all.length) return
  const timeline = flow ? timelineOf(model, home, flow, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: EXPORT_MAX_MS, finalHoldMs: 0 }) : null
  if (timeline?.trimmed || timeline?.elsewhere || (timeline && !timeline.steps.length)) return
  const duration = timeline ? timeline.totalMs / 1000 : 4
  const { motion, show } = clock(duration)
  const byId = new Map(all.map((n) => [n.id, n]))
  const selected = timeline ? new Set(timeline.steps.flatMap(({ frame }) => [...frame.lit, ...frame.down])) : null
  const nodes = selected?.size ? Array.from(selected).flatMap((id) => byId.get(id) ?? []) : all
  if (!nodes.length) return
  const ordered =
    nodes.length > 3
      ? nodes.toSorted((a, b) => {
          const left = model.layout[a.id],
            right = model.layout[b.id]
          return (left?.y ?? 0) - (right?.y ?? 0) || (left?.x ?? 0) - (right?.x ?? 0)
        })
      : nodes
  const routes = arrange(ordered, model.edges)
  const name = flow?.name ?? title
  const overview = `${nodes.length} ${nodes.length === 1 ? 'block' : 'blocks'} · ${routes.links.length} ${routes.links.length === 1 ? 'connection' : 'connections'}`
  const description = [name, overview, ...nodes.map((n) => n.name), ...(timeline?.steps.map(({ frame }) => frame.caption) ?? [])].join('. ')
  const summary = timeline ? 'Scenario overview' : 'System overview'
  const bar = (height: number, heading: string, caption: string) =>
    rect(20, height - 142, 960, 120, 18, 'white', '#dde4ef') +
    text(40, height - 87, short(heading, 27, 965), 27, ink, 'start') +
    text(40, height - 51, short(caption, 21, 965), 21, ink, 'start', 500)
  const still = projected(routes, drawing(routes)) + bar(routes.height, summary, overview)
  if (!timeline) {
    const travel = routes.links.filter((l) => !nothingTravels(l.edge))
    const particles = travel
      .map(({ d }, i) =>
        motion(d, 0, duration, dot(0, 0, 10, 'white') + dot(0, 0, 7, blue), [
          [0, 0],
          [(i % 4) * 0.12 + 0.01, 0],
          [(i % 4) * 0.12 + 0.61, 1],
          [1, 1],
        ]),
      )
      .join('')
    return picture(
      name,
      description,
      routes.height,
      animate && travel.length ? duration : 0,
      arrow,
      still + projected(routes, particles),
      still,
    )
  }

  const scenes = timeline.steps.map(({ frame, startMs, holdMs, index }) => {
    const focus = new Set([...frame.lit, ...frame.down])
    const local = focus.size ? nodes.filter((n) => focus.has(n.id)) : nodes
    const moving = new Map(frame.travelling.map((t) => [t.edge, t]))
    const stage = arrange(local, moving.size ? model.edges.filter((e) => moving.has(e.id)) : model.edges, frame.down)
    const start = startMs / 1000,
      end = (startMs + holdMs) / 1000
    function travel(d: string, step: Travel) {
      const curve = TRAVEL_CURVES[step.back ? 'back' : step.kind]
      const color = step.back ? green : step.kind === 'call' ? blue : amber
      return (
        path(d, 'none', color, 4) +
        motion(d, start, Math.min(holdMs, TRAVEL_MS) / 1000, dot(0, 0, 11, 'white') + dot(0, 0, 8, color), curve.points)
      )
    }
    const packets = stage.links
      .map(({ d, edge }) => {
        const step = moving.get(edge.id)
        return step && !nothingTravels(edge) ? travel(d, step) : ''
      })
      .join('')
    const label = frame.step?.scene?.heading || frame.step?.type || name
    const scene = show(start, end, projected(stage, drawing(stage) + packets))
    return { scene, height: stage.height, start, end, label: `${index + 1} / ${timeline!.steps.length}   ${label}`, caption: frame.caption }
  })
  const height = Math.max(...scenes.map((s) => s.height))
  const moving = scenes.map((s) => g(0, (height - s.height) / 2, s.scene) + show(s.start, s.end, bar(height, s.label, s.caption))).join('')
  // An animated story can focus on two actors at a time even when the
  // reduced-motion overview has many rows. Fit that overview inside the frame.
  const scale = height / routes.height
  const fallback = scale < 1 ? `<g transform="translate(${500 * (1 - scale)} 0) scale(${scale})">${still}</g>` : still
  return picture(name, description, animate ? height : routes.height, animate ? duration : 0, arrow, moving, animate ? fallback : still)
}
