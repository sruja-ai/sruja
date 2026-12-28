import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { SNAPSHOT, liveWorld, settle, type LiveWorld } from '../../test/liveWorld.ts'
import { accountKey, controlLabel, declineControl, grantControl, renewControl, requestControl, returnControl, withdrawControl } from './liveControl.ts'
import { LEASE_MS } from './liveAdmit.ts'
import { LIVE_COLLECTION, endSession, renewLease, sessionOf, startSession, writeFrame } from './liveRecords.ts'

/*
 * Control of the drawing over real sockets, on the in-memory database: the owner alone by default, and with it let,
 * one reader at a time writing under the generation of its grant. Two service instances stand for two Cloud Run
 * instances, the owner on one and the reader on the other, so every transfer crosses the watch of the session document.
 */

const MOVE = (x: number) => [{ op: 'move', layout: { a: { x, y: x, w: 200, h: 64 } } }]
const doc = (world: LiveWorld) => world.db.collection(LIVE_COLLECTION).doc(world.id)
const stored = async (world: LiveWorld) => sessionOf((await doc(world).get()).data?.())!
const raw = async (world: LiveWorld) => (await doc(world).get()).data?.() as Record<string, unknown>

/** The owner on the first instance, with one frame kept, and a reader on the other: each told once who controls, where control is on. */
async function ownerAndReader(world: LiveWorld, control: boolean, showName?: boolean) {
  const owner = world.connect('ana', 0)
  await owner.opened
  owner.start(world.madeAt)
  await owner.next('started')
  owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
  await owner.next('ack')
  if (control) expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 0, n: 0 })
  const reader = await joinReader(world, 'ben', control, 1, showName)
  return { owner, reader }
}

/** A reader of the link joins on an instance and is brought up, told once who controls where control is on. */
async function joinReader(world: LiveWorld, uid: string, control: boolean, instance = 1, showName?: boolean) {
  // The owner may read its own link; anyone else is named a reader first.
  if (uid !== 'ben' && uid !== 'ana') await world.addReader(uid)
  const reader = world.connect(uid, instance)
  await reader.opened
  reader.join(world.madeAt, undefined, showName)
  await reader.next('joined')
  await reader.next('snapshot')
  if (control) expect(await reader.next('control')).toMatchObject({ type: 'control', you: false })
  return reader
}

/** The reader asks and the owner lets it: both are told, and the owner's list of waiting requests empties. */
async function grantTo(owner: Awaited<ReturnType<typeof ownerAndReader>>['owner'], reader: Awaited<ReturnType<typeof joinReader>>) {
  reader.request()
  const asked = await reader.next('request')
  expect(asked.state).toBe('pending')
  await owner.next('requests')
  owner.grant(asked.id!)
  const mine = await reader.next('control')
  const theirs = await owner.next('control')
  expect(mine).toMatchObject({ type: 'control', holder: 'reader', you: true })
  expect(theirs).toMatchObject({ type: 'control', holder: 'reader', you: false, g: mine.g, label: mine.label })
  expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
  return { g: mine.g as number, label: mine.label as string, id: asked.id as string }
}

async function handed(world: LiveWorld, showName?: boolean) {
  const { owner, reader } = await ownerAndReader(world, true, showName)
  const granted = await grantTo(owner, reader)
  expect(granted.g).toBe(1)
  return { owner, reader, ...granted }
}

describe('the owner alone writes by default', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named', { instances: 2 })
  })
  afterEach(async () => {
    await world.close()
  })

  it('says nothing of control, refuses a reader that asks, and keeps the owner writing', async () => {
    const { owner, reader } = await ownerAndReader(world, false)
    await settle()
    expect(owner.messages.filter((one) => one.type === 'control' || one.type === 'requests')).toEqual([])
    expect(reader.messages.filter((one) => one.type === 'control' || one.type === 'request')).toEqual([])
    expect(await world.config()).not.toHaveProperty('liveControl')

    reader.request()
    expect(await reader.next('request')).toEqual({ type: 'request', state: 'unavailable' })
    // The owner's own messages of control change nothing: nothing is written, and its frames go on being kept.
    owner.take()
    owner.grant('none')
    owner.decline('none')
    await settle()
    expect(await raw(world)).not.toHaveProperty('controller')
    expect(await raw(world)).not.toHaveProperty('requests')
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect((await reader.next('changes')).n).toBe(2)
    // A reader's frame is out of turn, as before, whatever it carries.
    reader.frame(3, MOVE(3), 0)
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
  })
})

