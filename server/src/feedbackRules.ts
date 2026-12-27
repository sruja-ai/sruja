import type { FeedbackAnchor, FeedbackRequest, FeedbackTarget } from '../../src/io/linkFeedback.ts'

export const THREAD_LIMIT = 100
export const REPLY_LIMIT = 20
const MESSAGE_LIMIT = 1000
const WORDS_LIMIT = 500
const ID_LIMIT = 128
// The saved question key includes its reason and suggested change.
const QUESTION_LIMIT = 2048

export const isThreadId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)

type Fields = Record<string, unknown>
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const validId = (value: unknown, limit = ID_LIMIT): value is string =>
  typeof value === 'string' && value.length <= 2 * limit && value.trim() !== '' && Array.from(value).length <= limit

function readTarget(value: Fields): FeedbackTarget | null {
  const { kind, id } = value
  return (kind === 'block' || kind === 'connection') && validId(id) ? { kind, id } : null
}

function readAnchor(value: unknown): FeedbackAnchor | null {
  if (!isRecord(value)) return null
  const { kind, diagram, question, about } = value
  const size = Object.keys(value).length
  if (kind === 'link') return size === 1 ? { kind } : null
  if (kind === 'diagram') return size === 2 && validId(diagram) ? { kind, diagram } : null
  if (diagram !== null && !validId(diagram)) return null
  if (kind !== 'question') {
    const target = readTarget(value)
    return size === 3 && target ? { ...target, diagram } : null
  }
  if (!validId(question, QUESTION_LIMIT)) return null
  if (about === undefined) return size === 3 ? { kind, diagram, question } : null
  if (size !== 4 || !isRecord(about) || Object.keys(about).length !== 2) return null
  const target = readTarget(about)
  return target ? { kind, diagram, question, about: target } : null
}

export function readFeedback(value: unknown): FeedbackRequest | 'feedback-message' | 'word' {
  if (!isRecord(value)) return 'word'
  const { action, version, id, linkMadeAt } = value
  if (action === 'verify') {
    const { eventCount, note } = value
    if (!isThreadId(id) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 ||
      typeof eventCount !== 'number' || !Number.isSafeInteger(eventCount) || eventCount < 0) return 'word'
    if (typeof note !== 'string' || !note.trim() || note.length > 500) return 'feedback-message'
    return { action, id, version, eventCount, note: note.trim() }
  }
  if (action === 'follow-up') {
    if (!isThreadId(id) || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 0) return 'word'
    if (value.task === null) return { action, id, revision: value.revision, task: null }
    if (!isRecord(value.task)) return 'feedback-message'
    const owner = typeof value.task.owner === 'string' ? value.task.owner.trim() : ''
    const text = typeof value.task.text === 'string' ? value.task.text.trim() : ''
    const due = value.task.due
    if (!owner || owner.length > 100 || !text || text.length > 500 || typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return 'feedback-message'
    const date = new Date(`${due}T00:00:00.000Z`)
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== due) return 'feedback-message'
    return { action, id, revision: value.revision, task: { owner, due, text } }
  }
  if (action === 'resolve' || action === 'reopen') return isThreadId(id) ? { action, id } : 'word'
  if (action !== 'start' && action !== 'reply') return 'word'
  const text = typeof value.text === 'string' ? value.text.trim() : ''
  if (!text || Array.from(text).length > MESSAGE_LIMIT) return 'feedback-message'
  if (action === 'reply') return isThreadId(id) ? { action, id, text } : 'word'
  const anchor = readAnchor(value.anchor)
  if (!anchor || typeof linkMadeAt !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  return { action, linkMadeAt, version, anchor, text }
}

/** Ambiguous ids have no target, even if the first entry looks right. */
function unique(entries: unknown, id: string): Fields | undefined {
  if (!Array.isArray(entries)) return undefined
  const matches = entries.filter(isRecord).filter((entry) => entry.id === id)
  return matches.length === 1 ? matches[0] : undefined
}

function words(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  return Array.from(value.trim().slice(0, WORDS_LIMIT * 2)).slice(0, WORDS_LIMIT).join('')
}

function blockName(model: Fields, id: unknown): string | null {
  return validId(id) ? words(unique(model.nodes, id)?.name) : null
}

/** Copies only words found in the named version. Diagram ids are mandatory in bundles and absent in a single model. */
export function targetWords(json: string, anchor: FeedbackAnchor): string | null {
  if (anchor.kind === 'link') return 'Whole link'
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    return null
  }
  if (!isRecord(file) || (file.diagrams !== undefined && file.nodes !== undefined)) return null
  const entry = anchor.diagram === null ? undefined : unique(file.diagrams, anchor.diagram)
  const model = file.diagrams === undefined && anchor.diagram === null ? file : entry?.model
  if (!isRecord(model) || !Array.isArray(model.nodes)) return null
  if (anchor.kind === 'diagram') return words(entry?.name)
  // A question key is opaque here. Only the page knows the rules that generated it.
  const target = anchor.kind === 'question' ? anchor.about : anchor
  if (!target) return entry ? words(entry.name) : 'Whole diagram'
  if (target.kind === 'block') return blockName(model, target.id)
  const edge = unique(model.edges, target.id)
  const from = blockName(model, edge?.from)
  const to = blockName(model, edge?.to)
  if (!from || !to) return null
  const label = words(edge?.label)
  return words(label ? `${label} (${from} → ${to})` : `${from} → ${to}`)
}
