import { mayPublish, mayRead } from '../accessRules.ts'
import { counted as countedAddress, corsOf, readToLimit, reply, type Allowed } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import {
  createPkcePair,
  parseTeamsState,
  readTeamsBindFinish,
  readTeamsBindStart,
  readTeamsConnect,
  readTeamsFinish,
  readTeamsNotify,
  readTeamsUnbind,
  teamsConnectionSummary,
  teamsInstallationActiveFor,
  teamsStateOf,
  type TeamsServiceProvider,
} from '../teamsReviewAuth.ts'
import { deliverTeamsReviewNotice } from '../teamsReviewDelivery.ts'
import { verifyTeamsRecipient } from '../teamsReviewRules.ts'
import { verifiedPerson } from './reader.ts'
import { admitWithoutTelling, ownerWriteRefusal } from './team.ts'

/*
 * `GET /teams/callback`: fixed unauthenticated Entra callback path for owner installs and reviewer self-bindings.
 * Never exchanges codes on GET; redirects code + state to the app fragment for session-authenticated completion.
 *
 * `GET`, `POST`, and `DELETE /s/{id}/teams`: connection summary, owner connect/finish/disconnect, verified
 * account binding (bind-start/bind-finish/unbind), and explicit single-recipient private Teams review notice.
 */

const CODE_LIMIT = 2048

async function readBody(request: Request): Promise<unknown | 'word'> {
  const body = await readToLimit(request, 4096)
  if (!body.ok) return 'word'
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes))
  } catch {
    return 'word'
  }
}

const appOf = (env: Env): string => (env.APP_ORIGIN ?? 'https://app.sruja.ai').trim().replace(/\/+$/, '')

function appOrigin(env: Env): string | null {
  const app = appOf(env)
  try {
    const parsed = new URL(app)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? app : null
  } catch {
    return null
  }
}

function callbackOrigin(env: Env): string | null {
  const raw = (env.TEAMS_CALLBACK_ORIGIN ?? '').trim().replace(/\/+$/, '')
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && parsed.origin === raw ? raw : null
  } catch {
    return null
  }
}

const escapeAttr = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function notConnectedPage(back: string | null): Response {
  const title = 'Microsoft Teams was not connected'
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
    `<body><h1>${title}</h1><p>The link is unchanged. Return to Sruja and connect again.</p>${back === null ? '' : `<p><a href="${escapeAttr(back)}">Open Sruja</a></p>`}</body></html>`
  return new Response(html, {
    status: 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      Vary: 'Origin',
    },
  })
}

async function exchangeAndVerifyEntra(
  provider: TeamsServiceProvider,
  srujaUid: string,
  code: string,
  claimed: { tenantId: string; redirect: string; codeVerifier: string; nonce: string },
  now: number,
  allowed: Allowed,
): Promise<{ ok: true; entraObjectId: string; teamsUserId?: string } | { ok: false; response: Response }> {
  const exchanged = await provider.auth.exchangeCode({
    tenantId: claimed.tenantId,
    code,
    redirectUri: claimed.redirect,
    codeVerifier: claimed.codeVerifier,
    expectedNonce: claimed.nonce,
  }).catch(() => ({ ok: false as const, reason: 'uncertain' as const }))
  if (!exchanged.ok) {
    return {
      ok: false,
      response: exchanged.reason === 'limited' ? reply(429, allowed, { error: 'teams-limited' })
        : exchanged.reason === 'uncertain' ? reply(503, allowed, { error: 'unknown' })
          : reply(400, allowed, { error: 'teams-refused' }),
    }
  }
  const id = exchanged.identity
  if (id.nonce !== claimed.nonce || id.tenantId.toLowerCase() !== claimed.tenantId.toLowerCase()) {
    return { ok: false, response: reply(409, allowed, { error: 'teams-tenant-mismatch' }) }
  }
  const looked = await provider.transport.lookupUser(claimed.tenantId, id.entraObjectId)
    .catch(() => ({ ok: false as const, reason: 'failed' as const }))
  if (!looked.ok) {
    return {
      ok: false,
      response: looked.reason === 'limited' ? reply(429, allowed, { error: 'teams-limited' }) : reply(409, allowed, { error: 'teams-unmapped' }),
    }
  }
  const checked = verifyTeamsRecipient({
    expectedTenantId: claimed.tenantId,
    expectedSrujaUid: srujaUid,
    binding: {
      srujaUid,
      tenantId: claimed.tenantId,
      entraObjectId: id.entraObjectId,
      verified: true,
      verificationSource: 'oidc-signed-binding',
      boundAt: new Date(now).toISOString(),
      ...(id.teamsUserId === undefined ? {} : { teamsUserId: id.teamsUserId }),
    },
    directoryUser: looked.user,
  })
  if (!checked.ok) return { ok: false, response: reply(409, allowed, { error: checked.reason }) }
  return checked
}

