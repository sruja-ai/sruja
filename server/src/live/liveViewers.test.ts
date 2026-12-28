import { expect, it } from 'vitest'
import { liveWorld, settle, SNAPSHOT } from '../../test/liveWorld.ts'

it('only the owner sees viewers across instances, once per account and only named by consent', async () => {
  const w = await liveWorld('named', { instances: 2 })
  try {
    await w.addReader('cat')
    const owner = w.connect('ana')
    await owner.opened
    owner.start(w.madeAt)
    const { session } = await owner.next('started')
    owner.send({ type: 'frame', n: 1, snapshot: SNAPSHOT })
    await owner.next('ack')
    const join = async (token: string, instance: number, showEmail: unknown) => {
      const peer = w.connect(token, instance)
      await peer.opened
      peer.send({ type: 'join', token, linkMadeAt: w.madeAt, showEmail, email: 'fake@example.org' })
      await peer.next('snapshot')
      return peer
    }
    const named = await join('ben', 1, true)
    const privateTab = await join('ben', 0, false)
    const cat = await join('cat', 1, 'true')
    const viewers = async () => {
      await w.hubs[1]!.sweep()
      await settle()
      await w.hubs[0]!.sweep()
      return (await owner.next('viewers')).list
    }
    expect(await viewers()).toEqual({ count: 2, emails: ['ben@example.org'] })
    for (const peer of [named, privateTab, cat]) expect(peer.messages.some(message => message.type === 'viewers')).toBe(false)
    expect((await w.linkDb.collection('liveSessions').get()).docs).toHaveLength(0)
    named.close()
    await named.closed
    expect(await viewers()).toEqual({ count: 2, emails: [] })
    await w.access('ana', { action: 'remove-reader', email: 'cat@example.org' })
    await cat.closed
    await settle()
    expect(await viewers()).toEqual({ count: 1, emails: [] })
    privateTab.close()
    await privateTab.closed
    await w.db.collection('liveSessions').doc('old').set({ viewing: session, at: w.now() - 21000, data: '[{"key":"old"}]' })
    expect(await viewers()).toEqual({ count: 0, emails: [] })
  } finally {
    await w.close()
  }
})
