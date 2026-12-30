import { checkedRetries, designQuestionKey } from './retryReview.ts'
import { isRecord } from './guards.ts'
import type { Evidence, EvidenceRecord, JsonValue, Model } from './types.ts'

export const EVIDENCE_ORIGINS = ['human', 'imported', 'inferred', 'generated'] as const

export const AI_DRAFT_SOURCE = 'draw_diagram'
export const OUTLINE_SOURCE = 'outline import'
export const MERMAID_SOURCE = 'mermaid import'
export const DEPLOYED_SOURCE = 'deployed file'

/** Whether a tool draws blocks from a source that names them without giving their settings. */
export function isPartialSource(tool: string | undefined): boolean {
  return tool === AI_DRAFT_SOURCE || tool === OUTLINE_SOURCE || tool === MERMAID_SOURCE || tool === DEPLOYED_SOURCE
}

export function isConfirmed(evidence: Evidence | undefined): boolean {
  if (evidence?.certainty === 'unknown' || evidence?.certainty === 'assumed') return false
  return evidence?.confirmedBy !== undefined || evidence?.confirmed === true
}

/** Whether an inferred or generated value still needs a person to check it. */
export function needsConfirmation(evidence: Evidence): boolean {
  return (evidence.certainty !== undefined || evidence.origin === 'inferred' || evidence.origin === 'generated') && !isConfirmed(evidence)
}

/**
 * Evidence after some values changed or went away: an entry whose property was removed is dropped,
 * and one whose value changed loses its confirmation, since that was given for the old value, while
 * keeping its origin. A key written again with the same value is not a change. Returns undefined
 * when nothing is left.
 */
export function evidenceAfterChange(evidence: EvidenceRecord | undefined, changed: readonly string[], removed: readonly string[]): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const next: EvidenceRecord = {}
  for (const [key, entry] of Object.entries(evidence)) {
    if (!designQuestionKey(key) && entry.certainty && (changed.includes(key) || removed.includes(key))) {
      next[key] = { origin: 'human', certainty: removed.includes(key) ? 'unknown' : 'assumed',
        ...(entry.reviewHistory && { reviewHistory: entry.reviewHistory }) }
      continue
    }
    if (removed.includes(key)) continue
    if (!changed.includes(key) || !isConfirmed(entry)) {
      next[key] = entry
      continue
    }
    const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...rest } = entry
    next[key] = rest
  }
  return Object.keys(next).length === 0 ? undefined : next
}

/**
 * An evidence question key as it is known now: the property and the origin, with none of the tool,
 * actor or confidence an older version wrote between them. A key of another rule is left alone, and
 * so is one whose words are already stable. The metadata is read from the key itself, so a comment
 * on a property that has since been removed is normalized too. Multiline is allowed: a tool or actor
 * name may hold a line break, and schema-valid as it is, it must not survive in a key.
 */
export function normalizedEvidenceQuestionKey(key: string): string {
  const said = /^([^:]+:core-unconfirmed-evidence:[^:]+:)(.*? was (?:inferred|generated)).*?(, and nobody has confirmed it\..*)$/s.exec(key)
  return said === null ? key : `${said[1]}${said[2]}${said[3]}`
}

/** Notes by their stable key, keeping each distinct reason when two legacy keys become one. */
function notesByStableKey(notes: Record<string, string>): Record<string, string> {
  const kept = new Map<string, string[]>()
  for (const [key, note] of Object.entries(notes)) {
    const stable = normalizedEvidenceQuestionKey(key)
    const reasons = kept.get(stable) ?? []
    if (!reasons.includes(note)) reasons.push(note)
    kept.set(stable, reasons)
  }
  return Object.fromEntries([...kept].map(([key, reasons]) => [key, reasons.join('\n')]))
}

/** A baseline snapshot with only its dismissal-note keys normalized: the drawing it records is never rewritten. */
function normalizedBaseline(baseline: NonNullable<Model['reviewBaseline']>): NonNullable<Model['reviewBaseline']> {
  try {
    const read = JSON.parse(baseline.snapshot) as unknown
    if (!isRecord(read) || !isRecord(read.dismissalNotes)) return baseline
    const notes = Object.fromEntries(Object.entries(read.dismissalNotes).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    return { ...baseline, snapshot: JSON.stringify({ ...read, dismissalNotes: notesByStableKey(notes) }) }
  } catch {
    // Not a snapshot this version can read: it is left exactly as it is.
    return baseline
  }
}

/**
 * The model with every saved question key in its stable form: comment targets, dismissal notes and
 * the notes inside a review baseline. Applied when a file is read, so an answer saved under a key of
 * an older version still finds its question, and again when a copy is shared, so nothing legacy
 * travels even if it was not read through here.
 */
export function withNormalizedEvidenceKeys(model: Model): Model {
  return {
    ...model,
    edges: model.edges.map(checkedRetries),
    ...(model.comments === undefined ? {} : { comments: model.comments.map((comment) => ({ ...comment, target: normalizedEvidenceQuestionKey(comment.target) })) }),
    ...(model.dismissalNotes === undefined ? {} : { dismissalNotes: notesByStableKey(model.dismissalNotes) }),
    ...(model.reviewBaseline === undefined ? {} : { reviewBaseline: normalizedBaseline(model.reviewBaseline) }),
  }
}

/**
 * Confirms the value of one property without changing its origin, so an inferred value stays
 * inferred and is known to have been checked. A supplied default lets a block setting acquire
 * evidence even when its value was implicit. Both are saved together.
 */
export function confirmEvidence(model: Model, targetId: string, key: string, by: string, at: string, defaultValue?: JsonValue): Model {
  const confirm = (entry: Evidence): Evidence => ({
    ...entry, confirmedBy: by, confirmedAt: at,
    ...(entry.certainty && { certainty: 'verified', reviewHistory: [...(entry.reviewHistory ?? []), { state: 'verified', by, at }] }),
  })
  let confirmed = false
  const nodes = model.nodes.map((node) => {
    if (node.id !== targetId) return node
    const entry = node.evidence?.[key] ?? (defaultValue === undefined ? undefined : { origin: 'human' })
    if (entry === undefined || (entry.certainty && designQuestionKey(key)) || isConfirmed(entry)) return node
    const props = node.props[key] === undefined && defaultValue !== undefined ? { ...node.props, [key]: defaultValue } : node.props
    confirmed = true
    return { ...node, props, evidence: { ...node.evidence, [key]: confirm(entry) } }
  })
  const edges = model.edges.map((edge) => {
    const entry = edge.evidence?.[key]
    if (edge.id !== targetId || entry === undefined || (entry.certainty && (key === 'retries' || designQuestionKey(key) || isConfirmed(entry)))) return edge
    confirmed = true
    return { ...edge, evidence: { ...edge.evidence, [key]: confirm(entry) } }
  })
  return confirmed ? { ...model, nodes, edges } : model
}
