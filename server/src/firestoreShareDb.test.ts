import { changeShownAccess } from './accessRules.ts'
import { Firestore } from '@google-cloud/firestore'
import { expect, it, vi } from 'vitest'
import { firestoreShareDb } from './firestoreShareDb.ts'
import { shareRecords } from './shareRecords.ts'

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('rechecks revoked access on a conditional conflict and never replays a lost receipt', async () => {
  const client = new Firestore({ projectId: 'demo-feedback-' + Date.now() })
  const id = crypto.randomUUID()
  const root = client.collection('shares').doc(id)
  const ownerUid = crypto.randomUUID()
  const notices = client.collection('notices').doc(ownerUid).collection('waiting')
  const threads = root.collection('threads')
  const now = new Date()
  const store = shareRecords(firestoreShareDb(client), () => now)
  const author = { uid: 'qa', email: 'qa@example.org' }
  const start = { action: 'start', version: 1, linkMadeAt: now.toISOString(), anchor: { kind: 'link' }, text: 'Retry?' } as const
  try {
    await store.put(id, {
      ownerUid, mode: 'team', teamDomain: 'example.org', title: 'Example', diagramJson: '{}',
      createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + 60_000),
    })
    const link = (await store.get(id))!
    const batch = client.batch()
    const commit = batch.commit.bind(batch)
    const revoke = vi.spyOn(batch, 'commit').mockImplementationOnce(async () => {
      await root.update({ access: JSON.stringify({ audience: 'named', readers: [], publishers: [], changes: [] }) })
      return commit()
    })
    const batches = vi.spyOn(client, 'batch').mockReturnValueOnce(batch)
    expect(await store.feedback(link, author, start, true)).toBe(false)
    expect(revoke).toHaveBeenCalledOnce()
    expect((await threads.get()).empty).toBe(true)
    expect((await notices.get()).empty).toBe(true)
    expect((await root.get()).get('threadIds')).toBeUndefined()

    await root.update({ access: JSON.stringify({ audience: 'workspace', readers: [], publishers: [], changes: [] }) })
    // Simulate the SDK retrying an already committed batch with the original update-time precondition.
    const loseThenConflict = () => {
      const retry = client.batch()
      const commitOnce = retry.commit.bind(retry)
      vi.spyOn(retry, 'commit').mockImplementationOnce(async () => {
        await commitOnce()
        throw Object.assign(new Error('precondition after lost receipt'), { code: 9 })
      })
      batches.mockReturnValueOnce(retry)
    }
    loseThenConflict()
    const started = await store.feedback(link, author, start, true)
    const first = (await threads.get()).docs
    expect(first).toHaveLength(1)
    expect(started).toEqual({ id: first[0]!.id })
    expect((await notices.get()).docs.map(doc => doc.id)).toEqual([first[0]!.id])

    await root.update({ access: JSON.stringify({ audience: 'workspace', readers: [], publishers: [], changes: [], revision: 'before' }) })
    loseThenConflict()
    const result = await store.changeAccess(id, link, current => changeShownAccess(current,
      { uid: ownerUid, email: 'owner@example.org' },
      { revision: 'before', change: { action: 'add-reader', email: 'ben@example.org' } }, now.getTime()))
    expect(result).toMatchObject({ ok: true, access: { readers: [{ email: 'ben@example.org' }] } })
    expect((await store.get(id))?.access?.changes).toHaveLength(1)

    const lost = client.batch()
    const save = lost.commit.bind(lost)
    vi.spyOn(lost, 'commit').mockImplementationOnce(async () => {
      await save()
      throw Object.assign(new Error('lost receipt'), { code: 14 })
    })
    batches.mockReturnValueOnce(lost)
    await expect(store.feedback(link, author, start, true)).rejects.toThrow('lost receipt')
    const saved = (await threads.get()).docs
    expect(saved).toHaveLength(2)
    expect((await root.get()).get('threadIds').sort()).toEqual(saved.map(doc => doc.id).sort())
    expect((await notices.get()).docs.map(doc => doc.id).sort()).toEqual(saved.map(doc => doc.id).sort())
  } finally {
    await client.recursiveDelete(root)
    await client.recursiveDelete(notices)
    await client.terminate()
  }
}, 30_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('guards snapshot cleanup with the session version and preserves a replacement snapshot', async () => {
  const client = new Firestore({ projectId: 'demo-end-' + Date.now() })
  const db = firestoreShareDb(client)
  const session = client.collection('liveSessions').doc('session')
  const snapshot = client.collection('liveSessions').doc('session:base')
  const docs = db.collection('liveSessions')
  const end = (writer: string) => db.runTransaction(async (tx) => {
    const doc = docs.doc('session')
    if ((await tx.get(doc)).data?.()?.writer !== writer) return false
    await tx.update(doc, { ended: true })
    await tx.delete(docs.doc('session:base'))
    return true
  }, 'single-read')
  try {
    await session.set({ writer: 'first' })
    await snapshot.set({ n: 1 })
    const replacement = client.batch().set(session, { writer: 'second' }).set(snapshot, { n: 2 })
    const batch = client.batch()
    const commit = batch.commit.bind(batch)
    vi.spyOn(batch, 'commit').mockImplementationOnce(async () => {
      await replacement.commit()
      return commit()
    })
    const transaction = vi.spyOn(client, 'runTransaction')
    vi.spyOn(client, 'batch').mockReturnValueOnce(batch)
    expect(await end('first')).toBe(false)
    expect((await snapshot.get()).get('n')).toBe(2)
    expect(await end('second')).toBe(true)
    expect((await snapshot.get()).exists).toBe(false)
    expect(transaction).not.toHaveBeenCalled()
  } finally {
    await client.terminate()
  }
})
