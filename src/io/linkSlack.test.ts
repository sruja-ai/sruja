import { afterEach, beforeEach, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { fetchSlackConnection, disconnectSlack, notifyReviewerInSlack, startSlackConnect } from './linkSlack.ts'
import { fetchLinkReview, sendLinkReview } from './teamReview.ts'
import { sendTeamShare, shareFetchIs, shareServiceIs } from './share.ts'
import { changeLinkAccess } from './teamAccess.ts'
import type { Env } from '../../server/src/service.ts'

const LINK = 'abcdefghijklmnop'
const MADE = '2026-12-24T00:00:00.000Z'
let service: ReturnType<typeof fakeTeamService>
const posts: string[] = []

// Slack as a test needs it: one workspace with Ben in it, and a record of every message.
const slack = {
  authorizeUrl: (redirect: string, state: string) => `https://slack.com/oauth/v2/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=${state}`,
  install: async () => ({ teamId: 'T-ACME', teamName: 'Acme', token: 'xoxb-fake-token', scopes: ['chat:write', 'users:read', 'users:read.email'] }),
  lookupByEmail: async (_token: string, email: string) => ({ ok: true as const, user: { id: 'UBEN1', team_id: 'T-ACME', profile: { email } } }),
  postDirect: async (_token: string, userId: string, text: string) => {
    posts.push(`${userId}:${text}`)
    return { ok: true as const, ts: '1' }
  },
}
/** The service's own settings, kept by reference so one test can take the Slack app away. */
const over: Partial<Env> = { SLACK_NOTIFY: true, SLACK: slack, SLACK_CALLBACK_ORIGIN: 'https://share.example', APP_ORIGIN: 'https://app.example' }

beforeEach(async () => {
  posts.length = 0
  over.SLACK = slack
  service = fakeTeamService(() => Date.UTC(2026, 11, 24), false, over)
  for (const uid of ['ana', 'ben']) service.signUp(uid, 'acme.example')
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  expect((await sendTeamShare(LINK, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: null, diagram: emptyModel(), audience: 'named' }, 'ana')).ok).toBe(true)
  expect((await changeLinkAccess(LINK, { action: 'add-reader', email: 'ben@acme.example' }, 'ana')).ok).toBe(true)
  const state = await fetchLinkReview(LINK, 'ana')
  expect((await sendLinkReview(LINK, { action: 'request', linkMadeAt: state.ok ? state.value.linkMadeAt : '', version: 1, reviewers: ['ben@acme.example'] }, 'ana')).ok).toBe(true)
})
afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

/** The owner connects, and Slack answers with the page it sends back. */
async function connect() {
  const started = await startSlackConnect(LINK, 'ana')
  if (!started.ok) throw new Error(started.reason)
  const state = new URL(started.value.url).searchParams.get('state')
  const answered = await service.request(`https://share.example/s/${LINK}/slack/callback?code=1&state=${state}`)
  expect(answered.status).toBe(200)
}

it('reads the connection as a sender is told of it, and never a token', async () => {
  expect(await fetchSlackConnection(LINK, 'ana')).toEqual({ ok: true, value: { connected: false } })
  await connect()
  expect(await fetchSlackConnection(LINK, 'ana')).toEqual({ ok: true, value: { connected: true, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } } })
  // A reader is not told, a stranger even less, and the token is in no answer.
  expect(await fetchSlackConnection(LINK, 'ben')).toMatchObject({ ok: false, reason: 'word' })
  expect(await fetchSlackConnection(LINK, 'zed')).toMatchObject({ ok: false, reason: 'word' })
  expect(JSON.stringify(await fetchSlackConnection(LINK, 'ana'))).not.toContain('xoxb')
  expect(await disconnectSlack(LINK, 'ana')).toEqual({ ok: true, value: undefined })
  expect(await fetchSlackConnection(LINK, 'ana')).toEqual({ ok: true, value: { connected: false } })
})

it('names only a page of Slack’s own to open, and says setup when the service has no app', async () => {
  await connect()
  const started = await startSlackConnect(LINK, 'ana')
  expect(started.ok && new URL(started.value.url).hostname).toBe('slack.com')
  expect(await startSlackConnect(LINK, 'ben')).toMatchObject({ ok: false, reason: 'word' })
  // With the app taken away from the service, nothing can be connected or sent, and the word says why.
  over.SLACK = undefined
  expect(await startSlackConnect(LINK, 'ana')).toMatchObject({ ok: false, reason: 'setup' })
  expect(await notifyReviewerInSlack(LINK, { linkMadeAt: MADE, version: 1, reviewer: 'ben@acme.example' }, 'ana')).toMatchObject({ ok: false, reason: 'setup' })
})

it('sends one notice with the exact version link on an explicit ask, and reads what became of a retry', async () => {
  await connect()
  expect(posts).toEqual([])
  const notice = { linkMadeAt: MADE, version: 1, reviewer: 'ben@acme.example' }
  expect(await notifyReviewerInSlack(LINK, notice, 'ana')).toEqual({ ok: true, value: { state: 'sent' } })
  expect(posts).toEqual([`UBEN1:Please review version 1 in Sruja: https://app.example/#s=${LINK}&v=1&m=${encodeURIComponent(MADE)}`])
  expect(await notifyReviewerInSlack(LINK, notice, 'ana')).toEqual({ ok: true, value: { state: 'sent', duplicate: true } })
  expect(posts).toHaveLength(1)
  // Once the reviewer has decided in Sruja, they are not told again.
  expect((await sendLinkReview(LINK, { action: 'approve', linkMadeAt: MADE, version: 1, reason: '' }, 'ben')).ok).toBe(true)
  expect(await notifyReviewerInSlack(LINK, notice, 'ana')).toMatchObject({ ok: false, reason: 'reviewer-decided' })
  expect(posts).toHaveLength(1)
})

it('refuses a stale link, a replaced reviewer and an address Slack does not hold, with the word for each', async () => {
  await connect()
  expect(await notifyReviewerInSlack(LINK, { linkMadeAt: '2026-12-20T10:00:00.000Z', version: 1, reviewer: 'ben@acme.example' }, 'ana')).toMatchObject({ ok: false, reason: 'none' })
  expect(await notifyReviewerInSlack(LINK, { linkMadeAt: MADE, version: 1, reviewer: 'zed@acme.example' }, 'ana')).toMatchObject({ ok: false, reason: 'reviewer-gone' })
  expect(await notifyReviewerInSlack(LINK, { linkMadeAt: MADE, version: 1, reviewer: 'ben@acme.example' }, 'ben')).toMatchObject({ ok: false, reason: 'word' })
  expect(posts).toEqual([])
})
