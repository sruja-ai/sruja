import { isRecord } from '../../../src/model/guards.ts'
import type { Model } from '../../../src/model/types.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import { InputError } from '../readInput.ts'
import { suggestionPatchProblem } from '../mcp/suggestionCheck.ts'
import { AskCancelled } from './askClient.ts'
import type { AskClient, AskEvent, AskRun } from './askClient.ts'
import { askPromptOf } from './askPrompt.ts'
import { MAX_ASKED, MAX_ASK_MS, MAX_PROGRESS_LINES, MAX_QUESTION_CHARS, MAX_REASON_CHARS, MAX_REMEMBERED_ASKS, MAX_SOURCE_FILE_CHARS } from './limits.ts'
import type { LinkSession, OpenDiagram, Selection, Suggestion } from './session.ts'
import { shapeProblems } from '../limits.ts'

/*
 * The Ask of one link: the question the person sends from the page, bound to the request, the
 * session, what they picked and the revision they saw, and the one turn the client runs for it.
 * One turn at a time; a request id is never taken twice, so nothing billable is sent again by a
 * repeat of the same request. A proposal the client makes is held the way suggest_change holds
 * one, and reaches the person through the same review; nothing here changes a drawing or a file.
 */

export type AskTurnState = 'running' | 'answered' | 'proposed' | 'refused' | 'error' | 'cancelled' | 'stale' | 'timed-out'

/** The turn as the page reads it. The proposal itself is not here: it waits as the suggestion. */
export type AskTurn = {
  requestId: string
  baseRevision: string
  state: AskTurnState
  /** The last lines of what the client did, the most recent last. */
  progress: string[]
  answer: string | null
  /** Why the turn refused, failed, went stale or timed out. */
  reason: string | null
  usage: { inputTokens: number; outputTokens: number } | null
}

export type AskStarted = { ok: true; requestId: string } | { ok: false; reason: 'refused' | 'stale' | 'busy' | 'duplicate' | 'nothing-open' | 'stopped'; detail: string }

/** The JSON Schema the client's final message must satisfy, in the strict shape every property required. A patch travels as a JSON string, since no free-form object is allowed there. */
export const ASK_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['answer', 'proposal', 'refused'] },
    answer: { type: ['string', 'null'] },
    reason: { type: ['string', 'null'] },
    proposal: {
      type: ['object', 'null'],
      properties: {
        patch: { type: ['string', 'null'], description: 'The patch as a JSON string: {"patchVersion":1,"operations":[...]}' },
        reason: { type: ['string', 'null'] },
        source: {
          type: ['object', 'null'],
          properties: { file: { type: ['string', 'null'] }, line: { type: ['integer', 'null'] } },
          required: ['file', 'line'],
          additionalProperties: false,
        },
      },
      required: ['patch', 'reason', 'source'],
      additionalProperties: false,
    },
  },
  required: ['kind', 'answer', 'reason', 'proposal'],
  additionalProperties: false,
}

const REVISION = /^sha256:[0-9a-f]{64}$/
const MAX_REQUEST_ID_CHARS = 64

type Turn = AskTurn & { question: string; selection: Selection }

const refused = (detail: string): AskStarted => ({ ok: false, reason: 'refused', detail })

function selectionOf(value: unknown): Selection | null {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null
  const { nodes, edges } = value
  if (nodes.length + edges.length === 0 || nodes.length + edges.length > MAX_ASKED) return null
  if (!nodes.every((id) => typeof id === 'string') || !edges.every((id) => typeof id === 'string')) return null
  return { nodes: [...nodes], edges: [...edges] }
}

/** The proposal of a reply as what the session holds, or why it cannot be. A patch that came as a JSON string is read here. */
function suggestionOf(proposal: unknown, baseRevision: string): { ok: true; suggestion: Suggestion } | { ok: false; detail: string } {
  if (!isRecord(proposal)) return { ok: false, detail: 'the proposal was not one object' }
  const { patch, reason, source } = proposal
  let read: unknown = patch
  if (typeof patch === 'string') {
    try {
      read = JSON.parse(patch)
    } catch {
      return { ok: false, detail: 'the proposal\u2019s patch was not JSON' }
    }
  }
  if (!isRecord(read)) return { ok: false, detail: 'the proposal carried no patch' }
  if (typeof reason !== 'string' || reason.trim() === '' || reason.length > MAX_REASON_CHARS) return { ok: false, detail: 'the proposal needs a reason of a few sentences at most' }
  if (!isRecord(source) || typeof source.file !== 'string' || source.file.trim() === '' || source.file.length > MAX_SOURCE_FILE_CHARS) return { ok: false, detail: 'the proposal needs the file it comes from' }
  const line = source.line
  if (line !== undefined && line !== null && (typeof line !== 'number' || !Number.isSafeInteger(line) || line < 1)) return { ok: false, detail: 'the proposal\u2019s source line must be a whole number from 1' }
  return { ok: true, suggestion: { baseRevision, patch: read, reason, source: { file: source.file, ...(line === undefined || line === null ? {} : { line }) } } }
}