export async function teamsCallback(request: Request, env: Env, allowed: Allowed, now: number): Promise<Response> {
  const asked = new URL(request.url).searchParams
  const code = asked.get('code') ?? ''
  const state = asked.get('state') ?? ''
  const app = appOrigin(env)
  const within = env.UPLOADS ? (await env.UPLOADS.limit({ key: `teams-callback:${countedAddress(env.clientAddress(request))}` })).success : true
  const parsed = within && env.RECORDS ? parseTeamsState(state) : null
  const waiting = parsed && app !== null && code !== '' && code.length <= CODE_LIMIT
    ? await env.RECORDS!.pendingTeamsCallback(parsed.id, state, parsed.purpose, new Date(now)).catch(() => null)
    : null
  if (!parsed || !waiting || app === null) {
    return notConnectedPage(app === null ? null : parsed ? `${app}/#s=${parsed.id}` : `${app}/`)
  }
  const flag = parsed.purpose === 'connect' ? 'teams-finish' : 'teams-bind-finish'
  const fragment = new URLSearchParams({ [flag]: '1', link: parsed.id, code, state })
  return new Response(null, {
    status: 302,
    headers: { Location: `${app}/#${fragment}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...corsOf(allowed) },
  })
}

export async function teamTeams(
  request: Request,
  env: Env,
  name: string,
  record: ShareRecord | null,
  gone: boolean,
  allowed: Allowed,
  now: number,
): Promise<Response> {
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed)
  if (access instanceof Response) return access
  const { record: link, who } = access
  const person = verifiedPerson(who)
  const records = env.RECORDS!
  const provider = env.TEAMS
  const epoch = link.ownershipEpoch ?? 0

  if (request.method === 'GET') {
    const canSeeConnection = mayPublish(link, person.uid, new Date(now))
    const canBind = mayRead(link, person.uid)
    if (!canSeeConnection && !canBind) return reply(403, allowed, { error: 'word' })
    const summary = teamsConnectionSummary(link.teams, link.ownerUid, epoch)
    const myBinding = summary.connected ? await records.teamsBindingFor(link, person.uid).catch(() => null) : null
    return reply(200, allowed, {
      ...(canSeeConnection ? summary : { connected: summary.connected, revoked: summary.revoked }),
      myBinding: myBinding ? { bound: true, boundAt: myBinding.boundAt } : { bound: false },
    })
  }

  if (request.method === 'DELETE') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const outcome = await records.disconnectTeams(name, link).catch(() => null)
    return outcome === null ? reply(503, allowed, { error: 'unknown' }) : outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
  }

  if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' })
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `teams:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  if (!person.email) return reply(403, allowed, { error: 'word' })

  const body = await readBody(request)
  if (body === 'word') return reply(400, allowed, { error: 'word' })

  const connectAsked = readTeamsConnect(body)
  if (connectAsked !== 'word') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const origin = callbackOrigin(env)
    if (!provider || origin === null) return reply(503, allowed, { error: 'setup' })
    const existing = link.teams
    const isSameOwnerRevoked = existing && existing.ownerUid === who.uid && existing.ownershipEpoch === epoch && (existing.state === 'revoked' || existing.revokedAt !== undefined)
    if (isSameOwnerRevoked && connectAsked.tenantId !== existing.tenantId.toLowerCase()) return reply(409, allowed, { error: 'teams-tenant-mismatch' })
    const expectedTenantId = isSameOwnerRevoked ? existing.tenantId.toLowerCase() : connectAsked.tenantId
    const pkce = await createPkcePair()
    const nonce = crypto.randomUUID()
    const state = teamsStateOf(name, 'connect', crypto.randomUUID())
    const redirect = `${origin}/teams/callback`
    const outcome = await records.beginTeamsConnect(name, link, {
      state, by: who.uid, tenantId: connectAsked.tenantId, expectedTenantId, redirect, nonce, codeVerifier: pkce.codeVerifier, at: new Date(now).toISOString(),
    }).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome !== 'ok') return ownerWriteRefusal(outcome, allowed)
    return reply(200, allowed, {
      url: provider.auth.authorizeUrl({ tenantId: connectAsked.tenantId, redirectUri: redirect, state, nonce, codeChallenge: pkce.codeChallenge }),
    })
  }

  const finished = readTeamsFinish(body, name)
  if (finished !== 'word') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    if (!provider) return reply(503, allowed, { error: 'setup' })
    const claimed = await records.claimTeamsPending(name, link, finished.state, who.uid, new Date(now)).catch(() => null)
    if (claimed === null) return reply(503, allowed, { error: 'unknown' })
    if (claimed === 'gone') return reply(404, allowed, { error: 'none' })
    if (claimed === 'refused') return reply(409, allowed, { error: 'none' })
    const dropPending = () => records.clearTeamsPending(name, link, claimed.finishId).catch(() => {})
    const checked = await exchangeAndVerifyEntra(provider, who.uid, finished.code, claimed, now, allowed)
    if (!checked.ok) { await dropPending(); return checked.response }
    const saved = await records.finishTeamsConnect(name, link, finished.state, claimed.finishId, {
      tenantId: claimed.tenantId,
      botAppId: provider.auth.botAppId,
      botId: provider.auth.botId,
      serviceUrl: provider.auth.serviceUrl,
      ownerEmail: person.email,
      ownerEntraObjectId: checked.entraObjectId,
      ...(checked.teamsUserId === undefined ? {} : { teamsUserId: checked.teamsUserId }),
    }, who.uid, new Date(now)).catch(() => null)
    if (saved === null) return reply(503, allowed, { error: 'unknown' })
    if (saved === 'gone') return reply(404, allowed, { error: 'none' })
    if (typeof saved === 'string') return reply(403, allowed, { error: 'word' })
    return reply(200, allowed, {
      connected: true,
      installation: { id: saved.installation.installationId, tenantId: saved.installation.tenantId, at: saved.installation.installedAt },
    })
  }

  if (readTeamsBindStart(body) !== 'word') {
    if (!mayRead(link, person.uid)) return reply(403, allowed, { error: 'restricted' })
    const origin = callbackOrigin(env)
    if (!provider || origin === null) return reply(503, allowed, { error: 'setup' })
    if (!teamsInstallationActiveFor(link.teams, link.ownerUid, epoch)) return reply(409, allowed, { error: 'installation-inactive' })
    const pkce = await createPkcePair()
    const nonce = crypto.randomUUID()
    const state = teamsStateOf(name, 'bind', crypto.randomUUID())
    const redirect = `${origin}/teams/callback`
    const outcome = await records.beginTeamsBind(link, person, {
      state, srujaUid: person.uid, tenantId: link.teams.tenantId, installationId: link.teams.installationId,
      installationGeneration: link.teams.installationGeneration, redirect, nonce, codeVerifier: pkce.codeVerifier, at: new Date(now).toISOString(),
    }).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome === 'gone') return reply(404, allowed, { error: 'none' })
    if (outcome === 'inactive') return reply(409, allowed, { error: 'installation-inactive' })
    if (outcome !== 'ok') return reply(403, allowed, { error: 'restricted' })
    return reply(200, allowed, {
      url: provider.auth.authorizeUrl({ tenantId: link.teams.tenantId, redirectUri: redirect, state, nonce, codeChallenge: pkce.codeChallenge }),
    })
  }

  const bindFinished = readTeamsBindFinish(body, name)
  if (bindFinished !== 'word') {
    if (!provider) return reply(503, allowed, { error: 'setup' })
    const claimed = await records.claimTeamsBindPending(link, person, bindFinished.state, new Date(now)).catch(() => null)
    if (claimed === null) return reply(503, allowed, { error: 'unknown' })
    if (claimed === 'gone') return reply(404, allowed, { error: 'none' })
    if (claimed === 'refused') return reply(409, allowed, { error: 'none' })
    const dropPending = () => records.clearTeamsBindPending(name, link, person.uid, claimed.finishId).catch(() => {})
    const checked = await exchangeAndVerifyEntra(provider, person.uid, bindFinished.code, claimed, now, allowed)
    if (!checked.ok) { await dropPending(); return checked.response }
    const saved = await records.finishTeamsBind(link, person, bindFinished.state, claimed.finishId, {
      tenantId: claimed.tenantId, entraObjectId: checked.entraObjectId,
      ...(checked.teamsUserId === undefined ? {} : { teamsUserId: checked.teamsUserId }),
    }, new Date(now)).catch(() => null)
    if (saved === null) return reply(503, allowed, { error: 'unknown' })
    if (saved !== 'ok') return reply(409, allowed, { error: 'installation-stale' })
    return reply(200, allowed, { bound: true, boundAt: new Date(now).toISOString() })
  }

  const unbindAsked = readTeamsUnbind(body)
  if (unbindAsked !== 'word') {
    const outcome = await records.clearTeamsBinding(name, link, person.uid, unbindAsked.uid ?? person.uid).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome === 'gone') return reply(404, allowed, { error: 'none' })
    return outcome === 'ok' ? reply(204, allowed) : reply(403, allowed, { error: 'word' })
  }

  const asked = readTeamsNotify(body, name)
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  if (!provider) return reply(503, allowed, { error: 'setup' })
  const ctx = await records.teamsNotifyContext(link, person, asked).catch(() => null)
  if (ctx === null) return reply(503, allowed, { error: 'unknown' })
  if (ctx === false) return reply(403, allowed, { error: 'restricted' })
  if ('error' in ctx) {
    if (ctx.error === 'sender-unauthorized') return reply(403, allowed, { error: 'word' })
    if (ctx.error === 'review-not-live' || ctx.error === 'version-missing') return reply(409, allowed, { error: 'none' })
    return reply(409, allowed, { error: ctx.error })
  }
  const deps = records.teamsDeliveryDeps(link, asked)
  const verifyAddress = env.verifyTeamsRecipientAddress
  if (!verifyAddress) return reply(503, allowed, { error: 'setup' })
  if (!await verifyAddress(ctx.recipientUid, ctx.binding.srujaEmail).catch(() => false)) {
    return reply(409, allowed, { error: 'teams-unmapped' })
  }
  const result = await deliverTeamsReviewNotice(
    {
      ...deps,
      transport: provider.transport,
      nowIso: () => new Date(now).toISOString(),
      preSendGuard: {
        async verifyStillAuthorized(input) {
          if (!await verifyAddress(ctx.recipientUid, ctx.binding.srujaEmail).catch(() => false)) return { ok: false, reason: 'teams-unmapped' }
          return deps.preSendGuard.verifyStillAuthorized(input)
        },
      },
    },
    ctx.installation,
    {
      shareId: name,
      linkMadeAt: asked.linkMadeAt,
      version: asked.version,
      assignmentGeneration: ctx.assignmentGeneration,
      currentOwnerUid: link.ownerUid,
      currentOwnershipEpoch: ctx.ownershipEpoch,
      senderUid: person.uid,
      senderAuthorized: true,
      reviewLive: true,
      versionInHistory: true,
      reviewerUid: ctx.recipientUid,
      reviewerAssigned: true,
      reviewerDecided: false,
      reviewerCanOpenLink: true,
      recipientBinding: ctx.binding,
      pageUrl: appOf(env),
    },
  )
  if (result.ok) return reply(200, allowed, { state: 'sent' })
  if (result.status === 'duplicate') {
    const state = result.reason === 'already-pending' ? 'sending' : result.reason === 'already-uncertain' ? 'uncertain' : 'sent'
    return reply(200, allowed, { state, duplicate: true })
  }
  if (result.status === 'uncertain') return reply(200, allowed, { state: 'uncertain' })
  if (result.status === 'limited') return reply(429, allowed, { error: 'teams-limited', ...(result.retryAfterMs === undefined ? {} : { retryAfterMs: result.retryAfterMs }) })
  if (result.status === 'revoked') return reply(409, allowed, { error: 'installation-revoked' })
  if (result.status === 'not-installed') return reply(409, allowed, { error: 'teams-not-installed' })
  if (result.status === 'refused') return reply(409, allowed, { error: result.reason })
  return reply(502, allowed, { error: 'teams-refused' })
}
