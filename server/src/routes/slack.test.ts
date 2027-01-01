import { describe, expect, it, vi } from 'vitest'
import type { ReviewView } from '../../../src/io/linkReview.ts'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { moveByOperator } from '../accessRules.ts'
import { DAY, type Who } from '../http.ts'
import type { StoredReview } from '../reviewDocs.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import type { SlackInstall, SlackInstallRefused, SlackLookup, SlackProvider, SlackSend } from '../slackProvider.ts'
import { noticeHistoryKey } from '../slackRules.ts'
import { minuteWindow } from '../minuteWindow.ts'

const NOW = Date.UTC(2026, 11, 24)
const ID = 'abcdefghijklmnop'
const OTHER = 'qrstuvwxyz012345'
const LINK = '/s/' + ID
const SLACK = LINK + '/slack'
const CALLBACK = '/slack/callback'
const MADE = new Date(NOW).toISOString()
const TOKEN = 'xoxb-fake-token'
const ALL = 'chat:write,users:read,users:read.email'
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
const finishFor = (state: string, code = '1.2.3') => ({ action: 'finish', code, state })
const messageFor = (version: number) => `Please review version ${version} in Sruja: https://app.example/#s=${ID}&v=${version}&m=${encodeURIComponent(MADE)}`
const gone = { status: 404, body: { error: 'none' } }
const denied = { status: 403, body: { error: 'word' } }
const base = { REVIEW_WRITES: true, SLACK_NOTIFY: true, SLACK_CALLBACK_ORIGIN: 'https://share.example/', APP_ORIGIN: 'https://app.example', clientAddress: () => '192.0.2.1', SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} } }

/** A gate a test opens when it wants a slow Slack answer to go on. */
const gate = () => {
  let open!: () => void
  const shut = new Promise<void>((done) => { open = done })
  return { shut, open }
}
const until = async (flag: () => boolean) => {
  while (!flag()) await new Promise((done) => setTimeout(done, 1))
}

/** Slack as a test needs it: a workspace of people, a record of every ask, and what each kind of ask answers. */
function fakeSlack() {
  const people = new Map<string, Record<string, unknown>>()
  const calls: string[] = []
  const behaviour: Record<string, string> = {}
  const hooks: { install?: (code: string) => Promise<void>; lookup?: (token: string, email: string) => Promise<void>; post?: (token: string) => Promise<void> } = {}
  let installs = 0
  const provider: SlackProvider = {
    authorizeUrl: (redirect, state) => `https://slack.com/oauth/v2/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=${state}`,
    install: vi.fn(async (code: string, redirect: string): Promise<SlackInstall | SlackInstallRefused> => {
      installs += 1
      const token = behaviour.tokens ? behaviour.tokens.split(',')[installs - 1] ?? TOKEN : TOKEN
      calls.push(`install:${code}:${redirect}:${token}`)
      await hooks.install?.(code)
      // Slack writes the scopes it granted as a comma-separated text; a test can hold one back, or name another approver, through `behaviour`.
      if (behaviour.install === 'invalid') return { ok: false, reason: 'invalid' }
      return { teamId: behaviour.team ?? 'T-ACME', teamName: 'Acme', token, scopes: (behaviour.scopes ?? ALL).split(','), authedUserId: behaviour.approver ?? 'UANA0001' }
    }),
    lookupByEmail: vi.fn(async (token: string, email: string): Promise<SlackLookup> => {
      calls.push(`lookup:${token === TOKEN ? 'token' : token}:${email}`)
      // Read before the wait, so what a test scripted stands while the answer is out.
      const scripted = behaviour.lookup
      await hooks.lookup?.(token, email)
      if (scripted === 'throw') throw new Error('socket hang up')
      if (scripted !== undefined && scripted !== 'ok') return { ok: false, reason: scripted as 'unmapped', ...(scripted === 'failed' ? { error: 'missing_scope' } : {}) }
      const user = people.get(email)
      return user ? { ok: true, user } : { ok: false, reason: 'unmapped' }
    }),
    postDirect: vi.fn(async (token: string, userId: string, text: string): Promise<SlackSend> => {
      calls.push(`post:${token === TOKEN ? 'token' : token}:${userId}:${text}`)
      const scripted = behaviour.post
      await hooks.post?.(token)
      if (scripted === 'throw') throw new Error('socket hang up')
      return scripted === undefined || scripted === 'ok' ? { ok: true, ts: '1700000000.000100' }
        : { ok: false, reason: scripted as 'failed', ...(scripted === 'failed' ? { error: 'channel_not_found' } : {}) }
    }),
  }
  const sent = () => calls.filter((one) => one.startsWith('post:'))
  return { provider, people, calls, behaviour, hooks, sent, looked: () => calls.filter((one) => one.startsWith('lookup:')) }
}

