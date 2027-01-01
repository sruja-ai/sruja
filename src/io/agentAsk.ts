import { isRecord } from '../model/guards.ts'
import type { ViolatedBinding } from './askScope.ts'

/*
 * What the page reads of an Ask: the client the link runs, and the one turn it holds. Both come
 * from the link over its own address, behind the session secret, and are read whole or not at all.
 */

/** The client a link was started with for an Ask: its name, and what it may reach beyond what the prompt carries. */
export type AskClientInfo = { name: string; access: string }

export type AskTurnState = 'running' | 'answered' | 'proposed' | 'refused' | 'error' | 'cancelled' | 'stale' | 'timed-out'

/** The turn of one question: how it stands, what the client did, and the answer when there is one. A proposal waits as the suggestion, not here. */
export type AskTurn = {
  requestId: string
  baseRevision: string
  state: AskTurnState
  progress: string[]
  answer: string | null
  reason: string | null
  usage: { inputTokens: number; outputTokens: number } | null
}

/** What the page sends to start a turn: the question, bound to the request, what is picked, the revision the page saw, and the bound decisions the picked connections contradict. The link builds the prompt from what was shared, so it names those from its own reading of the drawing. */
export type AskRequest = { requestId: string; question: string; baseRevision: string; selection: { nodes: string[]; edges: string[] }; violated: ViolatedBinding[] }

/** The most characters of an answer the page shows. A longer one is refused, not cut: the person should not read half an answer. */
export const MAX_TURN_ANSWER_CHARS = 20_000
/** How many lines of what the turn did the page keeps, and how long each may be. */
export const MAX_TURN_PROGRESS_LINES = 10
export const MAX_TURN_PROGRESS_CHARS = 200
/** The most characters of the client's name, and of the line that says what it may reach (which names a folder). */
const MAX_CLIENT_NAME_CHARS = 100
const MAX_CLIENT_ACCESS_CHARS = 500
const STATES: readonly AskTurnState[] = ['running', 'answered', 'proposed', 'refused', 'error', 'cancelled', 'stale', 'timed-out']
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/
const REVISION = /^sha256:[0-9a-f]{64}$/
const whole = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() !== '' && value.length <= max ? value : null)

/** The client in the link's answer, or null when it names none or not a whole one. */
export function askClientOf(value: unknown): AskClientInfo | null {
  if (!isRecord(value)) return null
  const name = whole(value.name, MAX_CLIENT_NAME_CHARS)
  const access = whole(value.access, MAX_CLIENT_ACCESS_CHARS)
  return name === null || access === null ? null : { name, access }
}

/** The turn in the link's answer, or null when there is none or it is not whole. Progress is kept to its last lines; an answer too long to show is refused. */
export function askTurnOf(value: unknown): AskTurn | null {
  if (!isRecord(value)) return null
  const { requestId, baseRevision, state, progress, answer, reason, usage } = value
  if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)) return null
  if (typeof baseRevision !== 'string' || !REVISION.test(baseRevision)) return null
  const standing = STATES.find((one) => one === state)
  if (standing === undefined) return null
  if (!Array.isArray(progress)) return null
  const lines = progress.filter((line): line is string => typeof line === 'string')
  if (lines.length !== progress.length) return null
  if (answer !== null && (typeof answer !== 'string' || answer.length > MAX_TURN_ANSWER_CHARS)) return null
  if (reason !== null && typeof reason !== 'string') return null
  let tokens: AskTurn['usage'] = null
  if (usage !== null) {
    if (!isRecord(usage) || typeof usage.inputTokens !== 'number' || typeof usage.outputTokens !== 'number') return null
    tokens = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
  }
  return {
    requestId,
    baseRevision,
    state: standing,
    progress: lines.slice(-MAX_TURN_PROGRESS_LINES).map((line) => line.slice(0, MAX_TURN_PROGRESS_CHARS)),
    answer,
    reason,
    usage: tokens,
  }
}
