/*
 * The page's side of the local link: the server its own address came from (cli/src/link), proved
 * with a session secret on every ask. The secret never leaves memory: it is not kept in the
 * browser's storage, and it goes out only in a header. The one-time code that is exchanged for it
 * is the one thing an address carries, and it is taken out of the address as soon as it is used.
 */

/** What the link reads of the one file it serves. */
export type LinkFile = { name: string; path: string; revision: string; text: string }

/** What the page shares of what is open: the diagram as it is on screen now, and what is picked. */
export type SharedOpen = { name: string; diagram: unknown; selection: { nodes: string[]; edges: string[] } }

export type LocalLinkClient = {
  readFile(): Promise<LinkFile>
  /** Saves the file as it was opened, by the revision it was read with. Refuses when it changed on disk since. */
  saveFile(text: string, revision: string): Promise<{ revision: string }>
  shareOpen(state: SharedOpen): Promise<{ revision: string }>
  /** Takes back what was shared: the agent's side then has nothing open, until the page shares again. */
  unshareOpen(): Promise<void>
  /** What the link holds: the shared revision, the waiting suggestion, and the client of an Ask when the link has one. */
  readOpen(): Promise<{ revision: string | null; suggestion: unknown; client: unknown }>
  /** Clears the waiting suggestion made for this revision, once the person accepted or discarded it. */
  clearSuggestion(baseRevision: string, suggestionId?: string): Promise<void>
  /** Sends one question to the link's client. Refused with a status and reason when a turn runs, the id was used, or the revision is stale. */
  askTurn(request: AskRequest): Promise<{ requestId: string }>
  /** The turn the link holds, running or settled, or null before any. Refused as no link when it is not whole. */
  readTurn(): Promise<AskTurn | null>
  /** Asks the link to end the running turn of this request id. */
  cancelTurn(requestId: string): Promise<void>
  /** Ends the link from the page: nothing can be read or saved afterwards. */
  stop(): Promise<void>
  /** Tells the link that the page is closing. It is sent without waiting, and carries neither the secret nor the drawing. */
  leave(): void
  /** Refuses every later request here, without sending it: the port may belong to another program by then. */
  close(): void
}

/** The link's refusal, with the status it sent and the reason it gave. */
export class LinkRefused extends Error {
  readonly status: number
  readonly error: string
  readonly reason: string | undefined
  constructor(status: number, error: string, reason?: string) {
    super(`${status} ${error}`)
    this.status = status
    this.error = error
    this.reason = reason
  }
}

import { askClientOf, askTurnOf } from '../agentAsk.ts'
import type { AskRequest, AskTurn } from '../agentAsk.ts'
import { localLinkCodeIn } from './asked.ts'
import { isLinkProof, linkProof, newChallenge } from './proof.ts'
export { localLinkCodeIn }

/** How long a request may take before it counts as unanswered. A save can carry a large file. */
const ANSWER_WITHIN_MS = 10_000
const SAVE_WITHIN_MS = 30_000

const SECRET = /^[A-Za-z0-9_-]{32,128}$/

/** What the page asks the link with; the browser's fetch, unless a test hands in its own link. */
export type LinkFetch = (url: string, init?: RequestInit) => Promise<Response>

