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
    await records.feedback(link, person, { action: 'start', version: 1, anchor: { kind: 'link' }, text: 'Why?' })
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
})