describe('a reader asks and the owner answers', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named', { instances: 2, control: true })
  })
  afterEach(async () => {
    await world.close()
  })

  it('tells the owner it controls from the start, and names a private reader by a label good for this session alone', async () => {
    expect(await world.config()).toHaveProperty('liveControl', true)
    const { label, reader } = await handed(world)
    expect(label).toMatch(/^Guest \d+$/)
    // Granted, the reader is told by `control` alone: nothing further of its request.
    expect(reader.messages.some((one) => one.type === 'request')).toBe(false)
    // The document names the reader by the socket's key and the label: no account, no address.
    const kept = JSON.stringify(await raw(world))
    expect(kept).not.toContain('ben')
    expect(kept).not.toContain('example.org')
  })

  it('names a reader by the profile name it shares', async () => {
    world.signUp('ben', { displayName: 'Ben Okafor' })
    expect((await handed(world, true)).label).toBe('Ben Okafor')
  })

  it('keeps a reader that does not share its name a guest, profile name or not, and never shows an address as a name', async () => {
    world.signUp('ben', { displayName: 'Ben Okafor' })
    const first = await handed(world)
    expect(first.label).toMatch(/^Guest \d+$/)
    first.owner.send({ type: 'end' })
    await first.owner.next('ended')
    await first.reader.next('ended')
    world.signUp('ben', { displayName: 'ben@example.org' })
    expect((await handed(world, true)).label).toMatch(/^Guest \d+$/)
  })

  it('lets the granted reader write under its generation, sends the owner and other readers what it keeps, and carries the sequence across the transfer', async () => {
    const { owner, reader, g, label } = await handed(world)
    // A reader that joins while another holds control is told who, by the session-only label, and from where.
    await world.addReader('cat')
    const watcher = world.connect('cat', 0)
    await watcher.opened
    watcher.join(world.madeAt)
    await watcher.next('joined')
    expect(await watcher.next('control')).toEqual({ type: 'control', holder: 'reader', you: false, label, g, n: 1 })
    await watcher.next('snapshot')
    reader.frame(2, MOVE(2), g)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await owner.next('changes')).toMatchObject({ type: 'changes', n: 2, changes: MOVE(2) })
    expect(await watcher.next('changes')).toMatchObject({ type: 'changes', n: 2, changes: MOVE(2) })
    reader.send({ type: 'frame', n: 3, g, snapshot: SNAPSHOT })
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 3 })
    expect(await owner.next('snapshot')).toMatchObject({ type: 'snapshot', n: 3 })
    expect(await watcher.next('snapshot')).toMatchObject({ type: 'snapshot', n: 3 })
    // The controller is sent nothing back of what it keeps.
    expect(reader.messages.filter((one) => one.type === 'changes' || one.type === 'snapshot')).toEqual([])

    // The owner takes control back and writes on from where the reader stopped, with the sequence unbroken.
    owner.take()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 3 })
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 3 })
    expect(await watcher.next('control')).toMatchObject({ type: 'control', holder: 'owner', you: false, g: 2, n: 3 })
    owner.send({ type: 'frame', n: 4, changes: MOVE(4) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 4 })
    expect(await reader.next('changes')).toMatchObject({ type: 'changes', n: 4 })
    expect(await watcher.next('changes')).toMatchObject({ type: 'changes', n: 4 })
  })

  it('refuses a frame from a socket that does not hold control, and one from a generation it no longer holds', async () => {
    const { owner, reader, g } = await handed(world)
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
    reader.frame(2, MOVE(2))
    expect(await reader.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
    reader.frame(2, MOVE(2), g + 1)
    expect(await reader.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
    reader.frame(2, MOVE(2), g)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 2 })
    owner.take()
    await owner.next('control')
    await reader.next('control')
    // A replay under the generation the reader held before the owner took control back.
    reader.frame(3, MOVE(3), g)
    expect(await reader.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 3 })
    expect((await stored(world)).n).toBe(2)
    expect((await stored(world))).toMatchObject({ controlGen: 2 })
  })

  it('closes a reader that never held control when it sends a frame, even with a generation: the same account from another tab too', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.frame(2, MOVE(2), 0)
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    const holder = await joinReader(world, 'ben', true)
    const { g } = await grantTo(owner, holder)
    const twin = await joinReader(world, 'ben', true, 0)
    twin.frame(2, MOVE(2), g)
    expect((await twin.closed).code).toBe(LIVE_CLOSE.forbidden)
    holder.frame(2, MOVE(2), g)
    expect(await holder.next('ack')).toEqual({ type: 'ack', n: 2 })
  })

  it('keeps one request a socket while it waits and one an account, and refuses the owner and its own second tab', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const first = await reader.next('request')
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [{ id: first.id, label: expect.stringMatching(/^Guest \d+$/), at: expect.any(String) }] })
    reader.request()
    expect(await reader.next('request')).toEqual(first)
    const twin = await joinReader(world, 'ben', true, 0)
    twin.request()
    expect(await twin.next('request')).toEqual({ type: 'request', state: 'unavailable' })
    owner.request()
    expect(await owner.next('request')).toEqual({ type: 'request', state: 'unavailable' })
    const own = await joinReader(world, 'ana', true)
    own.request()
    expect(await own.next('request')).toEqual({ type: 'request', state: 'unavailable' })
    await settle()
    expect((await stored(world)).requests).toHaveLength(1)
  })

  it('bounds the requests waiting for the owner', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    await reader.next('request')
    for (let i = 1; i < LIVE_LIMITS.requests; i++) {
      world.signUp(`reader-${i}`)
      const one = await joinReader(world, `reader-${i}`, true)
      one.request()
      expect((await one.next('request')).state).toBe('pending')
    }
    world.signUp('late')
    const late = await joinReader(world, 'late', true)
    late.request()
    expect(await late.next('request')).toEqual({ type: 'request', state: 'unavailable' })
    await settle()
    const lists = owner.messages.filter((one) => one.type === 'requests')
    expect(lists.at(-1)?.pending).toHaveLength(LIVE_LIMITS.requests)
  })

  it('declines a request and the reader is told; a grant for what was declined gives nothing', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    owner.decline(asked.id!)
    expect(await reader.next('request')).toEqual({ type: 'request', id: asked.id, state: 'declined' })
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
    owner.grant(asked.id!)
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
    await settle()
    expect(await raw(world)).not.toHaveProperty('controller')
  })

  it('refuses a grant for one reader while another holds control, and tells the owner that request still waits', async () => {
    const { owner } = await handed(world)
    const second = await joinReader(world, 'cat', true)
    second.request()
    const asked = await second.next('request')
    expect((await owner.next('requests')).pending).toHaveLength(1)
    // Another reader holds control: the owner takes that back first, and is told this request still waits.
    owner.grant(asked.id!)
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [{ id: asked.id, label: expect.any(String), at: expect.any(String) }] })
    await settle()
    expect(await stored(world)).toMatchObject({ controlGen: 1, controller: { g: 1 } })
    expect((await stored(world)).requests.map((one) => one.id)).toEqual([asked.id])
    second.frame(2, MOVE(2), 1)
    expect((await second.closed).code).toBe(LIVE_CLOSE.forbidden)
  })

  it('lets a request nobody answers run out', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    world.wait(LIVE_LIMITS.requestSeconds * 1000 - 1)
    await world.sweep()
    expect((await stored(world)).requests).toHaveLength(1)
    world.wait(1)
    await world.sweep()
    expect(await reader.next('request')).toEqual({ type: 'request', id: asked.id, state: 'expired' })
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
    expect((await stored(world)).requests).toEqual([])
    // Asked again, it is a new request.
    reader.request()
    expect(await reader.next('request')).toMatchObject({ type: 'request', state: 'pending' })
    expect((await owner.next('requests')).pending).toHaveLength(1)
  })

  it('returns control when the controller releases it, when its socket goes, and when it loses the link', async () => {
    const { owner, reader } = await handed(world)
    reader.release()
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 1 })
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 1 })
    // Releasing or taking while holding nothing tells the socket who does, and writes nothing.
    reader.release()
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 1 })
    owner.take()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 1 })
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
    expect((await stored(world)).controlGen).toBe(2)

    expect((await grantTo(owner, reader)).g).toBe(3)
    reader.close()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 4, n: 1 })

    const other = await joinReader(world, 'cat', true)
    expect((await grantTo(owner, other)).g).toBe(5)
    expect((await world.access('ana', { action: 'remove-reader', email: 'cat@example.org' })).status).toBe(200)
    expect(await other.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 6, n: 1 })
    expect((await stored(world)).controller).toBeUndefined()
  })

  it('lets the holder’s instance renew the grant’s lease, and returns a grant whose instance went silent by that lease', async () => {
    const { owner, reader, g } = await handed(world)
    // Both leases were made at once, 90 seconds each. At 46 seconds the grant is within half its lease of running out,
    // and the instance that holds the controller renews it, as the owner's instance renews the session's.
    world.wait(LEASE_MS / 2 + 1000)
    await world.hubs[1]!.sweep()
    expect(await stored(world)).toMatchObject({ controlGen: 1, controller: { g } })
    expect((await stored(world)).controller?.expiresAt.getTime()).toBe(world.now() + LEASE_MS)
    // The owner's instance keeps only the session's lease alive, at 80 seconds; the grant's now runs out first, at 136.
    world.wait(34_000)
    await world.hubs[0]!.sweep()
    expect((await stored(world)).expiresAt.getTime()).toBe(world.now() + LEASE_MS)
    expect((await stored(world)).controller?.expiresAt.getTime()).toBe(world.now() + LEASE_MS - 34_000)
    // At 137 seconds the grant has run out and the session has not: control comes back to the owner by itself.
    world.wait(LEASE_MS / 2 + 11_000)
    expect((await stored(world)).expiresAt.getTime()).toBeGreaterThan(world.now())
    await world.hubs[0]!.sweep()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 1 })
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 1 })
    reader.frame(2, MOVE(2), g)
    expect(await reader.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
  })

  it('returns a grant that landed as the requester’s socket went, before its own instance heard of it', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    // The reader's instance hears nothing more of the session, so the grant never reaches that socket's peer.
    const held = `liveSessions/${world.id}#1`
    world.db.held.add(held)
    reader.request()
    await reader.next('request')
    const waiting = await owner.next('requests')
    owner.grant(waiting.pending[0]!.id)
    expect(await owner.next('control')).toMatchObject({ type: 'control', holder: 'reader', you: false, g: 1 })
    expect((await stored(world)).controller).toMatchObject({ g: 1 })
    // The socket goes knowing only of a pending request: the grant on its key is returned all the same.
    reader.close()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 1 })
    world.db.held.delete(held)
    expect((await stored(world)).controller).toBeUndefined()
    expect((await stored(world)).requests).toEqual([])
  })

  it('gives a reader no right to end, grant, decline or take, and takes a pending request away with the socket that asked', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    reader.take()
    expect((await reader.closed).code).toBe(LIVE_CLOSE.refused)
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
    owner.grant(asked.id!)
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })

    const holder = await joinReader(world, 'ben', true)
    await grantTo(owner, holder)
    holder.send({ type: 'end' })
    expect((await holder.closed).code).toBe(LIVE_CLOSE.refused)
    expect((await stored(world)).end).toBeUndefined()
    for (const message of [{ type: 'grant', id: 'x' }, { type: 'decline', id: 'x' }, { type: 'take' }]) {
      const one = await joinReader(world, 'ben', true)
      one.send(message)
      expect((await one.closed).code).toBe(LIVE_CLOSE.refused)
    }
    // The session is the owner's still: control came back with each socket that went, and the owner writes on.
    expect(await owner.next('control')).toMatchObject({ type: 'control', holder: 'owner', you: true, n: 1 })
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
  })

  it('ends the session as before when the owner ends it or goes, whoever holds control, and clears what was held', async () => {
    const { owner, reader, g } = await handed(world)
    reader.frame(2, MOVE(2), g)
    await reader.next('ack')
    owner.send({ type: 'end' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await raw(world)).toMatchObject({ end: 'owner', n: 2 })
    expect(await raw(world)).not.toHaveProperty('controller')
    expect(await raw(world)).not.toHaveProperty('requests')

    const next = world.connect('ana', 0)
    await next.opened
    next.start(world.madeAt)
    await next.next('started')
    expect(await next.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 0, n: 0 })
    next.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await next.next('ack')
    const again = await joinReader(world, 'ben', true)
    await grantTo(next, again)
    next.close()
    expect(await again.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await raw(world)).toMatchObject({ end: 'owner' })
    expect(await raw(world)).not.toHaveProperty('controller')
  })
})

