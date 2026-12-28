import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS, type LiveRefusal } from '../../../src/io/liveSession.ts'
import { DIAGRAM, ORIGIN, SNAPSHOT, liveWorld, openSocket, rawConnect, rawUpgrade, settle, waitFor, type LiveWorld } from '../../test/liveWorld.ts'

/*
 * A live session over real sockets on this machine: who may start one, who may join, and what ends it. The service
 * instances are whole HTTP servers on the in-memory database, so two of them stand for two Cloud Run instances.
 */

const DAY = 86_400_000
const UPGRADE = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': 'c2VjdXJlLWtleQ==', 'Sec-WebSocket-Version': '13' }

async function ownerAndReader(world: LiveWorld, instance = 0) {
  const owner = world.connect('ana', instance)
  await owner.opened
  owner.start(world.madeAt)
  const { session } = await owner.next('started') as { session: string }
  owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
  await owner.next('ack')
  const reader = world.connect('ben', instance)
  await reader.opened
  reader.join(world.madeAt)
  await reader.next('joined')
  await reader.next('snapshot')
  return { owner, reader, session }
}

describe('who may start or join a live session', () => {
  let world: LiveWorld
  beforeEach(async () => {
    // A short wait for the sign-in, so a socket that says nothing is closed within the test.
    world = await liveWorld('named', { timing: { authMs: 400 } })
  })
  afterEach(async () => {
    await world.close()
  })

  it('closes a socket that sends no sign-in in time, a token that does not verify, and a sign-in for another link instance', async () => {
    const silent = world.connect('ana')
    await silent.opened
    expect((await silent.closed).code).toBe(LIVE_CLOSE.unauthorized)

    const stranger = world.connect('stranger')
    await stranger.opened
    stranger.join(world.madeAt)
    expect((await stranger.closed).code).toBe(LIVE_CLOSE.unauthorized)

    const wrongLink = world.connect('ben')
    await wrongLink.opened
    wrongLink.join(new Date(world.now() - 1000).toISOString())
    expect((await wrongLink.closed).code).toBe(LIVE_CLOSE.unknown)
  })

  it('lets only the owner start: a reader and a publisher are refused, and the owner alone writes', async () => {
    const reader = world.connect('ben')
    await reader.opened
    reader.start(world.madeAt)
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)

    expect((await world.access('ana', { action: 'invite', email: 'ben@example.org' })).status).toBe(200)
    expect((await world.access('ben', { action: 'accept-invitation' })).status).toBe(200)
    const publisher = world.connect('ben')
    await publisher.opened
    publisher.start(world.madeAt)
    expect((await publisher.closed).code).toBe(LIVE_CLOSE.forbidden)

    const { owner, reader: joined, session } = await ownerAndReader(world)
    // The owner may also read their own session, from another socket; that socket cannot write.
    const second = world.connect('ana')
    await second.opened
    second.join(world.madeAt, session)
    await second.next('joined')
    second.send({ type: 'frame', n: 2, changes: [{ op: 'delete', nodes: ['a'] }] })
    expect((await second.closed).code).toBe(LIVE_CLOSE.forbidden)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'delete', nodes: ['a'] }] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect((await joined.next('changes')).n).toBe(2)
  })

  it('refuses a reader outside the named audience, and tells nothing of the link to another Workspace', async () => {
    const { session } = await ownerAndReader(world)
    const outsider = world.connect('dan')
    await outsider.opened
    outsider.join(world.madeAt, session)
    expect((await outsider.closed).code).toBe(LIVE_CLOSE.forbidden)

    world.signUp('elsewhere', { hd: 'other.org', email: 'e@other.org' })
    const elsewhere = world.connect('elsewhere')
    await elsewhere.opened
    elsewhere.join(world.madeAt, session)
    expect((await elsewhere.closed).code).toBe(LIVE_CLOSE.forbidden)
  })

  it('closes a join for a session that is not the live one', async () => {
    const { session } = await ownerAndReader(world)
    const late = world.connect('ben')
    await late.opened
    late.join(world.madeAt, `${session}-other`)
    expect((await late.closed).code).toBe(LIVE_CLOSE.unknown)
  })

  it('stops delivery when the reader is removed, and when the audience is opened up again lets them opt back in', async () => {
    const { owner, reader } = await ownerAndReader(world)
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)

    expect((await world.access('ana', { action: 'add-reader', email: 'ben@example.org' })).status).toBe(200)
    const back = world.connect('ben')
    await back.opened
    back.join(world.madeAt)
    await back.next('joined')
    expect((await back.next('snapshot')).n).toBe(1)
    owner.send({ type: 'frame', n: 2, changes: [] })
    expect((await back.next('changes')).n).toBe(2)
  })

  it('ends the session when the link stops, when it is made again under the same id, and when the owner changes', async () => {
    const { owner, reader } = await ownerAndReader(world)
    expect((await world.access('ana', { action: 'offer', email: 'ben@example.org' })).status).toBe(200)
    expect((await world.access('ben', { action: 'accept-ownership' })).status).toBe(200)
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)

    // The new owner starts a session of their own on the same link.
    const newOwner = world.connect('ben')
    await newOwner.opened
    newOwner.start(world.madeAt)
    await newOwner.next('started')
    expect((await world.call('ben', 'DELETE')).status).toBe(204)
    expect(await newOwner.next('ended')).toEqual({ type: 'ended', reason: 'link' })

    world.wait(1)
    expect((await world.publish('ben')).status).toBe(201)
    const again = world.connect('ben')
    await again.opened
    again.start(world.madeAt)
    // The link under this id is another one now: the time it was made no longer matches.
    expect((await again.closed).code).toBe(LIVE_CLOSE.unknown)
  })

  it('ends the session when the link expires', async () => {
    const { owner, reader } = await ownerAndReader(world)
    world.wait(31 * DAY)
    await world.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'expired' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'expired' })
    expect((await world.call('ben', 'GET', '/live')).status).toBe(404)
  })

  it('refuses a socket from a page that was not named, before any handshake', async () => {
    const path = `/s/${world.id}/live`
    const headers = { ...UPGRADE, Origin: 'https://app.example' }
    expect(await rawUpgrade(world.port(0), path, headers)).toBe('HTTP/1.1 101 Switching Protocols')
    expect(await rawUpgrade(world.port(0), path, { ...headers, Origin: 'https://elsewhere.example' })).toBe('HTTP/1.1 403 Forbidden')
    expect(await rawUpgrade(world.port(0), path, { ...UPGRADE })).toBe('HTTP/1.1 403 Forbidden')
    expect(await rawUpgrade(world.port(0), `/s/${world.id}/other`, headers)).toBe('HTTP/1.1 404 Not Found')
  })

  it('is not there with the flag off', async () => {
    const off = await liveWorld('named', { flag: false })
    try {
      expect(await off.call('ben', 'GET', '/live')).toEqual({ status: 404, body: { error: 'unknown' } })
      const headers = { ...UPGRADE, Origin: 'https://app.example' }
      // No upgrade handler is registered where the sessions do not run, so Node takes the upgrade as an ordinary request,
      // and the router says the path is not there: no word of live sessions is said.
      expect(await rawUpgrade(off.port(0), `/s/${off.id}/live`, headers)).toBe('HTTP/1.1 404 Not Found')
      expect(await off.config()).not.toHaveProperty('liveSessions')
    } finally {
      await off.close()
    }
  })

  it('tells a reader whether a session is live, and nothing to someone who cannot open the link', async () => {
    expect((await world.call('ben', 'GET', '/live')).body).toEqual({ live: null })
    const { session } = await ownerAndReader(world)
    expect((await world.call('ben', 'GET', '/live')).body).toMatchObject({ live: { session, n: 1 } })
    expect((await world.call('ben', 'GET', '/live')).status).toBe(200)
    expect((await world.call('dan', 'GET', '/live')).status).toBe(403)
    // Without a sign-in the path answers as a link that is not there, like every team route.
    expect(await world.call('', 'GET', '/live')).toEqual({ status: 404, body: { error: 'none' } })
  })
})

