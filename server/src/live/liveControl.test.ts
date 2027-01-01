import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { SNAPSHOT, liveWorld, settle, waitFor, type LiveWorld } from '../../test/liveWorld.ts'
import { accountKey, controlLabel, declineControl, grantControl, renewControl, requestControl, returnControl, withdrawControl } from './liveControl.ts'
import { LEASE_MS, TIMING, linkFreshBoundMs } from './liveAdmit.ts'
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

  it('keeps a profile private across tabs during a request and grant', async () => {
    world.signUp('ben', { displayName: 'Ben Okafor' })
    const { owner, reader } = await ownerAndReader(world, true, true)
    await joinReader(world, 'ben', true, 0, false)
    expect((await grantTo(owner, reader)).label).toMatch(/^Guest \d+$/)
    expect(JSON.stringify(await raw(world))).not.toContain('Ben Okafor')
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

    // The owner takes control back and writes on from where the reader stopped, with the sequence unbroken: at the generation it holds now, which its frames name from here on.
    owner.take()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 3 })
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 3 })
    expect(await watcher.next('control')).toMatchObject({ type: 'control', holder: 'owner', you: false, g: 2, n: 3 })
    owner.send({ type: 'frame', n: 4, g: 2, changes: MOVE(4) })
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
    expect(await owner.next('grant-refused')).toMatchObject({ id: asked.id })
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
    // The session is the owner's still: control came back with each socket that went, and the owner writes on at the generation it was told.
    const back = await owner.next('control')
    expect(back).toMatchObject({ type: 'control', holder: 'owner', you: true, n: 1 })
    owner.send({ type: 'frame', n: 2, g: back.g, changes: MOVE(2) })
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

  it('scopes guest labels to a session and socket', () => {
    const guest = controlLabel('session', 'socket-1')
    expect(controlLabel('session', 'socket-1')).toBe(guest)
    expect(controlLabel('session', 'socket-2')).not.toBe(guest)
    expect(controlLabel('another', 'socket-1')).not.toBe(guest)
  })

  it('keeps the owner’s frame that names no generation only while none has passed, and holds its number to the document in the transaction that writes it', async () => {
    const { db, now, session, owner, stored } = await store()
    const snapshot = (n: number) => ({ ok: true as const, n, snapshot: `{"version":1,"n":${n}}` })
    const at = { writer: 'owner-socket', g: 2 }
    const ben = (await requestControl(db, LINK, reader(session, 'ben'), now())) as { id: string }
    await grantControl(db, LINK, { ...owner, id: ben.id }, now(), lease)
    await returnControl(db, LINK, { session, writer: 'owner-socket' }, now())
    // Past a transfer, a frame of the owner's that names no generation is refused, as one naming an earlier one is: which it held when it sent the frame is not known.
    expect(await writeFrame(db, LINK, { writer: 'owner-socket' }, changes(1), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, { writer: 'owner-socket', g: 1 }, changes(1), now(), lease)).toBe('control')
    expect(await writeFrame(db, LINK, at, changes(1), now(), lease)).toBe('ok')
    // An identical retry succeeds without appending or counting the frame again.
    expect(await writeFrame(db, LINK, at, changes(1), now(), lease)).toBe('ok')
    expect(await stored()).toMatchObject({ count: 1, n: 1 })
    expect(await writeFrame(db, LINK, at, changes(3), now(), lease)).toEqual({ refused: 'gap', kept: 1 })
    // The one frame that may name the last number kept is its sender's own, kept a moment before and answered with a fault: the same again is answered as kept, nothing is written twice, and anything else at that number is stale.
    expect(await writeFrame(db, LINK, at, changes(2), now(), lease)).toBe('ok')
    expect(await writeFrame(db, LINK, at, changes(2), now(), lease)).toBe('ok')
    expect(await writeFrame(db, LINK, at, { ok: true, n: 2, changes: [{ op: 'delete', nodes: ['a'] }] }, now(), lease)).toEqual({ refused: 'stale', kept: 2 })
    expect((await stored()).recent.map((one) => one.n)).toEqual([1, 2])
    expect(await writeFrame(db, LINK, at, snapshot(3), now(), lease)).toBe('ok')
    expect(await writeFrame(db, LINK, at, snapshot(3), now(), lease)).toBe('ok')
    expect(await writeFrame(db, LINK, at, { ok: true, n: 3, snapshot: '{"version":1,"n":"other"}' }, now(), lease)).toEqual({ refused: 'stale', kept: 3 })
    // Three frames were kept, and three are counted.
    expect(await stored()).toMatchObject({ n: 3, baseN: 3, count: 3, controlGen: 2 })
  })
})

