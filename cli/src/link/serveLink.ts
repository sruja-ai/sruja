import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { isRecord } from '../../../src/model/guards.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import type { GrantedRoot } from '../mcp/paths.ts'
import { InputError } from '../readInput.ts'
import { AskTurns } from './ask.ts'
import type { AskClient } from './askClient.ts'
import type { EditorFiles } from './editorFiles.ts'
import { LINK_HEADERS_TIMEOUT_MS, LINK_REQUEST_TIMEOUT_MS, MAX_LINK_BODY_BYTES, MAX_LINK_CONNECTIONS } from './limits.ts'
import { readLinkedFile, saveLinkedFile } from './linkedFile.ts'
import type { LinkedFile } from './linkedFile.ts'
import type { LinkSession } from './session.ts'

/*
 * The link's own small HTTP server. It listens on 127.0.0.1 only, answers only the exact address
 * it listens on (Host and Origin), serves the packaged editor from memory, and offers the page
 * four things behind the session secret: read the one file, save it, share what is open or take
 * that back, and stop. With a client for an Ask, a fifth: send one question, read its turn, and
 * cancel it. Nothing here is reached by an agent's tool: those go through the session directly.
 */

export type LinkServer = {
  /** The exact address served, and the only Host and Origin answered: `http://127.0.0.1:<port>`. */
  readonly origin: string
  readonly port: number
  /** The page's address for the browser, carrying the one-time code after its #. */
  readonly url: string
  /** Resolved once the server has closed, after a stop or `close`. */
  readonly closed: Promise<void>
  /** Stops the session and closes the server. */
  close(): Promise<void>
}

/** The requests that carry no secret: each checks a code or a proof of its own. */
const WITHOUT_SECRET = new Set(['/link/pair', '/link/prove', '/link/leave'])

export type LinkServerOptions = {
  session: LinkSession
  file: LinkedFile
  roots: readonly GrantedRoot[]
  editor: EditorFiles
  registry: Registry
  /** Called when a page asks without a valid code or secret, once per run of such asks, so the command can say how to get a new code. */
  onUnpaired: () => void
  /** The client an Ask runs, when the command was started with one. Without it there is no /link/ask and the page shows no Ask. */
  ask?: AskClient
}

/** A request that is answered with a status and a short reason instead of what it asked for. */
class Refused extends Error {
  readonly status: number
  constructor(status: number, reason: string) {
    super(reason)
    this.status = status
  }
}

const BEARER = /^Bearer ([A-Za-z0-9_-]+)$/
const REVISION = /^sha256:[0-9a-f]{64}$/
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'] as const

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>

/**
 * Reads one request body whole, refusing it over the cap. A body past the cap is still read to
 * its end before the refusal goes back: closing the socket on an unread body would reset the
 * connection before the browser could read the answer.
 */
function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let over = false
    req.on('data', (chunk: Buffer) => {
      size += chunk.byteLength
      if (size > MAX_LINK_BODY_BYTES) over = true
      else chunks.push(chunk)
    })
    req.on('end', () => (over ? reject(new Refused(413, 'the body is over the limit')) : resolve(Buffer.concat(chunks))))
    req.on('error', () => reject(new Refused(400, 'the body could not be read')))
  })
}

/**
 * The body as one JSON object, or a refusal. What it holds is checked by whoever knows what it
 * should be: a save's text is one string as long as a file, so the reader judges it, while the
 * shape limits of cli/src/limits.ts are applied by the session to what a page shares.
 */
async function jsonObject(req: IncomingMessage): Promise<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = JSON.parse((await readBody(req)).toString('utf8'))
  } catch (error) {
    if (error instanceof Refused) throw error
    throw new Refused(400, 'the body is not JSON')
  }
  if (!isRecord(parsed)) throw new Refused(400, 'the body is not one JSON object')
  return parsed
}