async function world(audience: 'named' | 'workspace' = 'named', settings: Partial<Env> = {}) {
  let now = NOW
  const db = aFakeDb()
  const records = shareRecords(db, () => new Date(now))
  const slack = fakeSlack()
  const env: Env = { ...base, RECORDS: records, SLACK: slack.provider, ...settings }
  /** Asks the service as `who`, at a path under the service; a test with a second link passes its own path. */
  async function call(who: Who | null, method = 'GET', path = SLACK, body?: unknown, over: Partial<Env> = {}, version?: number) {
    const headers = new Headers()
    if (who) headers.set('Authorization', 'Bearer ' + who.uid)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    if (version !== undefined) headers.set(VERSION_HEADER, String(version))
    const asked = new Request('https://example.org' + path, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const response = await answer(asked, { ...env, verifyFirebase: async () => who, ...over }, () => now)
    const text = await response.text()
    return { status: response.status, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, text, headers: response.headers }
  }
  // Every other route is asked with the Slack switch off, so a slip there cannot be mistaken for a Slack answer.
  const aside = { SLACK_NOTIFY: false }
  const access = (action: string, email?: string, who: Who = owner, at = LINK) => call(who, 'POST', `${at}/access`, { action, email }, aside)
  const publish = (file: unknown = diagram, who: Who = owner, version?: number, at = LINK, audienceChoice?: 'named' | 'workspace') =>
    call(who, 'PUT', at, { title: 'Shop', diagram: file, days: 30, audience: version ? undefined : audienceChoice ?? audience }, aside, version)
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
  const start = async (who: Who = owner, at = LINK) => {
    const started = await call(who, 'POST', `${at}/slack`, { action: 'connect' })
    expect(started.status, JSON.stringify(started)).toBe(200)
    return { started, state: new URL(started.body.url).searchParams.get('state')!, url: new URL(started.body.url) }
  }
  /** Slack's answer to a connect, as a page it sends the window back to. */
  const answered = (code: string, state: string, over: Partial<Env> = {}) => call(null, 'GET', `${CALLBACK}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, undefined, over)
  /** The owner finishes a connect from their own session. */
  const finish = (state: string, who: Who = owner, code = '1.2.3', at = LINK) => call(who, 'POST', `${at}/slack`, finishFor(state, code))
  /** Connects the owner's workspace, as the whole round goes: start, Slack's answer, the owner's finish. */
  const connected = async (who: Who = owner) => {
    const { state } = await start(who)
    expect((await answered('1.2.3', state)).status).toBe(302)
    const done = await finish(state, who)
    expect(done.status, JSON.stringify(done)).toBe(200)
    return done.body
  }
  const notify = (reviewer: string, who: Who = owner, version = 1, linkMadeAt = MADE, over: Partial<Env> = {}) => call(who, 'POST', SLACK, noticeFor(reviewer, version, linkMadeAt), over)
  const stored = async () => (await records.get(ID))?.slack
  expect((await publish()).status).toBe(201)
  // The owner's own account is in the workspace, as the finish checks.
  slack.people.set(owner.email, member('UANA0001', owner.email))
  return { env, db, records, slack, call, access, publish, state, review, replace, ask, readers, start, answered, finish, connected, notify, stored, advance: (minutes: number) => now += (minutes * DAY) / 1440 }
}

describe('connecting a team link to Slack', () => {
  it('is a path that is not there while the switch is off, on every ask and on the page Slack answers', async () => {
    const { call, slack } = await world('named', { SLACK_NOTIFY: false })
    expect(await call(owner, 'GET')).toMatchObject({ status: 404, body: { error: 'unknown' } })
    expect(await call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 404 })
    expect(await call(owner, 'POST', SLACK, noticeFor(reader.email))).toMatchObject({ status: 404 })
    expect(await call(owner, 'DELETE')).toMatchObject({ status: 404 })
    expect(await call(null, 'GET', `${CALLBACK}?code=1&state=x`)).toMatchObject({ status: 404, body: { error: 'unknown' } })
    expect(slack.calls).toEqual([])
  })

  it('says setup, and starts nothing, without the app or without an address to come back to', async () => {
    const bare = await world('named', { SLACK: undefined })
    expect(await bare.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(await bare.notify(reader.email)).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(await bare.call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    const home = await world('named', { SLACK_CALLBACK_ORIGIN: '' })
    expect(await home.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    const pathed = await world('named', { SLACK_CALLBACK_ORIGIN: 'https://share.example/subpath' })
    expect(await pathed.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    const insecure = await world('named', { SLACK_CALLBACK_ORIGIN: 'http://share.example' })
    expect(await insecure.call(owner, 'POST', SLACK, { action: 'connect' })).toMatchObject({ status: 503, body: { error: 'setup' } })
    expect(home.slack.calls).toEqual([])
    expect(pathed.slack.calls).toEqual([])
    expect(insecure.slack.calls).toEqual([])
  })

  it('is the owner alone who starts or finishes a connect, and the owner alone who removes the workspace; whoever may ask hears it', async () => {
    const { call, start, answered, finish, ask, access, readers } = await world('named')
    await readers(publisher, reader)
    await ask(1, [publisher.email])
    expect(await call(publisher, 'POST', SLACK, { action: 'connect' })).toMatchObject(denied)
    expect(await call(reader, 'POST', SLACK, { action: 'connect' })).toMatchObject(denied)
    expect(await call(null, 'GET')).toMatchObject(gone)
    expect(await call({ ...owner, hd: 'elsewhere.org' })).toMatchObject(gone)
    expect(await call(owner, 'POST', SLACK, { action: 'disconnect' })).toMatchObject({ status: 400, body: { error: 'word' } })
    expect(await call(owner, 'PUT')).toMatchObject({ status: 404 })
    const { state } = await start()
    expect((await answered('1.2.3', state)).status).toBe(302)
    // A publisher who has not accepted is a reader here, and a reader is not told.
    expect(await call(publisher, 'GET')).toMatchObject(denied)
    expect(await call(reader, 'GET')).toMatchObject(denied)
    expect(await call(publisher, 'DELETE')).toMatchObject(denied)
    expect(await finish(state)).toMatchObject({ status: 200, body: { connected: true, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } } })
    expect((await call(owner, 'GET')).body).toEqual({ connected: true, revoked: false, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } })
    await access('invite', publisher.email)
    await access('accept-invitation', undefined, publisher)
    expect((await call(publisher, 'GET')).body.connected).toBe(true)
    expect((await call(owner, 'DELETE')).status).toBe(204)
    expect(await call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    expect(await call(publisher, 'DELETE')).toMatchObject(denied)
  })

  it('hands Slack’s answer on to the app and exchanges nothing until the owner finishes it from their own session', async () => {
    const { call, start, answered, finish, slack, stored, advance, db } = await world('named')
    // A state nobody started is answered with the page that says nothing was connected, and nothing is exchanged.
    expect((await answered('1', 'made-up')).status).toBe(400)
    expect(slack.calls).toEqual([])
    const { state, url } = await start()
    // One fixed path serves every link: the link travels in the state, and the code is spent only at the finish.
    expect(url.searchParams.get('redirect_uri')).toBe('https://share.example/slack/callback')
    expect(state).toMatch(new RegExp(`^${ID}\\.[0-9a-f-]{36}$`))
    const back = await answered('1.2.3', state)
    expect(back.status).toBe(302)
    expect(back.headers.get('location')).toBe(`https://app.example/#slack-finish=1&link=${ID}&code=1.2.3&state=${state}`)
    expect(back.headers.get('cache-control')).toBe('no-store')
    const trailed = await answered('1.2.3', state, { APP_ORIGIN: 'https://app.example/' })
    expect(trailed.headers.get('location')).toBe(`https://app.example/#slack-finish=1&link=${ID}&code=1.2.3&state=${state}`)
    expect(await call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    expect(slack.calls).toEqual([])
    expect(await stored()).toBeUndefined()
    // Nobody signed in, another account, or the state of another link: nothing is exchanged.
    expect(await call(null, 'POST', SLACK, finishFor(state))).toMatchObject(gone)
    expect(await call(reader, 'POST', SLACK, finishFor(state))).toMatchObject({ status: 403 })
    expect(await call({ ...owner, hd: 'elsewhere.org' }, 'POST', SLACK, finishFor(state))).toMatchObject(gone)
    expect(await call(owner, 'POST', `/s/${OTHER}/slack`, finishFor(state))).toMatchObject({ status: 404 })
    expect(await finish('abcdefghijklmnop.00000000-0000-0000-0000-000000000000')).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(await call(owner, 'POST', SLACK, { action: 'finish', code: '', state })).toMatchObject({ status: 400, body: { error: 'word' } })
    expect(slack.calls).toEqual([])
    // The owner, from their own session, with the state they started: now, and only now, is the code spent.
    const done = await finish(state)
    expect(done.body).toEqual({ connected: true, workspace: { id: 'T-ACME', name: 'Acme', at: MADE } })
    expect(slack.calls).toEqual(['install:1.2.3:https://share.example/slack/callback:xoxb-fake-token', 'lookup:token:ana@example.org'])
    // The approver is the account holding the owner's address in that workspace; the installation is kept with its own id.
    const kept = await stored()
    expect(kept).toMatchObject({ teamId: 'T-ACME', token: TOKEN, scopes: ['chat:write', 'users:read', 'users:read.email'], by: owner.uid, at: MADE })
    expect(kept?.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(JSON.stringify(done.body)).not.toContain(TOKEN)
    expect(((await db.collection('shares').doc(ID).get()).data?.() ?? {}).slackPending).toBeUndefined()
    // The state is spent, and one that ran out is refused: a connect is finished within ten minutes or begun again.
    expect(await finish(state, owner, 'again')).toMatchObject({ status: 409, body: { error: 'none' } })
    const late = await start()
    advance(11)
    expect((await answered('late', late.state)).status).toBe(400)
    expect(await finish(late.state)).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(slack.calls).toHaveLength(2)
  })

  it('keeps no workspace whose approver does not hold the owner’s own address, however it was approved', async () => {
    const { start, answered, finish, slack, stored } = await world('named')
    const people = slack.people
    const refuse = async (prepare: () => void, code = '1.2.3') => {
      prepare()
      const { state } = await start()
      expect((await answered(code, state)).status).toBe(302)
      expect(await finish(state, owner, code)).toMatchObject({ status: 409, body: { error: 'slack-owner' } })
      expect(await stored()).toBeUndefined()
    }
    // Another account approved the install: a workspace an admin was talked into is not the owner's.
    await refuse(() => { slack.behaviour.approver = 'USOMEONE1' })
    // The owner's address is held by someone else there, or by nobody, or by a guest: none of them is the owner as a full member.
    await refuse(() => { people.set(owner.email, { ...member('UANA0001', 'zed@example.org') }) }, 'a')
    await refuse(() => { people.delete(owner.email) }, 'b')
    await refuse(() => { people.set(owner.email, { ...member('UANA0001', owner.email), is_restricted: true }) }, 'c')
    await refuse(() => { people.set(owner.email, { ...member('UANA0001', owner.email), team_id: 'T-OTHER' }) }, 'd')
    // A code Slack refuses, or one that names no approver, connects nothing, says Slack refused it, and spends the waiting state.
    slack.behaviour.install = 'invalid'
    const refused = await start()
    expect((await answered('1.2.3', refused.state)).status).toBe(302)
    expect(await finish(refused.state)).toMatchObject({ status: 400, body: { error: 'slack-refused' } })
    expect(await stored()).toBeUndefined()
    slack.behaviour.install = 'ok'
    expect(await finish(refused.state, owner, 'retry')).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(slack.sent()).toEqual([])
  })

  it('reports rate limits, missing scopes, and outages accurately during finish without storing a token or leaking provider data', async () => {
    const { start, answered, finish, slack, stored } = await world('named')
    const cases = [
      ['limited', 429, 'slack-limited'],
      ['failed', 409, 'slack-scope'],
      ['throw', 503, 'unknown'],
      ['revoked', 503, 'unknown'],
      ['unmapped', 409, 'slack-owner'],
    ] as const
    for (const [lookup, status, error] of cases) {
      slack.behaviour.lookup = lookup
      const { state } = await start()
      expect((await answered('code-' + lookup, state)).status).toBe(302)
      const result = await finish(state, owner, 'code-' + lookup)
      expect(result, lookup).toMatchObject({ status, body: { error } })
      expect(result.text, lookup).not.toMatch(/xoxb|missing_scope|socket hang up/)
      expect(await stored(), lookup).toBeUndefined()
      // Refused finishes still spend the pending state so replay is refused.
      expect(await finish(state, owner, 'retry-' + lookup), lookup).toMatchObject({ status: 409, body: { error: 'none' } })
    }
    slack.behaviour.lookup = 'ok'
    expect(slack.sent()).toEqual([])
  })

  it('claims a pending connect atomically, spends it on slack-owner refusal, and checks expectedTeamId when given or reconnecting a revoked link', async () => {
    const { call, start, answered, finish, connected, slack, stored, notify, readers, ask } = await world('named')
    await readers(reader, peer)
    await ask(1, [reader.email])
    // Two concurrent finishes: only one exchanges the code; the second gets 409 none without calling Slack.
    const racing = await start()
    expect((await answered('1.2.3', racing.state)).status).toBe(302)
    const gateInstall = gate()
    let inInstall = false
    slack.hooks.install = async () => {
      inInstall = true
      await gateInstall.shut
    }
    const first = finish(racing.state)
    await until(() => inInstall)
    expect(await finish(racing.state, owner, 'other')).toMatchObject({ status: 409, body: { error: 'none' } })
    gateInstall.open()
    expect((await first).status).toBe(200)
    expect(slack.calls.filter((one) => one.startsWith('install:'))).toHaveLength(1)
    slack.hooks.install = undefined

    // Explicit expectedTeamId refuses a different workspace and spends the waiting state.
    expect((await call(owner, 'DELETE')).status).toBe(204)
    const explicit = await call(owner, 'POST', SLACK, { action: 'connect', teamId: 'T-EXPECTED' })
    expect(explicit.status).toBe(200)
    const explicitState = new URL(explicit.body.url).searchParams.get('state')!
    expect((await answered('code-a', explicitState)).status).toBe(302)
    expect(await finish(explicitState, owner, 'code-a')).toMatchObject({ status: 409, body: { error: 'slack-team' } })
    expect(await stored()).toBeUndefined()
    expect(await finish(explicitState, owner, 'code-b')).toMatchObject({ status: 409, body: { error: 'none' } })

    // Reconnecting a revoked link pins expectedTeamId to that revoked workspace until the owner disconnects first.
    await connected()
    slack.people.set(reader.email, BEN)
    slack.behaviour.lookup = 'revoked'
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-revoked' } })
    slack.behaviour.lookup = 'ok'
    slack.behaviour.team = 'T-OTHER'
    slack.people.set(owner.email, { ...member('UANA0001', owner.email), team_id: 'T-OTHER' })
    const reconnect = await start()
    expect((await answered('code-c', reconnect.state)).status).toBe(302)
    expect(await finish(reconnect.state, owner, 'code-c')).toMatchObject({ status: 409, body: { error: 'slack-team' } })
    expect((await stored())?.teamId).toBe('T-ACME')
    expect((await stored())?.revoked).toBe(true)
  })

  it('refuses a finish whose link changed hands while Slack was exchanging the code', async () => {
    const { start, answered, finish, access, readers, slack, stored, db } = await world('named')
    await readers(publisher)
    const { state } = await start()
    expect((await answered('1.2.3', state)).status).toBe(302)
    const waiting = gate()
    let inInstall = false
    slack.hooks.install = async () => {
      inInstall = true
      await waiting.shut
    }
    const finishing = finish(state)
    await until(() => inInstall)
    expect((await access('offer', publisher.email)).status).toBe(200)
    expect((await access('accept-ownership', undefined, publisher)).status).toBe(200)
    expect(((await db.collection('shares').doc(ID).get()).data?.() ?? {}).slackPending).toBeUndefined()
    waiting.open()
    expect(await finishing).toMatchObject({ status: 403, body: { error: 'word' } })
    expect(await stored()).toBeUndefined()
  })

  it('ignores malformed callbacks and limits each link independently behind the same proxy', async () => {
    const { start, answered, slack, finish } = await world('named')
    const { state } = await start()
    const window = minuteWindow(() => NOW)
    const limit = vi.fn(async ({ key, max = 20 }: { key: string; max?: number }) => ({ success: window.limit({ key, max }) }))
    const over = { UPLOADS: { limit } }
    expect((await answered('1', 'bad', over)).status).toBe(400)
    expect((await answered('', state, over)).status).toBe(400)
    expect(limit).not.toHaveBeenCalled()
    for (let i = 0; i < 21; i++) expect((await answered('1', state.replace(ID, OTHER), over)).status).toBe(400)
    expect(limit).toHaveBeenCalledWith({ key: `slack-callback:${OTHER}`, max: 20 })
    expect(slack.calls).toEqual([])
    for (let i = 0; i < 20; i++) expect((await answered('1.2.3', state, over)).status).toBe(302)
    expect((await answered('1.2.3', state, over)).status).toBe(400)
    expect((await finish(state)).status).toBe(200)
    expect(slack.calls).toHaveLength(2)
  })

  it('connects nothing on a link that stopped since, and a connect survives a publish', async () => {
    const { start, answered, finish, publish, stored, slack, call } = await world('named')
    const { state } = await start()
    // The link is stopped and made again under the id before the owner finishes: the new one has no connect waiting.
    expect((await call(owner, 'DELETE', LINK, undefined, { SLACK_NOTIFY: false })).status).toBe(204)
    expect((await publish()).status).toBe(201)
    expect((await answered('1.2.3', state)).status).toBe(400)
    expect(await finish(state)).toMatchObject({ status: 409, body: { error: 'none' } })
    expect(await stored()).toBeUndefined()
    expect(slack.calls).toEqual([])
    // A publish while a connect waits keeps the waiting state: the owner can still finish.
    const waiting = await start()
    expect((await publish({ ...diagram, nodes: [...diagram.nodes, { id: 'b', name: 'Orders', type: 'database', props: {} }] }, owner, 1)).status).toBe(200)
    expect((await answered('1.2.3', waiting.state)).status).toBe(302)
    expect((await finish(waiting.state)).status).toBe(200)
  })
})

describe('an installation is the owner’s alone', () => {
  it('goes with the owner when the link changes hands, so the new owner connects a workspace of their own and the old one withdraws nothing', async () => {
    const { connected, access, call, stored, ask, notify, readers, slack } = await world('named')
    await readers(reader, peer, publisher)
    await ask(1, [reader.email])
    await connected()
    expect((await stored())?.by).toBe(owner.uid)
    // The ownership is offered and taken: the grant and any connect waiting go in the same transaction.
    expect((await access('offer', publisher.email)).status).toBe(200)
    expect((await access('accept-ownership', undefined, publisher)).status).toBe(200)
    expect(await stored()).toBeUndefined()
    expect(await call(publisher, 'GET')).toEqual({ status: 200, body: { connected: false, revoked: false }, text: expect.any(String), headers: expect.anything() })
    expect(await call(owner, 'GET')).toMatchObject({ status: 403 })
    expect(await call(owner, 'DELETE')).toMatchObject(denied)
    expect(await notify(reader.email, publisher)).toMatchObject({ status: 409, body: { error: 'slack-none' } })
    expect(slack.sent()).toEqual([])
    // The new owner connects their own workspace, and tells from it alone.
    slack.people.set(publisher.email, member('UDAN00001', publisher.email))
    slack.behaviour.approver = 'UDAN00001'
    expect((await connected(publisher)).connected).toBe(true)
    expect((await stored())?.by).toBe(publisher.uid)
    slack.people.set(reader.email, BEN)
    expect((await notify(reader.email, publisher)).body).toEqual({ state: 'sent' })
  })

  it('clears both the installation and any pending connect when an operator moves the link', async () => {
    const { connected, start, records, db, call, stored } = await world('named')
    await connected()
    await start()
    const current = (await records.get(ID))!
    expect(current.slack?.by).toBe(owner.uid)
    expect(((await db.collection('shares').doc(ID).get()).data?.() ?? {}).slackPending).toBeDefined()
    const moved = await records.changeAccess(ID, current, (link) => moveByOperator(link, owner.uid, { uid: publisher.uid, email: publisher.email }, NOW))
    expect(moved).toMatchObject({ ok: true, ownerUid: publisher.uid })
    expect(await stored()).toBeUndefined()
    expect(((await db.collection('shares').doc(ID).get()).data?.() ?? {}).slackPending).toBeUndefined()
    expect((await call(publisher, 'GET')).body).toEqual({ connected: false, revoked: false })
  })

  it('refuses an installation left by an earlier owner, and shows no workspace of theirs', async () => {
    const { connected, db, call, notify, readers, ask, slack, stored } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    // Written as an earlier owner's would be read: by an account that no longer owns the link.
    await db.runTransaction(async (tx) => tx.update(db.collection('shares').doc(ID), { slack: JSON.stringify({ ...((await stored())!), by: 'someone-else' }) }))
    expect(await call(owner, 'GET')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-none' } })
    expect(slack.sent()).toEqual([])
  })
})

describe('telling a reviewer in Slack', () => {
  it('sends one private message with the exact version link, once, and leaves the review open for the decision in Sruja', async () => {
    const { ask, readers, connected, notify, slack, review, call, state } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    expect(slack.sent()).toEqual([])
    expect(await notify(reader.email)).toMatchObject({ status: 200, body: { state: 'sent' } })
    // The owner's own address is looked up once at the finish; the reviewer's at the notice.
    expect(slack.looked()).toEqual(['lookup:token:ana@example.org', `lookup:token:${reader.email}`])
    expect(slack.sent()).toEqual([`post:token:UBEN0001:${messageFor(1)}`])
    expect(await review()).toMatchObject({ outcome: 'waiting', reviewers: [{ by: reader.email, notified: { state: 'sent', at: MADE }, decision: null }, { by: peer.email, decision: null }] })
    expect(await notify(' Ben@Example.org ')).toMatchObject({ status: 200, body: { state: 'sent', duplicate: true } })
    expect(slack.sent()).toHaveLength(1)
    expect((await review(1, reader)).reviewers[0]).not.toHaveProperty('notified')
    expect(JSON.stringify(await review())).not.toContain(TOKEN)
    const decided = await call(reader, 'POST', LINK + '/review', { action: 'approve', linkMadeAt: MADE, version: 1, reason: '' }, { SLACK_NOTIFY: false })
    expect(decided.body.outcome).toBe('waiting')
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'reviewer-decided' } })
    expect((await state()).approved).toBeNull()
    expect(slack.sent()).toHaveLength(1)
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
    expect(slack.looked()).toHaveLength(1)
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
    expect(await notify(reader.email, reader)).toMatchObject(denied)
    expect(await notify(reader.email, colleague)).toMatchObject({ status: 403 })
    expect(await notify(reader.email, { ...publisher, hd: 'elsewhere.org' })).toMatchObject({ status: 404 })
    expect(slack.looked()).toHaveLength(1)
    expect((await replace(peer.email, colleague.email)).status).toBe(200)
    expect(await notify(peer.email)).toMatchObject({ status: 409, body: { error: 'reviewer-gone' } })
    expect((await notify(colleague.email)).body).toEqual({ state: 'sent' })
    await access('remove-reader', colleague.email)
    expect((await review()).reviewers.map((one) => one.by)).toEqual([reader.email, colleague.email])
    expect(await notify(colleague.email)).toMatchObject({ status: 409, body: { error: 'reviewer-shut-out' } })
    expect(slack.sent()).toHaveLength(1)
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
    // Slack must say which workspace the user is of: an answer that does not is not trusted.
    const { team_id: _unsaid, ...unsaid } = BEN
    await refuse(unsaid, 'slack-team')
    await refuse({ ...BEN, profile: { email: 'zed@example.org' } }, 'slack-unmapped')
    await refuse({ ...BEN, real_name: reader.email, profile: {} }, 'slack-unmapped')
    people.delete(reader.email)
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-unmapped' } })
    expect(slack.sent()).toEqual([])
    expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    // A reviewer Slack writes with an organisation id is stood for like a member.
    people.set(reader.email, { ...BEN, id: 'WBEN0001' })
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.sent()).toEqual([`post:token:WBEN0001:${messageFor(1)}`])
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
    await connected()
    slack.behaviour.lookup = 'revoked'
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-revoked' } })
    slack.behaviour.lookup = 'ok'
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    // Two attempts: the one Slack refused, and the one that went.
    expect(slack.sent()).toHaveLength(2)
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
    expect(slack.sent()).toHaveLength(3)
    slack.behaviour.post = 'uncertain'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain' })
    expect((await review()).reviewers[1]?.notified?.state).toBe('uncertain')
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    slack.behaviour.post = 'throw'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    slack.behaviour.post = 'ok'
    expect((await notify(peer.email)).body).toEqual({ state: 'uncertain', duplicate: true })
    expect(slack.sent()).toHaveLength(4)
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
    expect(slack.sent()).toHaveLength(1)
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
    expect(slack.sent()).toHaveLength(2)
    expect((await notify(reader.email)).body).toEqual({ state: 'sent', duplicate: true })
    expect((await publish({ ...diagram, nodes: [...diagram.nodes, { id: 'b', name: 'Orders', type: 'database', props: {} }] }, owner, 1)).status).toBe(200)
    expect((await call(owner, 'GET')).body.connected).toBe(true)
    await ask(2, [reader.email])
    expect((await notify(reader.email, owner, 2)).body).toEqual({ state: 'sent' })
    expect(slack.sent().at(-1)).toBe(`post:token:UBEN0001:${messageFor(2)}`)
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
    expect(await open.notify('zed@elsewhere.org')).toMatchObject({ status: 409, body: { error: 'reviewer-gone' } })
    expect(open.slack.looked()).toEqual(['lookup:token:ana@example.org', `lookup:token:${colleague.email}`])
  })

  it('tells nobody from an installation granted without the companion scope, until the owner connects again with it', async () => {
    const { ask, readers, connected, notify, slack, call, review } = await world('named')
    await readers(reader, peer)
    await ask()
    slack.people.set(reader.email, BEN)
    slack.behaviour.scopes = 'chat:write,users:read.email'
    expect((await connected()).connected).toBe(true)
    expect((await call(owner, 'GET')).body.connected).toBe(true)
    expect(await notify(reader.email)).toMatchObject({ status: 409, body: { error: 'slack-scope' } })
    expect(slack.sent()).toEqual([])
    expect((await review()).reviewers[0]).not.toHaveProperty('notified')
    slack.behaviour.scopes = ALL
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.sent()).toHaveLength(1)
  })

  it('stops a notice whose ground changed while Slack was finding the person', async () => {
    const cases = [
      ['the workspace is disconnected', async () => (await w.call(owner, 'DELETE')).status, 204],
      ['the workspace is disconnected and reconnected', async () => {
        expect((await w.call(owner, 'DELETE')).status).toBe(204)
        await w.connected()
        return 200
      }, 200],
      ['the link changes owner', async () => {
        expect((await w.access('offer', publisher.email)).status).toBe(200)
        return (await w.access('accept-ownership', undefined, publisher)).status
      }, 200],
      ['the reader is taken off the link', async () => (await w.access('remove-reader', reader.email)).status, 200],
      ['the reviewer is replaced', async () => (await w.replace(reader.email, colleague.email)).status, 200],
      ['the reviewer decides', async () => (await w.call(reader, 'POST', LINK + '/review', { action: 'approve', linkMadeAt: MADE, version: 1, reason: '' }, { SLACK_NOTIFY: false })).status, 200],
    ] as const
    let w!: Awaited<ReturnType<typeof world>>
    for (const [what, change, status] of cases) {
      w = await world('named')
      await w.readers(reader, peer, colleague, publisher)
      await w.ask()
      await w.connected()
      w.slack.people.set(reader.email, BEN)
      w.slack.people.set(colleague.email, member('UEVE0001', colleague.email))
      // Slack's lookup waits while the link changes under it; the reconnect's own owner lookup goes through.
      const slow = gate()
      let inLookup = false
      w.slack.hooks.lookup = async (token, email) => {
        if (token !== TOKEN || email !== reader.email) return
        inLookup = true
        await slow.shut
      }
      const notice = w.notify(reader.email)
      await until(() => inLookup)
      expect(await change(), what).toBe(status)
      slow.open()
      expect(await notice, what).toMatchObject({ status: 409, body: { error: 'slack-withdrawn' } })
      expect(w.slack.sent(), what).toEqual([])
      expect((await w.review(1, what === 'the link changes owner' ? publisher : owner)).reviewers[0]).not.toHaveProperty('notified')
    }
  })

  it('deduplicates notices when disconnecting, connecting another workspace, and reconnecting to the first', async () => {
    const { ask, readers, connected, notify, slack, call, review, replace } = await world('named')
    await readers(reader, peer, colleague)
    await ask()
    slack.people.set(reader.email, BEN)
    slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })

    // Switch to workspace T-OTHER: Ben has not been told there yet, so that notice sends.
    expect((await call(owner, 'DELETE')).status).toBe(204)
    slack.behaviour.team = 'T-OTHER'
    slack.behaviour.tokens = 'xoxb-fake-token,xoxb-other-token'
    slack.people.set(owner.email, { ...member('UANA0001', owner.email), team_id: 'T-OTHER' })
    slack.people.set(reader.email, { ...BEN, team_id: 'T-OTHER' })
    await connected()
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })

    // Switch back to T-ACME: Ben was already told in T-ACME for generation 0, so nothing is sent again.
    expect((await call(owner, 'DELETE')).status).toBe(204)
    slack.behaviour.team = 'T-ACME'
    slack.behaviour.tokens = 'xoxb-fake-token,xoxb-other-token,xoxb-acme-again'
    slack.people.set(owner.email, member('UANA0001', owner.email))
    slack.people.set(reader.email, BEN)
    await connected()
    expect((await review()).reviewers[0]?.notified?.state).toBe('sent')
    expect((await notify(reader.email)).body).toEqual({ state: 'sent', duplicate: true })
    expect(slack.sent()).toHaveLength(2)

    // Replacing and putting Ben back starts generation 1 in T-ACME, which is told once.
    expect((await replace(reader.email, colleague.email)).status).toBe(200)
    expect((await replace(colleague.email, reader.email)).status).toBe(200)
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.sent()).toHaveLength(3)
  })

  it('ignores settlement and revocation that do not match the exact claim, generation, installation and workspace', async () => {
    const { ask, readers, connected, records, db, stored } = await world('named')
    await readers(reader, peer)
    await ask()
    await connected()
    const link = (await records.get(ID))!
    const current = (await stored())!
    const doc = db.collection(`shares/${ID}/reviews`).doc('1')
    const before = JSON.parse(String((await doc.get()).data?.()?.review)) as StoredReview
    const entry = { claimId: 'c1', slackId: current.id, teamId: 'T-ACME', generation: 1, state: 'pending' as const, at: MADE, by: owner.uid }
    await db.runTransaction(async (tx) => tx.update(doc, { review: JSON.stringify({ ...before, notified: { [reader.email]: entry }, notifiedByWorkspace: { [noticeHistoryKey('T-ACME', 1, reader.email)]: entry } }) }))

    // Wrong claimId, generation, slackId or teamId: pending entry stays untouched.
    await records.settleSlackNotice(ID, link, 1, reader.email, { claimId: 'wrong', slackId: current.id, teamId: 'T-ACME', generation: 1 }, { state: 'failed' })
    await records.settleSlackNotice(ID, link, 1, reader.email, { claimId: 'c1', slackId: current.id, teamId: 'T-ACME', generation: 0 }, { state: 'failed' })
    await records.settleSlackNotice(ID, link, 1, reader.email, { claimId: 'c1', slackId: 'other-install', teamId: 'T-ACME', generation: 1 }, { state: 'failed' })
    await records.settleSlackNotice(ID, link, 1, reader.email, { claimId: 'c1', slackId: current.id, teamId: 'T-OTHER', generation: 1 }, { state: 'failed' })
    expect((JSON.parse(String((await doc.get()).data?.()?.review)) as StoredReview).notified?.[reader.email]?.state).toBe('pending')

    // Wrong slackId or teamId on revoke: installation stays active.
    await records.revokeSlack(ID, link, 'other-install', 'T-ACME')
    await records.revokeSlack(ID, link, current.id, 'T-OTHER')
    expect((await stored())?.revoked).toBeUndefined()

    // Exact match settles and revokes.
    await records.settleSlackNotice(ID, link, 1, reader.email, { claimId: 'c1', slackId: current.id, teamId: 'T-ACME', generation: 1 }, { state: 'sent', ts: '1' })
    expect((JSON.parse(String((await doc.get()).data?.()?.review)) as StoredReview).notified?.[reader.email]?.state).toBe('sent')
    await records.revokeSlack(ID, link, current.id, 'T-ACME')
    expect((await stored())?.revoked).toBe(true)
  })

  it('settles a late result on its own claim alone, so a new assignment is neither marked nor sent twice', async () => {
    const { ask, readers, connected, notify, slack, replace, review } = await world('named')
    await readers(reader, peer, colleague)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    slack.people.set(colleague.email, member('UEVE0001', colleague.email))
    // The first notice is already on its way to Slack when the reviewer is replaced and put back.
    const first = gate()
    let posts = 0
    slack.hooks.post = async () => {
      posts += 1
      if (posts === 1) await first.shut
    }
    slack.behaviour.post = 'failed'
    const one = notify(reader.email)
    await until(() => posts === 1)
    expect((await replace(reader.email, colleague.email)).status).toBe(200)
    expect((await replace(colleague.email, reader.email)).status).toBe(200)
    // The new assignment is a new claim, under its own id.
    slack.behaviour.post = 'ok'
    const two = notify(reader.email)
    expect((await two).body).toEqual({ state: 'sent' })
    // The first notice fails late: its failure settles nothing of the second.
    first.open()
    expect((await one)).toMatchObject({ status: 502, body: { error: 'slack-refused' } })
    expect((await review()).reviewers[0]?.notified?.state).toBe('sent')
    expect((await notify(reader.email)).body).toEqual({ state: 'sent', duplicate: true })
    expect(posts).toBe(2)
    expect(slack.sent()).toHaveLength(2)
  })

  it('does not let a failure of an old token revoke a later installation', async () => {
    const { ask, readers, connected, notify, slack, call } = await world('named')
    const behaviour = slack.behaviour
    await readers(reader, peer)
    await ask()
    await connected()
    slack.people.set(reader.email, BEN)
    const slow = gate()
    let inLookup = false
    // Only the old token's lookup waits; the new installation's own lookup at its finish goes through.
    slack.hooks.lookup = async (token) => {
      if (token !== TOKEN || inLookup) return
      inLookup = true
      await slow.shut
    }
    slack.behaviour.lookup = 'revoked'
    const old = notify(reader.email)
    await until(() => inLookup)
    // The owner disconnects and connects another workspace while the old token's lookup is out.
    expect((await call(owner, 'DELETE')).status).toBe(204)
    behaviour.tokens = 'xoxb-fake-token,xoxb-new-token'
    behaviour.team = 'T-OTHER'
    // The owner is a member of the new workspace too, which is what lets them connect it.
    slack.people.set(owner.email, { ...member('UANA0001', owner.email), team_id: 'T-OTHER' })
    slack.behaviour.lookup = 'ok'
    await connected()
    expect((await call(owner, 'GET')).body).toMatchObject({ connected: true, workspace: { id: 'T-OTHER' } })
    slow.open()
    expect(await old).toMatchObject({ status: 409, body: { error: 'slack-revoked' } })
    // The new workspace stands, and tells.
    expect((await call(owner, 'GET')).body).toMatchObject({ connected: true, revoked: false, workspace: { id: 'T-OTHER' } })
    slack.people.set(reader.email, { ...BEN, team_id: 'T-OTHER' })
    expect((await notify(reader.email)).body).toEqual({ state: 'sent' })
    expect(slack.sent()).toEqual([`post:xoxb-new-token:UBEN0001:${messageFor(1)}`])
  })
})
