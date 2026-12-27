import type { FeedbackAnchor, FeedbackRequest, FeedbackTarget, ScenarioTarget } from '../../src/io/linkFeedback.ts'

export const THREAD_LIMIT = 100
export const REPLY_LIMIT = 20
const MESSAGE_LIMIT = 1000
const WORDS_LIMIT = 500
const ID_LIMIT = 128
// The saved question key includes its reason and suggested change.
const QUESTION_LIMIT = 2048

export const isThreadId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)

/*
 * Characters that are not text a person wrote to be read: a control character, half of a surrogate pair, or a bidi
 * embedding, override or isolate that shows the text around it in another order. The format characters stay,
 * because joined emoji, Persian, Sinhala, Khmer and pasted text are written with them.
 */
const UNSAFE_CHARACTER = /[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/u

/** False when `text` holds a character that is not readable text. Tab, line break and carriage return are allowed. */
export const cleanText = (text: string): boolean => !UNSAFE_CHARACTER.test(text.replace(/[\t\n\r]/g, ''))

/** False when nothing of `text` can be seen: it holds only spaces, format characters and the characters Unicode says to ignore when displaying. */
export const hasVisibleCharacter = (text: string): boolean => /[^\s\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text)

type Fields = Record<string, unknown>
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const validId = (value: unknown, limit = ID_LIMIT): value is string =>
  typeof value === 'string' && value.length <= 2 * limit && hasVisibleCharacter(value) && cleanText(value) && Array.from(value).length <= limit

function readTarget(value: Fields): FeedbackTarget | null {
  const { kind, id } = value
  return (kind === 'block' || kind === 'connection') && validId(id) ? { kind, id } : null
}

function readAnchor(value: unknown): FeedbackAnchor | null {
  if (!isRecord(value)) return null
  const { kind, diagram, question, about } = value
  const size = Object.keys(value).length
  if (kind === 'link' || kind === 'diagram') {
    const place = kind === 'link' ? { kind } as const : validId(diagram) ? { kind, diagram } as const : null
    if (!place) return null
    const count = kind === 'link' ? 1 : 2
    if (size === count && value.scenario === undefined) return place
    if (size !== count + 1 || !isRecord(value.scenario)) return null
    const { flow, step } = value.scenario
    if (!validId(flow) || Object.keys(value.scenario).length !== (step === undefined ? 1 : 2)) return null
    if (step === undefined) return { ...place, scenario: { flow } }
    return validId(step) ? { ...place, scenario: { flow, step } } : null
  }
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
    if (typeof note !== 'string' || !hasVisibleCharacter(note) || !cleanText(note) || note.length > 500) return 'feedback-message'
    return { action, id, version, eventCount, note: note.trim() }
  }
  if (action === 'follow-up') {
    if (!isThreadId(id) || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 0) return 'word'
    if (value.task === null) return { action, id, revision: value.revision, task: null }
    if (!isRecord(value.task)) return 'feedback-message'
    const owner = typeof value.task.owner === 'string' && cleanText(value.task.owner) && hasVisibleCharacter(value.task.owner) ? value.task.owner.trim() : ''
    const text = typeof value.task.text === 'string' && cleanText(value.task.text) && hasVisibleCharacter(value.task.text) ? value.task.text.trim() : ''
    const due = value.task.due
    if (!owner || owner.length > 100 || !text || text.length > 500 || typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return 'feedback-message'
    const date = new Date(`${due}T00:00:00.000Z`)
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== due) return 'feedback-message'
    return { action, id, revision: value.revision, task: { owner, due, text } }
  }
  if (action === 'resolve' || action === 'reopen') return isThreadId(id) ? { action, id } : 'word'
  if (action !== 'start' && action !== 'reply') return 'word'
  const text = typeof value.text === 'string' && cleanText(value.text) && hasVisibleCharacter(value.text) ? value.text.trim() : ''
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

// The diagram reader drops repeated step ids across scenarios, including parallel actions.
// A repeated id could change the selected step or its displayed position.
function distinctSteps(flows: unknown): boolean {
  if (!Array.isArray(flows)) return false
  const seen = new Set<string>()
  const pending: unknown[] = flows.filter(isRecord).map((one) => one.steps)
  while (pending.length) {
    const steps = pending.pop()
    if (!Array.isArray(steps)) continue
    for (const step of steps) {
      if (!isRecord(step) || typeof step.id !== 'string') continue
      if (seen.has(step.id)) return false
      seen.add(step.id)
      if (Array.isArray(step.parallel)) pending.push(step.parallel)
    }
  }
  return true
}

// Match stepsOf on the published JSON. Parallel actions share their containing step.
function scenarioWords(model: Fields, target: ScenarioTarget): string | null {
  const flow = unique(model.flows, target.flow)
  const name = words(flow?.name)
  if (!flow || !name || !Array.isArray(flow.steps)) return null
  if (target.step === undefined) return name
  if (!distinctSteps(model.flows)) return null
  let steps: unknown[] = flow.steps
  if (flow.base !== undefined) {
    const base = validId(flow.base) && unique(model.flows, flow.base)
    if (!base || !Array.isArray(base.steps)) return null
    let end = base.steps.length
    if (flow.branchAfter !== undefined) {
      const branch = validId(flow.branchAfter) && unique(base.steps, flow.branchAfter)
      if (!branch) return null
      end = base.steps.indexOf(branch) + 1
    }
    steps = [...base.steps.slice(0, end), ...steps]
  }
  for (const step of steps) {
    if (!isRecord(step) || !validId(step.id) ||
        typeof step.caption !== 'string' || typeof step.type !== 'string') return null
  }
  const step = unique(steps, target.step)
  return step ? words(`Step ${steps.indexOf(step) + 1} · ${name}`) : null
}

/** Copies only words found in the named version. Diagram ids are mandatory in bundles and absent in a single model. */
export function targetWords(json: string, anchor: FeedbackAnchor): string | null {
  if (anchor.kind === 'link' && !anchor.scenario) return 'Whole link'
  const diagram = anchor.kind === 'link' ? null : anchor.diagram
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    return null
  }
  if (!isRecord(file) || (file.diagrams !== undefined && file.nodes !== undefined)) return null
  const entry = diagram === null ? undefined : unique(file.diagrams, diagram)
  const model = file.diagrams === undefined && diagram === null ? file : entry?.model
  if (!isRecord(model) || !Array.isArray(model.nodes)) return null
  if (anchor.kind === 'link' || anchor.kind === 'diagram') return anchor.scenario ? scenarioWords(model, anchor.scenario) : words(entry?.name)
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
