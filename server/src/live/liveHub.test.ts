import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIVE_CLOSE, type LiveRefusal } from '../../../src/io/liveSession.ts'
import { DIAGRAM, SNAPSHOT, liveWorld, rawUpgrade, type LiveWorld } from '../../test/liveWorld.ts'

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
    const before = (await world.db.collection('shares').doc(world.id).get()).data?.()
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

    const changes = [{ op: 'add', node: { id: 'b', name: 'B', type: 'service' } }, { op: 'move', layout: { b: { x: 10, y: 20 } } }]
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
    expect((await world.db.collection('shares').doc(world.id).get()).data?.()).toEqual(before)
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
    owner.send({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 1, y: 2 } } }] })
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
    // A sign-in that was made fifty minutes ago runs out ten minutes into the session.
    world.signUp('ben', { tokenExp: world.now() / 1000 + 600 })
    const { owner, reader } = await ownerAndReader(world)
    world.wait(601_000)
    await world.sweep()
    expect(await reader.next('renew')).toEqual({ type: 'renew' })
    world.people.get('ben')!.tokenExp = world.now() / 1000 + 600
    reader.send({ type: 'renew', token: 'ben' })
    owner.send({ type: 'frame', n: 2, changes: [] })
    expect((await reader.next('changes')).n).toBe(2)

    const silent = world.connect('ben')
    await silent.opened
    silent.join(world.madeAt)
    await silent.next('joined')
    world.wait(601_000)
    await world.sweep()
    expect(await silent.next('renew')).toEqual({ type: 'renew' })
    expect(await reader.next('renew')).toEqual({ type: 'renew' })
    world.people.get('ben')!.tokenExp = world.now() / 1000 + 600
    reader.send({ type: 'renew', token: 'ben' })
    // The renew goes over a real socket: give it a moment to be read before the clock moves on.
    await new Promise((resolve) => setTimeout(resolve, 50))
    world.wait(60_000)
    await world.sweep()
    expect((await silent.closed).code).toBe(LIVE_CLOSE.unauthorized)
    owner.send({ type: 'frame', n: 3, changes: [] })
    expect((await reader.next('changes')).n).toBe(3)
  })

  it('recovers a reader that lost frames by asking the owner for a snapshot', async () => {
    const { owner, reader } = await ownerAndReader(world)
    const key = `liveSessions/${world.id}`
    world.db.held.add(key)
    for (let n = 2; n <= 20; n++) owner.send({ type: 'frame', n, changes: [{ op: 'move', layout: { a: { x: n, y: n } } }] })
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