export class AskTurns {
  readonly #session: LinkSession
  readonly #registry: Registry
  readonly #client: AskClient
  #turn: Turn | null = null
  #used = new Set<string>()
  #cancelRun: (() => void) | null = null
  readonly #offUnshare: () => void
  readonly #offStop: () => void

  constructor({ session, registry, ask }: { session: LinkSession; registry: Registry; ask: AskClient }) {
    this.#session = session
    this.#registry = registry
    this.#client = ask
    // A stop of the link ends the turn: the client's process is ended, and nothing it says afterwards is shown.
    this.#offUnshare = session.onUnshare(() => {
      this.#end('stale', 'The diagram is no longer shared.')
      this.#turn = null
    })
    this.#offStop = session.onStop(() => this.#end('cancelled', 'the link was stopped'))
  }

  /** The turn the link holds: running or settled, or null before any. */
  get current(): AskTurn | null {
    const turn = this.#turn
    return turn === null ? null : { requestId: turn.requestId, baseRevision: turn.baseRevision, state: turn.state, progress: [...turn.progress], answer: turn.answer, reason: turn.reason, usage: turn.usage }
  }

  /** Starts one turn for a request from the page, or says why not. Nothing reaches the client unless it is whole and current. */
  async start(value: unknown): Promise<AskStarted> {
    if (this.#session.stopped) return { ok: false, reason: 'stopped', detail: 'the link was stopped' }
    if (this.#turn?.state === 'running') return { ok: false, reason: 'busy', detail: 'a question is already with the client. Wait for it, or stop it.' }
    if (!isRecord(value) || shapeProblems(value).length > 0) return refused('the question is too large to send')
    const { requestId, question, baseRevision, selection } = value
    if (typeof requestId !== 'string' || requestId === '' || requestId.length > MAX_REQUEST_ID_CHARS) return refused('the request needs an id')
    if (this.#used.has(requestId)) return { ok: false, reason: 'duplicate', detail: 'that question was already sent. Send it again as a new request.' }
    if (typeof question !== 'string' || question.trim() === '' || question.length > MAX_QUESTION_CHARS) return refused(`ask a question of at most ${MAX_QUESTION_CHARS} characters`)
    const picked = selectionOf(selection)
    if (picked === null) return refused(`name between 1 and ${MAX_ASKED} blocks or connections that are selected`)
    const opened = this.#session.opened
    if (opened === null) return { ok: false, reason: 'nothing-open', detail: 'nothing is open in the editor that the agent may see. Open the linked diagram and allow it first.' }
    if (typeof baseRevision !== 'string' || !REVISION.test(baseRevision)) return refused('the request carries the revision of the open diagram')
    if (baseRevision !== opened.revision) return { ok: false, reason: 'stale', detail: 'the diagram changed since you looked. Ask again from the diagram as it is now.' }
    const same = (keys: string[], selected: string[]) => keys.length === selected.length && new Set(keys).size === keys.length && keys.every(key => selected.includes(key))
    if (!same(picked.nodes, opened.selection.nodes) || !same(picked.edges, opened.selection.edges)) {
      return refused('The selection changed. Wait for the link to update, then ask again.')
    }
    const model = opened.diagram as Model
    const inDiagram = (id: string, of: { id: string }[]) => of.some((item) => item.id === id)
    if (!picked.nodes.every((id) => inDiagram(id, model.nodes)) || !picked.edges.every((id) => inDiagram(id, model.edges))) return refused('the selection names a block or connection that is not in the open diagram')

    this.#remember(requestId)
    const turn: Turn = { requestId, baseRevision, state: 'running', progress: [], answer: null, reason: null, usage: null, question, selection: picked }
    this.#turn = turn
    this.#run(turn, opened)
    return { ok: true, requestId }
  }

  /** Ends the running turn when the id is the one it was started with. Returns whether a turn was ended. */
  cancel(value: unknown): boolean {
    const turn = this.#turn
    if (turn === null || turn.state !== 'running' || !isRecord(value) || value.requestId !== turn.requestId) return false
    this.#end('cancelled', null)
    return true
  }

  /** Ends the running turn and closes the client. The link keeps its last turn for the page to read. */
  close(): void {
    this.#end('cancelled', 'the link was closed')
    this.#offStop()
    this.#offUnshare()
    this.#client.close()
  }

  #remember(requestId: string): void {
    this.#used.add(requestId)
    if (this.#used.size > MAX_REMEMBERED_ASKS) this.#used.delete(this.#used.values().next().value ?? '')
  }

  /** Ends the running turn with a state and a reason, and ends the client's process. A settled turn is left as it is. */
  #end(state: AskTurnState, reason: string | null): void {
    const turn = this.#turn
    if (turn === null || turn.state !== 'running') return
    const cancel = this.#cancelRun
    this.#settle(turn, state, reason)
    cancel?.()
  }

  #settle(turn: Turn, state: AskTurnState, reason: string | null, answer: string | null = null): void {
    turn.state = state
    turn.reason = reason
    if (answer !== null) turn.answer = answer
    this.#cancelRun = null
  }

  #hear(turn: Turn, event: AskEvent): void {
    if (turn.state !== 'running') return
    if (event.type === 'progress') turn.progress = [...turn.progress, event.text].slice(-MAX_PROGRESS_LINES)
    else turn.usage = { inputTokens: event.inputTokens, outputTokens: event.outputTokens }
  }

  #run(turn: Turn, opened: OpenDiagram): void {
    let run: AskRun
    try {
      run = this.#client.run({ prompt: askPromptOf(opened, turn.question, turn.selection), schema: ASK_SCHEMA }, (event) => this.#hear(turn, event))
    } catch (error) {
      return this.#settle(turn, 'error', error instanceof Error ? error.message : 'the client could not be started')
    }
    this.#cancelRun = () => run.cancel()
    // Bounded in time: a turn that runs too long is ended and said so, and never started again on its own.
    const timeout = setTimeout(() => {
      if (turn.state !== 'running') return
      this.#settle(turn, 'timed-out', `the client took longer than ${Math.round(MAX_ASK_MS / 60_000)} minutes and was ended`)
      run.cancel()
    }, MAX_ASK_MS)
    timeout.unref()
    run.reply.then(
      (reply) => {
        clearTimeout(timeout)
        if (turn.state === 'running') void this.#answered(turn, reply.kind, reply)
      },
      (error: unknown) => {
        clearTimeout(timeout)
        // A cancel has already settled the turn; only a failure the client reports itself gets here.
        if (turn.state === 'running') this.#settle(turn, error instanceof AskCancelled ? 'cancelled' : 'error', error instanceof Error ? error.message : 'the client failed')
      },
    )
  }

  /** Settles a turn the client replied to. A proposal is checked and held as a suggestion, against the revision the person asked about. */
  async #answered(turn: Turn, kind: 'answer' | 'proposal' | 'refused', reply: { answer?: string; proposal?: unknown; reason?: string }): Promise<void> {
    if (this.#session.opened?.revision !== turn.baseRevision) return this.#settle(turn, 'stale', 'The diagram changed. Ask again from the current view.')
    if (kind === 'answer') return this.#settle(turn, 'answered', null, reply.answer ?? null)
    if (kind === 'refused') return this.#settle(turn, 'refused', reply.reason ?? 'the client declined to answer')
    const opened = this.#session.opened
    // Rechecked the way a suggestion is: the diagram must still be the one the question was asked of.
    if (opened === null || opened.revision !== turn.baseRevision) return this.#settle(turn, 'stale', 'the diagram changed while the client was thinking, so its proposal was not kept. Ask again.')
    const read = suggestionOf(reply.proposal, turn.baseRevision)
    if (!read.ok) return this.#settle(turn, 'error', read.detail)
    let problem
    try {
      problem = await suggestionPatchProblem(read.suggestion.patch, opened.diagram, this.#registry)
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      problem = { message: error.message }
    }
    // The person may have stopped the turn while the patch was being checked.
    if (turn.state !== 'running') return
    if (problem !== null) return this.#settle(turn, 'error', `the proposal does not hold: ${problem.message}`)
    const held = this.#session.hold(read.suggestion)
    if (held.ok) return this.#settle(turn, 'proposed', null)
    if (held.reason === 'stale' || held.reason === 'nothing-open') return this.#settle(turn, 'stale', 'the diagram changed while the client was thinking, so its proposal was not kept. Ask again.')
    if (held.reason === 'waiting') return this.#settle(turn, 'error', 'a suggestion is already waiting for you. Look at it before asking for another.')
    return this.#settle(turn, 'error', 'the proposal could not be held')
  }
}
