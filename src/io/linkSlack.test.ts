import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { fakeTeamService } from '../testing/teamService.ts'
import { fetchSlackConnection, disconnectSlack, finishSlackConnect, notifyReviewerInSlack, slackFinishIn, startSlackConnect } from './linkSlack.ts'
import { fetchLinkReview, sendLinkReview } from './teamReview.ts'
import { sendTeamShare } from './teamPublish.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'
import { changeLinkAccess } from './teamAccess.ts'
import type { Env } from '../../server/src/service.ts'

const LINK = 'abcdefghijklmnop'
const MADE = '2026-12-24T00:00:00.000Z'
let service: ReturnType<typeof fakeTeamService>
const posts: string[] = []
let approver = 'UANA1'
let installTeam = 'T-ACME'

// Slack as a test needs it: one workspace with Ana and Ben in it, and a record of every message.
const slack = {
  authorizeUrl: (redirect: string, state: string) => `https://slack.com/oauth/v2/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=${state}`,
  install: async () => ({ teamId: installTeam, teamName: installTeam === 'T-ACME' ? 'Acme' : 'Other', token: 'xoxb-fake-token', scopes: ['chat:write', 'users:read', 'users:read.email'], authedUserId: approver }),
  lookupByEmail: async (_token: string, email: string) => ({ ok: true as const, user: { id: email.startsWith('ana') ? 'UANA1' : 'UBEN1', team_id: installTeam, profile: { email } } }),
  postDirect: async (_token: string, userId: string, text: string) => {
    posts.push(`${userId}:${text}`)
    return { ok: true as const, ts: '1' }
  },
}
/** The service's own settings, kept by reference so one test can take the Slack app away. */
const over: Partial<Env> = { SLACK_NOTIFY: true, SLACK: slack, SLACK_CALLBACK_ORIGIN: 'https://share.example', APP_ORIGIN: 'https://app.example' }

beforeEach(async () => {
  posts.length = 0
  approver = 'UANA1'
  installTeam = 'T-ACME'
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
  vi.unstubAllGlobals()
  shareServiceIs(null)
  shareFetchIs(fetch)
})

/** Starts a connect and follows Slack's fixed callback redirect into the parsed app hand-off. */
async function startAndCallback() {
  const started = await startSlackConnect(LINK, 'ana')
  if (!started.ok) throw new Error(started.reason)
  const url = new URL(started.value.url)
  expect(url.searchParams.get('redirect_uri')).toBe('https://share.example/slack/callback')
  const state = url.searchParams.get('state')!
  const answered = await service.request(`https://share.example/slack/callback?code=1&state=${encodeURIComponent(state)}`)
  expect(answered.status).toBe(302)
  const location = answered.headers.get('location')
  expect(location).toBeTruthy()
  const handoff = slackFinishIn(new URL(location!).hash)
  expect(handoff).toEqual({ link: LINK, code: '1', state })
  return handoff!
}

/** The owner connects, Slack redirects to the app, and the owner finishes from their session. */
async function connect() {
  const handoff = await startAndCallback()
  const finished = await finishSlackConnect(handoff.link, handoff.code, handoff.state, 'ana')
  expect(finished).toEqual({ ok: true, value: { workspace: 'Acme', workspaceId: 'T-ACME' } })
}

it('signals only a successful connection and sends no credentials to the original tab', async () => {
  const postMessage = vi.fn()
  const close = vi.fn()
  const channel = vi.fn(function () { return { postMessage, close } })
  vi.stubGlobal('window', { BroadcastChannel: channel })
  const handoff = await startAndCallback()
  await finishSlackConnect(LINK, handoff.code, handoff.state, 'ben')
  expect(channel).not.toHaveBeenCalled()
  await finishSlackConnect(LINK, handoff.code, handoff.state, 'ana')
  expect(channel).toHaveBeenCalledWith('sruja-slack-' + LINK)
  expect(postMessage.mock.calls).toEqual([['refresh']])
  expect(close).toHaveBeenCalledOnce()
})

it('keeps the confirmed connection when the browser cannot notify the original tab', async () => {
  const close = vi.fn()
  vi.stubGlobal('window', { BroadcastChannel: class {
    postMessage() { throw new Error('unavailable') }
    close = close
  } })
  await connect()
  expect(close).toHaveBeenCalledOnce()
})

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

it('refuses finishing a connect as another account, without a session, or when another Slack user approved', async () => {
  const handoff = await startAndCallback()
  expect(await finishSlackConnect(handoff.link, handoff.code, handoff.state, 'ben')).toMatchObject({ ok: false, reason: 'word' })
  expect(await finishSlackConnect(handoff.link, handoff.code, handoff.state, '')).toMatchObject({ ok: false, reason: 'word', status: 401 })
  expect((await service.request(`https://share.example/s/${handoff.link}/slack`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'finish', code: handoff.code, state: handoff.state }) })).status).toBe(404)
  expect(await fetchSlackConnection(LINK, 'ana')).toEqual({ ok: true, value: { connected: false } })

  approver = 'UOTHER9'
  expect(await finishSlackConnect(handoff.link, handoff.code, handoff.state, 'ana')).toMatchObject({ ok: false, reason: 'slack-owner' })
  expect(await fetchSlackConnection(LINK, 'ana')).toEqual({ ok: true, value: { connected: false } })
  // The refused finish spent the state, so retrying with the same state cannot connect either.
  approver = 'UANA1'
  expect(await finishSlackConnect(handoff.link, handoff.code, handoff.state, 'ana')).toMatchObject({ ok: false, reason: 'none' })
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
