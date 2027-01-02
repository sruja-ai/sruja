import { afterEach, expect, it } from 'vitest'
import { shareFetchIs, shareServiceIs } from './share.ts'
import { fetchNotices } from './discussionNotices.ts'

const notice = { link: 'abcdefghijklmnop', title: 'Shop', thread: 't1', kind: 'question', words: 'Checkout', by: 'ben@acme.example', at: '2026-12-20T10:00:00.000Z', messages: 1 }

const answeredWith = (body: unknown) => {
  shareServiceIs('https://share.example')
  shareFetchIs(async () => Response.json(body))
}

afterEach(() => {
  shareServiceIs(null)
  shareFetchIs((input, init) => fetch(input, init))
})

it('reads a notice with a preview, and one without from an older service', async () => {
  answeredWith({ notices: [{ ...notice, preview: 'Does the retry double charge?' }] })
  const read = await fetchNotices('token')
  expect(read.ok && read.value.notices[0]).toMatchObject({ preview: 'Does the retry double charge?' })
  answeredWith({ notices: [notice] })
  const older = await fetchNotices('token')
  expect(older.ok && older.value.notices[0]?.preview).toBeUndefined()
})

it('refuses an answer whose preview is not text', async () => {
  answeredWith({ notices: [{ ...notice, preview: 9 }] })
  expect((await fetchNotices('token')).ok).toBe(false)
})