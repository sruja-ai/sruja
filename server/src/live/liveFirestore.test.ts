import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { DAY } from '../http.ts'
import { firestoreLiveDb } from '../firestoreLiveDb.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { liveSessions, type LiveSessions } from '../live/liveHub.ts'
import { LIVE_COLLECTION, readLink } from '../live/liveRecords.ts'
import { isNewer, type LiveDb } from '../live/liveDb.ts'
import { toRequest, writeResponse } from '../nodeAdapter.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { LiveClient, SNAPSHOT, rawUpgrade } from '../../test/liveWorld.ts'

/*
 * The live sessions on the Firestore emulator: what the database in memory cannot show. Two whole service instances,
 * each with its own client, share one Firestore, as two Cloud Run instances do. A frame is kept by one transaction and
 * watched by the other; access is read again in a transaction; a session is taken over, ended and expired; and the time
 * a frame takes from the owner's socket to a reader on another instance is measured.
 */

const START = Date.UTC(2026, 11, 28)
const ORIGIN = 'https://app.example'
const DIAGRAM = { version: 1, nodes: [{ id: 'a', name: 'A', type: 'service' }], edges: [] }
/** CI runs every Firestore suite at once, so a delivery can take a few seconds: these wait longer than the in-memory tests. */
const WAIT = 10_000
const UPGRADE = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': 'c3J1amEtaXMtbGl2ZQ==', 'Sec-WebSocket-Version': '13', Origin: ORIGIN }

/** The database the links are in, which is the one that is backed up, and the one of their own that sessions are kept in. */
const LINKS_DATABASE = '(default)'
const SESSIONS_DATABASE = 'live-sessions'

/** Two instances, each with a client of its own to each database, over the emulator's Firestore. */
async function twoInstances(flag = true) {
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
    const hub = liveSessions({ db: counted(sessions), linkDb, records, verifyFirebase, allowedOrigins: ORIGIN, now: () => at })
    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      RECORDS: records, LIVE_SESSIONS: flag, LIVE: flag ? hub : undefined, ALLOWED_ORIGINS: ORIGIN, clientAddress: () => '192.0.2.1', verifyFirebase,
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
  const [links, sessions] = clients as [Firestore, Firestore]
  return { id, linkMadeAt, links, db: sessions, hubs, linkDbs, call, connect, port, sweep, close, deliveries, wait: (ms: number) => { at += ms }, now: () => at }
}

type World = Awaited<ReturnType<typeof twoInstances>>