describe('the life of a session', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named')
  })
  afterEach(async () => {
    await world.close()
  })

  it('shows a reader the snapshot and every change until the owner ends it, and keeps the history as it was', async () => {
    const before = (await world.linkDb.collection('shares').doc(world.id).get()).data?.()
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    const { session } = (await owner.next('started')) as { session: string }
    expect(session).toMatch(/^[0-9a-f-]{36}$/)
    expect(await world.call('ben', 'GET', '/live')).toMatchObject({ status: 200, body: { live: { session, n: 0 } } })

    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 1 })
    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    expect(await reader.next('joined')).toEqual({ type: 'joined', session, n: 1 })
    expect(await reader.next('snapshot')).toEqual({ type: 'snapshot', session, n: 1, diagram: SNAPSHOT })

    const changes = [{ op: 'add', node: { id: 'b', name: 'B', type: 'service' } }, { op: 'move', layout: { b: { x: 10, y: 20, w: 200, h: 64 } } }]
    owner.send({ type: 'frame', n: 2, changes })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await reader.next('changes')).toEqual({ type: 'changes', session, n: 2, changes })

    owner.send({ type: 'end' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
    expect((await reader.closed).code).toBe(LIVE_CLOSE.ended)
    expect((await world.call('ben', 'GET', '/live')).body).toEqual({ live: null })

    // Nothing of the session reached the link: the same document, one version, no snapshot kept.
    expect((await world.linkDb.collection('shares').doc(world.id).get()).data?.()).toEqual(before)
    expect((await world.call('ben', 'GET', '/versions')).body!.versions).toHaveLength(1)
    expect((await world.db.collection('liveSessions').doc(world.id).get()).data?.()).toMatchObject({ end: 'owner', n: 2 })
    expect((await world.db.collection('liveSessions').doc(world.id).get()).data?.()?.baseJson).toBeUndefined()
  })

  it('protects against a second tab taking over', async () => {
    const { owner, reader } = await ownerAndReader(world)
    const second = world.connect('ana')
    await second.opened
    second.start(world.madeAt)
    expect((await second.closed).code).toBe(LIVE_CLOSE.taken)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 1, y: 2, w: 200, h: 64 } } }] })
    expect((await reader.next('changes')).n).toBe(2)
  })

  it('ends when the writer goes without a word', async () => {
    const { owner, reader } = await ownerAndReader(world)
    owner.close()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect((await world.call('ben', 'GET', '/live')).body).toEqual({ live: null })
  })

  it('replays the snapshot and the changes kept for a reader that joins late', async () => {
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'add', node: { id: 'b', name: 'B', type: 'service' } }] })
    owner.send({ type: 'frame', n: 3, changes: [{ op: 'connect', edge: { id: 'ab', from: 'a', to: 'b' } }] })
    for (const n of [1, 2, 3]) expect(await owner.next('ack')).toEqual({ type: 'ack', n })

    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    expect(await reader.next('joined')).toMatchObject({ type: 'joined', n: 3 })
    expect((await reader.next('snapshot')).n).toBe(1)
    expect((await reader.next('changes')).n).toBe(2)
    expect((await reader.next('changes')).n).toBe(3)
  })

  it('refuses changes before a snapshot, a stale frame and a gap, each without keeping it', async () => {
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await owner.next('started')
    const refused = async (n: number, reason: LiveRefusal, kept?: number) => {
      owner.send({ type: 'frame', n, changes: [] })
      expect(await owner.next('refused')).toEqual({ type: 'refused', reason, n, ...(kept === undefined ? {} : { kept }) })
    }
    await refused(1, 'base')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 1 })
    await refused(1, 'stale', 1)
    await refused(0, 'shape')
    await refused(4, 'gap', 1)
    owner.send({ type: 'frame', n: 2, changes: [] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect((await world.db.collection('liveSessions').doc(world.id).get()).data?.()?.n).toBe(2)
  })

  it('refuses what a shared copy leaves out, a frame too large, and a frame too soon', async () => {
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: { ...SNAPSHOT, policyRecords: [{ policy: 'p', check: 'c' }] } })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'private', n: 1 })
    owner.send({ type: 'frame', n: 1, snapshot: { ...SNAPSHOT, nodes: [{ id: 'a', evidence: { '': { origin: 'human', confirmedBy: 'Asha' } } }] } })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'private', n: 1 })
    owner.send({ type: 'frame', n: 1, snapshot: { ...SNAPSHOT, edges: [{ id: 'e', externalLinks: [{ url: 'https://tracker.example/1' }] }] } })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'private', n: 1 })

    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'edit', node: { id: 'a', name: 'L'.repeat(33 * 1024) } }] })
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'size', n: 2 })
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'edit', node: { id: 'a', name: 'Payments' } }] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })

    let fast = 0
    let kept = 0
    for (let n = 3; n < 60; n++) {
      owner.send({ type: 'frame', n, changes: [] })
      const answer = await owner.next(['ack', 'refused'])
      if (answer.type === 'refused') {
        expect(answer).toEqual({ type: 'refused', reason: 'fast', n })
        fast++
      } else kept++
    }
    expect(fast).toBeGreaterThan(0)
    // A frame refused as too soon was not kept, so the numbers kept are the ones acknowledged, and the next is free.
    const n = 2 + kept + 1
    expect((await world.db.collection('liveSessions').doc(world.id).get()).data?.()?.n).toBe(n - 1)
    world.wait(5000)
    owner.send({ type: 'frame', n, changes: [] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n })
  })

  it('ends a session whose lease ran out, and lets the owner start another', async () => {
    const two = await liveWorld('named', { instances: 2 })
    try {
      const owner = two.connect('ana', 0)
      await owner.opened
      owner.start(two.madeAt)
      await owner.next('started')
      const reader = two.connect('ben', 1)
      await reader.opened
      reader.join(two.madeAt)
      await reader.next('joined')
      // The writer's instance stopped renewing the lease: the document says so, as a crash would leave it.
      const doc = two.db.collection('liveSessions').doc(two.id)
      await doc.set({ ...(await doc.get()).data?.(), expiresAt: new Date(two.now() - 1000) })
      expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'lease' })
      const next = two.connect('ana', 1)
      await next.opened
      next.start(two.madeAt)
      expect((await next.next('started')).type).toBe('started')
    } finally {
      await two.close()
    }
  })

  it('asks for a fresh sign-in when the token runs out, and closes a socket that does not answer', async () => {
    // The writer's instance keeps renewing the lease as the clock moves, a heartbeat at a time.
    const advance = async (ms: number) => {
      while (ms > 0) {
        const by = Math.min(LIVE_LIMITS.heartbeatSeconds * 1000, ms)
        world.wait(by)
        ms -= by
        await world.sweep()
      }
    }
    // A sign-in that was made fifty minutes ago runs out ten minutes into the session.
    world.signUp('ben', { tokenExp: world.now() / 1000 + 600 })
    const { owner, reader } = await ownerAndReader(world)
    await advance(601_000)
    expect(await reader.next('renew')).toEqual({ type: 'renew' })
    world.people.get('ben')!.tokenExp = world.now() / 1000 + 600
    reader.send({ type: 'renew', token: 'ben' })
    owner.send({ type: 'frame', n: 2, changes: [] })
    expect((await reader.next('changes')).n).toBe(2)

    const silent = world.connect('ben')
    await silent.opened
    silent.join(world.madeAt)
    await silent.next('joined')
    await advance(601_000)
    expect(await silent.next('renew')).toEqual({ type: 'renew' })
    expect(await reader.next('renew')).toEqual({ type: 'renew' })
    world.people.get('ben')!.tokenExp = world.now() / 1000 + 600
    const verified = world.verified.length
    reader.send({ type: 'renew', token: 'ben' })
    // The renew goes over a real socket: the clock moves on only once the service has verified the fresh sign-in.
    await waitFor(() => world.verified.length > verified)
    await advance(60_000)
    expect((await silent.closed).code).toBe(LIVE_CLOSE.unauthorized)
    owner.send({ type: 'frame', n: 3, changes: [] })
    expect((await reader.next('changes')).n).toBe(3)
  })

  it('recovers a reader that lost frames by asking the owner for a snapshot', async () => {
    const { owner, reader } = await ownerAndReader(world)
    const key = `liveSessions/${world.id}`
    world.db.held.add(key)
    for (let n = 2; n <= 20; n++) owner.send({ type: 'frame', n, changes: [{ op: 'move', layout: { a: { x: n, y: n, w: 200, h: 64 } } }] })
    for (let n = 2; n <= 20; n++) expect((await owner.next('ack')).n).toBe(n)
    // The instance skipped everything past the ring: the reader cannot be brought up to date by the kept frames.
    world.db.release(key)
    const please = await owner.next('snapshot-please')
    expect(please).toEqual({ type: 'snapshot-please', after: 20 })
    owner.send({ type: 'frame', n: 21, snapshot: { ...SNAPSHOT, nodes: [...SNAPSHOT.nodes, { id: 'b', name: 'B', type: 'service' }] } })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 21 })
    expect(await reader.next('snapshot')).toMatchObject({ type: 'snapshot', n: 21 })
    owner.send({ type: 'frame', n: 22, changes: [{ op: 'delete', nodes: ['b'] }] })
    expect((await reader.next('changes')).n).toBe(22)
  })

  it('ends a session at its limit of frames or minutes', async () => {
    const { owner, reader } = await ownerAndReader(world)
    world.wait(56 * 60_000)
    await world.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'limit' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'limit' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
  })

  it('keeps the published diagram readable while the session runs', async () => {
    await ownerAndReader(world)
    const opened = await world.call('ben', 'GET')
    expect(opened.status).toBe(200)
    expect(opened.body!.diagram).toEqual(DIAGRAM)
  })

  it('after the sign-in, holds the protocol: a malformed message is refused, a message out of role closes the socket', async () => {
    const { owner, reader } = await ownerAndReader(world)
    // Not JSON, or not a message of the protocol, is refused and the socket stays.
    owner.socket.send('not json')
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'shape' })
    owner.send({ type: 'frame', n: 2, changes: [], extra: true })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    // A reader may not end the session, write a frame, or sign in again.
    reader.send({ type: 'end' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.refused)
    const again = world.connect('ben')
    await again.opened
    again.join(world.madeAt)
    await again.next('joined')
    again.send({ type: 'start', token: 'ben', linkMadeAt: world.madeAt })
    expect((await again.closed).code).toBe(LIVE_CLOSE.refused)
    const writer = world.connect('ben')
    await writer.opened
    writer.join(world.madeAt)
    await writer.next('joined')
    writer.send({ type: 'frame', n: 3, changes: [] })
    expect((await writer.closed).code).toBe(LIVE_CLOSE.forbidden)
    // A renew is not for asking again and again.
    const flood = world.connect('ben')
    await flood.opened
    flood.join(world.madeAt)
    await flood.next('joined')
    for (let i = 0; i < 6; i++) flood.send({ type: 'renew', token: 'ben' })
    expect((await flood.closed).code).toBe(LIVE_CLOSE.refused)
    // Only the owner is left: the first reader was the one that sent `end`.
    expect(world.hubs[0]!.size()).toBe(1)
    // A renew is for the same account. The owner who signs in as someone else loses the socket, and with it the session.
    owner.send({ type: 'renew', token: 'ben' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unauthorized)
    expect(world.hubs[0]!.size()).toBe(0)
  })

  it('counts what it did, and a first message that is garbage closes the socket as unsigned', async () => {
    const { owner, reader } = await ownerAndReader(world)
    owner.send({ type: 'frame', n: 2, changes: [] })
    await owner.next('ack')
    await reader.next('changes')
    expect(world.hubs[0]!.counts()).toMatchObject({ started: 1, joined: 1, frames: 2, snapshotsRead: 0, asked: 0, ended: 0 })
    const garbage = world.connect('ben')
    await garbage.opened
    garbage.socket.send('{not json')
    expect((await garbage.closed).code).toBe(LIVE_CLOSE.unauthorized)
  })
})

