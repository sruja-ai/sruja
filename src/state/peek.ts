import type { Stop, StoredDiagram } from '../io/storage.ts'
import type { MapRow } from '../io/systemMap.ts'
import { factsOf, systemMapOf } from '../io/systemMap.ts'
import { aboutValueOf, resolveAbout } from '../model/about.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'

/*
 * What lies beneath a block, at a glance (spec 19, N.2b): how many levels are under its marker and
 * how many questions are still open there; and a peek card with a small picture of the diagram.
 */

/** How long the pointer must rest on a marker before the peek appears. */
export const PEEK_DELAY = 400

/** How long a touch must hold a marker still before the peek appears (spec 19, N.2b). */
export const LONG_PRESS = 500

/** The packs a diagram is drawn with, active for it alone — the view its question counts are read under. */
export const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/** How much is beneath the diagram a marker opens: its levels, its open questions and who owns it. */
export function beneathOf(diagrams: readonly StoredDiagram[], opensId: string): { levels: number; questions: number; name: string; level: MapRow['level']; blocks: number; owner: string } | null {
  const target = diagrams.find((diagram) => diagram.id === opensId)
  if (!target) return null
  // The tree is built from the system top, then the row for this diagram is the one asked about.
  const map = systemMapOf(diagrams, opensId, (diagram) => factsOf(diagram, packsOf))
  const row = map.root ? findRow(map.root, opensId) : null
  if (!row) return null
  return {
    levels: row.depthBelow,
    questions: row.questions,
    name: target.name,
    level: target.model.level,
    blocks: target.model.nodes.length,
    owner: ownersOf(target.model),
  }
}

/**
 * How many diagrams lie between the open one and the diagram `opensId` on the way in, whose stops stand outermost first:
 * one for the diagram the open one is the inside of, two for that one's own parent. Nothing where it is not on the way in.
 */
export function levelsAbove(trail: readonly Stop[], opensId: string): number {
  const at = trail.findIndex((stop) => stop.diagram === opensId)
  return at >= 0 ? trail.length - at : 0
}

/** The About owners a diagram's blocks answer to — their own, or what they inherit (roadmap #166) —
    in block order, once each; empty when none of its blocks has one (spec 19, N.5). */
function ownersOf(model: Model): string {
  const owners = new Set<string>()
  for (const node of model.nodes) {
    const owner = aboutValueOf(resolveAbout(model.nodes, model.about, node.id), 'owner')?.trim()
    if (owner) owners.add(owner)
  }
  return [...owners].join(', ')
}

function findRow(row: MapRow, id: string): MapRow | null {
  if (row.id === id) return row
  for (const child of row.children) {
    const found = findRow(child, id)
    if (found) return found
  }
  return null
}

/**
 * A small picture of a diagram, drawn from the model as it is kept: blocks as boxes on the canvas
 * they sit on, so the card matches the diagram without a screenshot. Cached by the caller until
 * that diagram changes.
 */
export function pictureOf(model: Model, width = 160, height = 100): string {
  const nodes = model.nodes.filter((node) => model.layout[node.id] !== undefined)
  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="none"/></svg>`
  }
  const boxes = nodes.map((node) => {
    const box = model.layout[node.id]!
    return { x: box.x, y: box.y, w: box.w, h: box.h }
  })
  const minX = Math.min(...boxes.map((box) => box.x))
  const minY = Math.min(...boxes.map((box) => box.y))
  const maxX = Math.max(...boxes.map((box) => box.x + box.w))
  const maxY = Math.max(...boxes.map((box) => box.y + box.h))
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const scale = Math.min(width / spanX, height / spanY, 1)
  const padX = (width - spanX * scale) / 2
  const padY = (height - spanY * scale) / 2
  const rects = boxes
    .map((box) => {
      const x = padX + (box.x - minX) * scale
      const y = padY + (box.y - minY) * scale
      const w = Math.max(2, box.w * scale)
      const h = Math.max(2, box.h * scale)
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="currentColor" opacity="0.35"/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${rects}</svg>`
}
