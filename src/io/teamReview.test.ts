import { afterEach, beforeEach, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import type { ReviewRequest } from './linkReview.ts'
import { sendTeamShare } from './teamPublish.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'
import { fetchLinkReview, fetchWaitingReviews, sendLinkReview } from './teamReview.ts'

const LINK = 'abcdefghijklmnop'
let service: ReturnType<typeof fakeTeamService>
let request: Extract<ReviewRequest, { action: 'request' }>

const publish = (lastSeen: number | null) => sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen, diagram: emptyModel() }, 'ana')
const read = async (uid: string) => {
  const answer = await fetchLinkReview(LINK, uid)
  if (!answer.ok) throw new Error(answer.reason)
  return answer.value
}

beforeEach(async () => {
  service = fakeTeamService()
  for (const uid of ['ana', 'ben', 'cat']) service.signUp(uid, 'acme.example')
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  expect((await publish(null)).ok).toBe(true)
  request = { action: 'request', linkMadeAt: (await read('ana')).linkMadeAt, version: 1, reviewers: ['ben@acme.example'], note: 'Before Friday' }
})
afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('asks for a review, lists it for the reviewer, and keeps the approval on that version when a newer one is out', async () => {
  expect(await sendLinkReview(LINK, request, 'ana')).toEqual({ ok: true, value: { version: 1, outcome: 'waiting' } })
  expect(await fetchWaitingReviews('ben')).toMatchObject({ ok: true, value: { waiting: [{ id: LINK, version: 1, latestVersion: 1, note: 'Before Friday' }], more: false } })
  expect((await publish(1)).ok).toBe(true)
  expect(await sendLinkReview(LINK, { action: 'approve', linkMadeAt: request.linkMadeAt, version: 1, reason: '' }, 'ben')).toEqual({ ok: true, value: { version: 1, outcome: 'approved' } })
  expect(await read('cat')).toMatchObject({ version: 2, approved: { version: 1, by: ['ben@acme.example'] } })
  expect(await fetchWaitingReviews('ben')).toEqual({ ok: true, value: { waiting: [], more: false } })
})

it('reads a review with and without what only the people who may ask are told', async () => {
  await sendLinkReview(LINK, request, 'ana')
  expect((await read('ana')).reviews[0]).toMatchObject({ canReplace: true, reviewers: [{ canOpen: true }] })
  const forReader = (await read('cat')).reviews[0]!
  expect(forReader.canReplace).toBe(false)
  expect(forReader.reviewers[0]).not.toHaveProperty('canOpen')
})

it('replaces a reviewer until they decide', async () => {
  await sendLinkReview(LINK, request, 'ana')
  const replace = { action: 'replace', linkMadeAt: request.linkMadeAt, version: 1, reviewer: 'ben@acme.example', by: 'cat@acme.example' } as const
  expect((await sendLinkReview(LINK, replace, 'ana')).ok).toBe(true)
  expect(await fetchWaitingReviews('ben')).toMatchObject({ value: { waiting: [] } })
  expect((await read('ben')).reviews[0]?.replaced).toMatchObject([{ by: 'ana@acme.example', from: 'ben@acme.example', to: 'cat@acme.example' }])
  await sendLinkReview(LINK, { action: 'approve', linkMadeAt: request.linkMadeAt, version: 1, reason: '' }, 'cat')
  expect(await sendLinkReview(LINK, { ...replace, reviewer: 'cat@acme.example', by: 'ben@acme.example' }, 'ana')).toEqual({ ok: false, reason: 'none', status: 409 })
})

it('refuses the whole answer where one decision in it cannot be read', async () => {
  await sendLinkReview(LINK, request, 'ana')
  await sendLinkReview(LINK, { action: 'approve', linkMadeAt: request.linkMadeAt, version: 1, reason: '' }, 'ben')
  const whole = await read('ana')
  const answerWith = (body: unknown) => shareFetchIs(async () => Response.json(body))
  answerWith(whole)
  expect((await fetchLinkReview(LINK, 'ana')).ok).toBe(true)
  answerWith({ ...whole, reviews: [{ ...whole.reviews[0], decisions: [{ by: 'ben@acme.example', at: 'yesterday', outcome: 'approve', reason: '' }] }] })
  expect(await fetchLinkReview(LINK, 'ana')).toEqual({ ok: false, reason: 'bad-answer' })
  answerWith({ waiting: [{ id: '../me', title: '', version: 1, latestVersion: 1, askedBy: '', askedAt: whole.linkMadeAt, note: '' }], more: false })
  expect(await fetchWaitingReviews('ben')).toEqual({ ok: false, reason: 'bad-answer' })
})

it('does not take an answer it cannot read, or none, for a recorded decision', async () => {
  shareFetchIs(async () => new Response('<html>', { status: 200 }))
  expect(await sendLinkReview(LINK, request, 'ana')).toEqual({ ok: false, reason: 'bad-answer' })
  shareFetchIs(() => Promise.reject(new TypeError('offline')))
  expect(await sendLinkReview(LINK, request, 'ana')).toEqual({ ok: false, reason: 'no-answer' })
})
