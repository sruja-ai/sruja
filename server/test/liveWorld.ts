import { createServer, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { expect } from 'vitest'
import type { LiveServerMessage } from '../../src/io/liveSession.ts'
import { answer, type Env } from '../src/service.ts'
import { liveSessions, type LiveSessions, type LiveTiming } from '../src/live/liveHub.ts'
import { toRequest, writeResponse } from '../src/nodeAdapter.ts'
import { shareRecords } from '../src/shareRecords.ts'
import type { LiveDb } from '../src/live/liveDb.ts'
import type { Who } from '../src/http.ts'
import { aFakeDb } from './shareDb.ts'

/* A team link with a live session, on the in-memory database, over real sockets. One or two service instances share the database. */

const START = Date.UTC(2026, 11, 27)
export const ORIGIN = 'https://app.example'
export const DIAGRAM = { version: 1, nodes: [{ id: 'a', name: 'A', type: 'service' }], edges: [] }
export const SNAPSHOT = { version: 1, nodes: DIAGRAM.nodes, edges: [] }
let linksMade = 0

/** Opens a socket as the page does, from `origin`. Node's own client takes headers that the type of the browser's does not. */
export function openSocket(url: string, origin: string): WebSocket {
  return new WebSocket(url, { headers: { Origin: origin } } as unknown as string[])
}

/** One socket, as the app opens it: signed in with its person's id as the token. */
export class LiveClient {
  readonly uid: string
  readonly messages: LiveServerMessage[] = []
  private waiting: (() => void)[] = []
  /** The socket itself, for a test that sends what the app never would. */
  readonly socket: WebSocket
  readonly closed: Promise<{ code: number; reason: string }>
  readonly opened: Promise<void>

  constructor(url: string, uid: string, origin: string = ORIGIN) {
    this.uid = uid
    this.socket = openSocket(url, origin)
    this.socket.onmessage = (event) => {
      this.messages.push(JSON.parse(String(event.data)) as LiveServerMessage)
      for (const one of this.waiting.splice(0)) one()
    }
    this.closed = new Promise((resolve) => {
      this.socket.onclose = (event) => resolve({ code: event.code, reason: event.reason })
    })
    this.opened = new Promise((resolve, reject) => {
      this.socket.onopen = () => resolve()
      this.socket.onerror = () => reject(new Error('the socket was refused'))
    })
  }

  send(message: unknown): void {
    this.socket.send(JSON.stringify(message))
  }

  start(linkMadeAt: string): void {
    this.send({ type: 'start', token: this.uid, linkMadeAt })
  }

  join(linkMadeAt: string, session?: string, showName?: boolean): void {
    this.send({ type: 'join', token: this.uid, linkMadeAt, ...(session === undefined ? {} : { session }), ...(showName === undefined ? {} : { showName }) })
  }

  request(): void {
    this.send({ type: 'request' })
  }

  grant(id: string): void {
    this.send({ type: 'grant', id })
  }

  decline(id: string): void {
    this.send({ type: 'decline', id })
  }

  release(): void {
    this.send({ type: 'release' })
  }

  take(): void {
    this.send({ type: 'take' })
  }

  /** A frame of changes, as the editor sends one, under the generation the sender holds where it is a reader's. */
  frame(n: number, changes: unknown[], g?: number): void {
    this.send({ type: 'frame', n, changes, ...(g === undefined ? {} : { g }) })
  }

  /** The first message of this type not read yet, typed as that message, or a failure after `ms`. */
  next<T extends LiveServerMessage['type']>(type: T, ms?: number): Promise<Extract<LiveServerMessage, { type: T }>>
  next(types: readonly LiveServerMessage['type'][], ms?: number): Promise<LiveServerMessage>
  next(type: LiveServerMessage['type'] | readonly LiveServerMessage['type'][], ms = 3000): Promise<LiveServerMessage> {
    const types: readonly LiveServerMessage['type'][] = Array.isArray(type) ? type : [type]
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${types.join('|')} within ${ms} ms; got ${JSON.stringify(this.messages)}`)), ms)
      const look = () => {
        const at = this.messages.findIndex((one) => types.includes(one.type))
        if (at === -1) {
          this.waiting.push(look)
          return
        }
        clearTimeout(timer)
        resolve(this.messages.splice(at, 1)[0]!)
      }
      look()
    })
  }

  close(): void {
    this.socket.close()
  }
}

/** A raw client that has done the handshake, or the status line it got instead. */
export function rawUpgrade(port: number, path: string, headers: Record<string, string | undefined>): Promise<string> {
  return rawConnect(port, path, headers, Buffer.alloc(0))
}

/**
 * A raw client that asks for an upgrade and, in the same write, sends bytes after the headers: as far as the service
 * knows, they came with the handshake. Resolves with the status line once the first bytes of the answer arrive.
 */
export function rawConnect(port: number, path: string, headers: Record<string, string | undefined>, after: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      const lines = Object.entries({ Host: 'share.example', ...headers }).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}: ${value}`)
      socket.write(Buffer.concat([Buffer.from(`GET ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`), after]))
    })
    socket.once('data', (data) => {
      resolve(data.toString().split('\r\n')[0]!)
      socket.destroy()
    })
    socket.on('error', reject)
  })
}

