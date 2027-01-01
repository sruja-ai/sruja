import { routesOf } from '../canvas/routing.ts'
import { boundsOf, type Rect } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { drawnBoxOf } from './drawnBox.ts'
import { coloursOf } from './exportFile.ts'
import { svgLayers } from './exportSvgPicture.ts'
import type { RevisionRow } from './revisionDiff.ts'

const inks = { added: '#047857', removed: '#be123c', changed: '#1d4ed8' }
const dash = { added: '', removed: '8 4', changed: '2 3' }

// Reuse the exporter for routing, shapes, labels and escaping. Only generated SVG
// identifiers and fixed palette values enter the style rules, never diagram text.
export function revisionPicture(model: Model, rows: RevisionRow[]) {
  const packs = packsOfModel(model)
  const nodes = new Map(model.nodes.map(node => [node.id, node]))
  const changes = new Map(rows.map(row => [row.kind + ':' + row.id, row]))
  const styles: string[] = []
  const layers = svgLayers(model, packs, { look: 'light', scale: 1 }, coloursOf('light'), undefined, {
    decorate(part) {
      const row = changes.get((part.kind === 'link' ? 'connection:' : 'block:') + part.id)
      if (!row) return ''
      const ink = inks[row.change]
      if (part.kind === 'link') {
        styles.push('#' + part.pathId + '{stroke:' + ink + ';stroke-width:3;vector-effect:non-scaling-stroke}')
        return ''
      }
      const { x, y, w, h } = drawnBoxOf(model, nodes.get(part.id)!, packs)
      const pattern = dash[row.change] ? ' stroke-dasharray="' + dash[row.change] + '"' : ''
      return `<rect x="${x-5}" y="${y-5}" width="${w+10}" height="${h+10}" rx="10" stroke="${ink}" stroke-width="3" fill="${ink}" fill-opacity=".07" vector-effect="non-scaling-stroke"${pattern}/>`
    },
  })
  const frame = { x: layers.left, y: layers.top, w: layers.width, h: layers.total }
  function locate(row: RevisionRow) {
    const edge = row.kind === 'connection' && model.edges.find(item => item.id === row.id)
    if (row.kind === 'connection' && !edge) return
    const boxes = (edge ? [edge.from, edge.to] : [row.id]).flatMap(id => {
      const node = nodes.get(id)
      return node ? [drawnBoxOf(model, node, packs)] : []
    })
    if (edge) {
      const route = routesOf(model, undefined, packs).get(edge.id)
      if (route) {
        const points = route.points.map(point => ({ ...point, w: 0, h: 0 }))
        return boundsOf([...boxes, ...points, ...(route.label ? [route.label] : [])])
      }
    }
    return boundsOf(boxes)
  }
  function source({ x, y, w, h }: Rect) {
    const open = layers.open.replace(/viewBox="[^"]+" width="[^"]+" height="[^"]+"/,
      `viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"`)
    const svg = [open, layers.defs, '<style>', ...styles, '</style>', layers.body, '</svg>'].join('\n')
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }
  return { frame, locate, source }
}

// Use a common scale and origin so a removed item leaves a visible gap.
// When focusing a move, center each view on the item at its own position.
export function revisionViews(before: ReturnType<typeof revisionPicture>, after: ReturnType<typeof revisionPicture>, row?: RevisionRow) {
  const full = boundsOf([before.frame, after.frame])!
  const left = row && before.locate(row)
  const right = row && after.locate(row)
  const w = Math.max(360, left?.w ?? 0, right?.w ?? 0) + 96
  const h = Math.max(140, w * 0.45, left?.h ?? 0, right?.h ?? 0) + 96
  function focus(box?: Rect) {
    return box ? { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h } : full
  }
  return [before.source(focus(left ?? right)), after.source(focus(right ?? left))] as const
}