describe('what the review found', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named')
  })
  afterEach(async () => {
    await world.close()
  })
  const move = (n: number) => ({ type: 'frame' as const, n, changes: [{ op: 'move' as const, layout: { a: { x: n, y: n, w: 1, h: 1 } } }] })
  const ownerWithSnapshot = async () => {
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    return owner
  }
  const sessionDoc = async () => (await world.db.collection('liveSessions').doc(world.id).get()).data?.()

  it('leaves no session taken when the writer goes while its start is under way', async () => {
    const gate = world.holdSignIns()
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await waitFor(() => gate.asked === 1)
    // The socket goes while the sign-in is still being checked.
    owner.close()
    await owner.closed
    gate.release()
    await settle()
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })
    expect(world.hubs[0]!.size()).toBe(0)
    // The owner's next tab starts at once: nothing is held against the one that went.
    const next = world.connect('ana')
    await next.opened
    next.start(world.madeAt)
    expect((await next.next('started')).type).toBe('started')
    next.send({ type: 'end' })
    expect(await next.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
  })

  it('answers one sign-in at a time, and holds the protocol while one is under way', async () => {
    const gate = world.holdSignIns()
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await waitFor(() => gate.asked === 1)
    // A second message before the first is answered is out of turn, whoever it is for: the socket is closed, and the
    // start under way comes to nothing.
    owner.send({ type: 'end' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.refused)
    gate.release()
    await settle()
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })

    const second = world.holdSignIns()
    const both = world.connect('ana')
    await both.opened
    both.start(world.madeAt)
    await waitFor(() => second.asked === 1)
    both.join(world.madeAt)
    expect((await both.closed).code).toBe(LIVE_CLOSE.refused)
    second.release()
    await settle()
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })
    expect(world.hubs[0]!.size()).toBe(0)
    expect(world.hubs[0]!.sockets()).toBe(0)
  })

  it('brings in no reader who was removed while the join was under way', async () => {
    await ownerWithSnapshot()
    const read = world.db.holdReadsOf(`liveSessions/${world.id}`)
    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    await waitFor(() => read.asked >= 1)
    // The reader is taken off the link while the join's read is in flight. The watch of the link says nothing yet
    // to a socket that has not signed in.
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    read.release()
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(reader.messages.filter((one) => one.type === 'snapshot' || one.type === 'changes' || one.type === 'joined')).toEqual([])
    expect(world.hubs[0]!.size()).toBe(1)
  })

  it('brings a reader who joined up to what was written meanwhile, each frame once', async () => {
    const owner = await ownerWithSnapshot()
    const read = world.db.holdReadsOf(`liveSessions/${world.id}`)
    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    await waitFor(() => read.asked >= 1)
    owner.send(move(2))
    await owner.next('ack')
    owner.send(move(3))
    await owner.next('ack')
    read.release()
    // The read in flight had one frame; the two written after it follow at once, not at the next write.
    expect(await reader.next('joined')).toMatchObject({ type: 'joined', n: 1 })
    expect(await reader.next('snapshot')).toMatchObject({ type: 'snapshot', n: 1 })
    expect((await reader.next('changes')).n).toBe(2)
    expect((await reader.next('changes')).n).toBe(3)
    await settle()
    expect(reader.messages).toEqual([])
  })

  it('delivers a snapshot once when frames keep coming while a joining reader is brought to it', async () => {
    const owner = await ownerWithSnapshot()
    const read = world.db.holdReadsOf(`liveSessions/${world.id}`)
    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    await waitFor(() => read.asked >= 1)
    owner.send({ type: 'frame', n: 2, snapshot: { ...SNAPSHOT, nodes: [...SNAPSHOT.nodes, { id: 'b', name: 'B', type: 'service' }] } })
    await owner.next('ack')
    // The snapshot written meanwhile is wanted twice over: by the join's catch-up and by the watch's. Its read is held.
    const base = world.db.holdReadsOf(`liveSessions/${world.id}:base`)
    read.release()
    expect(await reader.next('joined')).toMatchObject({ n: 1 })
    expect(await reader.next('snapshot')).toMatchObject({ n: 1 })
    await waitFor(() => base.asked >= 1)
    owner.send(move(3))
    await owner.next('ack')
    await settle()
    // One read of the snapshot is in flight; a second catch-up waits for it rather than reading and sending again.
    expect(base.asked).toBe(1)
    base.release()
    expect(await reader.next('snapshot')).toMatchObject({ n: 2 })
    expect((await reader.next('changes')).n).toBe(3)
    await settle()
    expect(reader.messages).toEqual([])
  })

  it('ends the session when a watch fails for good, rather than go on with what it last saw', async () => {
    const { owner, reader } = await ownerAndReader(world)
    world.linkDb.failWatch('shares', world.id)
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.ended)
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await sessionDoc()).toMatchObject({ end: 'fault' })
    expect((await world.db.collection('liveSessions').doc(`${world.id}:base`).get()).exists).toBe(false)
    expect(world.hubs[0]!.size()).toBe(0)

    const again = await ownerWithSnapshot()
    const reader2 = world.connect('ben')
    await reader2.opened
    reader2.join(world.madeAt)
    await reader2.next('joined')
    await reader2.next('snapshot')
    world.db.failWatch('liveSessions', world.id)
    expect(await reader2.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await again.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await sessionDoc()).toMatchObject({ end: 'fault' })
  })

  it('refuses a frame it could not write just now as retry, with its number left free', async () => {
    const { owner, reader } = await ownerAndReader(world)
    world.db.failNextWrite()
    owner.send(move(2))
    expect(await owner.next('refused')).toEqual({ type: 'refused', reason: 'retry', n: 2 })
    // Nothing was kept: the same number is the next one still, and the reader loses nothing.
    owner.send(move(2))
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect((await reader.next('changes')).n).toBe(2)
    expect(await sessionDoc()).toMatchObject({ n: 2, count: 2 })
  })

  it('counts a socket from its handshake, before any data of its own', async () => {
    // A close frame that came with the handshake bytes is read before the handshake has returned.
    const key = 'c3J1amEtaXMtbGl2ZQ=='
    const headers = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', Origin: ORIGIN }
    expect(await rawConnect(world.port(0), `/s/${world.id}/live`, headers, Buffer.from([0x88, 0x80, 1, 2, 3, 4]))).toBe('HTTP/1.1 101 Switching Protocols')
    await settle()
    expect(world.hubs[0]!.sockets()).toBe(0)
    const owner = await ownerWithSnapshot()
    expect(world.hubs[0]!.sockets()).toBe(1)
    owner.close()
    await owner.closed
    await settle()
    expect(world.hubs[0]!.sockets()).toBe(0)
  })

  it('keeps sessions in a store of their own, apart from the links', async () => {
    await ownerAndReader(world)
    const sessions = (await world.db.collection('liveSessions').get()).docs.map((one) => one.id).sort()
    expect(sessions).toEqual([world.id, `${world.id}:base`].sort())
    expect((await world.linkDb.collection('liveSessions').get()).docs).toEqual([])
    expect((await world.db.collection('shares').get()).docs).toEqual([])
    expect((await world.linkDb.collection('shares').get()).docs.map((one) => one.id)).toEqual([world.id])
  })
})

