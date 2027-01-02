import { expect, it, vi } from 'vitest'
import { aFakeDb } from '../test/shareDb.ts'
import { shareRecords } from './shareRecords.ts'

it.each(['revoked', 'viewer'])('rechecks a queued author after access changes to %s and isolates failed writes', async mode => {
  const db = aFakeDb()
  const now = new Date('2026-12-26T12:00:00Z')
  const store = shareRecords(db, () => now)
  const reader = { uid: 'reader', email: 'qa@example.org' }
  const owner = { uid: 'owner', email: 'owner@example.org' }
  const record = {
    mode: 'team' as const, teamDomain: 'example.org', ownerUid: owner.uid, title: 'Example',
    diagramJson: '{}', createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + 60_000),
  }
  await store.put('one', record)
  await store.put('two', record)
  const first = (await store.get('one'))!
  const other = (await store.get('two'))!
  const start = { action: 'start', version: 1, linkMadeAt: now.toISOString(), anchor: { kind: 'link' }, text: 'Retry?' } as const
  let fail!: () => void
  const gate = new Promise<never>((_, reject) => { fail = () => reject(new Error('failed commit')) })
  const transactions = vi.spyOn(db, 'runTransaction').mockImplementationOnce(() => gate)
  const failed = expect(store.feedback(first, owner, start)).rejects.toThrow('failed commit')
  const waiting = store.feedback(first, reader, start)
  const later = store.feedback(first, owner, start)
  expect(await store.feedback(other, reader, start)).toHaveProperty('id')
  expect(transactions).toHaveBeenCalledTimes(2)
  const revoked = await store.changeAccess('one', first, () => ({
    ok: true, ownerUid: owner.uid, access: {
      audience: mode === 'revoked' ? 'named' : 'workspace',
      readers: mode === 'revoked' ? [] : [{ email: reader.email, by: owner.email, since: now.toISOString(), role: 'viewer' }],
      publishers: [], changes: [],
    },
  }))
  expect(revoked).toMatchObject({ ok: true })
  fail()
  await failed
  expect(await waiting).toEqual(mode === 'revoked' ? false : { error: 'feedback-role' })
  expect(await later).toHaveProperty('id')
  expect(await store.feedback(first, owner)).toMatchObject({ threads: [{ messages: [{ by: owner.email }] }] })
})
