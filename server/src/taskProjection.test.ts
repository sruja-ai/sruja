import { expect, it, vi } from 'vitest'
import { aFakeDb } from '../test/shareDb.ts'
import { shareRecords } from './shareRecords.ts'

it('reads only task summaries on new threads and falls back only for older live threads', async () => {
  const db = aFakeDb()
  const records = shareRecords(db)
  const createdAt = new Date()
  const person = { uid: 'owner', email: 'owner@example.org' }
  const id = 'abcdefghijklmnop'
  await records.publishVersion(id, {
    mode: 'team', teamDomain: 'example.org', title: 'Shop', diagramJson: '{}', version: 1,
    ownerUid: person.uid, publisherUid: person.uid, publishedBy: person.email,
    createdAt, updatedAt: createdAt, expiresAt: new Date(+createdAt + 86400000),
  }, null, 20)
  const link = (await records.get(id))!
  const threadIds: string[] = []
  for (let i = 0; i < 4; i++) {
    const receipt = await records.feedback(link, person, {
      action: 'start', linkMadeAt: createdAt.toISOString(), version: 1, anchor: { kind: 'link' }, text: 'Private discussion',
    })
    if (!receipt || !('id' in receipt)) throw new Error('Could not create thread')
    threadIds.push(receipt.id)
  }
  const [assigned, legacy, expired, empty] = threadIds as [string, string, string, string]
  const task = { owner: 'QA', due: '2027-02-28', text: 'Internal details' }
  for (const id of [assigned, legacy, expired]) {
    await records.feedback(link, person, { action: 'follow-up', id, revision: 0, task })
  }
  const doc = (key: string) => db.collection('shares/' + id + '/threads').doc(key)
  const fields = async (key: string) => (await doc(key).get()).data?.() ?? {}
  const visible = { owner: task.owner, due: task.due, version: 1 }
  expect((await fields(assigned)).openTask).toEqual(visible)
  expect((await fields(empty)).openTask).toBeNull()
  for (const key of [legacy, expired]) {
    const old = await fields(key)
    delete old.openTask
    if (key === expired) old.expiresAt = new Date(0)
    await doc(key).set(old)
  }
  await doc(assigned).set({ ...await fields(assigned), openTask: { ...visible, uid: 'private' } })
  const run = db.runTransaction.bind(db)
  const reads: { count: number; mask: string[] }[] = []
  db.runTransaction = change => run(tx => {
    const getAll = tx.getAll.bind(tx)
    tx.getAll = (...args) => {
      const options = args.at(-1)
      if (options && 'fieldMask' in options) reads.push({ count: args.length - 1, mask: options.fieldMask })
      return getAll(...args)
    }
    return change(tx)
  })
  const collection = vi.spyOn(db, 'collection')
  expect(await records.feedback(link, person, 'tasks')).toEqual({
    tasks: [assigned, legacy].map(thread => ({ thread, ...visible })),
  })
  expect(reads).toEqual([
    { count: 4, mask: ['linkMadeAt', 'expiresAt', 'openTask'] },
    { count: 1, mask: ['thread'] },
  ])
  expect(collection).not.toHaveBeenCalledWith(`shares/${id}/versions`)
})
