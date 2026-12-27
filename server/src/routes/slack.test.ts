import { describe, expect, it, vi } from 'vitest'
import type { ReviewView } from '../../../src/io/linkReview.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { DAY, type Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import type { SlackInstall, SlackInstallRefused, SlackLookup, SlackProvider, SlackSend } from '../slackProvider.ts'

const NOW = Date.UTC(2026, 11, 24)
const ID = 'abcdefghijklmnop'
const LINK = '/s/' + ID
const SLACK = LINK + '/slack'
const CALLBACK = SLACK + '/callback'
const MADE = new Date(NOW).toISOString()
const TOKEN = 'xoxb-fake-token'
const person = (uid: string) => ({ uid, email: uid + '@example.org', emailVerified: true, hd: 'example.org', authTime: NOW / 1000, signInProvider: 'google.com' })
const owner = person('ana')
const reader = person('ben')
const peer = person('cat')
const publisher = person('dan')
const colleague = person('eve')
const member = (id: string, email: string) => ({ id, team_id: 'T-ACME', profile: { email }, is_restricted: false, is_ultra_restricted: false, is_bot: false, deleted: false })
const BEN = member('UBEN0001', reader.email)
const diagram = { version: 1, layout: {}, dismissed: [], packs: [], nodes: [{ id: 'a', name: 'Checkout', type: 'service', props: {} }], edges: [] }
const noticeFor = (reviewer: string, version = 1, linkMadeAt = MADE) => ({ action: 'notify', linkMadeAt, version, reviewer })
const messageFor = (version: number) => `Please review version ${version} in Sruja: https://app.example/#s=${ID}&v=${version}&m=${encodeURIComponent(MADE)}`
const gone = { status: 404, body: { error: 'none' } }
const denied = { status: 403, body: { error: 'word' } }
const noScope = { RECORDS: true as const, REVIEW_WRITES: true, SLACK_NOTIFY: false, clientAddress: () => '192.0.2.1', SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} } }

/** Slack as a test needs it: a workspace of people, a record of every ask, and what each kind of ask answers. */
function fakeSlack() {
  const people = new Map<string, Record<string, unknown>>()
  const calls: string[] = []
  const behaviour: Record<string, string> = {}
  const provider: SlackProvider = {
    authorizeUrl: (redirect, state) => `https://slack.com/oauth/v2/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=${state}`,
    install: vi.fn(async (code: string, redirect: string): Promise<SlackInstall | SlackInstallRefused> => {
      calls.push(`install:${code}:${redirect}`)
      // Slack writes the scopes it granted as a comma-separated text; a test can hold one back through `behaviour.scopes`.
      if (behaviour.install === 'invalid') return { ok: false, reason: 'invalid' }
      return { teamId: 'T-ACME', teamName: 'Acme', token: TOKEN, scopes: (behaviour.scopes ?? 'chat:write,users:read,users:read.email').split(',') }
    }),
    lookupByEmail: vi.fn(async (token: string, email: string): Promise<SlackLookup> => {
      calls.push(`lookup:${token === TOKEN ? 'token' : token}:${email}`)
      if (behaviour.lookup === 'throw') throw new Error('socket hang up')
      if (behaviour.lookup !== undefined && behaviour.lookup !== 'ok') return { ok: false, reason: behaviour.lookup as 'unmapped', ...(behaviour.lookup === 'failed' ? { error: 'missing_scope' } : {}) }
      const user = people.get(email)
      return user ? { ok: true, user } : { ok: false, reason: 'unmapped' }
    }),
    postDirect: vi.fn(async (token: string, userId: string, text: string): Promise<SlackSend> => {
      calls.push(`post:${token === TOKEN ? 'token' : token}:${userId}:${text}`)
      if (behaviour.post === 'throw') throw new Error('socket hang up')
      return behaviour.post === undefined || behaviour.post === 'ok' ? { ok: true, ts: '1700000000.000100' }
        : { ok: false, reason: behaviour.post as 'failed', ...(behaviour.post === 'failed' ? { error: 'channel_not_found' } : {}) }
    }),
  }
  return { provider, people, calls, behaviour, posts: () => calls.filter((one) => one.startsWith('post:')), lookups: () => calls.filter((one) => one.startsWith('lookup:')) }
}

