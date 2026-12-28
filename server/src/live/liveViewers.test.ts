import { Firestore } from '@google-cloud/firestore'
import { firestoreLiveDb } from '../firestoreLiveDb.ts'
import { expect, it } from 'vitest'
import { liveWorld, settle, SNAPSHOT } from '../../test/liveWorld.ts'

it('all participants see viewers across instances, once per account and only named by consent', async () => {
  const w = await liveWorld('named', { instances: 2 })
  try {
    w.signUp('ben', { displayName: 'Ben' })
    w.signUp('cat', { displayName: 'Cat' })
    await w.addReader('cat')
    const owner = w.connect('ana')
    await owner.opened
    owner.start(w.madeAt)
    const { session } = await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    const join = async (token: string, instance: number, showName: unknown) => {
      const peer = w.connect(token, instance)
      await peer.opened
      peer.send({ type: 'join', token, linkMadeAt: w.madeAt, showName, email: 'fake@example.org' })
      await peer.next('snapshot')
      return peer
    }
    const named = await join('ben', 1, true)
    const privateTab = await join('ben', 0, true)
    const cat = await join('cat', 1, 'true')
    const viewers = async () => {
      await w.hubs[1]!.sweep()
      await settle()
      await w.hubs[0]!.sweep()
      return (await owner.next('viewers')).list
    }
    expect(await viewers()).toEqual({ count: 2, names: ['Ben'] })
    for (const peer of [named, privateTab, cat]) {
      expect((await peer.next('viewers')).list).toEqual({ count: 2, names: ['Ben'] })
    }
    expect((await w.linkDb.collection('liveSessions').get()).docs).toHaveLength(0)
    const hidden = await join('ben', 0, false)
    expect(await viewers()).toEqual({ count: 2, names: [] })
    await w.access('ana', { action: 'remove-reader', email: 'cat@example.org' })
    await cat.closed
    await settle()
    expect(await viewers()).toEqual({ count: 1, names: [] })
    hidden.close()
    named.close()
    await Promise.all([hidden.closed, named.closed])
    privateTab.close()
    await privateTab.closed
    await w.db.collection('liveSessions').doc('old').set({ viewing: session, at: w.now() - 21000, data: '[{"key":"old"}]' })
    expect(await viewers()).toEqual({ count: 0, names: [] })
  } finally {
    await w.close()
  }
})

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('shares an expiring viewer report across instances and deletes it on leave', async () => {
  const db = new Firestore({ projectId: 'demo-viewers-' + crypto.randomUUID().slice(0, 8), databaseId: 'live-sessions' })
  const w = await liveWorld('named', { instances: 2, sessionDb: firestoreLiveDb(db), timing: { sweepMs: 60_000 } })
  try {
    w.signUp('ben', { displayName: 'Ben' })
    const owner = w.connect('ana')
    await owner.opened
    owner.start(w.madeAt)
    const { session } = await owner.next('started', 10000)
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack', 10000)
    const reader = w.connect('ben', 1)
    await reader.opened
    reader.send({ type: 'join', session, token: 'ben', linkMadeAt: w.madeAt, showName: true })
    await reader.next('snapshot', 10000)
    const reports = db.collection('liveSessions').where('viewing', '==', session)
    await expect.poll(async () => {
      await w.hubs[1]!.sweep()
      return (await reports.get()).size
    }, { timeout: 10000 }).toBe(1)
    expect((await reports.get()).docs[0]!.data().expiresAt.toMillis()).toBe(w.now() + 20000)
    await w.hubs[0]!.sweep()
    expect((await owner.next('viewers', 10000)).list).toEqual({ count: 1, names: ['Ben'] })
    reader.close()
    await reader.closed
    await expect.poll(async () => (await reports.get()).size, { timeout: 10000 }).toBe(0)
    await w.hubs[0]!.sweep()
    expect((await owner.next('viewers', 10000)).list).toEqual({ count: 0, names: [] })
  } finally {
    await w.close()
    await db.terminate()
  }
}, 60000)
