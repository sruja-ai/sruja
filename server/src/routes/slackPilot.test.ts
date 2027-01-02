import { chatReviews, chatScope, type reviewCard, type ChatProvider } from '../chatReviews.ts'
import { createHmac } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { aFakeDb } from '../../test/shareDb.ts'
import { cardDrawer, type CardDrawer } from '../card/drawer.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { slackPilot } from '../slackPilot.ts'
import { slackProvider, type SlackInstall, type SlackProvider } from '../slackProvider.ts'
import { SLACK_SCOPES } from '../slackRules.ts'
import { slackWorkspaces } from '../slackWorkspaces.ts'
import { slackInteractions } from '../slackInteractions.ts'
import { slackEvents } from '../slackEvents.ts'

const first = 'abcdefghijklmnop'
const next = 'qrstuvwxyz012345'
const settings = { appId: 'ATEST', pairs: 'example.org=TTEST,elsewhere.org=TOTHER', key: btoa('x'.repeat(32)) }
const token = 'xoxb-test-only'
const secret = 'test-signing-secret'
const domain = 'example.org'
const use = { action: 'use-workspace' }
const diagram = { version: 1, layout: { shop: { x: 0, y: 0, w: 200, h: 80 } }, nodes: [{ id: 'shop', name: 'Checkout', type: 'service' }], edges: [] }

