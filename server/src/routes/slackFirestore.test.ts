import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { cardDrawer } from '../card/drawer.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { slackWorkspaces } from '../slackWorkspaces.ts'
import type { SlackProvider } from '../slackProvider.ts'

const DIAGRAM = { version: 1, layout: { shop: { x: 0, y: 0, w: 200, h: 72 } }, nodes: [{ id: 'shop', name: 'Checkout', type: 'service' }], edges: [] }
const TOKEN = 'xoxb-fake-token'

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('connects a link, and claims, sends and settles a Slack notice in Firestore once under concurrent senders, keeping the installation through a publish', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16)
  const link = `/s/${id}`
  const made = new Date(Date.UTC(2026, 11, 24))
  let uploads = 0
  const posts: string[] = []
  let post = 'ok'
  const provider: SlackProvider = {
    authorizeUrl: (redirect, state) => `https://slack.com/oauth/v2/authorize?state=${state}&redirect_uri=${encodeURIComponent(redirect)}`,
    install: async () => ({ teamId: 'TACME', teamName: 'Acme', token: TOKEN, scopes: ['chat:write', 'users:read', 'users:read.email', 'files:write'], authedUserId: 'USANA0001' }),
    // The owner's own address is looked up at the finish, and the reviewer's at the notice.
    lookupByEmail: async (_token, email) => ({ ok: true, user: { id: email.startsWith('sana') ? 'USANA0001' : 'UBEN0001', team_id: 'TACME', profile: { email } } }),
    uploadPrivate: async () => { uploads++; return 'FTEST' },
    postDirect: async (_token, userId, text) => {
      posts.push(`${userId}:${text}`)
      return post === 'ok' ? { ok: true, ts: '1' } : { ok: false, reason: post as 'uncertain' }
    },
  }
  const store = firestoreShareDb(db)
  const appId = 'A' + id.toUpperCase()
  const grant = db.collection('slackWorkspaces').doc(appId + '-TACME')
  const workspaces = slackWorkspaces(store, { appId, previews: true, pairs: 'example.org=TACME', key: btoa('x'.repeat(32)) }, () => made)
  const env: Env = {
    RECORDS: shareRecords(store, () => made, workspaces), REVIEW_WRITES: true, SLACK_NOTIFY: true, SLACK: provider, CARD: cardDrawer(),
    SLACK_CALLBACK_ORIGIN: 'https://share.example', APP_ORIGIN: 'https://app.example', clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }
  async function call(uid: string | null, method: string, path = '', body?: unknown, version?: number, at = link) {
    const request = new Request(`https://example.org${at}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(uid ? { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json' } : {}), ...(version ? { [VERSION_HEADER]: String(version) } : {}) },
    })
    const who = uid ? { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', authTime: made.getTime() / 1000, signInProvider: 'google.com' } : null
    const response = await answer(request, { ...env, verifyFirebase: async () => who }, () => made.getTime())
    const text = await response.text()
    return { status: response.status, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, text, headers: response.headers }
  }
  const notice = (version: number, reviewer = 'sben@example.org') => ({ action: 'notify', linkMadeAt: made.toISOString(), version, reviewer })
  const reviews = db.collection(`shares/${id}/reviews`)
  const linkDoc = db.collection('shares').doc(id)
  try {
    expect((await call('sana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience: 'named' })).status).toBe(201)
    expect((await call('sana', 'POST', '/access', { action: 'add-reader', email: 'sben@example.org' })).status).toBe(200)
    expect((await call('sben', 'GET')).status).toBe(200)
    expect((await call('sana', 'POST', '/review', { action: 'request', linkMadeAt: made.toISOString(), version: 1, reviewers: ['sben@example.org'] })).status).toBe(201)

    // The owner connects: Slack's answer is handed on to the app, and the owner finishes from their own session.
    const started = await call('sana', 'POST', '/slack', { action: 'connect' })
    const state = new URL(started.body.url).searchParams.get('state')
    const answered = await call(null, 'GET', `/slack/callback?code=1&state=${state}`, undefined, undefined, '')
    expect(answered.status).toBe(302)
    expect(answered.headers.get('location')).toContain(`#slack-finish=1&link=${id}&code=1&state=${state}`)
    expect(answered.text).not.toContain(TOKEN)
    const finished = await call('sana', 'POST', '/slack', { action: 'finish', code: '1', state })
    expect(finished.status).toBe(200)
    expect(finished.text).not.toContain(TOKEN)
    const stored = (await linkDoc.get()).data()!
    expect(JSON.parse(String(stored.slack))).toMatchObject({ teamId: 'TACME', teamName: 'Acme', grantId: expect.any(String), by: 'sana', scopes: ['chat:write', 'users:read', 'users:read.email', 'files:write'] })
    expect(JSON.parse(String(stored.slack)).id).toMatch(/^[0-9a-f-]{36}$/)
    const encrypted = (await grant.get()).data()
    expect(encrypted?.ciphertext).toEqual(expect.any(String))
    expect(JSON.stringify([stored, encrypted])).not.toContain(TOKEN)
    expect(stored.slackPending).toBeUndefined()

    // Five senders at once: one claim lands, one message goes, and the rest are told what became of it.
    const five = await Promise.all(Array.from({ length: 5 }, () => call('sana', 'POST', '/slack', { ...notice(1), preview: true })))
    expect(uploads).toBe(1)
    expect(five.some(one => one.body.preview === true)).toBe(true)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toBe(`UBEN0001:Please review version 1 in Sruja: https://app.example/#s=${id}&v=1&m=${encodeURIComponent(made.toISOString())}`)
    expect(five.filter((one) => one.body.state === 'sent' && one.body.duplicate === undefined)).toHaveLength(1)
    expect(five.filter((one) => one.body.duplicate === true)).toHaveLength(4)
    const row = reviews.doc('1')
    const after = (await row.get()).data()!
    expect(JSON.parse(String(after.review)).notified['sben@example.org']).toMatchObject({ teamId: 'TACME', generation: 0, state: 'sent', by: 'sana', ts: '1' })
    // The settle changed the review alone: the fields a query asks for stand.
    expect(after.waitingFor).toEqual(['sben@example.org'])
    expect(after.n).toBe(1)
    expect(after.linkMadeAt.toDate().getTime()).toBe(made.getTime())
    // A retry after the settle is told it went, and sends nothing.
    expect(await call('sana', 'POST', '/slack', notice(1))).toMatchObject({ status: 200, body: { state: 'sent', duplicate: true } })
    expect(posts).toHaveLength(1)

    // A publish rewrites the link document and carries the installation; the review is kept.
    expect((await call('sana', 'PUT', '', { title: 'Shop', diagram: { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'pay', name: 'Payments', type: 'service' }] }, days: 30 }, 1)).status).toBe(200)
    expect(JSON.parse(String((await linkDoc.get()).data()!.slack)).teamId).toBe('TACME')
    expect((await row.get()).exists).toBe(true)
    expect((await call('sana', 'POST', '/review', { action: 'request', linkMadeAt: made.toISOString(), version: 2, reviewers: ['sben@example.org'] })).status).toBe(201)

    // An outcome Slack did not confirm is kept as such: the retry says so and sends nothing again.
    post = 'uncertain'
    expect(await call('sana', 'POST', '/slack', notice(2))).toMatchObject({ status: 200, body: { state: 'uncertain' } })
    expect(await call('sana', 'POST', '/slack', notice(2))).toMatchObject({ status: 200, body: { state: 'uncertain', duplicate: true } })
    expect(posts).toHaveLength(2)
    expect(JSON.parse(String((await reviews.doc('2').get()).data()!.review)).notified['sben@example.org'].state).toBe('uncertain')
    // The reviewer decides in Sruja either way, and a decided reviewer is told nothing more.
    expect((await call('sben', 'POST', '/review', { action: 'approve', linkMadeAt: made.toISOString(), version: 2, reason: '' })).body.outcome).toBe('approved')
    expect(await call('sana', 'POST', '/slack', notice(2))).toMatchObject({ status: 409, body: { error: 'reviewer-decided' } })

    // The installation goes with the owner, in the transaction that hands the link over: the new owner has none, and the old
    // one cannot withdraw what is no longer theirs.
    expect((await call('sana', 'POST', '/access', { action: 'offer', email: 'sben@example.org' })).status).toBe(200)
    expect((await call('sben', 'POST', '/access', { action: 'accept-ownership' })).status).toBe(200)
    expect((await linkDoc.get()).data()!.slack).toBeUndefined()
    expect(await call('sben', 'GET', '/slack')).toMatchObject({ status: 200, body: { connected: false, revoked: false } })
    expect(await call('sben', 'POST', '/slack', notice(1))).toMatchObject({ status: 409, body: { error: 'slack-none' } })
    expect(await call('sana', 'DELETE', '/slack')).toMatchObject({ status: 403 })

    expect((await call('sben', 'POST', '/slack', { action: 'use-workspace' })).status).toBe(200)
    expect((await call('sben', 'GET', '/slack')).body.connected).toBe(true)
    // Disconnecting the link keeps the shared grant.
    expect((await call('sben', 'DELETE', '/slack')).status).toBe(204)
    expect((await grant.get()).data()?.ciphertext).toBe(encrypted?.ciphertext)
    expect((await call('sben', 'DELETE')).status).toBe(204)
    expect((await reviews.get()).empty).toBe(true)
    expect((await linkDoc.get()).exists).toBe(false)
  } finally {
    await grant.delete()
    await db.recursiveDelete(linkDoc)
    await db.terminate()
  }
}, 60_000)