describe('two grants at once', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named', { instances: 2, control: true })
  })
  afterEach(async () => {
    await world.close()
  })

  it('lets exactly one of two readers granted in a breath write, and tells the owner the other request still waits', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    const second = await joinReader(world, 'cat', true)
    reader.request()
    second.request()
    const one = await reader.next('request')
    const two = await second.next('request')
    expect((await owner.next('requests')).pending).toHaveLength(1)
    expect((await owner.next('requests')).pending).toHaveLength(2)
    // Two grants sent at once: whichever lands, exactly one reader holds control and the other's request is still waiting.
    owner.grant(one.id!)
    owner.grant(two.id!)
    const told = await Promise.all([reader.next('control'), second.next('control')])
    expect(told.filter((one) => one.you)).toHaveLength(1)
    const [held, other] = told[0]!.you ? [reader, second] : [second, reader]
    const waiting = told[0]!.you ? two.id : one.id
    expect(await owner.next('control')).toMatchObject({ type: 'control', holder: 'reader', you: false, g: 1 })
    expect(await owner.next('requests')).toMatchObject({ type: 'requests', pending: [{ id: waiting }] })
    await settle()
    expect(await stored(world)).toMatchObject({ controlGen: 1, controller: { g: 1 } })
    expect((await stored(world)).requests.map((one) => one.id)).toEqual([waiting])
    held.frame(2, MOVE(2), 1)
    expect(await held.next('ack')).toEqual({ type: 'ack', n: 2 })
    other.frame(2, MOVE(2), 1)
    expect((await other.closed).code).toBe(LIVE_CLOSE.forbidden)
  })
})

