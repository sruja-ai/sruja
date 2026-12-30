import { Firestore, Timestamp } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { DAY } from '../http.ts'
import { shareRecords } from '../shareRecords.ts'

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('renews feedback and reads history without extra indexes in Firestore', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  try {
    const records = shareRecords(firestoreShareDb(db))
    const id = crypto.randomUUID()
    const person = { uid: 'author', email: 'author@example.org' }
    const createdAt = new Date()
    const initial = {
      mode: 'team' as const, teamDomain: 'example.org', title: 'Shop', diagramJson: '{}', version: 1,
      ownerUid: person.uid, publisherUid: person.uid, publishedBy: person.email,
      createdAt, updatedAt: createdAt, expiresAt: new Date(Date.now() + DAY),
    }
    await records.publishVersion(id, initial, null, 20)
    const link = (await records.get(id))!
    await records.feedback(link, person, { action: 'start', linkMadeAt: createdAt.toISOString(), version: 1, anchor: { kind: 'link' }, text: 'Why?' })
    await records.list(id, link, 200, createdAt)
    const expiresAt = new Date(Date.now() + 2 * DAY)
    expect(await records.publishVersion(id, { ...initial, version: 2, expiresAt }, 1, 20)).toBe('ok')
    expect(await records.feedback(link, person)).toMatchObject({ threads: [{ version: 1, current: false, inHistory: true }] })
    const threads = db.collection(`shares/${id}/threads`)
    const row = (await threads.get()).docs[0]!
    expect(row.get('expiresAt')).toEqual(Timestamp.fromDate(expiresAt))
    expect(row.get('linkMadeAt')).toEqual(Timestamp.fromDate(createdAt))
    await records.deleteTeam(id, link)
    expect((await threads.get()).empty).toBe(true)
  } finally {
    await db.terminate()
  }
}, 30_000)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('renews 100 full threads without putting message bodies in the publish request', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const id = crypto.randomUUID()
  const root = db.collection('shares').doc(id)
  const threads = root.collection('threads')
  try {
    const records = shareRecords(firestoreShareDb(db))
    const createdAt = new Date()
    const initial = {
      mode: 'team' as const, teamDomain: 'example.org', title: 'Shop', version: 20,
      diagramJson: JSON.stringify({ nodes: [], padding: 'a'.repeat(512 * 1024 - 128) }),
      ownerUid: 'owner', publisherUid: 'owner', publishedBy: 'owner@example.org',
      createdAt, updatedAt: createdAt, expiresAt: new Date(Date.now() + DAY),
    }
    await records.publishVersion(id, initial, null, 20)
    const link = (await records.get(id))!
    await records.list(id, link, 200, createdAt)
    const threadIds = Array.from({ length: 100 }, () => crypto.randomUUID())
    const actor = { uid: 'author', by: 'author@example.org', at: createdAt.toISOString() }
    // Control characters expand in JSON. Rewriting all 100 bodies would exceed 10 MiB.
    const messages = Array.from({ length: 21 }, () => ({ ...actor, text: '\u0001'.repeat(1000) }))
    const openTask = { version: 20, owner: 'QA', due: '2027-02-28' }
    const followUp = { ...actor, revision: 1, task: { owner: openTask.owner, due: openTask.due, text: 'Private check' } }
    const thread = JSON.stringify({ followUp, anchor: { kind: 'link' }, words: 'Whole link', resolved: false, version: 20, messages })
    expect(Buffer.byteLength(thread) * 100).toBeGreaterThan(10 * 1024 * 1024)
    for (let i = 0; i < threadIds.length; i += 10) {
      const batch = db.batch()
      for (const key of threadIds.slice(i, i + 10)) {
        batch.set(threads.doc(key), { linkMadeAt: createdAt, expiresAt: initial.expiresAt, resolvedAt: null, thread,
          // Keep the first batch in the older format to exercise both reads in one transaction.
          ...(i === 0 ? {} : { openTask }),
        })
      }
      await batch.commit()
    }
    await root.update({ threadIds })
    await root.collection('versions').doc('1').set({ ...initial, n: 1 })
    const expiresAt = new Date(Date.now() + 2 * DAY)
    expect(await records.publishVersion(id, { ...initial, version: 21, expiresAt }, 20, 20)).toBe('ok')
    const tasks = await records.feedback(link, { uid: 'owner', email: initial.publishedBy }, 'tasks')
    expect(tasks).toEqual({ tasks: threadIds.map(thread => ({ thread, ...openTask })) })
    const rows = await threads.select('expiresAt').get()
    expect(rows.size).toBe(100)
    expect(rows.docs.every((row) => row.get('expiresAt').isEqual(Timestamp.fromDate(expiresAt)))).toBe(true)
    expect((await threads.doc(threadIds[0]!).get()).get('thread')).toBe(thread)
    expect((await root.collection('versions').doc('1').get()).exists).toBe(false)
  } finally {
    await db.recursiveDelete(root)
    await db.terminate()
  }
}, 30_000)
