import { Firestore, Timestamp } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { DAY } from '../http.ts'
import { isChangedSince } from '../shareDb.ts'
import { shareRecords } from '../shareRecords.ts'

const person = (uid: string) => ({ uid, email: `${uid}@example.org` })

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('saves every message and notice when many people write to one person at once in Firestore', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  try {
    const records = shareRecords(firestoreShareDb(db))
    const owner = person(`owner-${crypto.randomUUID()}`)
    const createdAt = new Date()
    const links = await Promise.all(Array.from({ length: 40 }, async () => {
      const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16)
      await records.publishVersion(id, {
        mode: 'team', teamDomain: 'example.org', title: 'Shop', diagramJson: '{}', version: 1,
        ownerUid: owner.uid, publisherUid: owner.uid, publishedBy: owner.email,
        createdAt, updatedAt: createdAt, expiresAt: new Date(Date.now() + DAY),
      }, null, 20)
      return (await records.get(id))!
    }))
    const question = { action: 'start' as const, linkMadeAt: createdAt.toISOString(), version: 1, anchor: { kind: 'link' as const }, text: 'Why?' }
    const asked = await Promise.all(links.map((link, n) => records.feedback(link, person(`asker-${n}-${owner.uid}`), question, true)))
    const ids = asked.map((one) => (one as { id: string }).id)
    const kept = db.collection(`notices/${owner.uid}/waiting`)
    expect((await kept.get()).docs[0]!.get('expiresAt')).toBeInstanceOf(Timestamp)
    const listed = (uid: string) => records.noticesFor(uid, async () => true)
    const waiting = await listed(owner.uid)
    expect(waiting.map((notice) => notice.thread).sort()).toEqual([...ids].sort())
    expect(waiting[0]).toMatchObject({ title: 'Shop', kind: 'question', words: 'Whole link', messages: 1 })

    // Eight people reply in one thread at once, while the owner marks what they had seen as read.
    const reply = { action: 'reply' as const, id: ids[0]!, text: 'Because' }
    const [, ...replied] = await Promise.all([
      records.markNoticesRead(owner.uid, { threads: ids.map((id) => ({ id, messages: 1 })) }),
      ...Array.from({ length: 8 }, (_, n) => records.feedback(links[0]!, person(`peer-${n}`), reply, true)),
    ])
    expect(replied).toEqual(Array(8).fill({ id: ids[0] }))
    // Only the asker wrote in that thread, so the owner is not told of the replies.
    expect(await listed(owner.uid)).toEqual([])
    expect((await listed(`asker-0-${owner.uid}`)).filter((notice) => notice.thread === ids[0])).toMatchObject([{ kind: 'reply', messages: 9 }])
    expect((await kept.get()).empty).toBe(true)

    // Links the owner stops leave entries behind. The list deletes them and still shows the one on a live link.
    const again = await Promise.all(links.slice(0, 11).map((link) => records.feedback(link, person('asker'), question, true)))
    await Promise.all(links.slice(1, 11).map((link) => records.deleteTeam(link.id, link)))
    expect(await listed(owner.uid)).toMatchObject([{ thread: (again[0] as { id: string }).id }])
    expect((await kept.get()).size).toBe(1)
  } finally {
    await db.terminate()
  }
}, 60_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('refuses to delete a document written or deleted since it was read in Firestore', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  try {
    const doc = firestoreShareDb(db).collection(`notices/${crypto.randomUUID()}/waiting`).doc('one')
    const deleteAsRead = (updateTime: unknown) => doc.delete({ lastUpdateTime: updateTime }).then(() => 'deleted', (error: unknown) => (isChangedSince(error) ? 'changed' : error))
    await doc.set({ messages: 1 })
    const { updateTime: before } = await doc.get()
    await doc.set({ messages: 2 })
    expect(await deleteAsRead(before)).toBe('changed')
    const { updateTime: latest } = await doc.get()
    expect(await deleteAsRead(latest)).toBe('deleted')
    expect(await deleteAsRead(latest)).toBe('changed')
  } finally {
    await db.terminate()
  }
})