describe('what the recheck found', () => {
  let world: LiveWorld
  beforeEach(async () => {
    world = await liveWorld('named')
  })
  afterEach(async () => {
    await world.close()
  })
  const sessionKey = () => `liveSessions/${world.id}`
  const linkKey = () => `shares/${world.id}`
  const sessionDoc = async () => (await world.db.collection('liveSessions').doc(world.id).get()).data?.()
  const start = async (uid: string) => {
    const socket = world.connect(uid)
    await socket.opened
    socket.start(world.madeAt)
    return socket
  }
  const ownerWithSnapshot = async () => {
    const owner = await start('ana')
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    return owner
  }
  const handOver = async () => {
    expect((await world.access('ana', { action: 'offer', email: 'ben@example.org' })).status).toBe(200)
    expect((await world.access('ben', { action: 'accept-ownership' })).status).toBe(200)
  }

  it('ends the session, by its writer’s key, when the link changes hands while the start is being made, and the new owner starts at once', async () => {
    // The session is written but not landed: a transaction in flight.
    const commit = world.db.holdCommitsOf(sessionKey())
    const owner = await start('ana')
    await waitFor(() => commit.asked >= 1)
    await handOver()
    commit.release()
    // Refused before it was admitted, the socket is closed with the refusal and told nothing else.
    expect((await owner.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(owner.messages).toEqual([])
    expect(await sessionDoc()).toMatchObject({ end: 'access', ownerUid: 'ana' })
    expect(world.hubs[0]!.size()).toBe(0)
    const next = await start('ben')
    expect((await next.next('started')).type).toBe('started')
    const again = await sessionDoc()
    expect(again).toMatchObject({ ownerUid: 'ben' })
    expect(again).not.toHaveProperty('end')
    expect(world.hubs[0]!.counts()).toMatchObject({ started: 1 })
  })

  it('ends the session when the link stops while the start is being made', async () => {
    const commit = world.db.holdCommitsOf(sessionKey())
    const owner = await start('ana')
    await waitFor(() => commit.asked >= 1)
    expect((await world.call('ana', 'DELETE')).status).toBe(204)
    commit.release()
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unknown)
    expect(owner.messages).toEqual([])
    expect(await sessionDoc()).toMatchObject({ end: 'link' })
    expect(await world.call('ana', 'GET', '/live')).toEqual({ status: 404, body: { error: 'none' } })
  })

  it('closes a start as unavailable while the link’s watch has not spoken, and admits it once it has', async () => {
    // The link's watch is delayed from before the socket: nothing can be checked against it, and the service will not
    // have a session on a read alone. A watch that has not spoken may be one that never will.
    world.linkDb.held.add(linkKey())
    const owner = await start('ana')
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await sessionDoc()).toBeUndefined()
    world.linkDb.release(linkKey())
    const next = await start('ana')
    expect((await next.next('started')).type).toBe('started')
    next.send({ type: 'end' })
    expect(await next.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    // A join is held to the same: in a room whose watch has not spoken, it is not answered even with "no session".
    // The room ended above is gone with its watch; the next socket makes a room, whose watch is the first on the link.
    world.linkDb.held.add(`${linkKey()}#0`)
    const late = world.connect('ben')
    await late.opened
    late.join(world.madeAt)
    expect((await late.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(late.messages).toEqual([])
  })

  it('ends the session by its writer’s key when the link changes hands after `started`, before the watch has told the room of the session', async () => {
    // The session's watch is delayed: the room never hears of the session, so there is no session to end by its id.
    world.db.held.add(sessionKey())
    const owner = await start('ana')
    await owner.next('started')
    await handOver()
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    world.db.release(sessionKey())
    expect(await sessionDoc()).toMatchObject({ end: 'access' })
    expect(world.hubs[0]!.size()).toBe(0)
    const next = await start('ben')
    expect((await next.next('started')).type).toBe('started')
  })

  it('leaves nothing taken when the writer ends, or goes, right after `started`, before the watch has told the room of the session', async () => {
    world.db.held.add(sessionKey())
    const owner = await start('ana')
    await owner.next('started')
    owner.send({ type: 'end' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'owner' })
    expect(await sessionDoc()).toMatchObject({ end: 'owner' })
    // The same owner starts again at once: the lease of the ended session holds nothing.
    const again = await start('ana')
    await again.next('started')
    again.close()
    await again.closed
    await settle()
    expect(await sessionDoc()).toMatchObject({ end: 'owner' })
    const third = await start('ana')
    expect((await third.next('started')).type).toBe('started')
    world.db.release(sessionKey())
  })

  it('brings in a reader the link’s watch has not yet heard of, newly invited, rather than refuse them', async () => {
    const owner = await ownerWithSnapshot()
    // The watch is delayed from before the socket: the room has heard nothing of the link when the join comes.
    world.linkDb.held.add(linkKey())
    await world.addReader('cat')
    const reader = world.connect('cat')
    await reader.opened
    reader.join(world.madeAt)
    expect(await reader.next('joined')).toMatchObject({ type: 'joined', n: 1 })
    expect(await reader.next('snapshot')).toMatchObject({ type: 'snapshot', n: 1 })
    // What the watch then says is no newer than the read that let the reader in, and changes nothing.
    world.linkDb.release(linkKey())
    await settle()
    expect(world.hubs[0]!.size()).toBe(2)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 2, y: 2, w: 200, h: 64 } } }] })
    await owner.next('ack')
    expect((await reader.next('changes')).n).toBe(2)
  })

  it('never lets a read override a removal the watch delivers while that read is in flight', async () => {
    await ownerWithSnapshot()
    // The join's second read of the link is held in flight, with a grant in hand, while the reader is removed.
    const first = world.linkDb.holdReadsOf(linkKey(), 'summary')
    const reader = world.connect('ben')
    await reader.opened
    reader.join(world.madeAt)
    await waitFor(() => first.asked >= 1)
    const second = world.linkDb.holdReadsOf(linkKey(), 'summary')
    first.release()
    await waitFor(() => second.asked >= 1)
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    second.release()
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(reader.messages.filter((one) => one.type === 'joined' || one.type === 'snapshot' || one.type === 'changes')).toEqual([])
    expect(world.hubs[0]!.size()).toBe(1)
  })

  it('closes a socket at once, with a word for it, when the store fails while its start is read', async () => {
    world.linkDb.failNextRead()
    const owner = await start('ana')
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(world.hubs[0]!.size()).toBe(0)
    expect(world.hubs[0]!.sockets()).toBe(0)
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })
    const next = await start('ana')
    expect((await next.next('started')).type).toBe('started')
  })

  it('closes a socket at once when its session cannot be written, and leaves nothing behind', async () => {
    world.db.failNextWrite()
    const owner = await start('ana')
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await world.call('ben', 'GET', '/live')).toEqual({ status: 200, body: { live: null } })
    expect(await sessionDoc()).toBeUndefined()
    const next = await start('ana')
    expect((await next.next('started')).type).toBe('started')
  })

  it('undoes a session that was made when the start fails after it, and closes the socket at once', async () => {
    // The first read of the link is held; the one after the session is made fails.
    const read = world.linkDb.holdReadsOf(linkKey())
    const owner = await start('ana')
    await waitFor(() => read.asked >= 1)
    world.linkDb.failNextRead()
    read.release()
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await sessionDoc()).toMatchObject({ end: 'owner' })
    expect(world.hubs[0]!.size()).toBe(0)
    const next = await start('ana')
    expect((await next.next('started')).type).toBe('started')
  })
})