/** Asks the link for JSON, carrying the secret as a header. Anything but an answer is a refusal. */
async function ask(secret: string | null, origin: string, fetch: LinkFetch, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(`${origin}${path}`, {
      method,
      signal: AbortSignal.timeout(path === '/link/file' ? SAVE_WITHIN_MS : ANSWER_WITHIN_MS),
      headers: { ...(secret === null ? {} : { authorization: `Bearer ${secret}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    // Nothing came back: the command may have stopped, or the socket is gone.
    throw new LinkRefused(0, 'offline')
  }
  let parsed: unknown = null
  try {
    parsed = await response.json()
  } catch {
    // Not the link's words: refused below by the status alone.
  }
  if (!response.ok) {
    const { error, reason } = typeof parsed === 'object' && parsed !== null ? (parsed as { error?: unknown; reason?: unknown }) : {}
    throw new LinkRefused(response.status, typeof error === 'string' ? error : 'refused', typeof reason === 'string' ? reason : undefined)
  }
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
}

/** Checks that the command this page paired with is the one that answers. Throws LinkRefused with 410 when something else does. */
async function checkIsLink(secret: string, origin: string, fetch: LinkFetch): Promise<void> {
  const challenge = newChallenge()
  let proof: unknown
  try {
    proof = (await ask(null, origin, fetch, 'POST', '/link/prove', { challenge })).proof
  } catch (error) {
    if (error instanceof LinkRefused && error.status === 0) throw error
    throw new LinkRefused(410, 'not the link')
  }
  if (!(await isLinkProof(secret, challenge, proof))) throw new LinkRefused(410, 'not the link')
}

/** Reads a revision from an answer. Throws when there is none: then something other than the link answered. */
function revisionIn(answer: Record<string, unknown>): string {
  if (typeof answer.revision !== 'string' || !answer.revision.startsWith('sha256:')) throw new LinkRefused(410, 'not the link')
  return answer.revision
}

/** A client for a paired page: every request first checks who answers, then carries the secret the code was exchanged for, until it is closed. */
export function localLinkClient(secret: string, origin: string, fetch: LinkFetch = globalThis.fetch): LocalLinkClient {
  let isClosed = false
  // Made beforehand: a page that is closing has no time for it.
  let leavingProof: string | null = null
  void linkProof(secret, 'leaving').then((proof) => { leavingProof = proof }, () => undefined)
  const send = async (method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    if (isClosed) throw new LinkRefused(410, 'stopped')
    await checkIsLink(secret, origin, fetch)
    // It may have been closed while the proof was on its way.
    if (isClosed) throw new LinkRefused(410, 'stopped')
    return ask(secret, origin, fetch, method, path, body)
  }
  return {
    readFile: async () => (await send('GET', '/link/file')) as unknown as LinkFile,
    saveFile: async (text, revision) => ({ revision: revisionIn(await send('PUT', '/link/file', { revision, text })) }),
    shareOpen: async (state) => ({ revision: revisionIn(await send('PUT', '/link/open', state)) }),
    unshareOpen: async () => void (await send('DELETE', '/link/open')),
    readOpen: async () => {
      const answer = await send('GET', '/link/open')
      if (!('suggestion' in answer) || answer.revision === undefined) throw new LinkRefused(410, 'not the link')
      return { revision: answer.revision === null ? null : revisionIn(answer), suggestion: answer.suggestion, client: askClientOf(answer.client) }
    },
    clearSuggestion: async (baseRevision, suggestionId) => void (await send('DELETE', '/link/suggestion', { baseRevision, suggestionId })),
    askTurn: async (request) => {
      const answer = await send('POST', '/link/ask', request)
      if (answer.accepted !== true || answer.requestId !== request.requestId) throw new LinkRefused(500, 'not sent')
      return { requestId: request.requestId }
    },
    readTurn: async () => {
      const answer = await send('GET', '/link/ask')
      if (!('turn' in answer)) throw new LinkRefused(410, 'not the link')
      const turn = askTurnOf(answer.turn)
      if (turn === null && answer.turn !== null) throw new LinkRefused(410, 'not the link')
      return turn
    },
    cancelTurn: async (requestId) => {
      const result = await send('DELETE', '/link/ask', { requestId })
      if (result.cancelled !== true) throw new LinkRefused(409, 'not stopped')
    },
    stop: async () => {
      if ((await send('POST', '/link/stop', {})).stopped !== true) throw new LinkRefused(500, 'not stopped')
    },
    leave: () => {
      if (!isClosed && leavingProof !== null) navigator.sendBeacon(`${origin}/link/leave`, JSON.stringify({ proof: leavingProof }))
    },
    close: () => {
      isClosed = true
    },
  }
}

/**
 * Exchanges the one-time code for the session secret and takes the code out of the address, so
 * a reload, a history entry or a copied link carries nothing that works twice. Throws
 * LinkRefused when the link does not accept the code; the address is then left as it is.
 */
export async function pairLocalLink(code: string | null, page: { origin: string; path: string; replaceState: (url: string) => void }, fetch: LinkFetch = globalThis.fetch): Promise<LocalLinkClient> {
  const { secret } = (await ask(null, page.origin, fetch, 'POST', '/link/pair', { code })) as { secret: string }
  if (!SECRET.test(secret)) throw new LinkRefused(500, 'refused')
  // The path without its #: what is left is what the page is, and no history entry holds the code.
  page.replaceState(page.path)
  return localLinkClient(secret, page.origin, fetch)
}