/** The owner on one instance, a reader on the other, and the session under way with one snapshot. */
async function underWay(world: World, frames = 0) {
  const owner = world.connect('ana', 0)
  await owner.opened
  owner.start(world.linkMadeAt)
  await owner.next('started', WAIT)
  owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
  await owner.next('ack', WAIT)
  const reader = world.connect('ben', 1)
  await reader.opened
  reader.join(world.linkMadeAt)
  await reader.next('joined', WAIT)
  await reader.next('snapshot', WAIT)
  for (let n = 2; n <= frames + 1; n++) {
    owner.send({ type: 'frame', n, changes: [{ op: 'move', layout: { a: { x: n, y: n, w: 200, h: 64 } } }] })
    await owner.next('ack', WAIT)
    await reader.next('changes', WAIT)
  }
  return { owner, reader }
}

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two instances: frames kept on one reach a reader on the other, access is rechecked, and the link is untouched', async () => {
  const world = await twoInstances()
  const { links, db, id } = world
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    // What a session must never touch: the diagram, its version and its history. Who may open the link is the link's own business.
    const published = async () => {
      const data = (await links.collection('shares').doc(id).get()).data()
      const versions = (await links.collection(`shares/${id}/versions`).orderBy('n').get()).docs.map((one) => one.data())
      return { diagramJson: data!.diagramJson, version: data!.version, publishedAt: data!.publishedAt, versions }
    }
    const before = await published()
    const { owner, reader } = await underWay(world)

    // Time from the owner's frame sent to the reader's receipt, across the owner's transaction and the other instance's watch.
    const latencies: number[] = []
    const deliveriesBefore = [...world.deliveries]
    const diagnose = async () => ({
      deliveries: world.deliveries,
      counts: world.hubs.map((hub) => hub.counts()),
      sizes: world.hubs.map((hub) => hub.size()),
      session: (await db.collection(LIVE_COLLECTION).doc(id).get()).data(),
      readerGot: reader.messages,
    })
    for (let n = 2; n <= 41; n++) {
      // Ten frames a second: within the bucket's fifteen, which counts by the service's clock.
      world.wait(100)
      const started = performance.now()
      owner.send({ type: 'frame', n, changes: [{ op: 'move', layout: { a: { x: n, y: n, w: 200, h: 64 } } }] })
      const [got] = await Promise.all([
        reader.next('changes', WAIT).catch(async (error: Error) => {
          throw new Error(`${error.message}\nstate: ${JSON.stringify(await diagnose())}`)
        }),
        owner.next('ack', WAIT),
      ])
      latencies.push(performance.now() - started)
      expect(got.n).toBe(n)
    }
    const sorted = latencies.toSorted((one, other) => one - other)
    const p = (q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!)
    // Measured on 27 December 2026: p50 3 ms, p95 3 ms, max 3 ms. The emulator is one machine; this only bounds a regression.
    expect(p(0.5)).toBeLessThan(200)
    expect(p(0.95)).toBeLessThan(500)
    const counts = world.hubs.map((hub) => hub.counts())
    // Forty frames cost one transaction each on the writer's instance, exactly one delivery each on the reader's, and no snapshot read.
    expect(counts[0]!.frames).toBe(41)
    expect(world.deliveries[1]! - deliveriesBefore[1]!).toBe(40)
    expect(counts[0]!.snapshotsRead + counts[1]!.snapshotsRead).toBe(0)

    // The reader is removed from the link: the other instance's watch of the link closes that reader at once.
    expect((await world.call('ana', 'POST', '/access', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(await world.call('ben', 'GET', '/live')).toMatchObject({ status: 403, body: { error: 'restricted' } })

    // The session is not the link: the same diagram, the same version, no new version.
    owner.send({ type: 'end' })
    expect(await owner.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'owner' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await published()).toEqual(before)
    const session = (await db.collection(LIVE_COLLECTION).doc(id).get()).data()
    expect(session).toMatchObject({ end: 'owner', n: 41, count: 41, wantBase: false, recentJson: '[]' })
    expect(session!.endedAt).toBeInstanceOf(Object)
    expect((await db.collection(LIVE_COLLECTION).doc(`${id}:base`).get()).exists).toBe(false)
    expect(await world.call('ana', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('competing writers on two instances: one starts, the other is taken; a stale frame and a gap are refused; a reader comes back', async () => {
  const world = await twoInstances()
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const first = world.connect('ana', 0)
    const second = world.connect('ana', 1)
    await Promise.all([first.opened, second.opened])
    first.start(world.linkMadeAt)
    second.start(world.linkMadeAt)
    const outcomes = await Promise.all([first.next('started', WAIT).then(() => 'started', () => 'closed'), second.next('started', WAIT).then(() => 'started', () => 'closed')])
    expect(outcomes.toSorted()).toEqual(['closed', 'started'])
    const [owner, other] = outcomes[0] === 'started' ? [first, second] : [second, first]
    expect((await other.closed).code).toBe(LIVE_CLOSE.taken)

    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 1 })
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    expect(await owner.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'stale', n: 1, kept: 1 })
    owner.send({ type: 'frame', n: 3, changes: [] })
    expect(await owner.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'gap', n: 3, kept: 1 })

    const reader = world.connect('ben', 1)
    await reader.opened
    reader.join(world.linkMadeAt)
    await reader.next('joined', WAIT)
    await reader.next('snapshot', WAIT)
    reader.close()
    await reader.closed
    const back = world.connect('ben', 0)
    await back.opened
    back.join(world.linkMadeAt)
    expect(await back.next('joined', WAIT)).toMatchObject({ type: 'joined', n: 1 })
    expect(await back.next('snapshot', WAIT)).toMatchObject({ type: 'snapshot', n: 1 })
    owner.send({ type: 'end' })
    expect(await back.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'owner' })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('a session ends when the link stops, when the link is made again under the id, when its lease runs out, and when the link expires', async () => {
  const world = await twoInstances()
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const { owner, reader } = await underWay(world)
    expect((await world.call('ana', 'DELETE')).status).toBe(204)
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'link' })
    expect(await owner.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'link' })

    world.wait(1)
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const again = world.connect('ana', 1)
    await again.opened
    again.start(world.linkMadeAt)
    expect((await again.closed).code).toBe(LIVE_CLOSE.unknown)
    const madeAgain = (await world.call('ana', 'GET', '/access')).status
    expect(madeAgain).toBe(200)
    const newMadeAt = (await world.links.collection('shares').doc(world.id).get()).data()!.createdAt.toDate().toISOString()
    const next = world.connect('ana', 1)
    await next.opened
    next.start(newMadeAt)
    await next.next('started', WAIT)
    const reader2 = world.connect('ben', 0)
    await reader2.opened
    reader2.join(newMadeAt)
    await reader2.next('joined', WAIT)
    next.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await next.next('ack', WAIT)
    expect(await reader2.next('snapshot', WAIT)).toMatchObject({ type: 'snapshot', n: 1 })

    // The writer's instance goes silent: the lease it should have renewed runs out, as another instance finds it.
    const doc = world.db.collection(LIVE_COLLECTION).doc(world.id)
    await doc.update({ expiresAt: new Date(world.now() - 1000) })
    expect(await reader2.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'lease' })
    expect(await next.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'lease' })
    const after = world.connect('ana', 0)
    await after.opened
    after.start(newMadeAt)
    await after.next('started', WAIT)
    const reader3 = world.connect('ben', 1)
    await reader3.opened
    reader3.join(newMadeAt)
    await reader3.next('joined', WAIT)
    world.wait(31 * DAY)
    await world.sweep()
    expect(await reader3.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'expired' })
    expect(await after.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'expired' })
    expect((await world.db.collection(LIVE_COLLECTION).doc(world.id).get()).data()).toMatchObject({ end: 'expired' })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('keeps sessions in a database of their own: the one the links and their backups are in never holds one, nor it a link', async () => {
  const world = await twoInstances()
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const { owner, reader } = await underWay(world, 3)
    expect((await world.db.collection(LIVE_COLLECTION).doc(world.id).get()).exists).toBe(true)
    expect((await world.db.collection(LIVE_COLLECTION).doc(`${world.id}:base`).get()).exists).toBe(true)
    // Nothing of the session is where the links, their history and the daily backups are, and nothing of the links is
    // where the sessions are: a backup of the one can hold nothing of the other.
    expect((await world.links.collection(LIVE_COLLECTION).get()).empty).toBe(true)
    expect((await world.db.collection('shares').get()).empty).toBe(true)
    expect((await world.db.listCollections()).map((one) => one.id)).toEqual([LIVE_COLLECTION])
    owner.send({ type: 'end' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect((await world.db.collection(LIVE_COLLECTION).doc(`${world.id}:base`).get()).exists).toBe(false)
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('a frame after the lease ran out ends the session in its own transaction, snapshot removed, and the owner starts again at once', async () => {
  const world = await twoInstances()
  const id = world.id
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const { owner, reader } = await underWay(world, 1)
    // No heartbeat renewed the lease while the clock moved past it.
    world.wait(LIVE_LIMITS.leaseSeconds * 1000 + 1)
    owner.send({ type: 'frame', n: 3, changes: [{ op: 'move', layout: { a: { x: 3, y: 3, w: 200, h: 64 } } }] })
    expect(await owner.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'lease' })
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'lease' })
    const session = (await world.db.collection(LIVE_COLLECTION).doc(id).get()).data()
    expect(session).toMatchObject({ end: 'lease', n: 2, recentJson: '[]' })
    expect((await world.db.collection(LIVE_COLLECTION).doc(`${id}:base`).get()).exists).toBe(false)
    // The lease of the ended session holds nothing against the owner.
    const next = world.connect('ana', 1)
    await next.opened
    next.start(world.linkMadeAt)
    expect((await next.next('started', WAIT)).type).toBe('started')
    expect((await world.db.collection(LIVE_COLLECTION).doc(id).get()).data()).toMatchObject({ ownerUid: 'ana', n: 0 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('shutting down the instance that holds only readers leaves the session running on the writer’s instance', async () => {
  const world = await twoInstances()
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const { owner, reader } = await underWay(world, 1)
    await world.hubs[1]!.close()
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'shutdown' })
    expect((await reader.closed).code).toBe(1001)
    expect((await world.db.collection(LIVE_COLLECTION).doc(world.id).get()).data()).not.toHaveProperty('end')
    expect((await world.db.collection(LIVE_COLLECTION).doc(`${world.id}:base`).get()).exists).toBe(true)
    owner.send({ type: 'frame', n: 3, changes: [{ op: 'move', layout: { a: { x: 3, y: 3, w: 200, h: 64 } } }] })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 3 })
    expect((await world.db.collection(LIVE_COLLECTION).doc(world.id).get()).data()).toMatchObject({ n: 3 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('reads the link’s version from the store, and the sweep reads the link again for a room once its word grows old', async () => {
  const world = await twoInstances()
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const { owner, reader } = await underWay(world, 1)
    // The version is the document's own time of update, as the store gives it, and moves with each write.
    const before = await readLink(firestoreLiveDb(world.links), world.id)
    expect(before.version).not.toBe('')
    expect(before.record).toMatchObject({ ownerUid: 'ana' })
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'cat@example.org' })).status).toBe(200)
    const after = await readLink(firestoreLiveDb(world.links), world.id)
    expect(isNewer(after.version, before.version)).toBe(true)
    // The sweep reads the link again for each room whose word has grown old, and a reader it still finds let in stays.
    let reads = 0
    for (const linkDb of world.linkDbs) {
      const getAll = linkDb.getAll.bind(linkDb)
      linkDb.getAll = ((...args: Parameters<typeof getAll>) => {
        reads++
        return getAll(...args)
      }) as typeof getAll
    }
    world.wait(LIVE_LIMITS.heartbeatSeconds * 1000)
    await world.sweep()
    expect(reads).toBeGreaterThanOrEqual(2)
    expect(world.hubs[0]!.size()).toBe(1)
    expect(world.hubs[1]!.size()).toBe(1)
    owner.send({ type: 'frame', n: 3, changes: [{ op: 'move', layout: { a: { x: 3, y: 3, w: 200, h: 64 } } }] })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 3 })
    expect((await reader.next('changes', WAIT)).n).toBe(3)
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('with the flag off, the path is not there and nothing is written', async () => {
  const world = await twoInstances(false)
  try {
    expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 404, body: { error: 'unknown' } })
    // No upgrade handler is registered where the sessions do not run, so the upgrade is an ordinary request, and the
    // router says the path is not there.
    expect(await rawUpgrade(world.port(0), `/s/${world.id}/live`, UPGRADE)).toBe('HTTP/1.1 404 Not Found')
    expect((await world.db.collection(LIVE_COLLECTION).get()).empty).toBe(true)
  } finally {
    await world.close()
  }
}, 30_000)