/** Starts the link on a free port of 127.0.0.1 and returns its address. Nothing is served before this resolves. */
export async function serveLink(options: LinkServerOptions): Promise<LinkServer> {
  const { session, file, roots, editor, registry, onUnpaired, ask } = options
  const sockets = new Set<Socket>()
  let toldUnpaired = false
  const turns = ask === undefined ? null : new AskTurns({ session, registry, ask })

  const json = (res: ServerResponse, status: number, value: Record<string, unknown>): void => {
    const bytes = Buffer.from(JSON.stringify(value))
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.byteLength })
    res.end(bytes)
  }

  // A page without a valid code or secret is told so; the command hears of it once per run, not per request.
  const unpaired = (res: ServerResponse): void => {
    json(res, 401, { error: 'unpaired' })
    if (toldUnpaired) return
    toldUnpaired = true
    onUnpaired()
  }

  // Saves go one after the other: two sent at once with the same revision would each find the file unchanged, and the later write would quietly take the first's place.
  let saving: Promise<unknown> = Promise.resolve()
  const oneAtATime = <T>(save: () => Promise<T>): Promise<T> => {
    const outcome = saving.then(save)
    // Whatever came of one save, the next has its turn.
    saving = outcome.then(
      () => undefined,
      () => undefined,
    )
    return outcome
  }

  const save = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { revision, text } = await jsonObject(req)
    // The revision is the one the page opened the file with, so it has the shape of one before it is compared with the disk.
    if (typeof revision !== 'string' || !REVISION.test(revision) || typeof text !== 'string') throw new Refused(400, 'a save carries the revision it opened with and the file text')
    const outcome = await oneAtATime(() => saveLinkedFile(file, roots, { revision, text }, registry))
    if (outcome.ok) {
      toldUnpaired = false
      session.fileIs(outcome.revision)
      return json(res, 200, { revision: outcome.revision })
    }
    const status = { conflict: 409, moved: 410, gone: 410, tooLarge: 413, unreadable: 400, failed: 500 }[outcome.problem]
    json(res, status, { error: outcome.problem, reason: outcome.reason })
  }

  // Only with a client: the page sends one question, reads its turn, and may cancel it. Nothing here is retried, and no repeat of a request sends again.
  const askRoutes: Record<string, Partial<Record<(typeof METHODS)[number], Handler>>> = turns === null ? {} : {
    '/link/ask': {
      POST: async (req, res) => {
        const started = await turns.start(await jsonObject(req))
        if (started.ok) return json(res, 200, { accepted: true, requestId: started.requestId })
        // A request that cannot start is the page's to show: a wrong shape is its fault, a state it could not know is a conflict.
        json(res, started.reason === 'refused' ? 400 : 409, { error: started.reason, reason: started.detail })
      },
      GET: async (_req, res) => json(res, 200, { turn: turns.current }),
      DELETE: async (req, res) => json(res, 200, { cancelled: turns.cancel(await jsonObject(req)) }),
    },
  }

  const routes: Record<string, Partial<Record<(typeof METHODS)[number], Handler>>> = {
    '/link/pair': {
      POST: async (req, res) => {
        const pairing = session.pair((await jsonObject(req)).code)
        if (pairing.ok) {
          toldUnpaired = false
          return json(res, 200, { secret: pairing.secret })
        }
        if (pairing.reason === 'stopped') return json(res, 410, { error: 'stopped' })
        unpaired(res)
      },
    },
    // Asked without the secret, since the page does not send it before it knows who answers.
    '/link/prove': {
      POST: async (req, res) => {
        const proof = session.prove((await jsonObject(req)).challenge)
        if (proof === null) throw new Refused(401, 'unpaired')
        json(res, 200, { proof })
      },
    },
    // Sent as the page closes, when there is no time to ask who answers first, so it carries a proof and not the secret.
    '/link/leave': {
      POST: async (req, res) => {
        if (!session.leave((await jsonObject(req)).proof)) throw new Refused(401, 'unpaired')
        json(res, 200, { left: true })
      },
    },
    '/link/file': {
      GET: async (_req, res) => {
        try {
          const read = await readLinkedFile(file, roots)
          toldUnpaired = false
          session.fileIs(read.revision)
          json(res, 200, { name: file.name, path: file.given, revision: read.revision, text: read.text })
        } catch (error) {
          if (!(error instanceof InputError)) throw error
          json(res, 410, { error: 'gone', reason: error.message.slice(0, 200) })
        }
      },
      PUT: save,
    },
    '/link/open': {
      GET: async (_req, res) => {
        // A page the browser brings back after it closed hears that the link has ended, as a reloaded one does.
        if (session.left) throw new Refused(410, 'stopped')
        // The client of an Ask is named here, so the page knows whether to offer one; what it may reach is said with it.
        json(res, 200, { revision: session.opened?.revision ?? null, suggestion: session.suggestionForPage, client: ask === undefined ? null : { name: ask.name, access: ask.access } })
      },
      PUT: async (req, res) => {
        const shared = session.share(await jsonObject(req))
        if (shared.ok) return json(res, 200, { revision: shared.revision })
        throw new Refused(shared.reason === 'stopped' ? 410 : 400, shared.reason)
      },
      // The page has another diagram open, or the link refused what it tried to share: what it shared before is taken back, so the agent is not left with it as what is open now.
      DELETE: async (_req, res) => {
        session.unshare()
        json(res, 200, { revision: null })
      },
    },
    // The person accepted or discarded the suggestion on the page. The agent has no way to ask for this.
    '/link/suggestion': {
      DELETE: async (req, res) => {
        const { baseRevision, suggestionId } = await jsonObject(req)
        json(res, 200, { cleared: session.clearSuggestion(baseRevision, suggestionId) })
      },
    },
    ...(turns === null ? {} : askRoutes),
    '/link/stop': {
      POST: async (req, res) => {
        await jsonObject(req)
        // Answered first, then closed: the page reads that the stop was taken before its socket goes.
        res.once('finish', () => session.stop())
        json(res, 200, { stopped: true })
      },
    },
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    res.setHeader('Content-Security-Policy', editor.policy)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')

    if (req.url === undefined || !req.url.startsWith('/')) throw new Refused(400, 'not a request for this address')
    // Only the exact address served: another name for this machine, another port, or a site that rebinds its name to it, is refused.
    const host = `127.0.0.1:${port}`
    if (req.headers.host !== host || (req.headers.origin !== undefined && req.headers.origin !== origin)) throw new Refused(403, 'refused')
    const method = req.method ?? ''
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(req.url, origin).pathname)
    } catch {
      throw new Refused(400, 'the path cannot be read')
    }

    // The editor's files: only what the packaged list names, looked up as asked for, so no path reaches the disk.
    if (!pathname.startsWith('/link/')) {
      if (method !== 'GET' && method !== 'HEAD') throw new Refused(405, 'not a method for a file')
      const found = editor.files.get(pathname === '/' ? 'index.html' : pathname.slice(1))
      if (found === undefined) throw new Refused(404, 'no such file')
      res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': found.bytes.byteLength })
      res.end(method === 'HEAD' ? undefined : found.bytes)
      return
    }

    const route = routes[pathname]
    if (route === undefined) throw new Refused(404, 'no such request')
    const answer = route[method as (typeof METHODS)[number]]
    if (answer === undefined) throw new Refused(405, 'not a method for this request')
    if (WITHOUT_SECRET.has(pathname)) {
      if (pathname !== '/link/pair' && session.stopped) throw new Refused(410, 'stopped')
    } else {
      // A stopped link is said to be stopped, not mistaken for a page that came without a code.
      if (session.stopped) throw new Refused(410, 'stopped')
      const token = BEARER.exec(req.headers.authorization ?? '')?.[1]
      if (token === undefined || !session.authorize(token)) return unpaired(res)
    }
    await answer(req, res)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) return res.destroy()
      const status = error instanceof Refused ? error.status : 500
      json(res, status, { error: status === 500 ? 'failed' : error instanceof Error ? error.message : 'failed' })
    })
  })
  // What the server writes for a request it cannot even parse carries the same headers: nothing it answers is without them.
  server.on('clientError', (_error: Error, socket: { end: (chunk: string) => void }) => {
    socket.end(
      `HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Security-Policy: ${editor.policy}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nCross-Origin-Resource-Policy: same-origin\r\nContent-Length: 0\r\n\r\n`,
    )
  })
  // A request has its headers and its body within these times, and the page keeps a handful of connections.
  server.headersTimeout = LINK_HEADERS_TIMEOUT_MS
  server.requestTimeout = LINK_REQUEST_TIMEOUT_MS
  server.timeout = LINK_REQUEST_TIMEOUT_MS
  server.on('connection', (socket) => {
    if (sockets.size >= MAX_LINK_CONNECTIONS) return socket.destroy()
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })

  const closed = new Promise<void>((resolve) => server.once('close', () => resolve()))
  const closeServer = (): void => {
    if (!server.listening) return
    server.close()
    for (const socket of sockets) socket.destroy()
  }
  session.onStop(closeServer)
  // The client of an Ask goes with the link, however it ends, so nothing it wrote stays behind.
  if (turns !== null) session.onStop(() => turns.close())

  let port = 0
  let origin = ''
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error): void => reject(error)
    server.once('error', failed)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', failed)
      const address = server.address()
      if (address === null || typeof address === 'string') return reject(new Error('the link could not listen on 127.0.0.1'))
      port = address.port
      origin = `http://127.0.0.1:${port}`
      resolve()
    })
  })
  return {
    origin,
    port,
    url: `${origin}/#link=${session.code}`,
    closed,
    close: async () => {
      session.stop()
      if (server.listening) closeServer()
      await closed
    },
  }
}