/** Resolves once `ready` holds, asking for a moment rather than sleeping a fixed time: a slow machine is not a failure. */
export async function waitFor(ready: () => boolean, ms = 2000): Promise<void> {
  const until = Date.now() + ms
  while (!ready()) {
    if (Date.now() > until) throw new Error('not ready in time')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Lets what was started run before the next step, where a socket is involved and no message says it is done. */
export const settle = (ms = 60) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export type LiveWorldOptions = { sessionDb?: LiveDb; instances?: number; timing?: Partial<LiveTiming>; flag?: boolean; control?: boolean }

export async function liveWorld(audience: 'named' | 'workspace' = 'named', { instances = 1, timing, flag = true, control = false, sessionDb }: LiveWorldOptions = {}) {
  // A watch the test delays is waited for only a moment, a room's word on the link grows old within it, and a read is
  // given only a moment to come back: so no test sits near the timeout of its messages.
  const waits: Partial<LiveTiming> = { linkWaitMs: 300, linkFreshMs: 300, linkReadMs: 300, ...timing }
  let at = START
  const id = `live${String(100000000000 + linksMade++)}`
  // The links where the records keep them, and the sessions in a store of their own: as the running service keeps them apart.
  const linkDb = aFakeDb()
  const db = aFakeDb()
  const records = shareRecords(linkDb, () => new Date(at))
  const people = new Map<string, Who>()
  const signUp = (uid: string, over: Partial<Who> = {}) =>
    people.set(uid, { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', signInProvider: 'google.com', ...over })
  for (const uid of ['ana', 'ben', 'cat', 'dan']) signUp(uid)
  /** While a gate is set, every sign-in waits for it: an admission under way that a test wants to interrupt. */
  let signInGate: { promise: Promise<void>; asked: number } | undefined
  const holdSignIns = () => {
    let open = () => {}
    const promise = new Promise<void>((resolve) => {
      open = resolve
    })
    const gate = { promise, asked: 0 }
    signInGate = gate
    return {
      get asked() {
        return signInGate === gate ? gate.asked : -1
      },
      release: () => {
        if (signInGate === gate) signInGate = undefined
        open()
      },
    }
  }
  /** Every token the service has been asked to verify, so a test can wait for a sign-in to be read. */
  const verified: string[] = []
  const verifyFirebase = async (token: string): Promise<Who | null> => {
    verified.push(token)
    const who = people.get(token)
    if (signInGate) {
      signInGate.asked++
      await signInGate.promise
    }
    // The sign-in is as new as now unless a test says otherwise, and good for an hour as Firebase's are.
    return who ? { authTime: at / 1000, tokenExp: at / 1000 + 3600, ...who } : null
  }
  const hubs: LiveSessions[] = []
  const servers: Server[] = []
  for (let instance = 0; instance < instances; instance++) {
    const hub = liveSessions({ db: sessionDb ?? db, linkDb, records, verifyFirebase, allowedOrigins: ORIGIN, now: () => at, timing: waits, control })
    const server = createServer((req, res) => {
      void answer(toRequest(req), env, () => at).then((response) => writeResponse(res, response))
    })
    // As `main.ts` wires it: an upgrade is answered only where the sessions run.
    if (flag) server.on('upgrade', hub.upgrade)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    hubs.push(hub)
    servers.push(server)
  }
  const env: Env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    RECORDS: records,
    LIVE_SESSIONS: flag,
    LIVE: flag ? hubs[0]! : undefined,
    LIVE_CONTROL: flag && control,
    ALLOWED_ORIGINS: ORIGIN,
    clientAddress: () => '192.0.2.1',
    verifyFirebase,
  }
  const call = async (uid: string, method: string, path = '', body?: unknown) => {
    const sent = body === undefined ? {} : { body: JSON.stringify(body) }
    const response = await answer(new Request(`https://share.example/s/${id}${path}`, { method, headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json' }, ...sent }), env, () => at)
    const text = await response.text()
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, any> | null }
  }
  const config = async () => (await answer(new Request('https://share.example/config'), env, () => at)).json() as Promise<Record<string, unknown>>
  const access = (uid: string, body: unknown) => call(uid, 'POST', '/access', body)
  const publish = (uid = 'ana') => call(uid, 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, ...(audience === 'named' ? { audience } : {}) })
  const addReader = async (uid: string) => {
    expect((await access('ana', { action: 'add-reader', email: `${uid}@example.org` })).status).toBe(200)
    expect((await call(uid, 'GET')).status).toBe(200)
  }
  expect((await publish()).status).toBe(201)
  if (audience === 'named') await addReader('ben')
  // The link was made at the publish, as the records' clock sees it.
  const madeAt = new Date(at).toISOString()
  const port = (instance: number) => (servers[instance]!.address() as AddressInfo).port
  const connect = (uid: string, instance = 0, origin = ORIGIN) => new LiveClient(`ws://127.0.0.1:${port(instance)}/s/${id}/live`, uid, origin)
  const sweep = () => Promise.all(hubs.map((hub) => hub.sweep()))
  const close = async () => {
    await Promise.all(hubs.map((hub) => hub.close()))
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))))
  }
  return { id, db, linkDb, records, env, hubs, servers, people, verified, signUp, holdSignIns, call, config, access, publish, addReader, madeAt, connect, port, sweep, close, timing: waits, wait: (ms: number) => { at += ms }, now: () => at }
}

export type LiveWorld = Awaited<ReturnType<typeof liveWorld>>