async function pilot(interactive = false, previews = false, card?: CardDrawer) {
  const db = aFakeDb()
  let now = Date.UTC(2027, 0, 1)
  const made = new Date(now).toISOString()
  const clock = () => new Date(now)
  const workspaces = slackWorkspaces(db, { ...settings, previews }, clock)
  const grant = db.collection('slackWorkspaces').doc('ATEST-TTEST')
  const install: SlackInstall = { teamId: 'TTEST', teamName: 'Acme', scopes: [...SLACK_SCOPES, ...(previews ? ['files:write'] : [])], token, authedUserId: 'UANA' }
  const provider: SlackProvider = {
    authorizeUrl: (_, state) => 'https://slack.com/oauth/v2/authorize?state=' + state,
    install: vi.fn(async () => install),
    lookupByEmail: async (value, email) => {
      expect(value).toBe(token)
      return { ok: true, user: { id: email.startsWith('ana@') ? 'UANA' : 'UBEN', team_id: 'TTEST', profile: { email } } }
    },
    openModal: vi.fn(async () => true),
    postDirect: vi.fn(async () => ({ ok: true as const, ts: '1' })),
  }
  const env: Env = {
    RECORDS: shareRecords(db, clock, workspaces), SLACK: provider, SLACK_EVENTS: slackEvents(workspaces, secret),
    SLACK_CALLBACK_ORIGIN: 'https://share.example', REVIEW_WRITES: true, SLACK_NOTIFY: true, CARD: card ?? cardDrawer(),
    clientAddress: () => '192.0.2.1', SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  const verifyAccount = vi.fn(async (_uid: string, _email: string) => true)
  if (interactive) env.SLACK_INTERACTIONS = slackInteractions(db, workspaces, provider, secret, verifyAccount, clock)
  async function interact(payload: object, tamper = false, offset = 0) {
    const timestamp = Math.floor(now / 1000) + offset
    const body = new URLSearchParams({ payload: JSON.stringify({
      api_app_id: 'ATEST', team: { id: 'TTEST' }, user: { id: 'UBEN' }, ...payload,
    }) }).toString()
    const tag = createHmac('sha256', secret).update('v0:' + timestamp + ':' + body).digest('hex')
    const response = await answer(new Request('https://share.example/slack/interactions', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(timestamp), 'x-slack-signature': 'v0=' + tag },
      body: tamper ? body + ' ' : body,
    }), env, () => now)
    const text = await response.text()
    expect(text).not.toContain(token)
    return { status: response.status, text }
  }
  async function call(uid: string, id: string, body?: unknown, path = '/slack', method = body ? 'POST' : 'GET', hd = domain, personal = hd === 'gmail.com') {
    const request = new Request('https://share.example/s/' + id + path, {
      method, headers: { Authorization: 'Bearer ' + uid, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const who = { uid, email: uid + '@' + hd, emailVerified: true, ...(personal ? { personalGoogle: true } : { hd }), authTime: now / 1000, signInProvider: 'google.com' }
    const res = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await res.text()
    expect(text).not.toContain(token)
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (uid: string, id: string, hd = domain) => call(uid, id, { title: 'Checkout', diagram, days: 90, audience: 'workspace' }, '', 'PUT', hd)
  expect((await publish('ana', first)).status).toBe(201)
  expect((await publish('ben', next)).status).toBe(201)
  const connect = async () => {
    const start = await call('ana', first, { action: 'connect' })
    const params = new URL(start.body.url).searchParams
    expect(params.get('team')).toBe('TTEST')
    return call('ana', first, { action: 'finish', code: '1.2.3', state: params.get('state') })
  }
  function event(event: object, extra = {}, offset = 0, tamper = false) {
    const time = now / 1000 + offset
    const body = JSON.stringify({ type: 'event_callback', api_app_id: 'ATEST', team_id: 'TTEST', event_time: time, event, ...extra })
    const tag = createHmac('sha256', secret).update('v0:' + time + ':' + body).digest('hex')
    return answer(new Request('https://share.example/slack/events', {
      method: 'POST', headers: { 'x-slack-request-timestamp': String(time), 'x-slack-signature': 'v0=' + tag },
      body: tamper ? body + ' ' : body,
    }), env, () => now)
  }
  const uninstall = () => event({ type: 'app_uninstalled' })
  return { db, clock, call, interact, verifyAccount, env, records: env.RECORDS!, connect, publish, provider, install, grant, event, uninstall, made, tick: (ms = 2000) => { now += ms } }
}

it('requires an unambiguous invitation, HTTPS and separate credentials', () => {
  const db = aFakeDb()
  expect(slackPilot(db, {})).toBeUndefined()
  const config = { SLACK_NOTIFY: 'true', SLACK_APP_ID: settings.appId, SLACK_CALLBACK_ORIGIN: 'https://share.example',
    SLACK_TOKEN_KEY: settings.key, SLACK_PILOT_WORKSPACES: settings.pairs, SLACK_SIGNING_SECRET: secret }
  expect(slackPilot(db, config)?.workspaces.app).toBe(settings.appId)
  for (const key of Object.keys(config).filter(k => k !== 'SLACK_NOTIFY')) expect(() => slackPilot(db, { ...config, [key]: '' })).toThrow()
  for (const pairs of ['*=TTEST', 'example.org=TTEST,abc.org=TTEST', 'example.org=TTEST,example.org=TOTHER']) {
    expect(() => slackWorkspaces(db, { ...settings, pairs })).toThrow()
  }
})

it('rejects a workspace not invited, a different Slack team and unexpected scopes', async () => {
  const { call, connect, publish, grant, install } = await pilot()
  const other = 'ab1234567890abcd'
  expect((await publish('cat', other, 'outside.org')).status).toBe(201)
  expect((await call('cat', other, undefined, '/slack', 'GET', 'outside.org')).status).toBe(404)
  expect((await call('ana', first, { action: 'connect', teamId: 'TOTHER' })).status).toBe(409)
  install.teamId = 'TOTHER'
  expect((await connect()).body.error).toBe('slack-team')
  install.teamId = 'TTEST'
  install.scopes.push('channels:read')
  expect((await connect()).body.error).toBe('slack-scope')
  expect((await grant.get()).exists).toBe(false)
})

it('refuses an OAuth response belonging to another Slack app', async () => {
  const provider = slackProvider({ clientId: '1', clientSecret: '2', appId: 'ATEST' }, async () => Response.json({
    ok: true, app_id: 'AOTHER', access_token: token, team: { id: 'TTEST', name: 'Acme' }, authed_user: { id: 'UANA' },
  }))
  expect(await provider.install('1', 'https://share.example/slack/callback')).toEqual({ ok: false, reason: 'invalid' })
})

it('reuses an encrypted grant only for a verified full member who owns the second link', async () => {
  const { call, connect, grant, provider, tick } = await pilot()
  expect((await connect()).status).toBe(200)
  const data = (await grant.get()).data?.()
  expect(data?.ciphertext).toEqual(expect.any(String))
  expect(JSON.stringify(data)).not.toContain(token)
  expect((await call('ben', next)).body).toMatchObject({ connected: false, available: 'Acme' })
  expect((await call('ana', next, use)).status).toBe(403)
  const lookup = provider.lookupByEmail
  provider.lookupByEmail = async (_, email) => ({ ok: true, user: { id: 'UBEN', team_id: 'TTEST', profile: { email }, is_restricted: true } })
  expect((await call('ben', next, use)).body.error).toBe('slack-owner')
  provider.lookupByEmail = lookup
  expect((await call('ben', next, use)).body.connected).toBe(true)
  expect((await call('ana', first, undefined, '/slack', 'DELETE')).status).toBe(204)
  expect((await call('ben', next)).body.connected).toBe(true)
  expect(provider.install).toHaveBeenCalledTimes(1)
  expect(provider.postDirect).not.toHaveBeenCalled()
  tick(30 * 86400_000)
  expect((await call('ben', next)).body).toEqual({ connected: false, revoked: true })
})

it('a disconnect during member lookup cancels reuse', async () => {
  const { call, connect, provider } = await pilot()
  await connect()
  const lookup = provider.lookupByEmail
  provider.lookupByEmail = async (value, email) => {
    await call('ben', next, undefined, '/slack', 'DELETE')
    return lookup(value, email)
  }
  expect((await call('ben', next, use)).body.error).toBe('slack-withdrawn')
  expect((await call('ben', next)).body.connected).toBe(false)
})

it('checks the signature, freshness and app before revoking, and ignores user token events', async () => {
  const { call, connect, event, grant } = await pilot()
  await connect()
  const remove = { type: 'app_uninstalled' }
  expect((await event({}, { type: 'url_verification', challenge: 'abc' })).status).toBe(200)
  expect(await (await event({}, { type: 'url_verification', challenge: 'abc' })).json()).toEqual({ challenge: 'abc' })
  expect((await event(remove, {}, 0, true)).status).toBe(401)
  expect((await event(remove, {}, -301)).status).toBe(401)
  expect((await event(remove, { api_app_id: 'AOTHER' })).status).toBe(400)
  await event(remove, { team_id: 'TOTHER' })
  await event({ type: 'tokens_revoked', tokens: { oauth: ['UANA'] } })
  expect((await call('ana', first)).body.connected).toBe(true)
  await event({ type: 'tokens_revoked', tokens: { bot: ['UBOT'] } })
  expect((await grant.get()).data?.()?.ciphertext).toBeUndefined()
  expect((await call('ana', first)).body.revoked).toBe(true)
})

it('uninstall prevents an in-flight OAuth finish from restoring the credential', async () => {
  const { connect, provider, uninstall, grant } = await pilot()
  const lookup = provider.lookupByEmail
  provider.lookupByEmail = async (value, email) => {
    await uninstall()
    return lookup(value, email)
  }
  expect((await connect()).status).toBe(403)
  expect((await grant.get()).data?.()?.ciphertext).toBeUndefined()
})

it('uninstall interrupts a claimed delivery and reinstall requires fresh opt-in on other links', async () => {
  const { call, connect, provider, uninstall, tick, made, event } = await pilot()
  await connect()
  await call('ben', next, use)
  const version = { linkMadeAt: made, version: 1 }
  expect((await call('ana', first, { ...version, action: 'request', reviewers: ['ben@example.org'] }, '/review')).status).toBe(201)
  const lookup = provider.lookupByEmail
  provider.lookupByEmail = async (value, email) => {
    await uninstall()
    return lookup(value, email)
  }
  expect((await call('ana', first, { ...version, action: 'notify', reviewer: 'ben@example.org' })).status).toBe(409)
  expect(provider.postDirect).not.toHaveBeenCalled()
  provider.lookupByEmail = lookup
  tick()
  expect((await connect()).status).toBe(200)
  await event({ type: 'app_uninstalled' }, {}, -2)
  expect((await call('ana', first)).body.connected).toBe(true)
  expect((await call('ben', next)).body).toMatchObject({ connected: false, available: 'Acme' })
})

it('grants named access atomically, sends one private notice and checks the bound Google account on every read', async () => {
  const { call, connect, provider, made } = await pilot()
  const reviewer = 'visitor@gmail.com'
  const version = { version: 1, linkMadeAt: made }
  const request = { ...version, action: 'request', reviewers: [reviewer] }
  const visitor = (path: string, body?: unknown) => call('visitor', first, body, path, body ? 'POST' : 'GET', 'gmail.com')
  const ask = (grantRevision?: string, reviewers = [reviewer]) => call('ana', first, { ...request, reviewers, grantRevision }, '/review')
  const access = (change?: unknown) => call('ana', first, change, '/access')
  const audience = (audience: string) => access({ action: 'set-audience', audience })
  expect((await connect()).status).toBe(200)
  expect((await ask((await access()).body.revision)).status).toBeGreaterThanOrEqual(400)
  const revision = (await audience('named')).body.revision
  expect((await ask()).status).toBeGreaterThanOrEqual(400)
  expect((await ask('stale')).status).toBeGreaterThanOrEqual(400)
  expect((await ask(revision, [reviewer, 'ana@example.org'])).status).toBeGreaterThanOrEqual(400)
  expect((await access()).body.owned.readers).toEqual([])
  expect((await visitor('')).status).toBe(403)
  expect((await ask(revision)).status).toBe(201)
  expect(provider.postDirect).not.toHaveBeenCalled()
  expect((await audience('workspace')).status).toBe(403)
  for (const action of ['invite', 'offer']) expect((await access({ action, email: reviewer })).status).toBe(403)
  expect((await visitor('')).status).toBe(200)
  expect((await visitor('/versions/1')).status).toBe(200)
  expect((await visitor('/versions')).status).toBe(200)
  expect((await visitor('/access')).body.part).toBe('reader')
  expect((await visitor('/review')).body.canRequest).toBe(false)
  expect((await visitor('/slack')).status).toBeGreaterThanOrEqual(400)
  expect((await visitor('/access', { action: 'set-audience', audience: 'workspace' })).status).toBeGreaterThanOrEqual(400)
  expect((await call('visitor', first, undefined, '', 'GET', 'another.org')).status).toBe(403)
  const notify = () => call('ana', first, { ...version, action: 'notify', reviewer })
  expect((await notify()).body.state).toBe('sent')
  await notify()
  expect(provider.postDirect).toHaveBeenCalledTimes(1)
  expect((await visitor('/review', { ...version, action: 'approve', reason: '' })).status).toBe(200)
  expect((await access({ action: 'remove-reader', email: reviewer })).status).toBe(200)
  expect((await visitor('')).status).toBe(403)
  expect((await visitor('/review')).status).toBe(403)
  expect((await audience('workspace')).status).toBe(200)
  expect((await visitor('')).status).toBe(403)
})

it('cancels delivery when a named external reader is removed during Slack lookup', async () => {
  const { call, connect, provider, made } = await pilot()
  await connect()
  const reviewer = 'visitor@gmail.com'
  const version = { version: 1, linkMadeAt: made }
  const grantRevision = (await call('ana', first, { action: 'set-audience', audience: 'named' }, '/access')).body.revision
  expect((await call('ana', first, { ...version, action: 'request', reviewers: [reviewer], grantRevision }, '/review')).status).toBe(201)
  const lookup = provider.lookupByEmail
  provider.lookupByEmail = async (value, email) => {
    await call('ana', first, { action: 'remove-reader', email }, '/access')
    return lookup(value, email)
  }
  expect((await call('ana', first, { ...version, action: 'notify', reviewer })).status).toBe(409)
  expect(provider.postDirect).not.toHaveBeenCalled()
})

it('requires a matching Workspace for company addresses and rechecks removal while reading a pinned version', async () => {
  const { call, records, made } = await pilot()
  const email = 'visitor@other.example'
  const grantRevision = (await call('ana', first, { action: 'set-audience', audience: 'named' }, '/access')).body.revision
  expect((await call('ana', first, { action: 'request', linkMadeAt: made, version: 1, reviewers: [email], grantRevision }, '/review')).status).toBe(201)
  const read = (personal: boolean) => call('visitor', first, undefined, '/versions/1', 'GET', 'other.example', personal)
  expect((await read(true)).status).toBe(403)
  expect((await read(false)).status).toBe(200)
  const versions = records.versions.bind(records)
  vi.spyOn(records, 'versions').mockImplementationOnce(async (id, link) => {
    const loaded = await versions(id, link)
    await call('ana', first, { action: 'remove-reader', email }, '/access')
    return loaded
  })
  expect((await read(false)).status).toBe(403)
})

it('does not treat an external reader as a Workspace member on an in-flight open', async () => {
  const { call, records, made } = await pilot()
  const email = 'visitor@gmail.com'
  const access = (change: unknown) => call('ana', first, change, '/access')
  const grantRevision = (await access({ action: 'set-audience', audience: 'named' })).body.revision
  expect((await call('ana', first, { action: 'request', linkMadeAt: made, version: 1, reviewers: [email], grantRevision }, '/review')).status).toBe(201)
  const seen = records.setLastSeen.bind(records)
  vi.spyOn(records, 'setLastSeen').mockImplementationOnce(async (...args) => {
    expect((await access({ action: 'remove-reader', email })).status).toBe(200)
    expect((await access({ action: 'set-audience', audience: 'workspace' })).status).toBe(200)
    return seen(...args)
  })
  expect((await call('visitor', first, undefined, '', 'GET', 'gmail.com')).status).toBe(403)
})

async function interactiveReview() {
  const p = await pilot(true)
  const { call, connect, made, provider, interact } = p
  await connect()
  const version = { linkMadeAt: made, version: 1 }
  const email = 'visitor@gmail.com'
  const revision = (await call('ana', first, { action: 'set-audience', audience: 'named' }, '/access')).body.revision
  expect((await call('ana', first, { ...version, action: 'request', reviewers: [email], grantRevision: revision }, '/review')).status).toBe(201)
  expect((await call('ana', first, { ...version, action: 'notify', reviewer: email })).body.state).toBe('sent')
  const blocks = vi.mocked(provider.postDirect).mock.calls[0]![3] as { type: string; elements: { value: string }[] }[]
  expect(JSON.stringify(blocks)).not.toMatch(/@|Checkout|xoxb/)
  const value = blocks.find(one => one.type === 'actions')!.elements[0]!.value
  const visitor = (change?: object) => call('visitor', first, change, '/review', change ? 'POST' : 'GET', 'gmail.com')
  const permission = (enable = true) => visitor({ ...version, action: 'slack-actions', enable })
  const click = (action: string) => ({ type: 'block_actions', trigger_id: 'trigger',
    container: { type: 'message', channel_id: 'DTEST', message_ts: '1' },
    actions: [{ action_id: 'sruja_' + action, value }] })
  const modal = async (action: string, text: string | null = null) => {
    expect((await interact(click(action))).status).toBe(200)
    const view = vi.mocked(provider.openModal!).mock.calls.at(-1)![2]
    return { type: 'view_submission', view: { ...view, id: 'VTEST',
      state: { values: { review: { body: { value: text } } } } } }
  }
  return { ...p, version, visitor, permission, click, modal, email }
}

it('requires a signed DM for this app, recipient, workspace and message, plus explicit consent', async () => {
  const { interact, click, permission, visitor, provider, env } = await interactiveReview()
  const payload = click('approve')
  expect((await interact(payload, true)).status).toBe(401)
  expect((await interact(payload, false, -301)).status).toBe(401)
  for (const change of [{ user: { id: 'UANA' } }, { team: { id: 'TOTHER' } }, { api_app_id: 'AOTHER' },
    { container: { ...payload.container, channel_id: 'CPUBLIC' } }, { container: { ...payload.container, message_ts: '2' } }]) {
    expect((await interact({ ...payload, ...change })).status).toBeGreaterThanOrEqual(400)
  }
  expect(provider.openModal).not.toHaveBeenCalled()
  expect((await visitor()).body.reviews[0].slackActions).toBe(false)
  expect((await interact(payload)).status).toBe(200)
  expect(vi.mocked(provider.openModal!).mock.calls[0]![2]).not.toHaveProperty('submit')
  expect((await permission()).status).toBe(200)
  expect((await visitor()).body.reviews[0].slackActions).toBe(true)
  env.UPLOADS = { limit: async () => ({ success: false }) }
  expect((await interact(payload)).status).toBe(429)
  env.REVIEW_WRITES = false
  expect((await interact(payload)).status).toBe(404)
})

it('stores a comment once without voting and confirms a single version-specific approval', async () => {
  const { interact, permission, modal, visitor, call } = await interactiveReview()
  await permission()
  const comment = await modal('comment', 'How do we retry?')
  expect((await interact(comment)).text).toContain('Comment added')
  await interact(comment)
  const before = (await visitor()).body.reviews[0]
  expect(before.comments).toEqual([{ by: 'visitor@gmail.com', at: expect.any(String), text: 'How do we retry?' }])
  expect(before.outcome).toBe('waiting')
  const vote = await modal('approve')
  expect((await interact(vote)).text).toContain('Approval recorded')
  expect((await interact(vote)).text).toContain('unavailable')
  const after = (await call('ana', first, undefined, '/review')).body.reviews[0]
  expect(after.outcome).toBe('approved')
  expect(after.decisions).toHaveLength(1)
  expect(after.comments).toEqual(before.comments)
  expect(JSON.stringify(after)).not.toMatch(/UBEN|VTEST|nonce/)
})

it('limits comments per reviewer and checks the sign-in that enabled the actions', async () => {
  const { interact, permission, modal, visitor, verifyAccount, made, tick } = await interactiveReview()
  await permission()
  tick()
  for (let i = 0; i < 6; i++) {
    const form = await modal('comment', 'More details')
    form.view.id = 'V' + i
    expect((await interact(form)).text).toContain(i < 5 ? 'Comment added' : 'Comment limit reached')
  }
  expect(verifyAccount).toHaveBeenCalledWith('visitor', 'visitor@gmail.com', Date.parse(made) / 1000)
  expect((await visitor()).body.reviews[0].comments).toHaveLength(5)
})

it('requires a reason for changes and preserves it in the editor', async () => {
  const { interact, permission, modal, visitor } = await interactiveReview()
  await permission()
  expect((await interact(await modal('changes', '   '))).text).toContain('errors')
  expect((await interact(await modal('changes', 'Add retries'))).text).toContain('Changes requested')
  expect((await visitor()).body.reviews[0].mine).toMatchObject({ outcome: 'changes', reason: 'Add retries' })
})

it.each(['disabled', 'expired', 'uninstalled', 'removed', 'decided', 'account', 'guest', 'during lookup'])(
  'rejects an open Slack form after the reviewer or link changes (%s)', async scenario => {
    const { permission, interact, modal, visitor, uninstall, call, tick, verifyAccount, provider, email, version } = await interactiveReview()
    await permission()
    const submit = await modal('approve')
    const remove = () => call('ana', first, { action: 'remove-reader', email }, '/access')
    if (scenario === 'disabled') { await permission(false); await permission() }
    if (scenario === 'expired') tick(86400001)
    if (scenario === 'uninstalled') await uninstall()
    if (scenario === 'removed') await remove()
    if (scenario === 'decided') await visitor({ ...version, action: 'changes', reason: 'Already decided' })
    if (scenario === 'account') verifyAccount.mockResolvedValue(false)
    if (scenario === 'guest') provider.lookupByEmail = async () => ({ ok: true, user: { team_id: 'TTEST', id: 'UBEN', email, is_restricted: true } })
    if (scenario === 'during lookup') {
      const lookup = provider.lookupByEmail
      provider.lookupByEmail = async (...args) => { await remove(); return lookup(...args) }
    }
    expect((await interact(submit)).text).toContain('unavailable')
    expect((await call('ana', first, undefined, '/review')).body.reviews[0].outcome).not.toBe('approved')
  })

async function bothProviders() {
  const p = await pilot(true)
  const { db, env, call, clock, made } = p
  const email = 'ben@example.org'
  const version = { linkMadeAt: made, version: 1 }
  const review = (uid: string, change?: object) => call(uid, first, change, '/review')
  const notify = (uid = 'ana', reviewer = email) => review(uid, { ...version, action: 'chat-notify', reviewer })
  const permission = async (enable = true) => {
    const revision = (await review('ben')).body.reviews[0].chatRevision
    return review('ben', { ...version, action: 'chat-actions', enable, revision: revision ?? 'missing' })
  }
  const access = (action: string) => call('ana', first, { action, email }, '/access')
  await p.connect()
  await call('ana', first, { action: 'set-audience', audience: 'named' }, '/access')
  expect((await access('add-reader')).status).toBe(200)
  expect((await review('ana', { ...version, action: 'request', reviewers: [email], note: 'private note' })).status).toBe(201)
  expect((await notify()).status).toBe(403)
  const space = 'spaces/DM'
  const user = 'users/123'
  const message = space + '/messages/abc'
  const provider: ChatProvider = {
    authenticate: vi.fn(async () => true),
    account: vi.fn(async () => ({ uid: 'ben', user })),
    direct: vi.fn(async () => space),
    post: vi.fn(async () => message),
  }
  env.CHAT_REVIEWS = chatReviews(db, provider, domain, 'https://app.example.org', clock)
  async function click(action: string, text = '', overrides = {}) {
    const [, claim, card] = vi.mocked(provider.post).mock.calls[0]!
    const widgets = (card as ReturnType<typeof reviewCard>).cardsV2[0]!.card.sections[0]!.widgets
    const buttons = widgets.at(-1)!.buttonList!.buttons
    const button = buttons.find(one => 'action' in one.onClick && one.onClick.action.parameters.some(param => param.key === 'action' && param.value === action))
    if (!button || !('action' in button.onClick)) throw new Error('Missing card action')
    const endpoint = button.onClick.action.function
    expect(endpoint).toBe('https://connect.sruja.ai/chat/interactions')
    const parameters = Object.fromEntries(button.onClick.action.parameters.map(item => [item.key, item.value]))
    expect(parameters).toEqual({ action, target: first + '.1.' + claim })
    const { eventTime = clock().toISOString(), user: actor = { type: 'HUMAN', name: user }, ...payload } = overrides as Record<string, unknown>
    const body = JSON.stringify({
      commonEventObject: { hostApp: 'CHAT', parameters, formInputs: { reason: { stringInputs: { value: [text] } } } },
      chat: { eventTime, user: actor, buttonClickedPayload: {
        space: { name: space, spaceType: 'DIRECT_MESSAGE' }, message: { name: message }, ...payload,
      } },
    })
    const response = await answer(new Request(endpoint, { method: 'POST', body }), env, () => clock().getTime())
    const result = await response.text()
    if (!response.ok) return { status: response.status, text: result }
    const receipt = JSON.parse(result).hostAppDataAction.chatDataAction.createMessageAction.message
    return { status: response.status, text: receipt.text }
  }
  return { ...p, chat: provider, click, notify, permission, review, version, email, access }
}

it('sends one private card per provider and shares the decision and comments across both', async () => {
  const { chat, click, notify, permission, review, version, email, call, provider, interact } = await bothProviders()
  expect((await notify('ben')).status).toBeGreaterThanOrEqual(400)
  expect((await notify('ana', 'other@example.org')).status).toBe(409)
  expect(chat.account).not.toHaveBeenCalled()
  expect((await notify()).body.state).toBe('sent')
  expect((await notify()).body.state).toBe('sent')
  expect(chat.post).toHaveBeenCalledTimes(1)
  const body = JSON.stringify(vi.mocked(chat.post).mock.calls[0]![2])
  expect(body).not.toMatch(/@|Checkout|private note|users\//)
  expect(body).toContain('&v=1&m=' + encodeURIComponent(version.linkMadeAt) + '&review=chat')
  expect((await click('approve')).text).toContain('Open the version')
  expect((await permission()).status).toBe(200)
  expect((await click('changes')).text).toContain('Enter a valid')
  expect((await click('comment', 'Which queue?')).text).toContain('Comment added')
  await click('comment', 'Which queue?')
  expect((await review('ben')).body.reviews[0].comments).toHaveLength(1)
  expect((await call('ana', first, { ...version, action: 'notify', reviewer: email })).body.state).toBe('sent')
  await review('ben', { ...version, action: 'slack-actions', enable: true })
  const blocks = vi.mocked(provider.postDirect).mock.calls[0]![3] as { type: string; elements: { value: string }[] }[]
  const value = blocks.find(one => one.type === 'actions')!.elements[0]!.value
  await interact({ type: 'block_actions', trigger_id: 'trigger', container: { type: 'message', channel_id: 'DTEST', message_ts: '1' },
    actions: [{ action_id: 'sruja_approve', value }] })
  const view = vi.mocked(provider.openModal!).mock.calls.at(-1)![2]
  expect(view).toHaveProperty('submit')
  expect((await click('changes', 'Add a retry limit')).text).toContain('Changes requested')
  await click('approve')
  await interact({ type: 'view_submission', view: { ...view, id: 'VTEST', state: { values: { review: { body: { value: null } } } } } })
  const saved = (await review('ana')).body.reviews[0]
  expect(saved.decisions).toHaveLength(1)
  expect(saved.outcome).toBe('changes')
  expect(JSON.stringify(saved)).not.toMatch(/users\/|spaces\/|claim|authTime|viewId/)
})

it('refuses forged, stale, wrong-user, wrong-message, disabled and revoked actions', async () => {
  const { notify, permission, chat, click, review, access } = await bothProviders()
  await notify()
  await permission()
  vi.mocked(chat.authenticate).mockResolvedValueOnce(false)
  expect((await click('approve')).status).toBe(401)
  for (const override of [{ user: { type: 'HUMAN', name: 'users/456' } }, { space: { spaceType: 'SPACE' } },
    { message: { name: 'wrong' } }, { eventTime: '2000-01-01T00:00:00Z' }]) {
    expect((await click('approve', '', override)).text).not.toContain('Approval recorded')
  }
  await permission(false)
  await click('approve')
  await permission()
  vi.mocked(chat.account).mockResolvedValueOnce(undefined)
  await click('approve')
  vi.mocked(chat.account).mockImplementationOnce(async () => {
    expect((await access('remove-reader')).status).toBe(200)
    return { uid: 'ben', user: 'users/123' }
  })
  await click('approve')
  expect((await review('ana')).body.reviews[0].decisions).toEqual([])
})

it('rechecks after DM lookup and holds uncertain delivery across retries', async () => {
  const p = await bothProviders()
  vi.mocked(p.chat.direct).mockImplementationOnce(async () => { await p.access('remove-reader'); return 'spaces/DM' })
  expect((await p.notify()).status).toBe(409)
  expect(p.chat.post).not.toHaveBeenCalled()
  const q = await bothProviders()
  vi.mocked(q.chat.post).mockRejectedValueOnce(new Error('timeout'))
  expect((await q.notify()).body.state).toBe('uncertain')
  expect((await q.notify()).body.state).toBe('uncertain')
  expect(q.chat.post).toHaveBeenCalledTimes(1)
  expect((await q.permission()).status).toBe(403)
})

it('records a single Chat approval and respects a prior decision in Sruja', async () => {
  for (const web of [true, false]) {
    const p = await bothProviders()
    await p.notify()
    await p.permission()
    if (web) await p.review('ben', { ...p.version, action: 'changes', reason: 'Review this' })
    await p.click('approve')
    await p.click('approve')
    const saved = (await p.review('ana')).body.reviews[0]
    expect(saved.decisions).toHaveLength(1)
    expect(saved.outcome).toBe(web ? 'changes' : 'approved')
  }
})

it('requires fresh reviewer consent after an access edit without sending another Chat card', async () => {
  const p = await bothProviders()
  await p.notify()
  expect((await p.permission()).status).toBe(200)
  const before = (await p.review('ben')).body.reviews[0]
  expect(before.chatActions).toBe(true)
  const oldTime = p.clock().toISOString()
  p.tick()
  expect((await p.call('ana', first, { action: 'add-reader', email: 'cat@example.org' }, '/access')).status).toBe(200)
  const current = (await p.review('ben')).body.reviews[0]
  expect(current).toMatchObject({ chatActions: false, canDecide: true })
  expect(current.chatRevision).not.toBe(before.chatRevision)
  expect((await p.review('ana')).body.reviews[0]).not.toHaveProperty('chatRevision')
  expect((await p.review('ben', { ...p.version, action: 'chat-actions', enable: true, revision: before.chatRevision })).status).toBe(403)
  expect((await p.click('approve')).text).toContain('Open the version')
  expect((await p.notify()).body.state).toBe('sent')
  expect(p.chat.post).toHaveBeenCalledTimes(1)
  expect((await p.permission()).status).toBe(200)
  expect((await p.click('approve', '', { eventTime: oldTime })).text).toContain('Open the version')
  expect((await p.click('approve')).text).toContain('Approval recorded')
  expect((await p.review('ana')).body.reviews[0].decisions).toHaveLength(1)
})

function conversation(p: Awaited<ReturnType<typeof bothProviders>>) {
  const user = { type: 'HUMAN', name: 'users/123', displayName: 'Private name' }
  const space = { spaceType: 'DIRECT_MESSAGE', name: 'spaces/DM' }
  const send = (event: object) => answer(new Request('https://connect.example.org/chat/interactions', {
    method: 'POST', body: JSON.stringify(event),
  }), p.env, () => p.clock().getTime())
  const trigger = (payload: object) => send({ chat: { user, eventTime: p.clock().toISOString(), ...payload } })
  async function response(payload: object) {
    const reply = await trigger(payload)
    expect(reply.status).toBe(200)
    return (await reply.json()).hostAppDataAction.chatDataAction.createMessageAction.message
  }
  const message = (text: string, overrides = {}) => response({ messagePayload: { space, message: { text } }, ...overrides })
  return { send, trigger, response, message, space }
}

it('welcomes each installation, explains reviews on /help and answers only the requester in shared spaces', async () => {
  const p = await bothProviders()
  const { send, trigger, response, message, space } = conversation(p)
  expect((await send({ type: 'CARD_CLICKED', common: { invokedFunction: 'approve' } })).status).toBe(400)
  const install = { addedToSpacePayload: { space } }
  const welcome = await response({ ...install, user: undefined })
  expect(welcome.text).toContain('Welcome')
  expect(welcome.text).toContain('stop')
  expect(await (await trigger({ removedFromSpacePayload: { space } })).json()).toEqual({})
  expect(await response(install)).toEqual(welcome)
  const command = (appCommandId: number | string) => response({ appCommandPayload: { space, appCommandMetadata: { appCommandId } } })
  const help = await command(1)
  expect(help).not.toEqual(welcome)
  expect(help.text).toContain('Enable Google Chat actions')
  expect(help.text).toContain('https://app.sruja.ai/google-chat.html')
  expect(await command('1')).toEqual(help)
  expect(await message(' Help ')).toEqual(help)
  expect(await message('/help')).toEqual(help)
  const fallback = await message('approve a private version')
  expect(fallback.text).toContain('/help')
  expect(fallback.text).not.toContain('private version')
  expect(await command(2)).toEqual(fallback)
  const room = { spaceType: 'SPACE' }
  const viewer = { name: 'users/123' }
  expect(await response({ addedToSpacePayload: { space: room, interactionAdd: true } })).toEqual({ ...welcome, privateMessageViewer: viewer })
  expect(await response({ messagePayload: { space: room, message: { argumentText: ' help' } } })).toEqual({ ...help, privateMessageViewer: viewer })
  expect((await trigger({ addedToSpacePayload: { space: room }, user: undefined })).status).toBe(400)
  expect(p.chat.account).not.toHaveBeenCalled()
  expect(p.chat.post).not.toHaveBeenCalled()
})

it('accepts notification preferences only from a fresh verified human DM and checks again during the claim', async () => {
  const p = await bothProviders()
  const { message, trigger, space, response } = conversation(p)
  const marker = p.db.collection('chatOptOuts').doc('123')
  const stop = { messagePayload: { space, message: { text: 'stop' } } }
  vi.mocked(p.chat.authenticate).mockResolvedValueOnce(false)
  expect((await trigger(stop)).status).toBe(401)
  await message('stop', { user: { type: 'BOT', name: 'users/123' } })
  await message('stop', { eventTime: new Date(p.clock().getTime() - 300001).toISOString() })
  await message('stop', { user: { type: 'HUMAN', name: 'users/123/other' } })
  expect((await response({ messagePayload: { space: { spaceType: 'SPACE' }, message: { text: 'stop' } } })).text).toContain('direct message')
  expect((await marker.get()).exists).toBe(false)
  const earlier = p.clock().toISOString()
  p.tick()
  vi.mocked(p.chat.direct).mockImplementationOnce(async () => {
    expect((await message(' STOP ')).text).toContain('paused')
    return 'spaces/DM'
  })
  expect((await p.notify()).status).toBe(409)
  expect((await marker.get()).data?.()).toEqual({ at: p.clock().getTime(), paused: true })
  await message('start', { eventTime: earlier })
  await message('start', { user: { type: 'HUMAN', name: 'users/456' } })
  await trigger({ removedFromSpacePayload: { space } })
  await trigger({ addedToSpacePayload: { space } })
  expect((await p.notify()).status).toBe(409)
  expect(p.chat.direct).toHaveBeenCalledTimes(1)
  expect(p.chat.post).not.toHaveBeenCalled()
  p.tick()
  expect((await message('start')).text).toContain('are on')
  expect((await marker.get()).data?.()).toEqual({ at: p.clock().getTime(), paused: false })
  expect((await message('stop', { eventTime: earlier })).text).toContain('are on')
  expect((await p.notify()).body.state).toBe('sent')
  expect(p.chat.post).toHaveBeenCalledTimes(1)
})

it('requires explicit multi-Workspace activation and preserves any pilot restriction', () => {
  expect(chatScope({})).toBeUndefined()
  expect(chatScope({ CHAT_ALL_WORKSPACES: 'false' })).toBeUndefined()
  expect(chatScope({ CHAT_ALL_WORKSPACES: 'true' })).toBe(true)
  expect(chatScope({ CHAT_ALL_WORKSPACES: 'true', CHAT_DOMAIN: domain })).toBe(domain)
  expect(chatScope({ CHAT_ALL_WORKSPACES: 'true', CHAT_DOMAIN: '' })).toBe('')
})

it('serves two verified Workspaces on one app and rejects cross-Workspace delivery and clicks', async () => {
  const p = await bothProviders()
  const other = 'elsewhere.org'
  const id = 'secondteamlink12'
  const email = 'dan@' + other
  expect((await p.publish('cat', id, other)).status).toBe(201)
  const review = (uid: string, change?: object, hd = other) => p.call(uid, id, change, '/review', change ? 'POST' : 'GET', hd)
  const notify = { ...p.version, action: 'chat-notify', reviewer: email }
  expect((await review('cat', { ...p.version, action: 'request', reviewers: [email] })).status).toBe(201)
  expect((await review('cat', notify)).status).toBe(403)
  p.env.CHAT_REVIEWS = chatReviews(p.db, p.chat, true, 'https://app.example.org', p.clock)
  expect((await review('cat', notify, domain)).status).toBe(404)
  expect((await review('cat', { ...notify, reviewer: p.email, domain })).status).toBe(409)
  expect(p.chat.account).not.toHaveBeenCalled()
  expect((await p.notify()).body.state).toBe('sent')
  expect((await p.permission()).status).toBe(200)
  vi.mocked(p.chat.account).mockResolvedValue({ uid: 'dan', user: 'users/456' })
  vi.mocked(p.chat.direct).mockResolvedValue('spaces/other')
  vi.mocked(p.chat.post).mockResolvedValue('spaces/other/messages/def')
  expect((await review('cat', notify)).body.state).toBe('sent')
  expect(p.chat.account).toHaveBeenCalledWith(email, other)
  expect(p.chat.post).toHaveBeenCalledTimes(2)
  const revision = (await review('dan')).body.reviews[0].chatRevision
  expect((await review('dan', { ...p.version, action: 'chat-actions', enable: true, revision })).status).toBe(200)
  const target = id + '.1.' + vi.mocked(p.chat.post).mock.calls[1]![1]
  async function approve(user: string) {
    const body = JSON.stringify({
      commonEventObject: { parameters: { target, action: 'approve' } },
      chat: { user: { type: 'HUMAN', name: user }, eventTime: p.clock().toISOString(), buttonClickedPayload: {
        space: { name: 'spaces/other', spaceType: 'DIRECT_MESSAGE' }, message: { name: 'spaces/other/messages/def' },
      } },
    })
    return (await answer(new Request('https://connect.example.org/chat/interactions', { method: 'POST', body }), p.env, () => p.clock().getTime())).text()
  }
  expect(await approve('users/123')).toContain('Open the version')
  expect(await approve('users/456')).toContain('Approval recorded')
  expect(p.chat.account).toHaveBeenLastCalledWith(email, other, expect.any(Number))
  expect((await review('cat')).body.reviews[0].outcome).toBe('approved')
  expect((await p.review('ana')).body.reviews[0].outcome).toBe('waiting')
  vi.mocked(p.chat.account).mockResolvedValue({ uid: 'ben', user: 'users/123' })
  expect((await p.click('approve')).text).toContain('Approval recorded')
})

it('gives delayed review feedback only in the verified DM and saves the action once', async () => {
  const p = await bothProviders()
  await p.notify()
  await p.permission()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    vi.mocked(p.chat.account).mockImplementationOnce(async () => {
      await vi.advanceTimersByTimeAsync(2000)
      return { uid: 'ben', user: 'users/123' }
    })
    expect((await p.click('approve')).text).toContain('Approval recorded')
    await vi.advanceTimersByTimeAsync(3000)
    expect(p.chat.post).toHaveBeenCalledTimes(2)
    expect(p.chat.post).toHaveBeenLastCalledWith('spaces/DM', expect.any(String), { text: expect.stringContaining('still checking') })
    expect((await p.review('ana')).body.reviews[0].decisions).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

it('checks the actual private conversation before giving progress on slow preferences and initial lookups', async () => {
  const p = await bothProviders()
  const { message } = conversation(p)
  await p.notify()
  const transaction = p.db.runTransaction.bind(p.db)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    vi.spyOn(p.db, 'runTransaction').mockImplementation(async fn => {
      await vi.advanceTimersByTimeAsync(2100)
      return transaction(fn)
    })
    expect((await message('stop')).text).toContain('paused')
    expect(p.chat.post).toHaveBeenCalledTimes(2)
    vi.mocked(p.chat.direct).mockResolvedValueOnce('spaces/another')
    await message('start')
    expect(p.chat.post).toHaveBeenCalledTimes(2)
    expect((await p.click('approve')).text).toContain('check your access')
    expect(p.chat.post).toHaveBeenCalledTimes(3)
    await p.click('approve')
    const ids = vi.mocked(p.chat.post).mock.calls.map(call => call[1])
    expect(ids[3]).toBe(ids[2])
    expect(new Set(ids).size).toBe(3)
  } finally {
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})

async function previewPilot(previews = true, card?: CardDrawer) {
  const setup = await pilot(true, previews, card)
  const { call, connect, provider, made } = setup
  expect((await connect()).status).toBe(200)
  const version = { linkMadeAt: made, version: 1 }
  const reviewer = 'ben@example.org'
  expect((await call('ana', first, { ...version, action: 'request', reviewers: [reviewer] }, '/review')).status).toBe(201)
  const notify = (preview: unknown = true, animated?: unknown) => call('ana', first, { ...version, action: 'notify', reviewer, preview, animated, diagram: 'draft' })
  const upload = vi.fn(async (_token: string, _png: Uint8Array): Promise<string | undefined> => 'FPRIVATE')
  provider.uploadPrivate = upload
  return { ...setup, notify, upload }
}

it('renders the retained version even after the head changes and suppresses duplicate uploads and messages', async () => {
  const { db, notify, upload, provider } = await previewPilot()
  await db.runTransaction(async tx => { await tx.update(db.collection('shares').doc(first), { version: 2, diagramJson: '{"nodes":[]}' }) })
  expect((await notify()).body).toEqual({ state: 'sent', preview: true })
  // The uploaded bytes are the worker's picture of the retained version, byte for byte.
  const { answerCard } = await import('../card/worker.ts')
  const expected = await answerCard({ kind: 'slack-preview', diagramJson: JSON.stringify(diagram) })
  expect(expected.ok && Buffer.from(expected.png, 'base64')).toEqual(upload.mock.calls[0]?.[1])
  expect(JSON.stringify(vi.mocked(provider.postDirect).mock.calls)).toContain('FPRIVATE')
  expect((await notify()).body.duplicate).toBe(true)
  expect(upload).toHaveBeenCalledTimes(1)
  expect(provider.postDirect).toHaveBeenCalledTimes(1)
})

it('sends the link alone when the worker draws no preview', async () => {
  const none: CardDrawer = { draw: async () => { throw new Error('not for a preview') }, preview: async () => undefined }
  const { notify, upload } = await previewPilot(true, none)
  expect((await notify()).body).toEqual({ state: 'sent', preview: false })
  expect(upload).not.toHaveBeenCalled()
})

it('requires both the operator gate and an explicit per-send boolean', async () => {
  for (const enabled of [true, false]) {
    const { notify, upload, provider } = await previewPilot(enabled)
    expect((await notify(enabled ? 'true' : true)).body.state).toBe('sent')
    expect(upload).not.toHaveBeenCalled()
    expect(JSON.stringify(vi.mocked(provider.postDirect).mock.calls)).not.toContain('slack_file')
  }
})

it('stops before posting after a workspace is removed during upload', async () => {
  const { notify, upload, provider, uninstall } = await previewPilot()
  upload.mockImplementationOnce(async () => { await uninstall(); return 'FPRIVATE' })
  expect((await notify()).body.error).toBe('slack-withdrawn')
  expect(provider.postDirect).not.toHaveBeenCalled()
})

it('falls back to the link on upload failure or definite rejection, never on ambiguous delivery', async () => {
  for (const fault of ['upload', 'invalid_blocks', 'timeout']) {
    const { notify, upload, provider } = await previewPilot()
    const post = vi.mocked(provider.postDirect)
    if (fault === 'upload') upload.mockRejectedValueOnce(new Error('timeout'))
    else post.mockResolvedValueOnce(fault === 'timeout' ? { ok: false, reason: 'uncertain' } : { ok: false, reason: 'failed', error: fault })
    expect((await notify()).body).toEqual(fault === 'timeout' ? { state: 'uncertain' } : { state: 'sent', preview: false })
    expect((await notify()).body.duplicate).toBe(true)
    expect(post).toHaveBeenCalledTimes(fault === 'invalid_blocks' ? 2 : 1)
    if (fault !== 'timeout') expect(JSON.stringify(post.mock.lastCall)).not.toContain('slack_file')
  }
})

it('refuses a retained version whose content no longer matches the assignment', async () => {
  const { db, notify, upload, provider } = await previewPilot()
  const pinned = db.collection('shares/' + first + '/versions').doc('1')
  await db.runTransaction(async tx => {
    await tx.update(pinned, { diagramJson: JSON.stringify({ ...diagram, title: 'replacement' }) })
  })
  expect((await notify()).status).toBe(409)
  expect(upload).not.toHaveBeenCalled()
  expect(provider.postDirect).not.toHaveBeenCalled()
})

it('adds one private GIF and the pinned 3D link only with explicit animation consent', async () => {
  const { notify, upload, provider } = await previewPilot()
  expect((await notify(true, true)).body).toEqual({ state: 'sent', preview: true })
  expect(Buffer.from(upload.mock.calls[0]![1]).toString('ascii', 0, 6)).toBe('GIF89a')
  const blocks = JSON.stringify(vi.mocked(provider.postDirect).mock.calls)
  expect(blocks).toContain('&amp;v=1&amp;m=')
  expect(blocks).toContain('&amp;view=orbit|Explore in 3D')
  expect((await notify(true, true)).body.duplicate).toBe(true)
  expect(provider.postDirect).toHaveBeenCalledTimes(1)
  for (const [preview, animated] of [[false, true], [true, 'true']]) {
    const next = await previewPilot()
    await next.notify(preview, animated)
    expect(next.upload).toHaveBeenCalledTimes(preview ? 1 : 0)
    expect(JSON.stringify(vi.mocked(next.provider.postDirect).mock.calls)).not.toContain('view=orbit')
  }
})

async function selfServicePilot(tokenValue = token) {
  const db = aFakeDb()
  let now = Date.UTC(2027, 0, 1, 10, 0, 0, 500)
  const made = new Date(now).toISOString()
  const clock = () => new Date(now)
  const workspaces = slackWorkspaces(db, { appId: settings.appId, selfService: true, key: settings.key, previews: true }, clock)
  let currentToken = tokenValue
  let currentScopes: string[] = [...SLACK_SCOPES]
  let currentTeam = 'TSELF'
  let currentTeamName = 'Self Acme'
  let currentApprover = 'UANA'
  const install = vi.fn(async (): Promise<SlackInstall> => ({
    teamId: currentTeam, teamName: currentTeamName, scopes: [...currentScopes], token: currentToken, authedUserId: currentApprover,
  }))
  const lookupByEmail = vi.fn(async (value: string, email: string) => {
    expect(value).toBe(currentToken)
    const id = email.startsWith('ana@') ? 'UANA' : email.startsWith('cat@') ? 'UCAT' : email.startsWith('dan@') ? 'UDAN' : 'UBEN'
    return { ok: true as const, user: { id, team_id: currentTeam, profile: { email } } }
  })
  const uploadPrivate = vi.fn(async (): Promise<string | undefined> => 'FSHOULDNOT')
  const postDirect = vi.fn(async () => ({ ok: true as const, ts: '101.1' }))
  const provider: SlackProvider = {
    authorizeUrl: (_, state) => 'https://slack.com/oauth/v2/authorize?state=' + state,
    install, lookupByEmail, uploadPrivate, openModal: vi.fn(async () => true), postDirect,
  }
  const env: Env = {
    RECORDS: shareRecords(db, clock, workspaces), SLACK: provider, SLACK_EVENTS: slackEvents(workspaces, secret),
    SLACK_CALLBACK_ORIGIN: 'https://share.example', REVIEW_WRITES: true, SLACK_NOTIFY: true,
    clientAddress: () => '192.0.2.1', SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  const verifyAccount = vi.fn(async () => true)
  env.SLACK_INTERACTIONS = slackInteractions(db, workspaces, provider, secret, verifyAccount, clock)

  async function call(uid: string, id: string, body?: unknown, path = '/slack', method = body ? 'POST' : 'GET', hd = domain, personal = hd === 'gmail.com') {
    const request = new Request('https://share.example/s/' + id + path, {
      method, headers: { Authorization: 'Bearer ' + uid, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const who = { uid, email: uid + '@' + hd, emailVerified: true, ...(personal ? { personalGoogle: true } : { hd }), authTime: now / 1000, signInProvider: 'google.com' }
    const res = await answer(request, { ...env, verifyFirebase: async () => who }, () => now)
    const text = await res.text()
    expect(text).not.toContain(currentToken)
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const publish = (uid: string, id: string, hd = domain, audience = 'workspace') =>
    call(uid, id, { title: 'Checkout', diagram, days: 90, audience }, '', 'PUT', hd)
  const connect = async (uid: string, id: string, hd = domain, teamId?: string) => {
    const start = await call(uid, id, teamId ? { action: 'connect', teamId } : { action: 'connect' }, '/slack', 'POST', hd)
    if (start.status !== 200) return start
    const params = new URL(start.body.url).searchParams
    return call(uid, id, { action: 'finish', code: '1.2.3', state: params.get('state') }, '/slack', 'POST', hd)
  }
  function event(ev: object, teamId = currentTeam, eventTime = Math.floor(now / 1000), extra = {}) {
    const ts = Math.floor(now / 1000)
    const body = JSON.stringify({ type: 'event_callback', api_app_id: settings.appId, team_id: teamId, event_time: eventTime, event: ev, ...extra })
    const tag = createHmac('sha256', secret).update('v0:' + ts + ':' + body).digest('hex')
    return answer(new Request('https://share.example/slack/events', {
      method: 'POST', headers: { 'x-slack-request-timestamp': String(ts), 'x-slack-signature': 'v0=' + tag }, body,
    }), env, () => now)
  }
  function interact(payload: object) {
    const ts = Math.floor(now / 1000)
    const body = new URLSearchParams({ payload: JSON.stringify({ api_app_id: settings.appId, team: { id: currentTeam }, user: { id: 'UBEN' }, ...payload }) }).toString()
    const tag = createHmac('sha256', secret).update('v0:' + ts + ':' + body).digest('hex')
    return answer(new Request('https://share.example/slack/interactions', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-slack-request-timestamp': String(ts), 'x-slack-signature': 'v0=' + tag }, body,
    }), env, () => now)
  }
  return {
    db, env, workspaces, provider, call, publish, connect, event, interact, made,
    grant: () => db.collection('slackWorkspaces').doc(settings.appId + '-' + currentTeam),
    setInstall: (nextInstall: { token?: string; scopes?: string[]; team?: string; name?: string; approver?: string }) => {
      if (nextInstall.token !== undefined) currentToken = nextInstall.token
      if (nextInstall.scopes !== undefined) currentScopes = nextInstall.scopes
      if (nextInstall.team !== undefined) currentTeam = nextInstall.team
      if (nextInstall.name !== undefined) currentTeamName = nextInstall.name
      if (nextInstall.approver !== undefined) currentApprover = nextInstall.approver
    },
    tick: (ms = 2000) => { now += ms },
    now: () => now,
  }
}

it('fails closed for SLACK_ALL_WORKSPACES configuration and forces link-only scopes', () => {
  const db = aFakeDb()
  const base = { SLACK_NOTIFY: 'true', SLACK_APP_ID: settings.appId, SLACK_CALLBACK_ORIGIN: 'https://share.example',
    SLACK_TOKEN_KEY: settings.key, SLACK_SIGNING_SECRET: secret }
  expect(() => slackPilot(db, base)).toThrow()
  expect(() => slackPilot(db, { ...base, SLACK_ALL_WORKSPACES: 'false' })).toThrow()
  expect(() => slackPilot(db, { ...base, SLACK_ALL_WORKSPACES: 'true', SLACK_PILOT_WORKSPACES: '' })).toThrow()
  expect(() => slackPilot(db, { ...base, SLACK_ALL_WORKSPACES: 'true', SLACK_PILOT_WORKSPACES: 'bad' })).toThrow()
  expect(() => slackWorkspaces(db, { appId: settings.appId, pairs: settings.pairs, selfService: true, key: settings.key })).toThrow()
  const enabled = slackPilot(db, { ...base, SLACK_ALL_WORKSPACES: 'true', SLACK_PREVIEWS: 'true' })
  expect(enabled?.workspaces.selfService).toBe(true)
  expect(enabled?.workspaces.scopes).toEqual([...SLACK_SCOPES])
})

it('supports self-service across two domains sharing one Slack token without discovery, attach, or cross-link revocation', async () => {
  const p = await selfServicePilot()
  const otherId = 'seconddomain1234'
  const otherDomain = 'elsewhere.org'
  expect((await p.publish('ana', first, domain)).status).toBe(201)
  expect((await p.publish('cat', otherId, otherDomain)).status).toBe(201)
  // A personal Google team link is never admitted in self-service mode.
  await p.db.runTransaction(async tx => {
    await tx.set(p.db.collection('shares').doc(next), {
      mode: 'team', personalTeam: true, ownerUid: 'ben', title: 'Personal',
      createdAt: p.made, publishedAt: p.made, expiresAt: new Date(p.now() + 90 * 86400_000).toISOString(),
      version: 1, access: JSON.stringify({ audience: 'named', readers: [], revision: 'r1' }),
    })
  })
  expect((await p.call('ben', next, undefined, '/slack', 'GET', 'gmail.com')).status).toBe(404)

  // First domain connects; workspace row is v2 and has no domain lock.
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  const stored1 = (await p.grant().get()).data?.()
  expect(stored1?.version).toBe(2)
  expect(stored1?.domain).toBeUndefined()
  expect(JSON.stringify(stored1)).not.toContain(token)

  // Second domain sees no discovery and cannot attach via direct POST.
  expect((await p.call('cat', otherId, undefined, '/slack', 'GET', otherDomain)).body).toEqual({ connected: false, revoked: false })
  expect((await p.call('cat', otherId, use, '/slack', 'POST', otherDomain)).status).toBe(403)

  // Second domain authorizes the same Slack token and reuses the exact grantId and expiry.
  p.tick(5000)
  p.setInstall({ approver: 'UCAT' })
  expect((await p.connect('cat', otherId, otherDomain)).status).toBe(200)
  const stored2 = (await p.grant().get()).data?.()
  expect(stored2?.id).toBe(stored1?.id)
  expect(stored2?.until).toBe(stored1?.until)

  // Unexpected token change while live grant exists fails closed without breaking existing links.
  const thirdId = 'thirddomain12345'
  expect((await p.publish('dan', thirdId, 'third.org')).status).toBe(201)
  p.setInstall({ token: 'xoxb-unexpected-new', approver: 'UDAN' })
  expect((await p.connect('dan', thirdId, 'third.org')).body.error).toBe('slack-conflict')
  expect((await p.grant().get()).data?.()?.id).toBe(stored1?.id)
  p.setInstall({ token })

  // Scope mismatch on live grant fails closed.
  p.setInstall({ scopes: [...SLACK_SCOPES, 'channels:read'], approver: 'UDAN' })
  expect((await p.connect('dan', thirdId, 'third.org')).body.error).toBe('slack-scope')
  p.setInstall({ scopes: [...SLACK_SCOPES] })

  // Disconnecting link 1 keeps link 2 working and able to notify a same-domain reviewer.
  expect((await p.call('ana', first, undefined, '/slack', 'DELETE', domain)).status).toBe(204)
  expect((await p.call('cat', otherId, undefined, '/slack', 'GET', otherDomain)).body.connected).toBe(true)
  expect((await p.call('cat', otherId, { linkMadeAt: p.made, version: 1, action: 'request', reviewers: ['dan@' + otherDomain] }, '/review', 'POST', otherDomain)).status).toBe(201)
  const sent = await p.call('cat', otherId, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'dan@' + otherDomain, preview: true }, '/slack', 'POST', otherDomain)
  expect(sent.body).toEqual({ state: 'sent', preview: false })
  expect(p.provider.uploadPrivate).not.toHaveBeenCalled()
  // No interactive buttons are attached to self-service DMs.
  const blocks = JSON.stringify(vi.mocked(p.provider.postDirect).mock.lastCall?.[3] ?? [])
  expect(blocks).not.toContain('sruja_approve')
})

it('rejects external recipients before lookup, ignores legacy v1 rows, and blocks interactions in self-service mode', async () => {
  const p = await selfServicePilot()
  expect((await p.publish('ana', first, domain, 'named')).status).toBe(201)
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  const rev = (await p.call('ana', first, undefined, '/access', 'GET')).body.revision
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'request', reviewers: ['visitor@gmail.com'], grantRevision: rev }, '/review')).status).toBe(201)
  p.provider.lookupByEmail = vi.fn(p.provider.lookupByEmail)
  vi.mocked(p.provider.lookupByEmail).mockClear()
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'visitor@gmail.com' })).status).toBe(409)
  expect(p.provider.lookupByEmail).not.toHaveBeenCalled()

  // Signed interactions are always refused in self-service mode.
  const action = await p.interact({
    type: 'block_actions', trigger_id: 'T1', container: { type: 'message', channel_id: 'D1', message_ts: '101.1' },
    actions: [{ action_id: 'sruja_approve', value: first + '.1.' + crypto.randomUUID() }],
  })
  expect(action.status).toBe(403)

  // Legacy v1 domain-bound rows cannot be decrypted in self-service mode.
  const legacyDb = aFakeDb()
  const legacyWs = slackWorkspaces(legacyDb, { appId: settings.appId, pairs: settings.pairs, key: settings.key })
  const selfWs = slackWorkspaces(legacyDb, { appId: settings.appId, selfService: true, key: settings.key })
  await legacyDb.runTransaction(tx => legacyWs.install(tx, { ownerUid: 'ana', createdAt: new Date(p.now()), mode: 'team', teamDomain: domain }, { teamId: 'TTEST', teamName: 'Legacy', token, scopes: [...SLACK_SCOPES], authedUserId: 'UANA' }, new Date(p.now()), p.made))
  expect(await selfWs.read({ ownerUid: 'ana', createdAt: new Date(p.now()), mode: 'team', teamDomain: domain, slack: { id: '1', grantId: 'x', teamId: 'TTEST', teamName: 'Legacy', scopes: [...SLACK_SCOPES], by: 'ana', at: p.made } }, new Date(p.now()))).toBeNull()
})

it('handles dynamic uninstall tombstones, same-second ties, lookup/OAuth races, inferred-revocation pinning, and dedup on reconnect', async () => {
  const p = await selfServicePilot()
  expect((await p.publish('ana', first, domain)).status).toBe(201)

  // Malformed team_id rejected by slackEvents.
  expect((await p.event({ type: 'app_uninstalled' }, 'not-a-team')).status).toBe(400)

  // Signed uninstall arriving BEFORE any row exists writes a tombstone that blocks an in-flight OAuth started in the same second.
  const start = await p.call('ana', first, { action: 'connect' })
  const state = new URL(start.body.url).searchParams.get('state')!
  expect((await p.event({ type: 'app_uninstalled' }, 'TSELF', Math.floor(p.now() / 1000))).status).toBe(200)
  expect((await p.call('ana', first, { action: 'finish', code: '1.2.3', state })).body.error).toBe('slack-conflict')
  expect((await p.grant().get()).data?.()?.ciphertext).toBeUndefined()

  // Malformed teamId is rejected immediately at connect start.
  expect((await p.call('ana', first, { action: 'connect', teamId: 'not-a-team' })).status).toBe(400)

  // Advance clock and connect cleanly; send one notice to ben.
  p.tick(3000)
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'request', reviewers: ['ben@' + domain] }, '/review')).status).toBe(201)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'ben@' + domain })).body).toEqual({ state: 'sent' })

  // Same-second uninstall clears the live grant (fail closed).
  const installSec = Math.floor(p.now() / 1000)
  expect((await p.event({ type: 'app_uninstalled' }, 'TSELF', installSec)).status).toBe(200)
  expect((await p.grant().get()).data?.()?.ciphertext).toBeUndefined()

  // Revocation is only inferred on GET (link.slack.revoked is not set), yet reconnecting still pins to TSELF.
  expect((await p.call('ana', first)).body).toEqual({ connected: false, revoked: true })
  expect((await p.call('ana', first, { action: 'connect', teamId: 'TOTHER' })).status).toBe(409)
  p.tick(3000)
  p.setInstall({ team: 'TOTHER', name: 'Other' })
  expect((await p.connect('ana', first, domain)).body.error).toBe('slack-team')
  p.setInstall({ team: 'TSELF', name: 'Self Acme' })

  // Reinstall succeeds, stale earlier uninstall event does not clear it, and duplicate send to ben is suppressed.
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  expect((await p.event({ type: 'app_uninstalled' }, 'TSELF', installSec)).status).toBe(200)
  expect((await p.call('ana', first)).body.connected).toBe(true)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'ben@' + domain })).body).toEqual({ state: 'sent', duplicate: true })

  // Uninstall during lookupByEmail interrupts delivery of a replaced reviewer.
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'replace', reviewer: 'ben@' + domain, by: 'cat@' + domain }, '/review')).status).toBe(200)
  const originalLookup = p.provider.lookupByEmail
  p.provider.lookupByEmail = async (v, e) => {
    await p.event({ type: 'app_uninstalled' }, 'TSELF', Math.floor(p.now() / 1000))
    return originalLookup(v, e)
  }
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'cat@' + domain })).status).toBe(409)
})