describe('the control transactions on the store', () => {
  const LINK = 'live1'
  const START = Date.UTC(2026, 11, 28)
  const lease = LIVE_LIMITS.leaseSeconds * 1000
  const requestMs = LIVE_LIMITS.requestSeconds * 1000
  const changes = (n: number) => ({ ok: true as const, n, changes: [{ op: 'move' as const, layout: { a: { x: n, y: 0, w: 1, h: 1 } } }] })
  async function store() {
    let at = START
    const db = aFakeDb()
    const now = () => new Date(at)
    const started = await startSession(db, LINK, new Date(START), 'ana', 'owner-socket', now(), lease)
    const session = (started as { id: string }).id
    const owner = { session, writer: 'owner-socket' }
    const stored = async () => sessionOf((await db.collection(LIVE_COLLECTION).doc(LINK).get()).data?.())!
    return { db, now, session, owner, stored, wait: (ms: number) => { at += ms } }
  }
  const reader = (session: string, uid: string) => ({ session, key: `${uid}-socket`, account: accountKey(session, uid), label: uid === 'ben' ? 'Ben' : `Guest ${uid}` })

  it('keeps one request a socket and an account, bounds the waiting list, refuses the owner’s own account, and drops what ran out', async () => {
    const { db, now, session, stored, wait } = await store()
    const ben = reader(session, 'ben')
    const first = await requestControl(db, LINK, ben, now())
    expect(first).toMatchObject({ key: 'ben-socket', account: ben.account, label: 'Ben', at: new Date(START), expiresAt: new Date(START + requestMs) })
    expect(await requestControl(db, LINK, ben, now())).toEqual(first)
    expect(await requestControl(db, LINK, { ...ben, key: 'ben-other-tab' }, now())).toBe('unavailable')
    expect(await requestControl(db, LINK, { ...ben, key: 'owner-tab', account: accountKey(session, 'ana') }, now())).toBe('unavailable')
    for (let i = 1; i < LIVE_LIMITS.requests; i++) expect(await requestControl(db, LINK, reader(session, `u${i}`), now())).not.toBe('unavailable')
    expect((await stored()).requests).toHaveLength(LIVE_LIMITS.requests)
    expect(await requestControl(db, LINK, reader(session, 'late'), now())).toBe('unavailable')
    // Once they have run out, the list starts again; a socket that goes takes its request with it.
    wait(requestMs)
    expect(await requestControl(db, LINK, reader(session, 'late'), now())).toMatchObject({ key: 'late-socket' })
    expect((await stored()).requests).toHaveLength(1)
    expect(await withdrawControl(db, LINK, { session, key: 'late-socket' })).toBe(true)
    expect(await withdrawControl(db, LINK, { session, key: 'late-socket' })).toBe(false)
  })

  it('grants only a waiting request of the owner’s session, one reader at a time, and returns control by each road only where the document still says so', async () => {
    const { db, now, session, owner, stored } = await store()
    expect(await grantControl(db, LINK, { ...owner, id: 'none' }, now(), lease)).toEqual({ ok: false, why: 'gone' })
    expect(await grantControl(db, LINK, { session, writer: 'another-writer', id: 'none' }, now(), lease)).toEqual({ ok: false, why: 'gone' })
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    expect(await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)).toEqual({ ok: true, g: 1 })
    expect(await stored()).toMatchObject({ controlGen: 1, requests: [], controller: { key: 'ben-socket', label: 'Ben', g: 1, expiresAt: new Date(START + lease) } })
    // The request is spent, and another reader is refused while one holds, whoever is asked for.
    expect(await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)).toEqual({ ok: false, why: 'busy' })
    const cat = (await requestControl(db, LINK, reader(session, 'cat'), now())) as { id: string }
    expect(await grantControl(db, LINK, { ...owner, id: cat.id }, now(), lease)).toEqual({ ok: false, why: 'busy' })

    expect(await returnControl(db, LINK, { session, key: 'cat-socket', g: 1 }, now())).toEqual({ ok: false, why: 'gone' })
    expect(await returnControl(db, LINK, { session, key: 'ben-socket', g: 0 }, now())).toEqual({ ok: false, why: 'gone' })
    expect(await returnControl(db, LINK, { session, leaseOut: true }, now())).toEqual({ ok: false, why: 'gone' })
    expect(await returnControl(db, LINK, { session, key: 'ben-socket', g: 1 }, now())).toEqual({ ok: true, g: 2 })
    expect(await stored()).toMatchObject({ controlGen: 2 })
    expect((await stored()).controller).toBeUndefined()
    // With the owner holding again, the spent request is gone, and the one still waiting can be granted or declined.
    expect(await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)).toEqual({ ok: false, why: 'gone' })
    expect(await returnControl(db, LINK, { session, writer: 'owner-socket' }, now())).toEqual({ ok: false, why: 'held' })
    expect(await returnControl(db, LINK, { session, writer: 'someone-else' }, now())).toEqual({ ok: false, why: 'gone' })
    expect(await declineControl(db, LINK, { ...owner, id: cat.id }, now())).toBe(true)
    expect(await declineControl(db, LINK, { ...owner, id: cat.id }, now())).toBe(false)
  })

  it('returns a grant by the key alone where the socket went before it heard it, and by no other key', async () => {
    const { db, now, session, owner, stored } = await store()
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)
    expect(await returnControl(db, LINK, { session, key: 'someone-else' }, now())).toEqual({ ok: false, why: 'gone' })
    expect(await returnControl(db, LINK, { session, key: 'ben-socket' }, now())).toEqual({ ok: true, g: 2 })
    expect((await stored()).controller).toBeUndefined()
  })

  it('authorizes each frame against the document as it is, and moves a grant’s lease forward with each of its frames', async () => {
    const { db, now, session, owner, stored, wait } = await store()
    expect(await writeFrame(db, LINK, { writer: 'not-the-owner' }, changes(1), now(), lease)).toBe('gone')
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 1 }, changes(1), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 0, session }, changes(1), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 0 }, changes(1), now(), lease)).toBe('ok')
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)
    expect(await writeFrame(db, LINK, { writer: 'owner-socket' }, changes(2), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 1 }, changes(2), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 0, session }, changes(2), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { key: 'other-socket', g: 1, session }, changes(2), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 1, session: 'another-session' }, changes(2), now(), lease)).toBe('control')
    // A kept frame moves the grant's lease forward with the session's.
    wait(1000)
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 1, session }, changes(2), now(), lease)).toBe('ok')
    expect(await stored()).toMatchObject({ n: 2, expiresAt: new Date(START + 1000 + lease), controller: { g: 1, expiresAt: new Date(START + 1000 + lease) } })
    // After the transfer back, the owner's earlier generation is refused and the new one kept.
    await returnControl(db, LINK, { session, writer: 'owner-socket' }, now())
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 0 }, changes(3), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 2 }, changes(3), now(), lease)).toBe('ok')
  })

  it('never brings back a grant whose lease has run out, while the session’s own lease is alive', async () => {
    const { db, now, session, owner, stored, wait } = await store()
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)
    // Renewed in time by its holder, at half its lease; not by another key.
    wait(lease / 2)
    expect(await renewControl(db, LINK, { session, key: 'other-socket', g: 1 }, now(), lease)).toBe(false)
    expect(await renewControl(db, LINK, { session, key: 'ben-socket', g: 1 }, now(), lease)).toBe(true)
    expect((await stored()).controller?.expiresAt).toEqual(new Date(START + lease / 2 + lease))
    // The owner's instance renews the session's lease just before it runs out, so the grant's runs out first.
    wait(lease / 2 - 1)
    expect(await renewLease(db, LINK, 'owner-socket', now(), lease)).toBe(true)
    wait(lease / 2 + 2)
    expect((await stored()).end).toBeUndefined()
    expect(await renewControl(db, LINK, { session, key: 'ben-socket', g: 1 }, now(), lease)).toBe(false)
    // A frame from that reader returns control and is not kept; the owner writes on at the new generation.
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 1, session }, changes(1), now(), lease)).toBe('control')
    expect(await stored()).toMatchObject({ controlGen: 2, n: 0 })
    expect((await stored()).controller).toBeUndefined()
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 2 }, changes(1), now(), lease)).toBe('ok')
  })

  it('ends the session by its own lease on a reader’s frame as on the owner’s, and clears what was held and asked at any end', async () => {
    const { db, now, session, owner, stored, wait } = await store()
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)
    // The grant is renewed past the session's lease, which nobody renewed: the reader's frame ends the session, as the owner's would.
    wait(lease / 2)
    expect(await renewControl(db, LINK, { session, key: 'ben-socket', g: 1 }, now(), lease)).toBe(true)
    wait(lease / 2 + 1)
    expect(await writeFrame(db, LINK, { key: 'ben-socket', g: 1, session }, changes(1), now(), lease)).toBe('lease')
    expect(await stored()).toMatchObject({ end: 'lease' })
    expect((await stored()).controller).toBeUndefined()

    const next = await store()
    const cat = (await requestControl(next.db, LINK, reader(next.session, 'cat'), next.now())) as { id: string }
    const other = (await requestControl(next.db, LINK, reader(next.session, 'dan'), next.now())) as { id: string }
    await grantControl(next.db, LINK, { ...next.owner, id: other.id }, next.now(), lease)
    expect((await next.stored()).requests.map((one) => one.id)).toEqual([cat.id])
    expect(await endSession(next.db, LINK, { writer: 'owner-socket' }, 'owner', next.now())).toBe(true)
    expect(await next.stored()).toMatchObject({ end: 'owner' })
    expect((await next.stored()).controller).toBeUndefined()
    expect((await next.stored()).requests).toEqual([])
    expect(await writeFrame(next.db, LINK, { writer: 'owner-socket', g: 1 }, changes(1), next.now(), lease)).toBe('gone')
    expect(await returnControl(next.db, LINK, { session: next.session, writer: 'owner-socket' }, next.now())).toEqual({ ok: false, why: 'gone' })
    expect(await requestControl(next.db, LINK, reader(next.session, 'cat'), next.now())).toBe('unavailable')
  })

  it('names a reader by a shared profile name or a session-only number, never by an address', () => {
    const who = { uid: 'ben', displayName: 'Ben Okafor' }
    expect(controlLabel('session', who, true)).toBe('Ben Okafor')
    expect(controlLabel('session', who, false)).toMatch(/^Guest \d+$/)
    expect(controlLabel('session', who, undefined)).toMatch(/^Guest \d+$/)
    expect(controlLabel('session', { uid: 'ben', displayName: 'ben@example.org' }, true)).toMatch(/^Guest \d+$/)
    expect(controlLabel('session', { uid: 'ben', displayName: 'x'.repeat(LIVE_LIMITS.labelChars + 1) }, true)).toMatch(/^Guest \d+$/)
    // A name is trimmed before it is measured, as the viewer list measures it.
    expect(controlLabel('session', { uid: 'ben', displayName: ` ${'x'.repeat(LIVE_LIMITS.labelChars)} ` }, true)).toBe('x'.repeat(LIVE_LIMITS.labelChars))
    expect(controlLabel('session', { uid: 'ben' }, true)).toMatch(/^Guest \d+$/)
    // The number holds within a session and changes with it, and names no account by itself.
    expect(controlLabel('session', who, false)).toBe(controlLabel('session', who, false))
    expect(controlLabel('another', who, false)).not.toBe(controlLabel('session', who, false))
    expect(accountKey('session', 'ben')).toMatch(/^[0-9a-f]{64}$/)
  })
})