async function world(audience: 'named' | 'workspace' = 'named', settings: Partial<Env> = {}) {
  let now = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(now))
  const slack = fakeSlack()
  const env: Env = {
    ...noScope, RECORDS: records, REVIEW_WRITES: true, SLACK_NOTIFY: true, SLACK: slack.provider, SLACK_CALLBACK_ORIGIN: 'https://share.example/', APP_ORIGIN: 'https://app.example', ...settings,
  }
  async function call(who: Who | null, method = 'GET', path = SLACK, body?: unknown, over: Partial<Env> = {}, version?: number) {
    const headers = new Headers()
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (version !== undefined) headers.set('If-Match', String(version))
    const asked = new Request('https://example.org' + path, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const response = await answer(asked, { ...env, verifyFirebase: async () => who, ...over }, () => now)
    const text = await response.text()
    return { status: response.status, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, text, headers: response.headers }
  }
  // Every other route is asked with the Slack switch off, so a slip there cannot be mistaken for a Slack answer.
  const aside = { SLACK_NOTIFY: false }
  const access = (action: string, email?: string, who: Who = owner) => call(who, 'POST', LINK + '/access', { action, email }, aside)
  const publish = (file: unknown = diagram, who: Who = owner, version?: number) =>
    call(who, 'PUT', LINK, { title: 'Shop', diagram: file, days: 30, audience: version ? undefined : audience }, aside, version)
  const state = async (who: Who = owner) => (await call(who, 'GET', LINK + '/review', undefined, aside)).body
  const review = async (version = 1, who: Who = owner): Promise<ReviewView> => (await state(who)).reviews.find((one: ReviewView) => one.version === version)!
  const replace = (reviewer: string, by: string) => call(owner, 'POST', LINK + '/review', { action: 'replace', linkMadeAt: MADE, version: 1, reviewer, by }, aside)
  /** Asks for a review of a version as the link is now, and expects it taken. */
  const ask = async (version = 1, reviewers: string[] = [reader.email, peer.email], who: Who = owner) => {
    const result = await call(who, 'POST', LINK + '/review', { action: 'request', linkMadeAt: (await state(who)).linkMadeAt, version, reviewers }, aside)
    expect(result.status, JSON.stringify(result)).toBe(201)
  }
  /** Names each one as a reader, and has them open the link once, which binds their address to their account. */
  const readers = async (...who: Who[]) => {
    for (const one of who) {
      expect((await access('add-reader', one.email)).status).toBe(200)
      expect((await call(one, 'GET', LINK, undefined, aside)).status).toBe(200)
    }
  }
  /** Starts a connect as the owner, and returns the state it waits on. */
  const start = async (who: Who = owner) => {
    const started = await call(who, 'POST', SLACK, { action: 'connect' })
    expect(started.status, JSON.stringify(started)).toBe(200)
    return { started, state: new URL(started.body.url).searchParams.get('state')! }
  }
  /** Has Slack answer a connect with this code and state, as a page it sends the person to. */
  const answerWith = (code: string, state: string) => call(null, 'GET', `${CALLBACK}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`)
  const connect = async () => (await answerWith('1.2.3', (await start()).state)).status
  const connected = async () => expect(await connect()).toBe(200)
  const notify = (reviewer: string, who: Who = owner, version = 1, linkMadeAt = MADE, over: Partial<Env> = {}) => call(who, 'POST', SLACK, noticeFor(reviewer, version, linkMadeAt), over)
  expect((await publish()).status).toBe(201)
  return { env, db, records, slack, call, access, publish, state, review, replace, ask, readers, start, answerWith, connect, connected, notify, advance: (minutes: number) => now += (minutes * DAY) / 1440 }
}