describe('what the preserved fixes add', () => {
  let world: LiveWorld
  afterEach(async () => {
    await world?.close()
  })
  const sessionKey = (id: string) => `liveSessions/${id}`
  const stored = async (where: LiveWorld) => (await where.db.collection('liveSessions').doc(where.id).get()).data?.()
  const startedWithSnapshot = async (where: LiveWorld, instance = 0) => {
    const owner = where.connect('ana', instance)
    await owner.opened
    owner.start(where.madeAt)
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    return owner
  }
  const joinedReader = async (where: LiveWorld, instance = 1) => {
    const reader = where.connect('ben', instance)
    await reader.opened
    reader.join(where.madeAt)
    await reader.next('joined')
    await reader.next('snapshot')
    return reader
  }

  it('shutting down an instance that holds only readers leaves the session running on the writer’s instance', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(world, 0)
    const reader = await joinedReader(world, 1)
    await world.hubs[1]!.close()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'shutdown' })
    expect((await reader.closed).code).toBe(1001)
    expect(await stored(world)).not.toHaveProperty('end')
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 2, y: 2, w: 200, h: 64 } } }] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await stored(world)).toMatchObject({ n: 2 })
  })

  it('closes its readers, and ends nothing, when a watch fails on an instance that holds only readers', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(world, 0)
    const reader = await joinedReader(world, 1)
    // The second listener on the link is the reader instance's: it fails for good, and only it.
    world.linkDb.failWatch('shares', world.id, 1)
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await stored(world)).not.toHaveProperty('end')
    expect(world.hubs[0]!.size()).toBe(1)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 2, y: 2, w: 200, h: 64 } } }] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await stored(world)).toMatchObject({ n: 2 })
    // The session's watch failing there ends nothing either.
    const again = await joinedReader(world, 1)
    world.db.failWatch('liveSessions', world.id, 1)
    expect(await again.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await stored(world)).not.toHaveProperty('end')
  })

  it('ends the session when a frame arrives after its lease ran out, instead of bringing it back, and the owner starts again at once', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot(world, 0)
    // No heartbeat renewed the lease while the clock moved past it.
    world.wait(LIVE_LIMITS.leaseSeconds * 1000 + 1)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 2, y: 2, w: 200, h: 64 } } }] })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'lease' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await stored(world)).toMatchObject({ end: 'lease', n: 1, recentJson: '[]' })
    expect((await world.db.collection('liveSessions').doc(`${world.id}:base`).get()).exists).toBe(false)
    const next = await startedWithSnapshot(world, 0)
    expect(next.messages).toEqual([])
  })

  it('does not end, from an instance that holds only readers, a session the writer renewed meanwhile', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(world, 0)
    const reader = await joinedReader(world, 1)
    // The reader's instance stops hearing of the session, as a slow watch would.
    world.db.held.add(`${sessionKey(world.id)}#1`)
    world.wait(50_000)
    await world.hubs[0]!.sweep()
    const renewed = await stored(world)
    expect((renewed!.expiresAt as Date).getTime()).toBe(world.now() + LIVE_LIMITS.leaseSeconds * 1000)
    expect(renewed).not.toHaveProperty('end')
    // What the reader's instance last heard is a lease about to run out. Time passes it there, not in the store.
    world.wait(45_000)
    await world.hubs[1]!.sweep()
    expect(await stored(world)).toEqual(renewed)
    expect(world.hubs[1]!.size()).toBe(1)
    world.db.release(`${sessionKey(world.id)}#1`)
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 2, y: 2, w: 200, h: 64 } } }] })
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect((await reader.next('changes')).n).toBe(2)
  })
})

