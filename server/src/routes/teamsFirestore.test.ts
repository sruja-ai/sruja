import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import type { TeamsServiceProvider } from '../teamsReviewAuth.ts'
import type { TeamsTransport } from '../teamsReviewTransport.ts'

const DIAGRAM = { version: 1, nodes: [{ id: 'shop', name: 'Checkout', type: 'service' }], edges: [] }
const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const BOT_APP_ID = '33333333-3333-4333-8333-333333333333'
const ANA_OID = '44444444-4444-4444-8444-444444444444'
const BEN_OID = '55555555-5555-4555-8555-555555555555'

it.runIf(process.env.FIRESTORE_EMULATOR_HOST).each(['named', 'workspace'])('%s connects, binds, claims, guards, sends once under concurrency, transfers ownership, revokes, and cleans up Teams state in Firestore', async (audience) => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16)
  const link = `/s/${id}`
  const made = new Date(Date.UTC(2026, 11, 27))
  const posts: string[] = []
  let nextSend: 'ok' | 'uncertain' | 'revoked' = 'ok'
  let onCreateConversation: (() => Promise<void>) | undefined

  const transport: TeamsTransport = {
    acquireBotToken: async () => ({ ok: true, accessToken: 'bot-tok-synthetic' }),
    lookupUser: async (tenantId, entraObjectId) => ({
      ok: true,
      user: {
        id: entraObjectId,
        tenantId,
        userType: 'Member',
        userPrincipalName: entraObjectId === ANA_OID ? 'tana@example.org' : 'tben@example.org',
        mail: entraObjectId === ANA_OID ? 'tana@example.org' : 'tben@example.org',
        accountEnabled: true,
        isBot: false,
      },
    }),
    createPersonalConversation: async () => {
      if (onCreateConversation) await onCreateConversation()
      return { ok: true, conversationId: 'a:1personal-conv' }
    },
    sendPersonalCard: async (params) => {
      posts.push(JSON.stringify({ to: params.recipientId, summary: params.summary, url: params.cardAttachment.content.actions[0]?.url }))
      if (nextSend === 'uncertain') return { ok: false, reason: 'uncertain', errorCode: 'ServiceUnavailable' }
      if (nextSend === 'revoked') return { ok: false, reason: 'revoked', errorCode: 'InvalidAuthenticationToken' }
      return { ok: true, activityId: `act-${posts.length}` }
    },
  }

  const teams: TeamsServiceProvider = {
    transport,
    auth: {
      botAppId: BOT_APP_ID,
      botId: `28:${BOT_APP_ID}`,
      serviceUrl: 'https://smba.trafficmanager.net/amer/',
      authorizeUrl: ({ tenantId, redirectUri, state, nonce }) =>
        `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&nonce=${encodeURIComponent(nonce)}`,
      exchangeCode: async ({ tenantId, code, expectedNonce }) => ({
        ok: true,
        identity: {
          tenantId,
          entraObjectId: code === 'ana-code' ? ANA_OID : BEN_OID,
          nonce: expectedNonce,
          teamsUserId: code === 'ana-code' ? '29:anaTeamsUser12345' : '29:benTeamsUser12345',
        },
      }),
    },
  }

  const env: Env = {
    RECORDS: shareRecords(firestoreShareDb(db), () => made),
    REVIEW_WRITES: true,
    TEAMS_NOTIFY: true,
    TEAMS: teams,
    verifyTeamsRecipientAddress: async (uid, email) => email === `${uid}@example.org`,
    TEAMS_CALLBACK_ORIGIN: 'https://share.example',
    APP_ORIGIN: 'https://app.example',
    clientAddress: () => '192.0.2.1',
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
  }

  async function call(uid: string | null, method: string, path = '', body?: unknown, version?: number, at = link, overrideEnv: Partial<Env> = {}) {
    const request = new Request(`https://example.org${at}${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        ...(uid ? { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json' } : {}),
        ...(version ? { [VERSION_HEADER]: String(version) } : {}),
      },
    })
    const who = uid ? { uid, email: `${uid}@example.org`, emailVerified: true, hd: 'example.org', authTime: made.getTime() / 1000, signInProvider: 'google.com' } : null
    const response = await answer(request, { ...env, ...overrideEnv, verifyFirebase: async () => who }, () => made.getTime())
    const text = await response.text()
    return {
      status: response.status,
      body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null,
      text,
      headers: response.headers,
    }
  }

  const notify = (version: number, reviewer = 'tben@example.org') => ({ action: 'notify', linkMadeAt: made.toISOString(), version, reviewer })
  const linkDoc = db.collection('shares').doc(id)
  const reviews = db.collection(`shares/${id}/reviews`)
  const bindings = db.collection(`shares/${id}/teamsBindings`)

  try {
    // Default-off flag returns 404.
    expect((await call('tana', 'GET', '/teams', undefined, undefined, link, { TEAMS_NOTIFY: false })).status).toBe(404)
    expect((await call(null, 'GET', '/teams/callback?code=x&state=y', undefined, undefined, '', { TEAMS_NOTIFY: false })).status).toBe(404)

    expect((await call('tana', 'PUT', '', { title: 'Shop', diagram: DIAGRAM, days: 30, audience })).status).toBe(201)
    if (audience === 'named') expect((await call('tana', 'POST', '/access', { action: 'add-reader', email: 'tben@example.org' })).status).toBe(200)
    expect((await call('tben', 'GET')).status).toBe(200)
    expect((await call('tana', 'POST', '/review', { action: 'request', linkMadeAt: made.toISOString(), version: 1, reviewers: ['tben@example.org'] })).status).toBe(201)

    // Owner connects single tenant with PKCE + nonce.
    const started = await call('tana', 'POST', '/teams', { action: 'connect', tenantId: TENANT_ID })
    expect(started.status).toBe(200)
    const state = new URL(started.body.url).searchParams.get('state')!
    const cb = await call(null, 'GET', `/teams/callback?code=ana-code&state=${encodeURIComponent(state)}`, undefined, undefined, '')
    expect(cb.status).toBe(302)
    expect(cb.headers.get('location')).toContain(`#teams-finish=1&link=${id}&code=ana-code&state=`)
    const finished = await call('tana', 'POST', '/teams', { action: 'finish', code: 'ana-code', state })
    expect(finished.status).toBe(200)
    expect(finished.body).toMatchObject({ connected: true, installation: { tenantId: TENANT_ID } })
    expect(finished.text).not.toContain(ANA_OID)

    // Before reviewer binds their Teams account, delivery refuses cleanly with teams-unmapped.
    expect(await call('tana', 'POST', '/teams', notify(1))).toMatchObject({ status: 409, body: { error: 'teams-unmapped' } })
    expect(posts).toHaveLength(0)

    // Reviewer self-binds their verified Entra OID.
    const bindStart = await call('tben', 'POST', '/teams', { action: 'bind-start' })
    expect(bindStart.status).toBe(200)
    const pending = await linkDoc.collection('teamsBindPending').doc('tben').get()
    expect(pending.get('expiresAt').toMillis()).toBe(made.getTime() + 600_000)
    const bindState = new URL(bindStart.body.url).searchParams.get('state')!
    const bindCb = await call(null, 'GET', `/teams/callback?code=ben-code&state=${encodeURIComponent(bindState)}`, undefined, undefined, '')
    expect(bindCb.status).toBe(302)
    expect(bindCb.headers.get('location')).toContain(`#teams-bind-finish=1&link=${id}&code=ben-code&state=`)
    const bindDone = await call('tben', 'POST', '/teams', { action: 'bind-finish', code: 'ben-code', state: bindState })
    expect(bindDone.status).toBe(200)
    expect(bindDone.body).toMatchObject({ bound: true })

    // A second account with the same verified address cannot redirect the notice.
    const ben = (await bindings.doc('tben').get()).data()!
    const other = { ...JSON.parse(ben.binding), srujaUid: 'other' }
    await bindings.doc('other').set({ ...ben, binding: JSON.stringify(other) })
    expect((await call('tana', 'POST', '/teams', notify(1))).body.error).toBe('teams-unmapped')
    await bindings.doc('other').delete()
    expect(posts).toHaveLength(0)

    // Five concurrent senders -> strictly one post, four duplicates.
    const five = await Promise.all(Array.from({ length: 5 }, () => call('tana', 'POST', '/teams', notify(1))))
    expect(posts).toHaveLength(1)
    expect(posts[0]).toContain(`https://app.example/#s=${id}&v=1&m=${encodeURIComponent(made.toISOString())}`)
    expect(five.filter((one) => one.body.state === 'sent' && one.body.duplicate === undefined)).toHaveLength(1)
    expect(five.filter((one) => one.body.duplicate === true)).toHaveLength(4)

    // Retry after sent sends nothing.
    expect(await call('tana', 'POST', '/teams', notify(1))).toMatchObject({ status: 200, body: { state: 'sent', duplicate: true } })
    expect(posts).toHaveLength(1)

    const view = async () => (await call('tana', 'GET', '/review')).body.reviews[0].reviewers[0].teamsNotified
    expect(await view()).toMatchObject({ state: 'sent' })
    const stored = JSON.parse((await reviews.doc('1').get()).get('review'))
    const notice = Object.values(stored.teamsNotifiedByKey)[0] as { state: string; at: string }
    notice.state = 'pending'
    await reviews.doc('1').update({ review: JSON.stringify(stored) })
    expect(await view()).toMatchObject({ state: 'sending' })
    notice.at = new Date(made.getTime() - 300_000).toISOString()
    await reviews.doc('1').update({ review: JSON.stringify(stored) })
    expect(await view()).toMatchObject({ state: 'uncertain' })
    expect((await call('tana', 'POST', '/teams', notify(1))).body).toMatchObject({ state: 'uncertain', duplicate: true })
    expect(posts).toHaveLength(1)
    await bindings.doc('tben').update({ expiresAt: new Date(made.getTime() + 60_000) })
    // Publish preserves Teams installation and sequence counter.
    if (audience === 'named') expect((await call('tana', 'POST', '/access', { action: 'add-reader', email: 'tcat@example.org' })).status).toBe(200)
    expect((await call('tana', 'POST', '/access', { action: 'invite', email: 'tcat@example.org' })).status).toBe(200)
    expect((await call('tcat', 'POST', '/access', { action: 'accept-invitation' })).status).toBe(200)
    expect((await call('tcat', 'PUT', '', { title: 'Shop', diagram: { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'pay', name: 'Payments', type: 'service' }] }, days: 30 }, 1)).status).toBe(200)
    expect(JSON.parse(String((await linkDoc.get()).data()!.teams)).installationGeneration).toBe(1)
    expect((await bindings.doc('tben').get()).get('expiresAt')).toEqual((await linkDoc.get()).get('expiresAt'))
    expect((await call('tcat', 'POST', '/review', { action: 'request', linkMadeAt: made.toISOString(), version: 2, reviewers: ['tben@example.org', 'tana@example.org'] })).status).toBe(201)

    // Uncertain send blocks retries.
    nextSend = 'uncertain'
    expect(await call('tana', 'POST', '/teams', notify(2))).toMatchObject({ status: 200, body: { state: 'uncertain' } })
    expect(await call('tana', 'POST', '/teams', notify(2))).toMatchObject({ status: 200, body: { state: 'uncertain', duplicate: true } })
    expect(posts).toHaveLength(2)

    // The owner's connect session also binds the owner as a reviewer for a publisher.
    nextSend = 'ok'
    expect((await call('tcat', 'POST', '/teams', notify(2, 'tana@example.org'))).body).toMatchObject({ state: 'sent' })
    expect(posts[2]).toContain('29:anaTeamsUser12345')

    // Disconnect preserves teamsInstallSeq so reconnect advances installationGeneration to 2.
    expect((await call('tana', 'DELETE', '/teams')).status).toBe(204)
    expect((await bindings.get()).empty).toBe(true)
    const restart = await call('tana', 'POST', '/teams', { action: 'connect', tenantId: TENANT_ID })
    const reState = new URL(restart.body.url).searchParams.get('state')!
    expect((await call('tana', 'POST', '/teams', { action: 'finish', code: 'ana-code', state: reState })).status).toBe(200)
    expect(JSON.parse(String((await linkDoc.get()).data()!.teams)).installationGeneration).toBe(2)

    // Mid-flight revocation during createPersonalConversation stops send via mandatory preSendGuard.
    const reBindStart = await call('tben', 'POST', '/teams', { action: 'bind-start' })
    const reBindState = new URL(reBindStart.body.url).searchParams.get('state')!
    expect((await call('tben', 'POST', '/teams', { action: 'bind-finish', code: 'ben-code', state: reBindState })).status).toBe(200)
    expect((await call('tana', 'PUT', '', { title: 'Shop', diagram: { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'inv', name: 'Inventory', type: 'service' }] }, days: 30 }, 2)).status).toBe(200)
    expect((await call('tana', 'POST', '/review', { action: 'request', linkMadeAt: made.toISOString(), version: 3, reviewers: ['tben@example.org'] })).status).toBe(201)
    onCreateConversation = async () => {
      const current = JSON.parse(String((await linkDoc.get()).data()!.teams))
      await linkDoc.update({ teams: JSON.stringify({ ...current, state: 'revoked', revokedAt: made.toISOString() }) })
    }
    const stopped = await call('tana', 'POST', '/teams', notify(3))
    expect(stopped).toMatchObject({ status: 409, body: { error: 'installation-revoked' } })
    expect(posts).toHaveLength(3)
    onCreateConversation = undefined

    // Ownership transfer clears Teams installation/bindings and bumps ownershipEpoch.
    expect((await call('tana', 'POST', '/access', { action: 'offer', email: 'tben@example.org' })).status).toBe(200)
    expect((await call('tben', 'POST', '/access', { action: 'accept-ownership' })).status).toBe(200)
    const afterTransfer = (await linkDoc.get()).data()!
    expect(afterTransfer.teams).toBeUndefined()
    expect(afterTransfer.ownershipEpoch).toBe(1)
    expect((await call('tana', 'DELETE', '/teams')).status).toBe(403)
    expect((await call('tben', 'GET', '/teams')).body).toMatchObject({ connected: false, revoked: false, myBinding: { bound: false } })

    // Stopping link cleans up subcollections.
    expect((await call('tben', 'DELETE')).status).toBe(204)
    expect((await reviews.get()).empty).toBe(true)
    expect((await bindings.get()).empty).toBe(true)
  } finally {
    await db.recursiveDelete(linkDoc)
    await db.terminate()
  }
}, 60_000)