it('handles concurrent connect races, revoke errors, tokens_revoked, pilot uninvited events, and workspace-switch dedup', async () => {
  // Pilot mode ignores signed uninstalls for uninvited teams (no tombstone written).
  const pilotEnv = await pilot()
  await pilotEnv.event({ type: 'app_uninstalled' }, { team_id: 'TUNINVITED' })
  expect((await pilotEnv.db.collection('slackWorkspaces').doc('ATEST-TUNINVITED').get()).exists).toBe(false)

  // Concurrent connect race: Tab 1 starts with no binding, Tab 2 connects TSELF, Tab 1 finishes with TOTHER -> refused.
  const p = await selfServicePilot()
  expect((await p.publish('ana', first, domain)).status).toBe(201)
  const tab1Start = await p.call('ana', first, { action: 'connect' })
  const tab1State = new URL(tab1Start.body.url).searchParams.get('state')!
  // Simulate Tab 2 installing TSELF after Tab 1 already created its pending state (preserving Tab 1 state to test finish guard).
  const originalPending = (await p.db.collection('shares').doc(first).get()).data?.()?.slackPending
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  await p.db.runTransaction(async tx => tx.update(p.db.collection('shares').doc(first), { slackPending: originalPending }))
  p.setInstall({ team: 'TOTHER', name: 'Other' })
  expect((await p.call('ana', first, { action: 'finish', code: '1.2.3', state: tab1State })).body.error).toBe('slack-conflict')
  expect((await p.call('ana', first)).body.workspace.id).toBe('TSELF')
  p.setInstall({ team: 'TSELF', name: 'Self Acme' })

  // User oauth revocation does not clear bot credential; bot revocation does.
  expect((await p.event({ type: 'tokens_revoked', tokens: { oauth: ['UANA'] } }, 'TSELF')).status).toBe(200)
  expect((await p.call('ana', first)).body.connected).toBe(true)
  expect((await p.event({ type: 'tokens_revoked', tokens: { bot: ['UBOT'] } }, 'TSELF')).status).toBe(200)
  expect((await p.call('ana', first)).body.connected).toBe(false)

  // Explicit disconnect -> switch to TOTHER -> disconnect -> reconnect TSELF still suppresses duplicates.
  p.tick(3000)
  expect((await p.call('ana', first, undefined, '/slack', 'DELETE')).status).toBe(204)
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'request', reviewers: ['ben@' + domain] }, '/review')).status).toBe(201)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'ben@' + domain })).body).toEqual({ state: 'sent' })
  expect((await p.call('ana', first, undefined, '/slack', 'DELETE')).status).toBe(204)
  p.setInstall({ team: 'TOTHER', name: 'Other' })
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  expect((await p.call('ana', first, undefined, '/slack', 'DELETE')).status).toBe(204)
  p.setInstall({ team: 'TSELF', name: 'Self Acme' })
  expect((await p.connect('ana', first, domain)).status).toBe(200)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'ben@' + domain })).body).toEqual({ state: 'sent', duplicate: true })

  // Transient workspaces.remove() failure still returns 409 slack-revoked and marks link revoked.
  p.provider.lookupByEmail = async () => ({ ok: false, reason: 'revoked' })
  const removeSpy = vi.spyOn(p.workspaces, 'remove').mockRejectedValueOnce(new Error('transient'))
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'request', reviewers: ['cat@' + domain], }, '/review')).status).toBe(409)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'replace', reviewer: 'ben@' + domain, by: 'cat@' + domain }, '/review')).status).toBe(200)
  expect((await p.call('ana', first, { linkMadeAt: p.made, version: 1, action: 'notify', reviewer: 'cat@' + domain })).body.error).toBe('slack-revoked')
  expect(removeSpy).toHaveBeenCalledOnce()
  expect((await p.call('ana', first)).body).toEqual({ connected: false, revoked: true })
  removeSpy.mockRestore()
})
