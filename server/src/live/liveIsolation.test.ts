import { afterEach, beforeEach, expect, it } from 'vitest'
import { LIVE_CLOSE, LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { liveWorld, SNAPSHOT, waitFor, type LiveWorld } from '../../test/liveWorld.ts'

let world: LiveWorld
beforeEach(async () => { world = await liveWorld('named', { instances: 2 }) })
afterEach(async () => { await world.close() })

async function start() {
  const owner = world.connect('ana')
  await owner.opened
  owner.start(world.madeAt)
  const { session } = await owner.next('started')
  const write = async (name: string) => {
    owner.send({ type: 'frame', n: 1, snapshot: { ...SNAPSHOT, nodes: [{ ...SNAPSHOT.nodes[0], name }] } })
    await owner.next('ack')
  }
  return { owner, session, write }
}

it('never labels a replacement snapshot with the old session id when both start at frame one', async () => {
  const first = await start()
  const reader = world.connect('ben', 1)
  await reader.opened
  reader.join(world.madeAt, first.session)
  await reader.next('joined')
  const path = 'liveSessions/' + world.id
  world.db.held.add(path)
  await first.write('first')
  const delayed = world.db.snapshotOf(path)!
  first.owner.send({ type: 'end' })
  await first.owner.next('ended')
  const second = await start()
  await second.write('second')
  const hub = world.hubs[1]!
  const reads = hub.counts().snapshotsRead
  world.db.deliverSnapshot(path, 0, delayed)
  await waitFor(() => hub.counts().snapshotsRead > reads)
  // A later response on the same socket flushes any snapshot sent by catch-up.
  reader.socket.close()
  await reader.closed
  expect(reader.messages.filter(message => message.type === 'snapshot')).toEqual([])
})

it.each([false, true])('rejects an admission overtaken by an end (replacement %s)', async replace => {
  const first = await start()
  await first.write('first')
  const reader = world.connect('ben', 1)
  await reader.opened
  const gate = world.db.holdReadsOf('liveSessions/' + world.id)
  try {
    reader.join(world.madeAt, first.session)
    await waitFor(() => gate.asked > 0)
    first.owner.send({ type: 'end' })
    await first.owner.next('ended')
    if (replace) await (await start()).write('second')
  } finally {
    gate.release()
  }
  expect((await reader.closed).code).toBe(LIVE_CLOSE.unknown)
  expect(reader.messages).toEqual([])
})

it('admits exactly the reader limit when all initial reads finish together', async () => {
  const first = await start()
  const readers = Array.from({ length: LIVE_LIMITS.readers + 1 }, () => world.connect('ben', 1))
  await Promise.all(readers.map(reader => reader.opened))
  const gate = world.db.holdReadsOf('liveSessions/' + world.id)
  try {
    for (const reader of readers) reader.join(world.madeAt, first.session)
    await waitFor(() => gate.asked === readers.length)
  } finally {
    gate.release()
  }
  expect((await Promise.race(readers.map(reader => reader.closed))).code).toBe(LIVE_CLOSE.refused)
  await waitFor(() => readers.filter(reader => reader.messages.some(m => m.type === 'joined')).length === LIVE_LIMITS.readers)
  expect(world.hubs[1]!.counts().joined).toBe(LIVE_LIMITS.readers)
})
