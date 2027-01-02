import type { PublicDiagram } from '../../src/io/publicDiagramFormat.ts'
import { callOf, describeConnection } from '../../src/model/connections.ts'

/*
 * Accessible HTML helpers for public showcase pages: escaped HTML, short UTC
 * dates, social descriptions with block/connection counts, SVG dimensions for
 * CSS zoom scaling, and an expandable HTML <details> diagram outline built
 * strictly from the validated `PublicDiagram`.
 */

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Formats an ISO timestamp as a short UTC date like "2 Jan 2027", or returns "" when unparseable. */
export function formatShortUtcDate(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** Builds a helpful meta / Open Graph description including block and connection counts and the copy benefit. */
export function buildShowcaseDescription(title: string, author: string, diagram: PublicDiagram | null): string {
  if (diagram === null) {
    return author
      ? `${title} — preview card shared by ${author} on Sruja. The diagram copy is not currently available.`
      : `${title} — preview card on Sruja. The diagram copy is not currently available.`
  }
  const counts = `${pluralize(diagram.nodes.length, 'block')}, ${pluralize(diagram.edges.length, 'connection')}`
  return author
    ? `${title} — ${counts}. Shared by ${author} on Sruja. Open an editable copy with no sign-in.`
    : `${title} — ${counts} on Sruja. Open an editable copy with no sign-in.`
}

/** Extracts intrinsic SVG width/height numbers from the root `<svg>` element for CSS 150% scaling. */
export function extractSvgSize(svg: string): { width: number; height: number } | null {
  const openTag = /^<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!openTag) return null
  const widthMatch = /\bwidth="([\d.]+)"/i.exec(openTag)
  const heightMatch = /\bheight="([\d.]+)"/i.exec(openTag)
  const width = widthMatch ? Number(widthMatch[1]) : Number.NaN
  const height = heightMatch ? Number(heightMatch[1]) : Number.NaN
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

const bdi = (text: string): string => `<bdi>${escapeHtml(text)}</bdi>`

/** Builds an expandable, screen-reader friendly HTML outline outside the SVG from a validated `PublicDiagram`. */
export function renderDiagramOutline(diagram: PublicDiagram): string {
  const nodeById = new Map(diagram.nodes.map((node) => [node.id, node]))
  const layerById = new Map((diagram.layers ?? []).map((layer) => [layer.id, layer]))

  const blockItems = diagram.nodes.map((node) => {
    const contextParts: string[] = [escapeHtml(node.type)]
    const parent = node.parent ? nodeById.get(node.parent) : undefined
    if (parent) contextParts.push(`inside ${bdi(parent.name)}`)
    const layer = node.layer ? layerById.get(node.layer) : undefined
    if (layer) contextParts.push(`layer: ${bdi(layer.name)}`)
    return `<li><strong>${bdi(node.name)}</strong> <span class="outline-meta">(${contextParts.join(', ')})</span></li>`
  })

  const edgeItems = diagram.edges.map((edge) => {
    const fromName = nodeById.get(edge.from)?.name ?? edge.from
    const toName = nodeById.get(edge.to)?.name ?? edge.to
    const timing = callOf(edge)
    const meaning = describeConnection(edge, fromName, toName)
    const labelPart = edge.label && edge.label.trim() !== '' ? ` · “${bdi(edge.label.trim())}”` : ''
    // Wrap each endpoint and label in <bdi>, and set dir="ltr" on the English summary sentence so RTL names do not flip it.
    return `<li><strong dir="ltr">${bdi(fromName)} &rarr; ${bdi(toName)}</strong>${labelPart} <span class="outline-meta">(<bdi dir="ltr">${escapeHtml(meaning)}</bdi>; ${escapeHtml(timing)})</span></li>`
  })

  const summary = `Diagram outline (${pluralize(diagram.nodes.length, 'block')}, ${pluralize(diagram.edges.length, 'connection')})`
  const connectionsSection =
    edgeItems.length > 0
      ? `<h3>Connections</h3><ul class="outline-list">${edgeItems.join('')}</ul>`
      : '<h3>Connections</h3><p class="outline-empty">No connections.</p>'

  return `<details class="outline"><summary>${escapeHtml(summary)}</summary><div class="outline-body"><h3>Blocks</h3><ul class="outline-list">${blockItems.join('')}</ul>${connectionsSection}</div></details>`
}