describe('what the review of #1192 found', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named', { instances: 2, control: true, timing: { linkReadMs: 2000 } })
  })
  afterEach(async () => {
    await world.close()
  })
  const sessionPath = () => `liveSessions/${world.id}`
  /** The owner's instance's own watch of the session, held and released alone: the reader's instance hears everything meanwhile. */
  const ownersWatch = () => `${sessionPath()}#0`
  /** Lets the owner's instance hear the session as it is now, in one delivery: everything since the hold, as a watch that skipped the rest would give it. */
  const releaseOwnersWatch = () => {
    world.db.held.delete(ownersWatch())
    world.db.release(sessionPath())
  }
  it('requests a replacement snapshot before a lagging owner could lose a move', async () => {
    const { owner, reader, g } = await handed(world)
    world.db.held.add(ownersWatch())
    for (let n = 2; n <= LIVE_LIMITS.ring + 1; n++) {
      reader.frame(n, MOVE(n), g)
      expect(await reader.next('ack')).toMatchObject({ n })
    }
    const n = LIVE_LIMITS.ring + 2
    reader.frame(n, MOVE(n), g)
    expect(await reader.next(['ack', 'refused'])).toMatchObject({ type: 'refused', reason: 'base', kept: n - 1 })
    expect((await stored(world)).recent[0]?.n).toBe(2)
    const snapshot = { ...SNAPSHOT, layout: { a: { x: n, y: n, w: 200, h: 64 } } }
    reader.send({ type: 'frame', n, snapshot, g })
    await reader.next('ack')
    reader.release()
    await reader.next('control')
    releaseOwnersWatch()
    expect(await owner.next(['snapshot', 'control'])).toMatchObject({ type: 'snapshot', n, diagram: snapshot })
    expect(await owner.next('control')).toMatchObject({ you: true, n })
  })

  it('does not let a repeated take skip a pending snapshot', async () => {
    const { owner, reader, g } = await handed(world)
    world.db.held.add(ownersWatch())
    reader.send({ type: 'frame', n: 2, g, snapshot: SNAPSHOT })
    await reader.next('ack')
    reader.release()
    await reader.next('control')
    const read = world.db.holdReadsOf(sessionPath() + ':base')
    try {
      releaseOwnersWatch()
      await waitFor(() => read.asked > 0)
      owner.take()
      await owner.next('requests')
      expect(owner.messages.some(msg => msg.type === 'control')).toBe(false)
    } finally { read.release() }
    expect(await owner.next(['snapshot', 'control'])).toMatchObject({ type: 'snapshot', n: 2 })
    expect(await owner.next('control')).toMatchObject({ you: true, n: 2 })
  })

  it('returns a grant if the reader disconnects before its catch-up read finishes', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    const held = sessionPath() + '#1'
    world.db.held.add(held)
    owner.send({ type: 'frame', n: 2, snapshot: SNAPSHOT })
    await owner.next('ack')
    owner.grant(asked.id!)
    await owner.next('control')
    const read = world.db.holdReadsOf(sessionPath() + ':base')
    try {
      world.db.held.delete(held)
      world.db.release(sessionPath())
      await waitFor(() => read.asked > 0)
      reader.close()
      await reader.closed
      await settle()
    } finally { read.release() }
    expect((await stored(world)).controller).toBeUndefined()
    expect(await owner.next('control')).toMatchObject({ you: true, n: 2 })
  })

  const ring = async () => JSON.parse((await raw(world)).recentJson as string).map((one: { n: number }) => one.n)

  it('refuses the owner’s frame that names no generation once any transfer has passed, and one naming any other', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    // Before any transfer the owner may leave `g` out, as an editor from before control does.
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    // A grant and a take at an unchanged n: no frame moved, and still the owner writes at the generation it holds now only.
    const { g } = await grantTo(owner, reader)
    expect(g).toBe(1)
    owner.take()
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 2 })
    await reader.next('control')
    for (const named of [undefined, 0, 1, 3]) {
      owner.send({ type: 'frame', n: 3, ...(named === undefined ? {} : { g: named }), changes: MOVE(3) })
      expect(await owner.next('refused'), `g ${named}`).toEqual({ type: 'refused', reason: 'control', n: 3 })
    }
    expect((await stored(world)).n).toBe(2)
    owner.send({ type: 'frame', n: 3, g: 2, changes: MOVE(3) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 3 })
  })

  it('refuses an owner’s write held in its transaction across a transfer and the one queued behind it, by the generation each declares, and keeps the reader’s frames', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    // The first frame is held in its transaction, as on a slow backend; the second waits behind it in the queue. Both were sent at generation 0, and their sender's instance hears of the transfer only once both are past.
    const held = world.db.holdNextCommitOf(sessionPath())
    owner.send({ type: 'frame', n: 2, g: 0, changes: MOVE(2) })
    await waitFor(() => held.asked > 0)
    owner.send({ type: 'frame', n: 3, g: 0, changes: MOVE(3) })
    world.db.held.add(ownersWatch())
    // Meanwhile the owner lets the reader write, the reader keeps two frames, and the owner takes control back.
    owner.grant(asked.id!)
    const mine = await reader.next('control')
    reader.frame(2, MOVE(20), mine.g as number)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 2 })
    reader.frame(3, MOVE(30), mine.g as number)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 3 })
    owner.take()
    expect(await reader.next('control')).toMatchObject({ holder: 'owner', you: false, g: 2, n: 3 })
    // The owner's instance hears of it all in one delivery: caught up through frame 3, told it holds control at generation 2.
    releaseOwnersWatch()
    await waitFor(() => owner.messages.some((one) => one.type === 'control' && one.you))
    expect(owner.messages.map((one) => (one.type === 'control' ? one : one.type))).toEqual(['requests', 'changes', 'changes', { type: 'control', holder: 'owner', you: true, g: 2, n: 3 }])
    owner.messages.length = 0
    // The held transaction runs again against the document as it is now, and the queued frame after it: both are refused under the generation they declared, and the reader's frames stand.
    held.release()
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 3 })
    expect((await stored(world)).n).toBe(3)
    expect(await ring()).toEqual([2, 3])
    owner.send({ type: 'frame', n: 4, g: 2, changes: MOVE(4) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 4 })
  })

  it('answers a frame sent again after its commit’s answer was lost as kept, by its content, and writes nothing twice', async () => {
    const { owner } = await ownerAndReader(world, true)
    // The frame is kept and only its answer lost: the owner is told to send it again with the same number.
    world.db.loseNextCommitResponseOf(sessionPath())
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'retry', n: 2 })
    expect((await stored(world)).n).toBe(2)
    owner.send({ type: 'frame', n: 2, changes: MOVE(2) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await ring()).toEqual([2])
    // Another frame at that number is stale, and the owner writes on.
    owner.send({ type: 'frame', n: 2, changes: MOVE(22) })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'stale', n: 2, kept: 2 })
    owner.send({ type: 'frame', n: 3, changes: MOVE(3) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 3 })
  })

  it('brings the owner up to date through the last frame before telling it it holds control again, where its instance heard of a grant, the reader’s frames and the take in one delivery', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    reader.request()
    const asked = await reader.next('request')
    await owner.next('requests')
    // The owner's instance hears nothing more of the session: the grant, the reader's frames and the take reach it as one delivery, at generation 2.
    world.db.held.add(ownersWatch())
    owner.grant(asked.id!)
    const mine = await reader.next('control')
    reader.frame(2, MOVE(20), mine.g as number)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 2 })
    reader.frame(3, MOVE(30), mine.g as number)
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 3 })
    owner.take()
    expect(await reader.next('control')).toMatchObject({ holder: 'owner', you: false, g: 2, n: 3 })
    releaseOwnersWatch()
    await waitFor(() => owner.messages.some((one) => one.type === 'control' && one.you))
    // Caught up through frame 3 first, told after.
    expect(owner.messages.map((one) => (one.type === 'control' ? one : one.type))).toEqual(['requests', 'changes', 'changes', { type: 'control', holder: 'owner', you: true, g: 2, n: 3 }])
    expect(owner.messages.flatMap((one) => (one.type === 'changes' ? [one.n] : []))).toEqual([2, 3])
    // A snapshot the owner composed at generation 0, before it heard any of this, and sent while its access read is slow: it is not kept over the reader's frames, with or without a generation.
    world.wait(linkFreshBoundMs({ ...TIMING, ...world.timing }))
    const read = world.linkDb.holdReadsOf(`shares/${world.id}`, 'summary')
    owner.send({ type: 'frame', n: 2, snapshot: SNAPSHOT })
    await waitFor(() => read.asked > 0)
    read.release()
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'control', n: 2 })
    owner.send({ type: 'frame', n: 2, g: 2, snapshot: SNAPSHOT })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'stale', n: 2, kept: 3 })
    expect(await stored(world)).toMatchObject({ n: 3, baseN: 1, controlGen: 2 })
    owner.send({ type: 'frame', n: 4, g: 2, snapshot: SNAPSHOT })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 4 })
  })

  it('sends the owner what the reader kept before telling it control came back by a release, where its instance heard of none of it', async () => {
    const { owner, reader, g } = await handed(world)
    world.db.held.add(ownersWatch())
    for (const n of [2, 3, 4]) {
      reader.frame(n, MOVE(n * 10), g)
      expect(await reader.next('ack')).toEqual({ type: 'ack', n })
    }
    reader.release()
    expect(await reader.next('control')).toMatchObject({ holder: 'owner', you: false, g: 2, n: 4 })
    releaseOwnersWatch()
    await waitFor(() => owner.messages.some((one) => one.type === 'control' && one.you))
    expect(owner.messages.map((one) => (one.type === 'control' ? one : one.type))).toEqual(['changes', 'changes', 'changes', { type: 'control', holder: 'owner', you: true, g: 2, n: 4 }])
    expect(owner.messages.flatMap((one) => (one.type === 'changes' ? [one.n] : []))).toEqual([2, 3, 4])
    owner.send({ type: 'frame', n: 5, g: 2, changes: MOVE(5) })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 5 })
  })

  it('and the same when the controller’s socket goes', async () => {
    const { owner, reader, g } = await handed(world)
    world.db.held.add(ownersWatch())
    for (const n of [2, 3]) {
      reader.frame(n, MOVE(n * 10), g)
      expect(await reader.next('ack')).toEqual({ type: 'ack', n })
    }
    reader.close()
    await reader.closed
    await settle()
    expect((await stored(world)).controlGen).toBe(2)
    releaseOwnersWatch()
    await waitFor(() => owner.messages.some((one) => one.type === 'control' && one.you))
    expect(owner.messages.map((one) => (one.type === 'control' ? one : one.type))).toEqual(['changes', 'changes', { type: 'control', holder: 'owner', you: true, g: 2, n: 3 }])
  })

  it('keeps what the controller sent before its release before control is returned, where its write waits on a slow access read', async () => {
    const { owner, reader, g } = await handed(world)
    world.wait(linkFreshBoundMs({ ...TIMING, ...world.timing }))
    const read = world.linkDb.holdReadsOf(`shares/${world.id}`, 'summary')
    reader.frame(2, MOVE(2), g)
    await waitFor(() => read.asked > 0)
    reader.release()
    await settle()
    // Control is the reader's still: the release waits behind its write.
    expect(await stored(world)).toMatchObject({ controlGen: 1, controller: { g } })
    read.release()
    expect(await reader.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await reader.next('control')).toEqual({ type: 'control', holder: 'owner', you: false, g: 2, n: 2 })
    expect(await owner.next('changes')).toMatchObject({ type: 'changes', n: 2 })
    expect(await owner.next('control')).toEqual({ type: 'control', holder: 'owner', you: true, g: 2, n: 2 })
    expect(await stored(world)).toMatchObject({ n: 2, controlGen: 2 })
  })

  it('does not take a pending request away on a delivery of the session from before the request was kept', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    const before = world.db.snapshotOf(sessionPath())!
    reader.request()
    const asked = await reader.next('request')
    expect(asked.state).toBe('pending')
    await owner.next('requests')
    // Held up on the way, the session as it was before the request reaches the reader's instance now.
    world.db.deliverSnapshot(sessionPath(), 1, before)
    await settle()
    expect(reader.messages.filter((one) => one.type === 'request')).toEqual([])
    expect((await stored(world)).requests.map((one) => one.id)).toEqual([asked.id])
    // What the owner does still reaches the reader.
    owner.decline(asked.id!)
    expect(await reader.next('request')).toEqual({ type: 'request', id: asked.id, state: 'declined' })
    expect(await owner.next('requests')).toEqual({ type: 'requests', pending: [] })
  })

  it('names a private reader by its socket, so two tabs of one account are not told apart from two accounts', async () => {
    const { owner, reader } = await ownerAndReader(world, true)
    const ask = async () => {
      reader.request()
      const pending = await reader.next('request')
      const shown = await owner.next('requests')
      owner.decline(pending.id!)
      await reader.next('request')
      await owner.next('requests')
      return shown.pending[0]!.label
    }
    const first = await ask()
    expect(first).toMatch(/^Guest \d+$/)
    // The same socket asks again: the owner sees it is the same guest.
    expect(await ask()).toBe(first)
    // Another tab of the same account, on another instance: another guest, and named the same everywhere once granted.
    const twin = await joinReader(world, 'ben', true, 0)
    twin.request()
    const asked = await twin.next('request')
    const shown = await owner.next('requests')
    expect(shown.pending[0]!.label).toMatch(/^Guest \d+$/)
    expect(shown.pending[0]!.label).not.toBe(first)
    owner.grant(asked.id!)
    expect(await twin.next('control')).toMatchObject({ holder: 'reader', you: true, label: shown.pending[0]!.label })
    expect(await owner.next('control')).toMatchObject({ holder: 'reader', you: false, label: shown.pending[0]!.label })
    expect(await reader.next('control')).toMatchObject({ holder: 'reader', you: false, label: shown.pending[0]!.label })
    expect(JSON.stringify(await raw(world))).not.toContain('ben')
  })
})
