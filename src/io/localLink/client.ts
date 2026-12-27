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
  readOpen(): Promise<{ revision: string | null; suggestion: unknown }>
  /** Clears the waiting suggestion made for this revision, once the person accepted or discarded it. */
  clearSuggestion(baseRevision: string): Promise<void>
  /** Ends the link from the page: nothing can be read or saved afterwards. */
  stop(): Promise<void>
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

import { localLinkCodeIn } from './asked.ts'
export { localLinkCodeIn }

const SECRET = /^[A-Za-z0-9_-]{32,128}$/

/** What the page asks the link with; the browser's fetch, unless a test hands in its own link. */
export type LinkFetch = (url: string, init?: RequestInit) => Promise<Response>

/** Asks the link for JSON, carrying the secret as a header. Anything but an answer is a refusal. */
async function ask(secret: string | null, origin: string, fetch: LinkFetch, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(`${origin}${path}`, {
      method,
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

/** A client for a paired page: every ask carries the secret the code was exchanged for. */
export function localLinkClient(secret: string, origin: string, fetch: LinkFetch = globalThis.fetch): LocalLinkClient {
  return {
    readFile: async () => (await ask(secret, origin, fetch, 'GET', '/link/file')) as unknown as LinkFile,
    saveFile: async (text, revision) => (await ask(secret, origin, fetch, 'PUT', '/link/file', { revision, text })) as { revision: string },
    shareOpen: async (state) => ({ revision: String((await ask(secret, origin, fetch, 'PUT', '/link/open', state)).revision) }),
    unshareOpen: async () => void (await ask(secret, origin, fetch, 'DELETE', '/link/open')),
    readOpen: async () => (await ask(secret, origin, fetch, 'GET', '/link/open')) as { revision: string | null; suggestion: unknown },
    clearSuggestion: async (baseRevision) => void (await ask(secret, origin, fetch, 'DELETE', '/link/suggestion', { baseRevision })),
    stop: async () => void (await ask(secret, origin, fetch, 'POST', '/link/stop', {})),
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
