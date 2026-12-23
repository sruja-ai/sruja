/// <reference types="node" />
import type { FeedbackAnchor, FeedbackRequest } from '../../src/io/linkFeedback.ts'
import { isRecord } from '../../src/model/guards.ts'

export const THREAD_LIMIT = 32
export const REPLY_LIMIT = 20
const MESSAGE_LIMIT = 1000
const WORDS_LIMIT = 500
const ID_LIMIT = 128
// The saved question key includes its reason and suggested change.
const QUESTION_LIMIT = 2048

export const isThreadId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)

type Fields = Record<string, unknown>
const validId = (value: unknown, limit = ID_LIMIT): value is string =>
  typeof value === 'string' && value.length <= 2 * limit && value.trim() !== '' && Array.from(value).length <= limit

function readAnchor(value: unknown): FeedbackAnchor | null {
  if (!isRecord(value)) return null
  const { kind, diagram, id } = value
  const size = Object.keys(value).length
  if (kind === 'link') return size === 1 ? { kind } : null
  if (kind === 'diagram') return size === 2 && validId(diagram) ? { kind, diagram } : null
  if (kind !== 'block' && kind !== 'connection' && kind !== 'question') return null
  if (size !== 3 || (diagram !== null && !validId(diagram)) || !validId(id, kind === 'question' ? QUESTION_LIMIT : ID_LIMIT)) return null
  return { kind, diagram, id }
}

export function readFeedback(value: unknown): FeedbackRequest | 'feedback-message' | 'word' {
  if (!isRecord(value)) return 'word'
  const { action, version, id } = value
  if (action === 'resolve' || action === 'reopen') return isThreadId(id) ? { action, id } : 'word'
  if (action !== 'start' && action !== 'reply') return 'word'
  const text = typeof value.text === 'string' ? value.text.trim() : ''
  if (!text || Array.from(text).length > MESSAGE_LIMIT) return 'feedback-message'
  if (action === 'reply') return isThreadId(id) ? { action, id, text } : 'word'
  const anchor = readAnchor(value.anchor)
  if (!anchor || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  return { action, version, anchor, text }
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
export async function targetWords(json: string, anchor: FeedbackAnchor): Promise<string | null> {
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
  if (anchor.kind === 'block') return blockName(model, anchor.id)
  if (anchor.kind === 'question') return words(await reviewQuestion(model, anchor.id))
  const edge = unique(model.edges, anchor.id)
  const from = blockName(model, edge?.from)
  const to = blockName(model, edge?.to)
  if (!from || !to) return null
  const label = words(edge?.label)
  return words(label ? `${label} (${from} → ${to})` : `${from} → ${to}`)
}

// Some review rules walk every path in a graph. Bound the time and memory they can use on a shared instance.
let activeReviews = 0

async function reviewQuestion(model: Fields, id: string): Promise<unknown> {
  const { Worker } = await import('node:worker_threads')
  if (activeReviews >= 2) throw new Error('Review workers busy')
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./routes/feedbackQuestion.ts', import.meta.url), {
      workerData: { model, id }, resourceLimits: { maxOldGenerationSizeMb: 32 },
    })
    activeReviews++
    const timer = setTimeout(() => void worker.terminate(), 2000)
    worker.once('message', resolve)
    worker.once('error', () => resolve(null))
    worker.once('exit', () => {
      activeReviews--
      clearTimeout(timer)
      resolve(null)
    })
  })
}
