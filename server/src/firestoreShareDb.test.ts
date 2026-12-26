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
    const lost = client.batch()
    const save = lost.commit.bind(lost)
    vi.spyOn(lost, 'commit').mockImplementationOnce(async () => {
      await save()
      throw Object.assign(new Error('lost receipt'), { code: 14 })
    })
    batches.mockReturnValueOnce(lost)
    await expect(store.feedback(link, author, start, true)).rejects.toThrow('lost receipt')
    const saved = (await threads.get()).docs
    expect(saved).toHaveLength(1)
    expect((await root.get()).get('threadIds')).toEqual([saved[0]!.id])
    expect((await notices.get()).docs.map(doc => doc.id)).toEqual([saved[0]!.id])
  } finally {
    await client.recursiveDelete(root)
    await client.recursiveDelete(notices)
    await client.terminate()
  }
}, 30_000)