describe('connecting a team link to Slack', () => {
  it('is a path that is not there while the switch is off, on every ask and on the page Slack answers', async () => {
    const { call, slack } = await world('named', { SLACK_NOTIFY: false })
    expect(await call(owner, 'GET')).toMatchObject({ status: 404, body: { error: 'unknown' } })
    expect(await call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 404 })
    expect(await call(owner, 'POST', SLACK, noticeFor(reader.email))).toMatchObject({ status: 404 })
    expect(await call(owner, 'DELETE')).toMatchObject({ status: 404 })
    expect(await call(null, 'GET', `${CALLBACK}?code=1&state=x`)).toMatchObject({ status: 404 })
    expect(slack.calls).toEqual([])
  })

  it('says setup, and starts nothing, without the app or without an address to come back to', async () => {
    const bare = await world('named', { SLACK: undefined })
    expect(await bare.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(await bare.notify(reader.email)).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(await bare.call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    const home = await world('named', { SLACK_CALLBACK_ORIGIN: '' })
    expect(await home.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(home.slack.calls).toEqual([])
  })

  it('is the owner alone who connects, and the owner alone who removes the workspace; whoever may ask hears it', async () => {
    const { call, start, answerWith, ask, access, readers } = await world('named')
    await readers(publisher, reader)
    await ask(1, [publisher.email])
    expect(await call(publisher, 'POST', SLACK, { action: 'connect' })).toMatchObject(denied)
    expect(await call(reader, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 403 })
    expect(await call(null, 'GET')).toMatchObject(gone)
    expect(await call({ ...owner, hd: 'elsewhere.org' })).toMatchObject(gone)
    expect(await call(owner, 'POST', SLACK, { action: 'disconnect' })).toMatchObject({ status: 400, body: { error: 'word' } })
    expect(await call(owner, 'PUT')).toMatchObject({ status: 404 })
    const { state } = await start()
    expect((await answerWith('1.2.3', state)).status).toBe(200)
    // A publisher who has not accepted is a reader here, and a reader is not told.
    expect(await call(publisher, 'GET')).toMatchObject(denied)
    expect(await call(reader, 'GET')).toMatchObject(denied)
    expect(await call(publisher, 'DELETE')).toMatchObject(denied)
    expect((await call(owner, 'GET')).body).toEqual({ connected: true, revoked: false, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } })
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    expect((await call(publisher, 'GET')).body.connected).toBe(true)
    expect((await call(owner, 'DELETE')).status).toBe(204)
    expect(await call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    expect(await call(publisher, 'DELETE')).toMatchObject(denied)
  })

  it('spends the code only on the link and the state the owner started, once, within ten minutes, and shows a page with no secret on it', async () => {
    const { call, start, answerWith, slack, advance } = await world('named')
    // A state nobody started is answered with the page that says nothing was connected, and nothing is exchanged.
    expect((await answerWith('1', 'made-up')).status).toBe(400)
    expect(slack.calls).toEqual([])
    const { state, started } = await start()
    // An owner's connect on one link is not answered on another.
    expect((await call(null, 'GET', `/s/qrstuvwxyz012345/slack/callback?code=1&state=${state}`)).status).toBe(400)
    expect(slack.calls).toEqual([])
    const url = new URL(started.body.url)
    expect(url.searchParams.get('redirect_uri')).toBe(`https://share.example/s/${ID}/slack/callback`)
    expect(JSON.stringify(started.body)).not.toContain(TOKEN)

    const answered = await answerWith('1.2.3', state)
    expect(answered.status).toBe(200)
    expect(answered.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(answered.headers.get('cache-control')).toBe('no-store')
    expect(answered.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(answered.text).toContain('Slack connected to Sruja')
    expect(answered.text).toContain('href="https://app.example/#s=abcdefghijklmnop"')
    for (const secret of [TOKEN, '1.2.3', state, 'xoxb']) expect(answered.text).not.toContain(secret)
    expect(slack.calls).toEqual([`install:1.2.3:https://share.example/s/${ID}/slack/callback`])
    // The same state again is spent.
    expect((await answerWith('again', state)).status).toBe(400)
    expect(slack.calls).toHaveLength(1)
    // A connect nobody finished runs out.
    const late = await start()
    advance(11)
    expect((await answerWith('late', late.state)).status).toBe(400)
    expect(slack.calls).toHaveLength(1)
    // An answer to a path under the callback is not there.
    expect(await call(null, 'POST', CALLBACK, { code: 'x' })).toMatchObject({ status: 404 })
  })

  it('counts the page Slack answers by address, since nobody is signed in there, and exchanges nothing past the limit', async () => {
    const { call, start, slack } = await world('named')
    const { state } = await start()
    const limit = vi.fn(async () => ({ success: false }))
    const page = await call(null, 'GET', `${CALLBACK}?code=1.2.3&state=${state}`, undefined, { UPLOADS: { limit } })
    expect(page.status).toBe(400)
    expect(limit).toHaveBeenCalledWith({ key: 'slack-callback:192.0.2.1' })
    expect(slack.calls).toEqual([])
    limit.mockResolvedValue({ success: true })
    expect((await call(null, 'GET', `${CALLBACK}?code=1.2.3&state=${state}`, undefined, { UPLOADS: { limit } })).status).toBe(200)
    expect(slack.calls).toHaveLength(1)
  })

  it('connects nothing when Slack refuses the code, and nothing on a link that stopped since', async () => {
    const { call, start, answerWith, slack, records, publish } = await world('named')
    slack.behaviour.install = 'invalid'
    const refused = await start()
    const page = await answerWith('1.2.3', refused.state)
    expect(page.status).toBe(400)
    expect(page.text).toContain('Slack was not connected')
    expect((await records.get(ID))?.slack).toBeUndefined()
    slack.behaviour.install = 'ok'
    const { state } = await start()
    // The link is stopped and made again under the id before Slack answers: the new one has no connect waiting.
    expect((await call(owner, 'DELETE', LINK, undefined, { SLACK_NOTIFY: false })).status).toBe(204)
    expect((await publish()).status).toBe(201)
    expect((await answerWith('1.2.3', state)).status).toBe(400)
    expect((await records.get(ID))?.slack).toBeUndefined()
    expect(slack.calls).toHaveLength(1)
  })
})

describe('telling a reviewer in Slack', () => {
  it('sends one private message with the exact version link, once, and leaves the review open for the decision in Sruja', async () => {
    const { ask, readers, connected, notify, slack, review, call, state } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    // Nothing is sent until the sender asks for this reviewer.
    expect(slack.posts()).toEqual([])
    expect(await notify(reader.email)).toMatchObject({ status: 200, body: { state: 'sent' } })
    expect(slack.lookups()).toEqual([`lookup:token:${reader.email}`])
    expect(slack.posts()).toEqual([`post:token:UBEN0001:${messageFor(1)}`])
    expect(await review()).toMatchObject({ outcome: 'waiting', reviewers: [{ by: reader.email, notified: { state: 'sent', at: MADE }, decision: null }, { by: peer.email, decision: null }] })
    // The address is matched without regard to case or spaces, and the first is not sent again.
    expect(await notify(' Ben@Example.org ')).toMatchObject({ status: 200, body: { state: 'sent', duplicate: true } })
    expect(slack.posts()).toHaveLength(1)
    // Who may not ask for a review is not told who was notified.
    expect((await review(1, reader)).reviewers[0]).not.toHaveProperty('notified')
    expect(JSON.stringify(await review())).not.toContain(TOKEN)
    // The decision is the reviewer's to make in Sruja, and still counts.
    const decided = await call(reader, 'POST', LINK + '/review', { action: 'approve', linkMadeAt: MADE, version: 1, reason: '' }, { SLACK_NOTIFY: false })
    expect(decided.body.outcome).toBe('waiting')
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'reviewer-decided' } })
    expect((await state()).approved).toBeNull()
    expect(slack.posts()).toHaveLength(1)
  })

  it('is refused whole for an address that is not a reviewer, a version with no review, or a stale link', async () => {
    const { ask, readers, connected, notify, slack } = await world('named')
    await readers(reader, peer, colleague)
    await ask()
    await connected()
    slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    expect(await notify(colleague.email)).toMatchObject({ status: 409, body: { error: 'reviewer-gone' } })
    expect(await notify(reader.email, owner, 2)).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(await notify(reader.email, owner, 1, '2026-12-20T10:00:00.000Z')).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(await notify('')).toMatchObject({ status: 400, body: { error: 'reviewers' } })
    expect(await notify(reader.email, owner, 0)).toMatchObject({ status: 400, body: { error: 'word' } })
    expect(await notify(reader.email, owner, 1, MADE, { RECORDS: undefined })).toMatchObject({ status: 404 })
    expect(slack.calls).toHaveLength(1)
  })

  it('tells nobody while no workspace is connected', async () => {
    const { ask, readers, notify, slack } = await world('named')
    await readers(reader, peer)
    await ask()
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-none' } })
    expect(slack.calls).toEqual([])
  })

  it('is refused for a sender who may not publish, for a removed reader, and for a replaced reviewer', async () => {
    const { ask, readers, connected, notify, slack, review, access, replace, call } = await world('named')
    await readers(reader, peer, colleague, publisher)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    // A reader of the link is not a sender, and a stranger is not let in at all.
    expect(await notify(reader.email, reader)).toMatchObject(denied)
    expect(await notify(reader.email, colleague)).toMatchObject({ status: 403 })
    expect(await notify(reader.email, { ...publisher, hd: 'elsewhere.org' })).toMatchObject({ status: 404 })
    expect(slack.lookups()).toEqual([])
    expect(slack.posts()).toEqual([])
    // The peer is put in someone else's place: the old address is gone from the review, the new one is told.
    expect((await replace(peer.email, colleague.email)).status).toBe(200)
    expect(await notify(peer.email)).toMatchObject({ status: 409, body: { error: 'reviewer-gone' } })
    expect((await notify(colleague.email)).body).toEqual({ state: 'sent' })
    // A reader taken off a restricted link keeps their place on the review but is not told where it is.
    await access('remove-reader', colleague.email)
    expect((await review()).reviewers.map((one) => one.by)).toEqual([reader.email, colleague.email])
    expect(await notify(colleague.email)).toMatchObject({ status: 409, body: { error: 'reviewer-shut-out' } })
    expect(slack.posts()).toHaveLength(1)
    // A publisher who has not accepted cannot send; one who has, can.
    await access('invite', publisher.email)
    expect((await notify(reader.email, publisher)).status).toBe(403)
    await access('accept-invitation', undefined, publisher)
    expect((await notify(reader.email, publisher)).body).toEqual({ state: 'sent' })
    expect(await call(reader, 'GET', LINK + '/review', undefined, { SLACK_NOTIFY: false }).then((one) => one.body.reviews[0].reviewers[0])).not.toHaveProperty('notified')
  })

  it('fails closed on a guest, a bot, another workspace, a mismatched address and an address Slack does not hold, sending nothing', async () => {
    const { ask, readers, connected, notify, slack, review } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    const people = slack.people
    const refuse = async (user: Record<string, unknown>, word: string) => {
      people.set(reader.email, user)
      expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: word } })
    }
    await refuse({ ...BEN, is_restricted: true }, 'slack-guest')
    await refuse({ ...BEN, is_ultra_restricted: true }, 'slack-guest')
    await refuse({ ...BEN, is_bot: true }, 'slack-guest')
    await refuse({ ...BEN, is_app_user: true }, 'slack-guest')
    await refuse({ ...BEN, deleted: true }, 'slack-guest')
    await refuse({ ...BEN, team_id: 'T-OTHER' }, 'slack-team')
    await refuse({ ...BEN, profile: { email: 'zed@example.org' } }, 'slack-unmapped')
    await refuse({ ...BEN, real_name: reader.email, profile: {} }, 'slack-unmapped')
    people.delete(reader.email)
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-unmapped' } })
    expect(slack.posts()).toEqual([])
    // None of those left a claim: the button stands, and a fixed account is told.
    expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    people.set(reader.email, BEN)
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
  })

  it('tells nobody from an installation granted without the companion scope, until the owner connects again with it', async () => {
    const { ask, readers, connected, connect, notify, slack, call, review } = await world('named')
    await readers(reader, peer)
    await ask()
    slack.people.set(reader.email, BEN)
    // An app that asked for users:read.email without users:read is connected, and its token holds no address: nothing is sent.
    slack.behaviour.scopes = 'chat:write,users:read.email'
    expect(await connect()).toBe(200)
    expect((await call(owner, 'GET')).body.connected).toBe(true)
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-scope' } })
    expect(slack.lookups()).toEqual([])
    expect(slack.posts()).toEqual([])
    // No claim was left: the button stands, and a connect that was granted every scope tells.
    expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    slack.behaviour.scopes = 'chat:write,users:read,users:read.email'
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.posts()).toHaveLength(1)
  })

  it('keeps a revoked installation from telling anyone until the owner connects again', async () => {
    const { ask, readers, connected, notify, slack, call } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    slack.behaviour.post = 'revoked'
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-revoked' } })
    expect((await call(owner, 'GET')).body).toEqual({ connected: false, revoked: true, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } })
    const asked = slack.calls.length
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-none' } })
    expect(slack.calls).toHaveLength(asked)
    slack.behaviour.post = 'ok'
    slack.behaviour.lookup = 'revoked'
    await connected()
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-revoked' } })
    slack.behaviour.lookup = 'ok'
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    // Two attempts: the one Slack refused, and the one that went.
    expect(slack.posts()).toHaveLength(2)
  })

  it('lets a limit or a refusal be tried again, and never sends again after an outcome Slack did not confirm', async () => {
    const { ask, readers, connected, notify, slack, review } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    slack.people.set(peer.email, member('UCAT0001', peer.email))
    for (const [look, status, word] of [['limited', 429, 'slack-limited'], ['failed', 502, 'slack-scope'], ['throw', 502, 'slack-refused']] as const) {
      slack.behaviour.lookup = look
      expect(await notify(reader.email)).toMatchObject({ status, body: { error: word } })
      expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    }
    slack.behaviour.lookup = 'ok'
    for (const [post, status, word] of [['limited', 429, 'slack-limited'], ['failed', 502, 'slack-refused']] as const) {
      slack.behaviour.post = post
      expect(await notify(reader.email)).toMatchObject({ status, body: { error: word } })
      expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    }
    slack.behaviour.post = 'ok'
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    // Three attempts, the last of which went.
    expect(slack.posts()).toHaveLength(3)
    // Slack did not confirm, or the line went: the claim is kept, and a retry says so without a second post.
    slack.behaviour.post = 'uncertain'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain' })
    expect((await review()).reviewers[1]?.notified?.state).toBe('uncertain')
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    slack.behaviour.post = 'throw'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    slack.behaviour.post = 'ok'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    // One attempt for the peer, which Slack did not confirm; nothing since.
    expect(slack.posts()).toHaveLength(4)
    expect((await review()).reviewers[1]?.notified?.state).toBe('uncertain')
  })

  it('posts once when two senders ask at the same moment', async () => {
    const { ask, readers, connected, notify, slack } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    const answers = await Promise.all([notify(reader.email), notify(reader.email)])
    expect(answers.filter((one) => one.body.state === 'sent' && !one.body.duplicate)).toHaveLength(1)
    expect(answers.filter((one) => one.body.duplicate === true)).toHaveLength(1)
    expect(slack.posts()).toHaveLength(1)
  })

  it('tells a reviewer again when they are replaced and put back, and keeps the installation through a publish', async () => {
    const { ask, readers, connected, notify, slack, replace, publish, call } = await world('named')
    await readers(reader, peer, colleague)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect((await replace(reader.email, colleague.email)).status).toBe(200)
    expect((await replace(colleague.email, reader.email)).status).toBe(200)
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.posts()).toHaveLength(2)
    expect((await notify(reader.email)).body).toEqual({ state: 'sent', duplicate: true })
    // A publish rewrites the link document and keeps the installation; a new version needs its own notice.
    expect((await publish({ ...diagram, nodes: [...diagram.nodes, { id: 'b', name: 'Orders', type: 'database', props: {} }] }, owner, 1)).status).toBe(200)
    expect((await call(owner, 'GET')).body.connected).toBe(true)
    await ask(2, [reader.email])
    expect((await notify(reader.email, owner, 2)).body).toEqual({ state: 'sent' })
    expect(slack.posts().at(-1)).toBe(`post:token:UBEN0001:${messageFor(2)}`)
  })

  it('counts against how often one account may ask, and is refused on a link that stopped', async () => {
    const { ask, readers, connected, notify, call } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    const limit = vi.fn(async () => ({ success: false }))
    expect(await notify(reader.email, owner, 1, MADE, { UPLOADS: { limit } })).toMatchObject({ status: 429, body: { error: 'often' } })
    expect(limit).toHaveBeenCalledWith({ key: 'slack:ana' })
    expect((await call(owner, 'DELETE', LINK, undefined, { SLACK_NOTIFY: false })).status).toBe(204)
    expect(await notify(reader.email)).toMatchObject({ status: 404 })
  })

  it('tells a reviewer of an open link too, and asks nothing of nobody signed in', async () => {
    const open = await world('workspace')
    await open.ask(1, [colleague.email])
    await open.connected()
    open.slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    expect((await open.notify(colleague.email)).body).toEqual({ state: 'sent' })
    // An address of another Workspace can never be a reviewer, so it is never looked up.
    expect(await open.notify('zed@elsewhere.org')).toMatchObject({ status: 409, body: { error: 'reviewer-gone' } })
    expect(open.slack.lookups()).toEqual([`lookup:token:${colleague.email}`])
  })
})
