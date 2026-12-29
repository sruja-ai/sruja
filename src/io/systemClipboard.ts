import { knownBlockShape } from '../model/blockShapes.ts'
import { cleanConcerns } from '../model/concerns.ts'
import { cleanAbout } from '../model/about.ts'
import type { Clipboard } from '../model/clipboard.ts'
import { CUSTOM_BLOCK_LIMIT } from '../model/defaults.ts'
import { cleanEdgeLayout } from '../model/edgeLayout.ts'
import { cleanExternalLinks } from '../model/externalLinks.ts'
import { asProps, isRecord, isNumber, isText } from '../model/guards.ts'
import { cleanLinkedSystems } from '../model/linkedSystems.ts'
import { LINE_STYLES } from '../model/lines.ts'
import { checkedRetries, reviewRecords } from '../model/retryReview.ts'
import { evidenceSchema } from '../model/schemaElementMetadata.ts'
import type { Evidence, EvidenceRecord, Layout, ModelEdge, ModelNode } from '../model/types.ts'

/*
 * What goes on the system clipboard is text with a mark on it, so it survives a reload and travels
 * to another tab. Text comes back from outside, so it is read without being trusted.
 */

const MARKER = 'sruja:blocks'
const EVIDENCE_ORIGINS = evidenceSchema.additionalProperties.properties.origin.enum

/** The text to put on the system clipboard for what was copied. */
export function clipboardText(clipboard: Clipboard): string {
  const { uncheckedTypes: _unchecked, ...copied } = clipboard
  return JSON.stringify({ app: MARKER, version: 1, ...copied })
}

/** What was copied, read back from clipboard text. Null when the text is not ours or is not whole. */
export function readClipboard(text: string): Clipboard | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.app !== MARKER || parsed.version !== 1) return null

  const nodes = Array.isArray(parsed.nodes) ? parsed.nodes.flatMap(asNode) : []
  const edges = Array.isArray(parsed.edges) ? parsed.edges.flatMap(asEdge) : []
  const edgeLayout = cleanEdgeLayout(parsed.edgeLayout, new Set(edges.map((edge) => edge.id)))
  const linkedSystems = cleanLinkedSystems(parsed.linkedSystems, nodes)
  return {
    ...(linkedSystems && { linkedSystems }),
    ...(Array.isArray(parsed.blocks) && {
      uncheckedTypes: { blocks: parsed.blocks.slice(0, CUSTOM_BLOCK_LIMIT), blockShapes: parsed.blockShapes },
    }),
    nodes,
    edges,
    layout: isRecord(parsed.layout) ? asLayout(parsed.layout) : {},
    ...(edgeLayout && { edgeLayout }),
  }
}

/**
 * What to paste. The system clipboard comes first when it holds blocks copied from this app.
 * Otherwise what was copied in the tab, unless that is known to have reached the system clipboard,
 * which means something else was copied afterwards.
 */
export function clipboardToPaste(onSystem: string | null, copiedInTab: { text: string; reachedSystem: boolean } | null): Clipboard | null {
  const fromSystem = onSystem === null ? null : readClipboard(onSystem)
  if (fromSystem) return fromSystem
  return copiedInTab && !copiedInTab.reachedSystem ? readClipboard(copiedInTab.text) : null
}

/**
 * Writes plain text to the clipboard. Tries the async Clipboard API first, then falls back to a hidden textarea and
 * `execCommand('copy')` for Safari contexts where async clipboard access is absent or loses the user gesture.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the selection-based fallback below.
  }
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') return false
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  area.style.pointerEvents = 'none'
  document.body.appendChild(area)
  try {
    area.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}

function asNode(value: unknown): ModelNode[] {
  if (!isRecord(value) || !isText(value.id) || !isText(value.type)) return []
  const node: ModelNode = { id: value.id, type: value.type, name: isText(value.name) ? value.name : value.id, props: asProps(value.props) }
  for (const key of ['parent', 'layer', 'notes', 'opens'] as const) {
    if (isText(value[key])) node[key] = value[key]
  }
  if (knownBlockShape(value.outline)) node.outline = value.outline
  if (typeof value.locked === 'boolean') node.locked = value.locked
  if (typeof value.standIn === 'boolean') node.standIn = value.standIn
  else if (isRecord(value.standIn) && isText(value.standIn.diagram) && isText(value.standIn.block)) node.standIn = { diagram: value.standIn.diagram, block: value.standIn.block }
  const about = cleanAbout(value.about)
  if (about) node.about = about
  const evidence = asEvidence(value.evidence)
  if (evidence) node.evidence = evidence
  const externalLinks = cleanExternalLinks(value.externalLinks)
  const concerns = cleanConcerns(value.concerns, [])
  if (concerns) node.concerns = concerns
  if (externalLinks) node.externalLinks = externalLinks
  return [node]
}

function asEdge(value: unknown): ModelEdge[] {
  if (!isRecord(value) || !isText(value.id) || !isText(value.from) || !isText(value.to)) return []
  const edge: ModelEdge = { id: value.id, from: value.from, to: value.to, props: asProps(value.props) }
  if (isText(value.label)) edge.label = value.label
  const line = LINE_STYLES.find((style) => style.value === value.line)
  if (line) edge.line = line.value
  const evidence = asEvidence(value.evidence)
  if (evidence) edge.evidence = evidence
  const externalLinks = cleanExternalLinks(value.externalLinks)
  if (externalLinks) edge.externalLinks = externalLinks
  return [checkedRetries(edge)]
}

function asEvidence(value: unknown): EvidenceRecord | undefined {
  if (!isRecord(value)) return undefined
  const entries: [string, Evidence][] = []
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue
    const origin = EVIDENCE_ORIGINS.find((known) => known === raw.origin)
    if (!origin) continue
    const entry: Evidence = { origin }
    if (raw.certainty === 'unknown' || raw.certainty === 'assumed' || raw.certainty === 'verified') {
      entry.certainty = raw.certainty
    }
    if (Array.isArray(raw.reviewHistory)) {
      entry.reviewHistory = reviewRecords({ ...entry, reviewHistory: raw.reviewHistory }).map(({ state, at, by, count, note, source }) =>
        ({ state, at, by, ...(count !== undefined && { count }), ...(note !== undefined && { note }), ...(source !== undefined && { source }) }))
    }
    for (const field of ['actor', 'tool', 'at', 'confirmedBy', 'confirmedAt'] as const) {
      const text = raw[field]
      if (isText(text) && text !== '') entry[field] = text
    }
    if (isNumber(raw.confidence) && raw.confidence >= 0 && raw.confidence <= 1) entry.confidence = raw.confidence
    entries.push([key, entry])
  }
  return entries.length ? Object.fromEntries(entries) : undefined
}

function asLayout(value: Record<string, unknown>): Record<string, Layout> {
  const layout: Record<string, Layout> = {}
  for (const [id, box] of Object.entries(value)) {
    if (isRecord(box) && isNumber(box.x) && isNumber(box.y) && isNumber(box.w) && isNumber(box.h)) layout[id] = { x: box.x, y: box.y, w: box.w, h: box.h }
  }
  return layout
}