describe('what the fourth review found', () => {
  let world: LiveWorld
  afterEach(async () => {
    await world?.close()
  })
  const linkKey = () => `shares/${world.id}`
  const sessionKey = () => `liveSessions/${world.id}`
  const stored = async () => (await world.db.collection('liveSessions').doc(world.id).get()).data?.()
  const move = (n: number) => ({ type: 'frame' as const, n, changes: [{ op: 'move' as const, layout: { a: { x: n, y: n, w: 200, h: 64 } } }] })
  const startedWithSnapshot = async (instance = 0) => {
    const owner = world.connect('ana', instance)
    await owner.opened
    owner.start(world.madeAt)
    await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    return owner
  }
  const joinedReader = async (instance = 0) => {
    const reader = world.connect('ben', instance)
    await reader.opened
    reader.join(world.madeAt)
    await reader.next('joined')
    await reader.next('snapshot')
    return reader
  }

  it('checks Workspace membership on renewal even when the link did not change', async () => {
    world = await liveWorld('workspace')
    const { reader } = await ownerAndReader(world)
    world.signUp('ben', { hd: 'another.org', email: 'ben@another.org' })
    reader.send({ type: 'renew', token: 'ben' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
  })

  it('does not let a delayed but newer watch update postpone the independent read', async () => {
    world = await liveWorld('named', { instances: 2 })
    await startedWithSnapshot()
    const reader = await joinedReader(1)
    world.linkDb.held.add(`${linkKey()}#1`)
    await world.addReader('cat')
    const delayed = world.linkDb.snapshotOf(linkKey())!
    await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })
    world.wait(world.timing.linkFreshMs! - 1)
    world.linkDb.deliverSnapshot(linkKey(), 1, delayed)
    world.wait(1)
    await world.hubs[1]!.sweep()
    expect(world.hubs[1]!.size()).toBe(0)
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
  })

  it('counts time spent waiting for a successful read against its freshness', async () => {
    world = await liveWorld('named', { instances: 2 })
    await startedWithSnapshot()
    await joinedReader(1)
    const read = world.linkDb.holdReadsOf(linkKey(), 'summary')
    world.wait(world.timing.linkFreshMs!)
    const sweep = world.hubs[1]!.sweep()
    await waitFor(() => read.asked === 1)
    world.wait(100)
    read.release()
    await sweep
    world.linkDb.held.add(`${linkKey()}#1`)
    await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })
    world.wait(world.timing.linkFreshMs! - 100)
    await world.hubs[1]!.sweep()
    expect(world.hubs[1]!.size()).toBe(0)
  })

  it('preserves the shutdown reason when the owner sends an end during a pending sweep', async () => {
    world = await liveWorld('named', { timing: { linkReadMs: 5000 } })
    const { owner, reader } = await ownerAndReader(world)
    const read = world.linkDb.holdReadsOf(linkKey(), 'summary')
    world.wait(world.timing.linkFreshMs!)
    const sweep = world.hubs[0]!.sweep()
    await waitFor(() => read.asked === 1)
    const stopping = world.hubs[0]!.close()
    try {
      owner.send({ type: 'end' })
      await settle()
    } finally {
      read.release()
      await Promise.all([sweep, stopping])
    }
    expect(await stored()).toMatchObject({ end: 'shutdown' })
    for (const client of [owner, reader]) {
      expect(await client.next('ended')).toEqual({ type: 'ended', reason: 'shutdown' })
      expect((await client.closed).code).toBe(1001)
    }
  })

  it('stores the shutdown reason when the owner disconnects during a pending sweep', async () => {
    world = await liveWorld('named', { timing: { linkReadMs: 5000 } })
    const { owner, reader } = await ownerAndReader(world)
    const read = world.linkDb.holdReadsOf(linkKey(), 'summary')
    world.wait(world.timing.linkFreshMs!)
    const sweep = world.hubs[0]!.sweep()
    await waitFor(() => read.asked === 1)
    const stopping = world.hubs[0]!.close()
    try {
      owner.close()
      // The reader is told by the disconnect itself: the sweep still holds up the rest of the shutdown.
      expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'shutdown' })
    } finally {
      read.release()
      await Promise.all([sweep, stopping])
    }
    expect(await stored()).toMatchObject({ end: 'shutdown' })
  })

  it('closes an unsigned socket from an ended room when the instance stops', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const waiting = world.connect('ana')
    await waiting.opened
    owner.send({ type: 'end' })
    await owner.closed
    await world.hubs[0]!.close()
    expect((await waiting.closed).code).toBe(1001)
    expect(waiting.messages).toEqual([])
    expect(await stored()).toMatchObject({ end: 'owner' })
  })

  it('lets an unsigned socket join the next session after the previous one ends', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const waiting = world.connect('ben')
    await waiting.opened
    owner.send({ type: 'end' })
    await owner.closed
    await startedWithSnapshot()
    waiting.join(world.madeAt)
    expect((await waiting.next('joined')).n).toBe(1)
  })

  it('closes sockets on access failure before session cleanup can finish', async () => {
    world = await liveWorld('named')
    const { reader } = await ownerAndReader(world)
    const commit = world.db.holdCommitsOf(sessionKey())
    world.linkDb.failNextRead(2)
    world.wait(world.timing.linkFreshMs!)
    const sweep = world.sweep()
    try {
      await waitFor(() => commit.asked > 0)
      await settle()
      expect(reader.messages).toContainEqual({ type: 'ended', reason: 'fault' })
    } finally {
      commit.release()
      await sweep
    }
  })

  it('reads the link again for a room whose watch has gone silent, so a removal it never said still ends the reader', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(0)
    const reader = await joinedReader(1)
    // The reader's instance hears nothing more of the link: its watch has stalled without a word, and no error comes.
    world.linkDb.held.add(`${linkKey()}#1`)
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    // The session itself still flows to that instance, as a session's watch and a link's watch are two streams.
    owner.send(move(2))
    await owner.next('ack')
    expect((await reader.next('changes')).n).toBe(2)
    expect(world.hubs[1]!.size()).toBe(1)
    const fresh = world.timing.linkFreshMs!
    // Not before the room's word on the link is as old as the service allows: that interval is the most a revocation the
    // watch failed to say can go unnoticed, and it is the sweep's to keep.
    world.wait(fresh - 1)
    await world.hubs[1]!.sweep()
    expect(world.hubs[1]!.size()).toBe(1)
    expect(reader.messages).toEqual([])
    // Then the sweep reads the link once for everyone in the room, and the reader is closed on what it says.
    world.wait(1)
    await world.hubs[1]!.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(world.hubs[1]!.size()).toBe(0)
    // The owner's instance, whose watch did speak, was never in doubt.
    expect(world.hubs[0]!.size()).toBe(1)
    expect(await stored()).not.toHaveProperty('end')
  })

  it('ends a room whose link cannot be read again in time, with one read outstanding at most', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const read = world.linkDb.holdReadsOf(linkKey(), 'summary')
    world.wait(world.timing.linkFreshMs!)
    // The sweep's read is held in flight. A second sweep while it is does not start another.
    const sweeping = world.hubs[0]!.sweep()
    await waitFor(() => read.asked >= 1)
    await world.hubs[0]!.sweep()
    expect(read.asked).toBe(1)
    await sweeping
    // Past the bound, the room cannot vouch for anyone in it, and is ended rather than go on delivering.
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect((await owner.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await stored()).toMatchObject({ end: 'fault' })
    read.release()
  })

  it('confirms the writer still owns the link before taking an overdue frame', async () => {
    world = await liveWorld('named', { timing: { linkFreshMs: 30_000, sweepMs: 5000, linkReadMs: 5000 } })
    const owner = await startedWithSnapshot()
    world.linkDb.held.add(linkKey())
    expect((await world.call('ana', 'DELETE')).status).toBe(204)
    world.wait(40_000)
    owner.send(move(2))
    expect((await owner.next('ended')).reason).toBe('link')
    expect(owner.messages.some((message) => message.type === 'ack')).toBe(false)
  })

  it('recovers from a transient access read failure within the same deadline', async () => {
    world = await liveWorld('named')
    const { owner, reader } = await ownerAndReader(world)
    world.linkDb.failNextRead()
    world.wait(world.timing.linkFreshMs!)
    await world.sweep()
    owner.send(move(2))
    expect((await reader.next('changes')).n).toBe(2)
  })

  it('ends a room whose link cannot be read again at all', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const reader = await joinedReader()
    world.linkDb.failNextRead(2)
    world.wait(world.timing.linkFreshMs!)
    await world.hubs[0]!.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect(await stored()).toMatchObject({ end: 'fault' })
  })

  it('ignores a delivery of the link older than the read that let a reader in, however late it arrives', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    // What the link was before the invite: cat not yet a reader.
    const before = world.linkDb.snapshotOf(linkKey())!
    // The invite's own delivery is held up, and a join reads past it.
    world.linkDb.held.add(linkKey())
    await world.addReader('cat')
    const cat = world.connect('cat')
    await cat.opened
    cat.join(world.madeAt)
    expect(await cat.next('joined')).toMatchObject({ type: 'joined', n: 1 })
    await cat.next('snapshot')
    // The held delivery arrives, no newer than the read; then one older still, from before the invite.
    world.linkDb.release(linkKey())
    world.linkDb.deliverSnapshot(linkKey(), 0, before)
    await settle()
    expect(world.hubs[0]!.size()).toBe(2)
    owner.send(move(2))
    await owner.next('ack')
    expect((await cat.next('changes')).n).toBe(2)
    // A revocation written after the read is not missed for all that: it is newer, and ends the reader.
    expect((await world.access('ana', { action: 'remove-reader', email: 'cat@example.org' })).status).toBe(200)
    expect(await cat.next('ended')).toEqual({ type: 'ended', reason: 'access' })
  })

  it('tells a socket that has not signed in nothing of the link, and one that has only what it is allowed to know', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const reader = await joinedReader()
    // A socket that has said nothing yet: no sign-in, so no claim on the link.
    const silent = world.connect('ben')
    await silent.opened
    expect((await world.call('ana', 'DELETE')).status).toBe(204)
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'link' })
    expect(await owner.next('ended')).toEqual({ type: 'ended', reason: 'link' })
    await settle()
    expect(silent.messages).toEqual([])
    expect(world.hubs[0]!.sockets()).toBe(1)
    // It signs in now, and is told then, as any signed-in socket is: the link is not there.
    silent.join(world.madeAt)
    expect((await silent.closed).code).toBe(LIVE_CLOSE.unknown)
    expect(silent.messages).toEqual([])
    // A token that does not verify is refused before anything is read of the link, whoever asks.
    const bad = world.connect('nobody')
    await bad.opened
    bad.join(world.madeAt)
    expect((await bad.closed).code).toBe(LIVE_CLOSE.unauthorized)
    expect(bad.messages).toEqual([])
  })

  it('undoes a start whose answer was lost, by the writer’s key, so the session left behind holds nothing', async () => {
    world = await liveWorld('named')
    // The session is written, and kept; only its answer is lost.
    world.db.loseNextCommitResponseOf(sessionKey())
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await stored()).toMatchObject({ end: 'owner', n: 0 })
    expect(world.hubs[0]!.size()).toBe(0)
    // The next start is not held against the one that was undone.
    const next = await startedWithSnapshot()
    expect(next.messages).toEqual([])
    expect(await stored()).toMatchObject({ n: 1 })
    expect(await stored()).not.toHaveProperty('end')
  })

  it('does not reset freshness on a stale watch delivery, so a silent removal is still caught on schedule', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(0)
    const reader = await joinedReader(1)
    const older = world.linkDb.snapshotOf(linkKey())!
    // The reader's watch stalls silently before the removal.
    world.linkDb.held.add(`${linkKey()}#1`)
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    // Even if an old cached delivery arrives midway through the window, it must not extend freshness.
    world.wait(world.timing.linkFreshMs! / 2)
    world.linkDb.deliverSnapshot(linkKey(), 1, older)
    world.wait(world.timing.linkFreshMs! / 2)
    await world.hubs[1]!.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(world.hubs[1]!.size()).toBe(0)
    expect(world.hubs[0]!.size()).toBe(1)
    owner.send(move(2))
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
  })

  it('refuses to send frames past the hard freshness bound without a sweep, confirming access first', async () => {
    world = await liveWorld('named', { instances: 2, timing: { linkFreshMs: 30_000, sweepMs: 5_000, linkReadMs: 5_000 } })
    const owner = await startedWithSnapshot(0)
    const reader = await joinedReader(1)
    world.linkDb.held.add(`${linkKey()}#1`)
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    // 80 simulated seconds pass with no sweep; catch-up must revalidate before sending the frame.
    world.wait(80_000)
    owner.send(move(2))
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
    expect(reader.messages.filter((one) => one.type === 'changes')).toEqual([])
  })

  it('closes only its readers without ending the session in the store when a reader-only instance fails to revalidate', async () => {
    world = await liveWorld('named', { instances: 2 })
    const owner = await startedWithSnapshot(0)
    const reader = await joinedReader(1)
    world.linkDb.failNextRead(2)
    world.wait(world.timing.linkFreshMs!)
    await world.hubs[1]!.sweep()
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'fault' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.ended)
    expect(await stored()).not.toHaveProperty('end')
    expect(world.hubs[0]!.size()).toBe(1)
    owner.send(move(2))
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
    expect(await stored()).toMatchObject({ n: 2 })
  })

  it('confirms with a fresh read when a watch delivery has no version', async () => {
    world = await liveWorld('named')
    await startedWithSnapshot()
    const reader = await joinedReader()
    world.linkDb.held.add(linkKey())
    expect((await world.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    // An unversioned delivery must not be ignored; it triggers a fresh read that revokes the removed reader.
    world.linkDb.deliverSnapshot(linkKey(), 0, { data: null, version: '' })
    expect(await reader.next('ended')).toEqual({ type: 'ended', reason: 'access' })
    expect((await reader.closed).code).toBe(LIVE_CLOSE.forbidden)
  })

  it('makes a never-existed link and an existing link indistinguishable before sign-in', async () => {
    world = await liveWorld('named', { timing: { authMs: 400 } })
    const missingId = 'missing000000001'
    const openRaw = (id: string) => {
      const socket = openSocket(`ws://127.0.0.1:${world.port(0)}/s/${id}/live`, ORIGIN)
      const messages: string[] = []
      let closedAt: number | undefined
      const closed = new Promise<number>((resolve) => {
        socket.onclose = (event) => {
          closedAt = event.code
          resolve(event.code)
        }
      })
      const opened = new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve()
        socket.onerror = () => reject(new Error('socket refused'))
      })
      socket.onmessage = (event) => messages.push(String(event.data))
      return { socket, messages, closed, opened, get closedAt() { return closedAt } }
    }
    const missing = openRaw(missingId)
    const existing = openRaw(world.id)
    await Promise.all([missing.opened, existing.opened])
    // Wait until the link watch has delivered for both IDs.
    await waitFor(() => (world.linkDb.deliveries.get(`shares/${missingId}`) ?? 0) >= 1 && (world.linkDb.deliveries.get(linkKey()) ?? 0) >= 1)
    expect(missing.messages).toEqual([])
    expect(existing.messages).toEqual([])
    expect(missing.closedAt).toBeUndefined()
    expect(existing.closedAt).toBeUndefined()
    expect(await missing.closed).toBe(LIVE_CLOSE.unauthorized)
    expect(await existing.closed).toBe(LIVE_CLOSE.unauthorized)
    expect(missing.messages).toEqual([])
    expect(existing.messages).toEqual([])

    // After a valid sign-in, a missing link closes with 4004 and no messages.
    const signedMissing = openRaw(missingId)
    await signedMissing.opened
    signedMissing.socket.send(JSON.stringify({ type: 'join', token: 'ben', linkMadeAt: world.madeAt }))
    expect(await signedMissing.closed).toBe(LIVE_CLOSE.unknown)
    expect(signedMissing.messages).toEqual([])
  })

  it('does not let a second client’s failed start end or take over an existing live session', async () => {
    world = await liveWorld('named')
    const owner = await startedWithSnapshot()
    const live = (await stored())!
    world.db.failNextWrite()
    const second = world.connect('ana')
    await second.opened
    second.start(world.madeAt)
    expect((await second.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await stored()).toMatchObject({ id: live.id, writer: live.writer, n: 1 })
    expect(await stored()).not.toHaveProperty('end')
    owner.send(move(2))
    expect(await owner.next('ack')).toEqual({ type: 'ack', n: 2 })
  })

  it('undoes a start if the room finishes while startSession is in flight', async () => {
    world = await liveWorld('named')
    const commit = world.db.holdCommitsOf(sessionKey())
    const owner = world.connect('ana')
    await owner.opened
    owner.start(world.madeAt)
    await waitFor(() => commit.asked >= 1)
    // Lose the room's link watch while startSession is committing; finish marks room.finishing before the commit returns.
    world.linkDb.failWatch('shares', world.id)
    commit.release()
    expect((await owner.closed).code).toBe(LIVE_CLOSE.unavailable)
    expect(await stored()).toMatchObject({ end: 'fault' })
    expect(world.hubs[0]!.size()).toBe(0)
  })
})
