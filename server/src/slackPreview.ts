import { createRequire } from 'node:module'
import { Resvg } from '@resvg/resvg-js'

const font = createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')
type Box = { x: number; y: number; w: number; h: number }
type Block = Box & { name: string; group: boolean }

// The first diagram is the published entry point. Never draw note text, evidence,
// linked diagrams, custom SVG, URLs from properties or any browser-supplied image.
export function previewSvg(json: string): string | undefined {
  const stored = JSON.parse(json)
  const model = Array.isArray(stored.diagrams) && !Array.isArray(stored.nodes) ? stored.diagrams[0].model : stored
  if (model.version !== 1 || !Array.isArray(model.nodes) || !Array.isArray(model.edges) ||
    model.nodes.length > 100 || model.edges.length > 200) return
  const blocks = new Map<string, Block>()
  for (const node of model.nodes) {
    if (node.type === 'note') continue
    if (typeof node.id !== 'string' || typeof node.name !== 'string' || blocks.has(node.id)) return
    const box = model.layout?.[node.id]
    if (!box) return
    const { x, y, w, h } = box
    if (![x, y, w, h].every(n => Number.isFinite(n) && Math.abs(n) <= 100000) || w < 20 || h < 16) return
    // Published files put groups before their children. As in absoluteOf, add
    // every ancestor offset. An unresolved parent (including a cycle) is unsafe to draw.
    const parent = node.parent === undefined ? undefined : blocks.get(node.parent)
    if (node.parent !== undefined && !parent?.group) return
    blocks.set(node.id, {
      x: x + (parent?.x ?? 0), y: y + (parent?.y ?? 0), w, h,
      group: node.type === 'group', name: node.name,
    })
  }
  if (!blocks.size) return
  const all = [...blocks.values()]
  const x = Math.min(...all.map(b => b.x)) - 24
  const y = Math.min(...all.map(b => b.y)) - 24
  const width = Math.max(...all.map(b => b.x + b.w)) - x + 24
  const height = Math.max(...all.map(b => b.y + b.h)) - y + 24
  const scale = Math.min(3, 1440 / width, 1080 / height)
  if (scale < 0.6) return
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="${x} ${y} ${width} ${height}">`,
    '<defs><marker id="tip" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#16677b"/></marker></defs>']
  function draw(b: Block) {
    const size = Math.min(20, b.h / 2, b.w / 4)
    const limit = Math.floor((b.w - 12) / (size * 0.68))
    const name = b.name.length > limit ? b.name.slice(0, limit - 1) + '…' : b.name
    const label = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    svg.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="${b.group ? '#eaf3f7' : '#fff'}" stroke="#16677b" stroke-width="2"/>`,
      `<text x="${b.x + b.w / 2}" y="${b.y + (b.group ? size + 3 : b.h / 2 + size / 3)}" font-family="DejaVu Sans" font-size="${size}" fill="#12263b" text-anchor="middle">${label}</text>`)
  }
  for (const b of all) if (b.group) draw(b)
  for (const edge of model.edges) {
    const a = blocks.get(edge.from)
    const b = blocks.get(edge.to)
    if (!a || !b) continue
    const dx = b.x + b.w / 2 - (a.x + a.w / 2)
    const dy = b.y + b.h / 2 - (a.y + a.h / 2)
    if (!dx && !dy) continue
    const inset = 0.5 / Math.max(Math.abs(dx) / b.w, Math.abs(dy) / b.h)
    svg.push(`<path d="M${a.x + a.w / 2} ${a.y + a.h / 2} l${dx * (1 - inset)} ${dy * (1 - inset)}" stroke="#16677b" stroke-width="3" marker-end="url(#tip)"/>`)
  }
  for (const b of all) if (!b.group) draw(b)
  return svg.join('') + '</svg>'
}

export function previewPng(json: string) {
  const svg = previewSvg(json)
  if (!svg) return
  return new Resvg(svg, { background: '#f8fafc', font: { loadSystemFonts: false, fontFiles: [font] } }).render().asPng()
}

// Keep pixel buffers bounded across concurrent Cloud Run requests. A busy
// instance can still deliver a link immediately, without queuing private data.
let active = 0
export async function uploadPreview(json: string, upload: (png: Uint8Array) => Promise<string | undefined>) {
  if (active >= 2) return
  active++
  try {
    const png = previewPng(json)
    if (png) return await upload(png)
  } finally {
    active--
  }
}
