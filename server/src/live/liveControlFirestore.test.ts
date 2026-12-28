import { expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { LEASE_MS } from '../live/liveAdmit.ts'
import { LIVE_COLLECTION } from '../live/liveRecords.ts'
import { LiveClient, SNAPSHOT } from '../../test/liveWorld.ts'
import { twoInstances, type FirestoreWorld } from '../../test/liveFirestoreWorld.ts'

/*
 * Control of the drawing on the Firestore emulator, across two whole service instances: what the database in memory
 * cannot show. A grant, a take, a release and a frame are each one transaction on the session document, serialized by
 * Firestore whichever instance they came from, and each reaches every socket by the watch. So two grants at once let
 * exactly one reader write, the owner's take racing a write keeps the sequence whole, a controller removed from the link
 * or held by an instance that stops loses control, and nothing of it touches the link, its history or the other database.
 */

const DIAGRAM = { version: 1, nodes: [{ id: 'a', name: 'A', type: 'service' }], edges: [] }
/** CI runs every Firestore suite at once, so a delivery can take a few seconds: these wait longer than the in-memory tests. */
const WAIT = 10_000
const MOVE = (x: number) => [{ op: 'move', layout: { a: { x, y: x, w: 200, h: 64 } } }]
const OWNER_IN_CONTROL = { type: 'control', holder: 'owner', you: true }
const doc = (world: FirestoreWorld) => world.db.collection(LIVE_COLLECTION).doc(world.id)
const stored = async (world: FirestoreWorld) => (await doc(world).get()).data()

/** What a session must never touch: the diagram, its version and its history. */
async function published(world: FirestoreWorld) {
  const data = (await world.links.collection('shares').doc(world.id).get()).data()
  const versions = (await world.links.collection(`shares/${world.id}/versions`).orderBy('n').get()).docs.map((one) => one.data())
  return { diagramJson: data!.diagramJson, version: data!.version, publishedAt: data!.publishedAt, versions }
}

async function publishedLink(world: FirestoreWorld) {
  expect((await world.call('ana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
  expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
}

/** The owner on the first instance with one frame kept, and a reader on the second. */
async function ownerAndReader(world: FirestoreWorld) {
  const owner = world.connect('ana', 0)
  await owner.opened
  owner.start(world.linkMadeAt)
  await owner.next('started', WAIT)
  owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
  await owner.next('ack', WAIT)
  expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 0, n: 0 })
  const reader = await joinReader(world, 'ben', 1)
  return { owner, reader }
}

async function joinReader(world: FirestoreWorld, uid: string, instance = 1, madeAt = world.linkMadeAt) {
  if (uid !== 'ben') expect((await world.call('ana', 'POST', '/access', { action: 'add-reader', email: `${uid}@example.org` })).status).toBe(200)
  const reader = world.connect(uid, instance)
  await reader.opened
  reader.join(madeAt)
  await reader.next('joined', WAIT)
  await reader.next('snapshot', WAIT)
  expect(await reader.next('control', WAIT)).toMatchObject({ type: 'control', you: false })
  return reader
}

/** The reader asks and the owner, on the other instance, lets it: both are told. */
async function grantTo(owner: LiveClient, reader: LiveClient) {
  reader.request()
  const asked = await reader.next('request', WAIT)
  await owner.next('requests', WAIT)
  owner.grant(asked.id!)
  const mine = await reader.next('control', WAIT)
  const theirs = await owner.next('control', WAIT)
  expect(mine).toMatchObject({ type: 'control', holder: 'reader', you: true })
  expect(theirs).toMatchObject({ type: 'control', holder: 'reader', you: false, g: mine.g, label: mine.label })
  expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
  return { g: mine.g as number, id: asked.id as string }
}

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two instances: a reader on one writes under the grant the owner on the other gave, every socket on both is brought along, and the link is untouched', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const before = await published(world)
    const { owner, reader } = await ownerAndReader(world)
    const { g } = await grantTo(owner, reader)
    const watcher = await joinReader(world, 'cat', 0)

    // Kept by one transaction on the reader's instance, the frame reaches the owner and a reader on the other by its watch.
    const deliveries = [...world.deliveries]
    reader.frame(2, MOVE(2), g)
    const [kept, toOwner, toWatcher] = await Promise.all([reader.next('ack', WAIT), owner.next('changes', WAIT), watcher.next('changes', WAIT)])
    expect(kept).toEqual({ type: 'ack', n: 2 })
    expect(toOwner).toMatchObject({ type: 'changes', n: 2, changes: MOVE(2) })
    expect(toWatcher).toMatchObject({ type: 'changes', n: 2, changes: MOVE(2) })
    expect(world.deliveries[0]! - deliveries[0]!).toBe(1)
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 1, controller: { g, label: expect.stringMatching(/^Guest \d+$/) } })

    // The owner takes control back from its instance: the reader on the other is told, and its frame under the old grant is refused.
    owner.take()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 2 })
    expect(await reader.next('control', WAIT)).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 2 })
    reader.frame(3, MOVE(3), g)
    expect(await reader.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'control', n: 3 })
    owner.send({ type: 'frame', n: 3, g: 2, changes: MOVE(3) })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 3 })
    expect((await reader.next('changes', WAIT)).n).toBe(3)

    // Nothing of control is in the link or its history, nothing of the session is where the links are, and the document names no account.
    expect(await published(world)).toEqual(before)
    expect((await world.links.collection(LIVE_COLLECTION).get()).empty).toBe(true)
    const keptDocument = JSON.stringify(await stored(world))
    expect(keptDocument).not.toContain('ben')
    expect(keptDocument).not.toContain('example.org')
    owner.send({ type: 'end' })
    expect(await owner.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'owner' })
    expect(await stored(world)).toMatchObject({ end: 'owner', n: 3, controlGen: 2 })
    expect(await stored(world)).not.toHaveProperty('controller')
    expect(await stored(world)).not.toHaveProperty('requests')
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('two grants at once, one reader on each instance: exactly one writes, and the owner is told the other request still waits', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    const second = await joinReader(world, 'cat', 0)
    reader.request()
    second.request()
    const one = await reader.next('request', WAIT)
    const two = await second.next('request', WAIT)
    expect((await owner.next('requests', WAIT)).pending).toHaveLength(1)
    expect((await owner.next('requests', WAIT)).pending).toHaveLength(2)
    // Both grants reach the owner's instance together: Firestore keeps one transaction the winner.
    owner.grant(one.id!)
    owner.grant(two.id!)
    const told = await Promise.all([reader.next('control', WAIT), second.next('control', WAIT)])
    expect(told.filter((one) => one.you)).toHaveLength(1)
    const [held, other] = told[0]!.you ? [reader, second] : [second, reader]
    const waiting = told[0]!.you ? two.id : one.id
    expect(await owner.next('control', WAIT)).toMatchObject({ type: 'control', holder: 'reader', you: false, g: 1 })
    expect(await owner.next('requests', WAIT)).toMatchObject({ type: 'requests', pending: [{ id: waiting }] })
    expect(await stored(world)).toMatchObject({ controlGen: 1, controller: { g: 1 } })
    held.frame(2, MOVE(2), 1)
    expect(await held.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    other.frame(2, MOVE(2), 1)
    expect((await other.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(await stored(world)).toMatchObject({ n: 2 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('the owner’s take racing the reader’s write: the frame is kept before the take or refused after it, never both, and the sequence is whole either way', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    // The write first, then the take: the frame is kept, and the owner writes on from it.
    const first = await grantTo(owner, reader)
    reader.frame(2, MOVE(2), first.g)
    expect(await reader.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    owner.take()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 2 })
    await reader.next('control', WAIT)
    // The take first, then the write: the frame is refused, and nothing of it is kept.
    const second = await grantTo(owner, reader)
    expect(second.g).toBe(3)
    owner.take()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 4, n: 2 })
    await reader.next('control', WAIT)
    reader.frame(3, MOVE(3), second.g)
    expect(await reader.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'control', n: 3 })
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 4 })
    // Both at once, from two instances: whichever transaction Firestore keeps first, the document and the two sockets agree.
    for (let round = 0; round < 3; round++) {
      const { g } = await grantTo(owner, reader)
      const n = ((await stored(world))!.n as number) + 1
      owner.take()
      reader.frame(n, MOVE(n), g)
      const [mine, theirs] = await Promise.all([reader.next(['ack', 'refused'], WAIT), owner.next('control', WAIT)])
      const document = await stored(world)
      if (mine.type === 'ack') {
        expect(mine).toEqual({ type: 'ack', n })
        expect(theirs).toMatchObject({ holder: 'owner', you: true, n })
        expect(document).toMatchObject({ n, controlGen: g + 1 })
      } else {
        expect(mine).toEqual({ type: 'refused', reason: 'control', n })
        expect(theirs).toMatchObject({ holder: 'owner', you: true, n: n - 1 })
        expect(document).toMatchObject({ n: n - 1, controlGen: g + 1 })
      }
      expect(document).not.toHaveProperty('controller')
      await reader.next('control', WAIT)
    }
  } finally {
    await world.close()
  }
}, 90_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('a controller removed from the link loses control at once, and the owner on the other instance is told', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    const { g } = await grantTo(owner, reader)
    reader.frame(2, MOVE(2), g)
    await reader.next('ack', WAIT)
    expect((await world.call('ana', 'POST', '/access', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    // The reader's own instance writes the return, by the key it held, as the socket goes.
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 2 })
    expect(await stored(world)).toMatchObject({ controlGen: 2, n: 2 })
    expect(await stored(world)).not.toHaveProperty('controller')
    owner.send({ type: 'frame', n: 3, g: 2, changes: MOVE(3) })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 3 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('timeouts: a request nobody answers runs out, and a grant whose instance stopped renewing is returned by its lease, by the other instance', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    reader.request()
    const asked = await reader.next('request', WAIT)
    await owner.next('requests', WAIT)
    world.wait(LIVE_LIMITS.requestSeconds * 1000)
    await world.sweep()
    expect(await reader.next('request', WAIT)).toEqual({ type: 'request', id: asked.id, state: 'expired' })
    expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })

    // The grant is made at t0 with a 90-second lease, like the session's. At 46 seconds only the owner's instance sweeps:
    // it renews the session's lease and leaves the grant alone. At 91 seconds the grant has run out and the session has not.
    const { g } = await grantTo(owner, reader)
    world.wait(LEASE_MS / 2 + 1000)
    await world.hubs[0]!.sweep()
    expect(await stored(world)).toMatchObject({ controller: { g } })
    world.wait(45_000)
    await world.hubs[0]!.sweep()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 1 })
    expect(await reader.next('control', WAIT)).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 1 })
    reader.frame(2, MOVE(2), g)
    expect(await reader.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'control', n: 2 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('reconnect: the controller’s socket going returns control, and the reader back on a new socket must ask again', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    const { g } = await grantTo(owner, reader)
    reader.close()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 1 })
    const back = await joinReader(world, 'ben', 1)
    back.frame(2, MOVE(2), g)
    expect((await back.closed).code).toBe(LIVE_CLOSE.forbidden)
    const again = await joinReader(world, 'ben', 0)
    const { g: next } = await grantTo(owner, again)
    expect(next).toBe(3)
    again.frame(2, MOVE(2), next)
    expect(await again.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 3 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('delayed messages: a grant or a decline for a request that is gone tells the owner what waits, and a frame from an old generation is refused', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    reader.request()
    const asked = await reader.next('request', WAIT)
    await owner.next('requests', WAIT)
    world.wait(LIVE_LIMITS.requestSeconds * 1000)
    await world.sweep()
    await reader.next('request', WAIT)
    await owner.next('requests', WAIT)
    // A grant, then a decline, for the request that ran out: nothing is given, and the owner is told the list is empty.
    owner.grant(asked.id!)
    expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
    owner.decline(asked.id!)
    expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
    expect(await stored(world)).not.toHaveProperty('controller')

    const { g } = await grantTo(owner, reader)
    reader.frame(2, MOVE(2), g)
    expect(await reader.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    reader.release()
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 2 })
    reader.frame(3, MOVE(3), g)
    expect(await reader.next('refused', WAIT)).toEqual({ type: 'refused', reason: 'control', n: 3 })
    // A request whose reader went is taken with it; a grant for it gives nothing.
    reader.request()
    const gone = await reader.next('request', WAIT)
    await owner.next('requests', WAIT)
    reader.close()
    expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
    owner.grant(gone.id!)
    expect(await owner.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
    expect(await stored(world)).toMatchObject({ controlGen: 2, n: 2 })
    expect(await stored(world)).not.toHaveProperty('controller')
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('a link made again under the id: the session and its control end with the link, and the new session starts with the owner in control', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    await grantTo(owner, reader)
    expect((await world.call('ana', 'DELETE')).status).toBe(204)
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'link' })
    expect(await owner.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'link' })
    expect(await stored(world)).toMatchObject({ end: 'link' })
    expect(await stored(world)).not.toHaveProperty('controller')

    world.wait(1)
    await publishedLink(world)
    const madeAgain = (await world.links.collection('shares').doc(world.id).get()).data()!.createdAt.toDate().toISOString()
    const next = world.connect('ana', 1)
    await next.opened
    next.start(madeAgain)
    await next.next('started', WAIT)
    next.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await next.next('ack', WAIT)
    expect(await next.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 0, n: 0 })
    // A new session is a new document: no generation carried over, nobody holding, nothing waiting.
    expect(await stored(world)).toMatchObject({ n: 1, controlGen: 0 })
    expect(await stored(world)).not.toHaveProperty('controller')
    expect(await stored(world)).not.toHaveProperty('requests')
    // The old link's time names nothing now: a join under it is refused, and one under the new link's is let in.
    const stale = world.connect('ben', 0)
    await stale.opened
    stale.join(world.linkMadeAt)
    expect((await stale.closed).code).toBe(LIVE_CLOSE.unknown)
    const reader2 = await joinReader(world, 'ben', 0, madeAgain)
    const { g } = await grantTo(next, reader2)
    expect(g).toBe(1)
    reader2.frame(2, MOVE(2), g)
    expect(await reader2.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    // A grant naming the old session's request is nothing on this one.
    next.grant('from-the-old-session')
    expect(await next.next('requests', WAIT)).toEqual({ type: 'requests', pending: [] })
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 1 })
  } finally {
    await world.close()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('the instance holding only the controller returns control as it stops, and the session goes on where it is written', async () => {
  const world = await twoInstances(true, true)
  try {
    await publishedLink(world)
    const { owner, reader } = await ownerAndReader(world)
    await grantTo(owner, reader)
    await world.hubs[1]!.close()
    expect(await reader.next('ended', WAIT)).toEqual({ type: 'ended', reason: 'shutdown' })
    expect((await reader.closed).code).toBe(1001)
    // The return is written under its own condition by the stopping instance; the session is the owner's instance's to keep.
    expect(await owner.next('control', WAIT)).toEqual({ ...OWNER_IN_CONTROL, g: 2, n: 1 })
    expect(await stored(world)).not.toHaveProperty('end')
    expect(await stored(world)).not.toHaveProperty('controller')
    owner.send({ type: 'frame', n: 2, g: 2, changes: MOVE(2) })
    expect(await owner.next('ack', WAIT)).toEqual({ type: 'ack', n: 2 })
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 2 })
  } finally {
    await world.close()
  }
}, 60_000)
