import { createServer, type IncomingMessage, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { expect } from 'vitest'
import type { LiveServerMessage } from '../../src/io/liveSession.ts'
import { answer, type Env } from '../src/service.ts'
import { liveSessions, type LiveSessions, type LiveTiming } from '../src/live/liveHub.ts'
import { toRequest, writeResponse } from '../src/nodeAdapter.ts'
import { shareRecords } from '../src/shareRecords.ts'
import type { Who } from '../src/http.ts'
import { refuseUpgrade } from '../src/live/ws.ts'
import { aFakeDb } from './shareDb.ts'

/* A team link with a live session, on the in-memory database, over real sockets. One or two service instances share the database. */

const START = Date.UTC(2026, 11, 27)
const ORIGIN = 'https://app.example'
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

  join(linkMadeAt: string, session?: string): void {
    this.send({ type: 'join', token: this.uid, linkMadeAt, ...(session === undefined ? {} : { session }) })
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

/** What a raw socket gets for an upgrade it asks for with these headers: the status line. */
export function rawUpgrade(port: number, path: string, headers: Record<string, string | undefined>): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      const lines = Object.entries({ Host: 'share.example', ...headers }).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}: ${value}`)
      socket.write(`GET ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`)
    })
    socket.once('data', (data) => {
      resolve(data.toString().split('\r\n')[0]!)
      socket.destroy()
    })
    socket.on('error', reject)
  })
}

export type LiveWorldOptions = { instances?: number; timing?: Partial<LiveTiming>; flag?: boolean }

export async function liveWorld(audience: 'named' | 'workspace' = 'named', { instances = 1, timing, flag = true }: LiveWorldOptions = {}) {
  let at = START
  const id = `live${String(100000000000 + linksMade++)}`
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(at))
  const people = new Map<string, Who>()
  const signUp = (uid: string, over: Partial<Who> = {}) =>
    people.set(uid, { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', signInProvider: 'google.com', ...over })
  for (const uid of ['ana', 'ben', 'cat', 'dan']) signUp(uid)
  const verifyFirebase = async (token: string): Promise<Who | null> => {
    const who = people.get(token)
    // The sign-in is as new as now unless a test says otherwise, and good for an hour as Firebase's are.
    return who ? { authTime: at / 1000, tokenExp: at / 1000 + 3600, ...who } : null
  }
  const hubs: LiveSessions[] = []
  const servers: Server[] = []
  for (let instance = 0; instance < instances; instance++) {
    const hub = liveSessions({ db, records, verifyFirebase, allowedOrigins: ORIGIN, now: () => at, timing })
    const server = createServer((req, res) => {
      void answer(toRequest(req), env, () => at).then((response) => writeResponse(res, response))
    })
    // As `main.ts` wires it: the sessions answer an upgrade, or it is a path that is not there.
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => (flag ? hub.upgrade(req, socket, head) : refuseUpgrade(socket, 404)))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    hubs.push(hub)
    servers.push(server)
  }
  const env: Env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    RECORDS: records,
    LIVE_SESSIONS: flag,
    LIVE: flag ? hubs[0]! : undefined,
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
  return { id, db, records, env, hubs, servers, people, signUp, call, config, access, publish, addReader, madeAt, connect, port, sweep, close, wait: (ms: number) => { at += ms }, now: () => at }
}

export type LiveWorld = Awaited<ReturnType<typeof liveWorld>>
