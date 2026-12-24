import { afterEach, beforeEach, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import type { FeedbackRequest } from './linkFeedback.ts'
import { sendTeamShare, shareFetchIs, shareServiceIs } from './share.ts'
import { fetchLinkFeedback, sendLinkFeedback } from './teamFeedback.ts'

const LINK = 'abcdefghijklmnop'
let service: ReturnType<typeof fakeTeamService>
let question: FeedbackRequest & { action: 'start' }

beforeEach(async () => {
  service = fakeTeamService()
  for (const uid of ['ana', 'ben']) service.signUp(uid, 'acme.example')
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: null, diagram: emptyModel() }, 'ana')).ok).toBe(true)
  const read = await fetchLinkFeedback(LINK, 'ana')
  if (!read.ok) throw new Error(read.reason)
  question = { action: 'start', linkMadeAt: read.value.linkMadeAt, version: 1, anchor: { kind: 'link' }, text: 'Who is on call?' }
})
afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('starts a thread, and keeps two replies sent at the same moment', async () => {
  const started = await sendLinkFeedback(LINK, question, 'ben')
  if (!started.ok) throw new Error(started.reason)
  const { id } = started.value
  const replies = await Promise.all(['ana', 'ben'].map((uid) => sendLinkFeedback(LINK, { action: 'reply', id, text: `From ${uid}` }, uid)))
  expect(replies).toEqual([{ ok: true, value: { id } }, { ok: true, value: { id } }])
  const read = await fetchLinkFeedback(LINK, 'ana')
  expect(read.ok && read.value.threads[0]!.messages.map((message) => message.text).sort()).toEqual(['From ana', 'From ben', 'Who is on call?'])
})

it('is refused a question meant for an earlier link with the same id', async () => {
  expect(await sendLinkFeedback(LINK, { ...question, linkMadeAt: '2020-01-01T00:00:00.000Z' }, 'ben')).toEqual({ ok: false, reason: 'none', status: 409 })
})

it('does not take an answer it cannot read, or none, for a kept message', async () => {
  shareFetchIs(async () => new Response('<html>', { status: 200 }))
  expect(await sendLinkFeedback(LINK, question, 'ben')).toEqual({ ok: false, reason: 'bad-answer' })
  shareFetchIs(() => Promise.reject(new TypeError('offline')))
  expect(await sendLinkFeedback(LINK, question, 'ben')).toEqual({ ok: false, reason: 'no-answer' })
})
