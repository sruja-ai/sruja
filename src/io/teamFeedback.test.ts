import { afterEach, beforeEach, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import type { FeedbackRequest } from './linkFeedback.ts'
import { sendTeamShare } from './teamPublish.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'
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

it('reads optional event history and rejects malformed events', async () => {
  const started = await sendLinkFeedback(LINK, question, 'ben')
  if (!started.ok) throw new Error(started.reason)
  const response = await fetchLinkFeedback(LINK, 'ana')
  expect(response.ok).toBe(true)
  shareFetchIs(async () => Response.json({ linkMadeAt: question.linkMadeAt, threads: [{ id: started.value.id, version: 1, anchor: { kind: 'link' }, words: 'question', messages: [{ by: 'B', at: '2026-12-26T00:00:00Z', text: 'question' }], resolved: false, canResolve: true, current: true, inHistory: false, events: [{ by: 'B', at: '2026-12-26T00:00:00Z', action: 'follow-up', revision: 0, task: null }] }] }))
  expect(await fetchLinkFeedback(LINK, 'ana')).toEqual({ ok: false, reason: 'bad-answer' })
})

it('reads verified resolutions and refuses invalid verification notes, versions and actions', async () => {
  const actor = { by: 'QA', at: question.linkMadeAt }
  const read = (verification: unknown, action = 'resolve', latestVersion = 2) => {
    shareFetchIs(async () => Response.json({ linkMadeAt: question.linkMadeAt, threads: [{
      id: 't', version: 1, latestVersion, anchor: question.anchor, words: 'question', messages: [{ ...actor, text: 'Retry?' }],
      canResolve: true, resolved: false, current: false, inHistory: true, events: [{ ...actor, action, verification }],
    }] }))
    return fetchLinkFeedback(LINK, 'ana')
  }
  const valid = { version: 2, note: 'One receipt' }
  expect((await read(valid)).ok).toBe(true)
  for (const value of [null, { ...valid, note: ' ' }, { ...valid, note: 'x'.repeat(501) }, { ...valid, version: 0 }]) {
    expect((await read(value)).ok).toBe(false)
  }
  expect((await read(valid, 'reopen')).ok).toBe(false)
  expect((await read(valid, 'resolve', 0)).ok).toBe(false)
})

it('reads scenario anchors on links and diagrams, and refuses malformed ones', async () => {
  const withAnchor = (anchor: unknown) => {
    shareFetchIs(async () => Response.json({ linkMadeAt: question.linkMadeAt, threads: [{
      id: 't', version: 1, anchor, words: 'question', messages: [{ by: 'B', at: question.linkMadeAt, text: 'Retry?' }],
      canResolve: true, resolved: false, current: false, inHistory: true,
    }] }))
    return fetchLinkFeedback(LINK, 'ana')
  }
  const scenario = { flow: 'Checkout', step: 'Pay' }
  expect((await withAnchor({ kind: 'link', scenario })).ok).toBe(true)
  expect((await withAnchor({ kind: 'diagram', diagram: 'd1', scenario: { flow: 'Checkout' } })).ok).toBe(true)
  for (const anchor of [
    { kind: 'link', scenario: 'Checkout' },
    { kind: 'link', scenario: { flow: '  ' } },
    { kind: 'link', scenario: { flow: 'Checkout', step: '   ' } },
    { kind: 'link', scenario: { flow: 'Checkout', step: 2 } },
    { kind: 'block', id: 'b1', diagram: null, scenario },
  ]) {
    expect((await withAnchor(anchor)).ok).toBe(false)
  }
})
