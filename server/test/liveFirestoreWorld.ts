import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Firestore } from '@google-cloud/firestore'
import { firestoreLiveDb } from '../src/firestoreLiveDb.ts'
import { firestoreShareDb } from '../src/firestoreShareDb.ts'
import { liveSessions, type LiveSessions } from '../src/live/liveHub.ts'
import type { LiveDb } from '../src/live/liveDb.ts'
import { toRequest, writeResponse } from '../src/nodeAdapter.ts'
import { answer, type Env } from '../src/service.ts'
import { shareRecords } from '../src/shareRecords.ts'
import { LiveClient } from './liveWorld.ts'

/*
 * Two whole service instances, each with a client of its own to each database, over the Firestore emulator, as two Cloud
 * Run instances are. A frame or a change of control kept by a transaction on one is watched by the other; access is
 * read again in a transaction; and the time a frame takes from one socket to another is measured. Each call makes a
 * project of its own, so suites running at once never see each other's links.
 */

const START = Date.UTC(2026, 11, 28)
export const ORIGIN = 'https://app.example'

/** The database the links are in, which is the one that is backed up, and the one of their own that sessions are kept in. */
const LINKS_DATABASE = '(default)'
const SESSIONS_DATABASE = 'live-sessions'

export const UPGRADE = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': 'c3J1amEtaXMtbGl2ZQ==', 'Sec-WebSocket-Version': '13', Origin: ORIGIN }

export async function twoInstances(flag = true, control = false) {
  const projectId = 'demo-live-' + crypto.randomUUID().slice(0, 8)
  const id = `live${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
  let at = START
  const linkMadeAt = new Date(at).toISOString()
  const whoIs = (token: string) => (token === '' ? null : { uid: token, email: `${token}@example.org`, emailVerified: true, hd: 'example.org', signInProvider: 'google.com', authTime: at / 1000, tokenExp: at / 1000 + 3600 })
  const verifyFirebase = async (token: string) => whoIs(token)
  /** Watch deliveries per instance, of the session documents: one a frame on the instance that only reads. */
  const deliveries: number[] = []
  /** Each instance's face of the links, as its sessions hold it: a test counts what they read. */
  const linkDbs: LiveDb[] = []
  const hubs: LiveSessions[] = []
  const servers: Server[] = []
  const clients: Firestore[] = []
  const envs: Env[] = []
  for (let instance = 0; instance < 2; instance++) {
    const links = new Firestore({ projectId, databaseId: LINKS_DATABASE })
    const sessions = new Firestore({ projectId, databaseId: SESSIONS_DATABASE })
    clients.push(links, sessions)
    const counted = (client: Firestore) => {
      const db = firestoreLiveDb(client)
      const watch = db.watch.bind(db)
      db.watch = (collection, doc, onData, onLost) => watch(collection, doc, (data, version) => {
        if (client === sessions) deliveries[instance] = (deliveries[instance] ?? 0) + 1
        onData(data, version)
      }, onLost)
      return db
    }
    const records = shareRecords(firestoreShareDb(links), () => new Date(at))
    const linkDb = counted(links)
    linkDbs.push(linkDb)
    const hub = liveSessions({ db: counted(sessions), linkDb, records, verifyFirebase, allowedOrigins: ORIGIN, now: () => at, control })
    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      RECORDS: records, LIVE_SESSIONS: flag, LIVE: flag ? hub : undefined, LIVE_CONTROL: flag && control, ALLOWED_ORIGINS: ORIGIN, clientAddress: () => '192.0.2.1', verifyFirebase,
    }
    const server = createServer((req, res) => {
      void answer(toRequest(req), env, () => at).then((response) => writeResponse(res, response))
    })
    // As `main.ts` wires it: an upgrade is answered only where the sessions run.
    if (flag) server.on('upgrade', hub.upgrade)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    hubs.push(hub)
    servers.push(server)
    envs.push(env)
  }
  const call = async (uid: string, method: string, path = '', body?: unknown) => {
    const sent = body === undefined ? {} : { body: JSON.stringify(body) }
    const response = await answer(new Request(`https://share.example/s/${id}${path}`, { method, headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json' }, ...sent }), envs[0]!, () => at)
    const text = await response.text()
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, any> | null }
  }
  const port = (instance: number) => (servers[instance]!.address() as AddressInfo).port
  const connect = (uid: string, instance = 0) => new LiveClient(`ws://127.0.0.1:${port(instance)}/s/${id}/live`, uid, ORIGIN)
  const sweep = () => Promise.all(hubs.map((hub) => hub.sweep()))
  const close = async () => {
    await Promise.all(hubs.map((hub) => hub.close()))
    for (const server of servers) await new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) })
    await Promise.all(clients.map((client) => client.terminate()))
  }
  const [links, db] = clients as [Firestore, Firestore]
  return { id, linkMadeAt, links, db, hubs, linkDbs, call, connect, port, sweep, close, deliveries, wait: (ms: number) => { at += ms }, now: () => at }
}

export type FirestoreWorld = Awaited<ReturnType<typeof twoInstances>>
