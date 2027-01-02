import type { Model } from '../model/types.ts'
import { nothingTravels } from '../model/connections.ts'
import { dot, path, rect, text } from './illustrate/art.ts'

// An orthographic camera looking down on a grid. World coordinates never
// become editor coordinates. Only block names are interpolated as XML text.
export function reviewScene(model: Model) {
  const nodes = model.nodes.filter(n => n.type !== 'note' && n.type !== 'group')
  if (!nodes.length || nodes.length > 12) return
  // Imported files can reference notes. The server removes them before projection.
  const notes = new Set(model.nodes.filter(n => n.type === 'note').map(n => n.id))
  const links = model.edges.filter(e => !notes.has(e.from) && !notes.has(e.to))
  const columns = Math.min(nodes.length, Math.ceil(Math.sqrt(nodes.length * 1.45)))
  const rows = Math.ceil(nodes.length / columns)
  const cells = nodes.map((node, i) => {
    const row = Math.floor(i / columns)
    const count = Math.min(columns, nodes.length - row * columns)
    return { node, x: i % columns - (count - 1) / 2, y: row - (rows - 1) / 2 }
  })
  const ids = new Set(nodes.map(n => n.id))
  // A group endpoint or self-loop cannot be represented by a straight route.
  if (links.length > 24 || links.some(e => !ids.has(e.from) || !ids.has(e.to) || e.from === e.to)) return

  // A connection that would run under an intermediate block bends around it, so a direct
  // dependency never reads as a chain of two. Arcs live in world coordinates, which the
  // orthographic projection maps exactly, and the moving dot follows the same curve.
  const place = new Map(cells.map(c => [c.node.id, c]))
  const routes = links.map(edge => {
    const a = place.get(edge.from)!, b = place.get(edge.to)!
    const dx = b.x - a.x, dy = b.y - a.y
    const span = Math.hypot(dx, dy)
    const nx = -dy / span, ny = dx / span
    let side = 0, depth = 0, near = Infinity
    for (const c of cells) {
      if (c === a || c === b) continue
      const t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / (span * span)
      if (t <= 0 || t >= 1) continue
      const d = (c.x - a.x) * nx + (c.y - a.y) * ny
      if (Math.abs(d) >= 0.32) continue
      const s = Math.sign(d) || (ny > 0 ? -1 : 1)
      const mid = Math.abs(t - 0.5)
      if (side === 0 || mid < near) { near = mid; side = s }
      if (Math.sign(d) === side) depth = Math.max(depth, Math.abs(d))
    }
    if (!side) return undefined
    // The quadratic's midpoint sits lift/2 off the chord: the block half-width (0.22), a
    // margin, and the depth of any same-side block the bend must also clear.
    const lift = 2 * (0.32 + depth)
    return { x: (a.x + b.x) / 2 + nx * side * lift, y: (a.y + b.y) / 2 + ny * side * lift }
  })

  function frame(angle: number, phase: number, focus = -1) {
    const c = Math.cos(angle), s = Math.sin(angle)
    const size = Math.min(244, 760 / (Math.abs(c) * (columns - 1) + Math.abs(s) * (rows - 1)),
      360 / (0.68 * (Math.abs(s) * (columns - 1) + Math.abs(c) * (rows - 1))))
    const project = (x: number, y: number, z = 0) =>
      [480 + (x * c - y * s) * size, 278 + (y * c + x * s) * size * 0.68 - z] as const
    const points = cells.map(({ node, x, y }, i) => ({ node, i, x, y, p: project(x, y) }))
    const byId = new Map(points.map(p => [p.node.id, p]))
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" font-family="DejaVu Sans, sans-serif">' +
      rect(0, 0, 960, 540, 0, '#0b162a')
    for (let i = -8; i <= 8; i++) {
      for (const k of [0, 1]) {
        const line = (v: number) => k ? project(i / 2, v) : project(v, i / 2)
        svg += path('M' + line(-5) + 'L' + line(5), 'none', '#192d45', 1)
      }
    }
    for (const [i, edge] of links.entries()) {
      const a = byId.get(edge.from)!.p, b = byId.get(edge.to)!.p
      const bend = routes[i] ? project(routes[i]!.x, routes[i]!.y) : undefined
      const at = (t: number): [number, number] => {
        if (!bend) return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        const u = 1 - t
        return [u * u * a[0] + 2 * u * t * bend[0] + t * t * b[0], u * u * a[1] + 2 * u * t * bend[1] + t * t * b[1]]
      }
      let d = 'M' + a
      for (let k = 1; k <= (bend ? 16 : 1); k++) d += 'L' + at(k / (bend ? 16 : 1))
      const still = nothingTravels(edge)
      svg += path(d, 'none', '#183c56', 11) + path(d, 'none', still ? '#8294af' : '#36ccdf', 3)
      if (!still) {
        const [x, y] = at(phase)
        svg += '<g opacity=".28">' + dot(x, y, 14, '#44eeff') + '</g>' + dot(x, y, 6, '#f3ffff')
      }
    }
    for (const { node, x, y, p, i } of points.sort((a, b) => a.p[1] - b.p[1])) {
      const selected = focus === i
      const radius = Math.min(42, size * 0.22)
      const cube = (width: number, bottom: number, height: number, colours: string[]) => {
        const r = width / size
        const corners = [[-r,-r],[r,-r],[r,r],[-r,r]] as const
        const face = (z: number) => corners.map(([dx,dy]) => project(x + dx, y + dy, z))
        const base = face(bottom), top = face(bottom + height)
        let faces = ''
        for (let j = 0; j < 4; j++) {
          const next = (j + 1) % 4
          if (base[j]![0] > base[next]![0]) faces += path('M' + [base[j],base[next],top[next],top[j]].join('L') + 'Z', colours[j % 2]!)
        }
        return faces + path('M' + top.join('L') + 'Z', colours[2]!)
      }
      svg += cube(radius, 0, 9, ['#28456a','#345983',selected ? '#ffc55c' : '#48729a'])
      const queue = /queue|topic|stream/.test(node.type)
      const store = /database|storage|cache|store/.test(node.type)
      for (let layer = 0; layer < 3; layer++) {
        const z = 12 + 12 * layer
        if (store) {
          const ellipse = (h: number, fill: string) => `<ellipse cx="${p[0]}" cy="${p[1]-h}" rx="${radius*.74}" ry="10" fill="${fill}"/>`
          svg += ellipse(z, '#03888e') + rect(p[0]-radius*.74,p[1]-z-10,radius*1.48,10,0,'#03888e') + ellipse(z+10,'#7cf4da')
        } else if (queue) {
          svg += cube(radius * .64, z, 7, ['#bb622e','#ef9145','#ffda8e'])
        } else {
          svg += cube(radius * .64, z, 10, ['#435ad1','#637eee','#becfff'])
          const light = project(x + Math.sign(s) * radius * .64 / size, y + Math.sign(c) * radius * .64 / size, z + 5)
          svg += dot(light[0], light[1], 2.2, '#88fff0')
        }
      }
    }
    for (const { node, i, p } of points) {
      const name = Array.from(node.name)
      const word = name.length > 16 ? name.slice(0, 15).join('') + '…' : node.name
      const w = Math.min(198, 24 + 12 * Math.min(name.length, 16))
      svg += rect(p[0]-w/2,p[1]+32,w,30,8,'#102039',i === focus ? '#ffc55c' : '#3c5675') +
        text(p[0],p[1]+53,word,17,'#f0f6ff')
    }
    return svg + text(25, 32, 'SRUJA   /   CONNECTIONS', 15, '#90e7eb', 'start') +
      text(935, 32, 'Illustration only', 15, '#c4d5ed', 'end') + '</svg>'
  }
  return { nodes, links, frame }
}
