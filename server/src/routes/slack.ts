import { reviewBlocks } from '../slackCard.ts'
import { attachWorkspace } from './slackWorkspace.ts'
import { mayPublish } from '../accessRules.ts'
import { corsOf, faultText, readToLimit, reply, type Allowed } from '../http.ts'
import type { ShareRecord, SlackSettlement } from '../records.ts'
import { linkInState, readSlackConnect, readSlackFinish, readSlackNotice, slackRecipientOf, slackWorkspaceOf, slackInstalledBy, stateOf, type SlackPending } from '../slackRules.ts'
import type { Env } from '../service.ts'
import { reviewNoticeLink, reviewNoticeMessage } from '../words.ts'
import { verifiedPerson } from './reader.ts'
import { admitWithoutTelling, ownerWriteRefusal } from './team.ts'

/*
 * `GET /slack/callback`: the fixed path Slack sends a connect back to, for every link. It exchanges nothing: it hands Slack's code
 * and the state on to the app, which finishes the connect from the owner's own session.
 *
 * `GET`, `POST` and `DELETE /s/{id}/slack`: the Slack workspace a link is connected to, the connect an owner starts, the finish of
 * it, and one private notice to a reviewer. Nothing here changes who may open the link, and no decision is made anywhere but in Sruja.
 */

/** Slack's words for an installation that was granted less than a notice needs: the owner must connect again. */
const NO_SCOPE = new Set(['missing_scope', 'no_permission', 'not_allowed_token_type', 'team_access_not_granted', 'app_access_restricted'])
const CODE_LIMIT = 512

/** The body of a POST, read up to a small limit, or `'word'` when it is not JSON. */
async function readBody(request: Request): Promise<unknown | 'word'> {
  const body = await readToLimit(request, 4096)
  if (!body.ok) return 'word'
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes))
  } catch {
    return 'word'
  }
}

/** Where the app lives, for the link a notice carries and the window a connect comes back to. The default is the one the channel notices use. */
const appOf = (env: Env): string => (env.APP_ORIGIN ?? 'https://app.sruja.ai').trim().replace(/\/+$/, '')

/** The app's address, or null where it is not one to send a window to. */
function appOrigin(env: Env): string | null {
  const app = appOf(env)
  try {
    const parsed = new URL(app)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? app : null
  } catch {
    return null
  }
}

/** Where this service can be reached for Slack's callback: a clean https origin with no path, query or fragment. */
function callbackOrigin(env: Env): string | null {
  const raw = (env.SLACK_CALLBACK_ORIGIN ?? '').trim().replace(/\/+$/, '')
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && parsed.origin === raw ? raw : null
  } catch {
    return null
  }
}

const escapeAttr = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * The one page the service shows when a connect is not handed on: it says the link is unchanged and nothing of the code, the state
 * or the fault. Nothing on it is loaded from anywhere.
 */
function notConnectedPage(back: string | null): Response {
  const title = 'Slack was not connected'
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
    `<body><h1>${title}</h1><p>The link is unchanged. Return to Sruja and connect again.</p>${back === null ? '' : `<p><a href="${escapeAttr(back)}">Open Sruja</a></p>`}</body></html>`
  return new Response(html, {
    status: 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', Vary: 'Origin',
    },
  })
}

/**
 * Slack's answer to a connect. Nobody is signed in on this page, so nothing is exchanged here: the state must be the one waiting on
 * the link it names, started by that link's owner within the last ten minutes, and then the window is sent on to the app with the code
 * and the state in its fragment alone, which no server is sent. The app finishes the connect from the owner's own session, and the
 * service exchanges the code only there. Anything else is the page that says nothing was connected.
 */
export async function slackCallback(request: Request, env: Env, allowed: Allowed, now: number): Promise<Response> {
  const asked = new URL(request.url).searchParams
  const code = asked.get('code') ?? ''
  const state = asked.get('state') ?? ''
  const app = appOrigin(env)
  const named = linkInState(state)
  if (!app || !named || !env.RECORDS) return notConnectedPage(app && `${app}/`)
  const back = `${app}/#s=${named.id}`
  if (!code || code.length > CODE_LIMIT) return notConnectedPage(back)
  // Hosting can share a proxy address across workspaces. Count by link in memory so
  // made-up links cannot create Firestore counters or exhaust another link's quota.
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `slack-callback:${named.id}`, max: 20 })).success) return notConnectedPage(back)
  const waiting = await env.RECORDS.pendingSlackConnect(named.id, state, new Date(now)).catch(() => null)
  if (!waiting) return notConnectedPage(back)
  const fragment = new URLSearchParams({ 'slack-finish': '1', link: named.id, code, state })
  return new Response(null, { status: 302, headers: { Location: `${app}/#${fragment}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...corsOf(allowed) } })
}

/** What a sender is told of the connection: the workspace's id and name, and whether it still works. Never the token. */
function connectionOf(link: ShareRecord) {
  const installation = link.slack
  if (installation === undefined || installation === null || !slackInstalledBy(installation, link.ownerUid)) return { connected: false, revoked: false }
  return {
    connected: installation.revoked !== true,
    revoked: installation.revoked === true,
    workspace: slackWorkspaceOf(installation),
  }
}

export async function teamSlack(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: number): Promise<Response> {
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed)
  if (access instanceof Response) return access
  const { record: link, who } = access
  const person = verifiedPerson(who)
  const records = env.RECORDS!
  const provider = env.SLACK
  const workspaces = records.slackWorkspaces
  const selfService = workspaces?.selfService === true
  const invitedTeam = workspaces?.teamFor(link)
  const previews = !selfService && workspaces?.scopes.includes('files:write')
  const owner = who.uid === link.ownerUid
  if (workspaces && (link.mode !== 'team' || link.personalTeam || !link.teamDomain || (!selfService && !invitedTeam) || !person.email || !person.email.toLowerCase().endsWith('@' + link.teamDomain))) {
    return reply(404, allowed, { error: 'none' })
  }

  // Only someone who may ask for a review may hear which workspace is connected: it is theirs to use.
  if (request.method === 'GET') {
    if (!mayPublish(link, person.uid, new Date(now))) return reply(403, allowed, { error: 'word' })
    if (workspaces) {
      const grant = await workspaces.read(link, new Date(now))
      if (!grant || link.slack?.grantId !== grant.id || link.slack.teamId !== grant.teamId || link.slack.revoked || !slackInstalledBy(link.slack, link.ownerUid)) {
        return reply(200, allowed, { connected: false, ...(previews && !grant ? { requestsFiles: true } : {}), revoked: !!link.slack, ...(!selfService && grant && owner ? { available: grant.teamName } : {}) })
      }
      if (previews && grant.previews) return reply(200, allowed, { ...connectionOf(link), previews: true })
    }
    return reply(200, allowed, connectionOf(link))
  }
  // The owner alone connects, finishes and disconnects the workspace, as with channels.
  if (request.method === 'DELETE') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const outcome = await records.clearSlack(name, link).catch(() => null)
    return outcome === null ? reply(503, allowed, { error: 'unknown' }) : outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
  }
  if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' })
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `slack:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  // Every change here is made with an address: the person who sent it is on record.
  if (!person.email) return reply(403, allowed, { error: 'word' })
  const body = await readBody(request)
  if (body === 'word') return reply(400, allowed, { error: 'word' })

  if (body && typeof body === 'object' && 'action' in body && body.action === 'use-workspace') {
    if (!owner || !workspaces || selfService || !provider) return reply(403, allowed, { error: 'word' })
    return attachWorkspace(workspaces, records, provider, link, person.email, allowed, now)
  }

  const connectAsked = readSlackConnect(body)
  if (connectAsked !== 'word') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const origin = callbackOrigin(env)
    // Without the app's two halves, or without a clean https origin Slack can send the person back to, nothing starts.
    if (!provider || origin === null) return reply(503, allowed, { error: 'setup' })
    if (workspaces && connectAsked.teamId && !/^T[A-Z0-9]{2,63}$/.test(connectAsked.teamId)) {
      return reply(400, allowed, { error: 'word' })
    }
    // Pin to an existing binding's team (even when revocation is only inferred on GET) until the owner disconnects.
    const existingTeamId = slackInstalledBy(link.slack, who.uid) && link.slack ? link.slack.teamId : undefined
    const pinnedTeamId = invitedTeam ?? existingTeamId
    if (workspaces && ((connectAsked.teamId && pinnedTeamId && connectAsked.teamId !== pinnedTeamId) || await workspaces.read(link, new Date(now)))) {
      return reply(409, allowed, { error: 'slack-team' })
    }
    const expectedTeamId = pinnedTeamId ?? connectAsked.teamId
    const pending: SlackPending = {
      state: stateOf(name, crypto.randomUUID()), by: who.uid, at: new Date(now).toISOString(), redirect: `${origin}/slack/callback`,
      ...(expectedTeamId === undefined ? {} : { expectedTeamId }),
    }
    const outcome = await records.beginSlackConnect(name, link, pending).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome !== 'ok') return ownerWriteRefusal(outcome, allowed)
    const url = new URL(provider.authorizeUrl(pending.redirect, pending.state))
    if (workspaces) url.searchParams.set('scope', workspaces.scopes.join(','))
    if (pinnedTeamId) url.searchParams.set('team', pinnedTeamId)
    return reply(200, allowed, { url: url.href })
  }

  const finished = readSlackFinish(body)
  if (finished !== 'word') {
    // The connect is finished from the session that started it: only the owner who is still the owner can hand the code in.
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    if (!provider) return reply(503, allowed, { error: 'setup' })
    // Claim the waiting state atomically before calling Slack, so concurrent or replayed finishes exchange nothing.
    const claimedPending = await records.claimSlackPending(name, link, finished.state, who.uid, new Date(now)).catch(() => null)
    if (claimedPending === null) return reply(503, allowed, { error: 'unknown' })
    if (claimedPending === 'gone') return reply(404, allowed, { error: 'none' })
    if (claimedPending === 'refused') return reply(409, allowed, { error: 'none' })
    const dropPending = () => records.clearSlackPending(name, link, claimedPending.finishId).catch(() => {})
    // Only now is Slack's code spent, and only with the redirect the connect named.
    const installed = await provider.install(finished.code, claimedPending.redirect).catch(() => ({ ok: false as const, reason: 'uncertain' as const }))
    if (!('teamId' in installed)) {
      await dropPending()
      return installed.reason === 'uncertain'
        ? reply(503, allowed, { error: 'unknown' })
        : reply(400, allowed, { error: 'slack-refused' })
    }
    // When the connect named an expected workspace (explicitly or when reconnecting a revoked link), Slack must confirm that exact workspace.
    if (workspaces && (installed.scopes.length !== workspaces.scopes.length || !workspaces.scopes.every(scope => installed.scopes.includes(scope)))) {
      await dropPending()
      return reply(409, allowed, { error: 'slack-scope' })
    }
    if ((invitedTeam && installed.teamId !== invitedTeam) || (claimedPending.expectedTeamId !== undefined && installed.teamId !== claimedPending.expectedTeamId)) {
      await dropPending()
      return reply(409, allowed, { error: 'slack-team' })
    }
    // The workspace is the owner's own: the Slack account that approved must be the one holding the owner's address there, as a full
    // member of that workspace. A workspace nobody of this address is in is not kept, however it was approved.
    const approver = await provider.lookupByEmail(installed.token, person.email).catch((): { ok: false; reason: 'failed'; error?: string } => ({ ok: false, reason: 'failed' }))
    if (!approver.ok) {
      await dropPending()
      if (approver.reason === 'limited') return reply(429, allowed, { error: 'slack-limited' })
      if (approver.reason === 'unmapped') return reply(409, allowed, { error: 'slack-owner' })
      if (approver.error !== undefined && NO_SCOPE.has(approver.error)) return reply(409, allowed, { error: 'slack-scope' })
      return reply(503, allowed, { error: 'unknown' })
    }
    const stood = slackRecipientOf(installed.teamId, person.email, approver.user)
    if (typeof stood === 'string' || stood.id !== installed.authedUserId) {
      await dropPending()
      return reply(409, allowed, { error: 'slack-owner' })
    }
    const outcome = await records.finishSlackConnect(name, link, finished.state, claimedPending.finishId, installed, who.uid, new Date(now)).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome === 'gone') return reply(404, allowed, { error: 'none' })
    if (outcome !== 'ok') {
      await dropPending()
      if (outcome === 'slack-expired') return reply(409, allowed, { error: 'none' })
      if (outcome === 'slack-conflict') return reply(403, allowed, { error: 'slack-conflict' })
      return reply(403, allowed, { error: 'word' })
    }
    return reply(200, allowed, { connected: true, workspace: { id: installed.teamId, name: installed.teamName, at: new Date(now).toISOString() } })
  }

  const asked = readSlackNotice(body)
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  if (!provider) return reply(503, allowed, { error: 'setup' })
  if (workspaces && !asked.reviewer.endsWith('@' + link.teamDomain) &&
    (selfService || !(link.access?.audience === 'named' && link.access.readers.some(one => one.external && one.email === asked.reviewer)))) return reply(409, allowed, { error: 'slack-team' })
  const claimed = await records.claimSlackNotice(link, person, asked).catch(() => null)
  if (claimed === null) return reply(503, allowed, { error: 'unknown' })
  if (claimed === false) return reply(403, allowed, { error: 'restricted' })
  if ('error' in claimed) {
    if (claimed.error === 'review-role') return reply(403, allowed, { error: 'word' })
    if (claimed.error === 'review-missing') return reply(409, allowed, { error: 'none' })
    // A retry of a notice that went, or may have gone, sends nothing again: it says what became of the first.
    if (claimed.error === 'slack-duplicate') return reply(200, allowed, { state: claimed.state, duplicate: true })
    return reply(409, allowed, { error: claimed.error })
  }

  // The claim is kept: from here everything that happens is settled on that exact claim, installation, workspace and generation alone.
  const settle = (outcome: SlackSettlement) => records.settleSlackNotice(name, link, asked.version, claimed.email, claimed, outcome).catch(() => {})
  const revoke = async () => {
    if (workspaces && claimed.grantId) {
      await workspaces.remove(claimed.teamId, { grantId: claimed.grantId }).catch(() => {})
    }
    await records.revokeSlack(name, link, claimed.slackId, claimed.teamId).catch(() => {})
  }
  const wordOf = (error: string | undefined, fallback: 'slack-refused' | 'slack-scope') => error !== undefined && NO_SCOPE.has(error) ? 'slack-scope' : fallback
  // A lookup that cannot be made sent nothing, so it is only a failure; a post that cannot be made may have landed, so it is uncertain.
  const looked = await provider.lookupByEmail(claimed.token, claimed.email).catch((): { ok: false; reason: 'failed'; error?: string } => ({ ok: false, reason: 'failed' }))
  if (!looked.ok) {
    await settle({ state: looked.reason === 'revoked' ? 'revoked' : 'failed' })
    if (looked.reason === 'revoked') { await revoke(); return reply(409, allowed, { error: 'slack-revoked' }) }
    if (looked.reason === 'unmapped') return reply(409, allowed, { error: 'slack-unmapped' })
    if (looked.reason === 'limited') return reply(429, allowed, { error: 'slack-limited' })
    return reply(502, allowed, { error: wordOf(looked.error, 'slack-refused') })
  }
  // The person is chosen by Slack, from the address the review named: nobody sends an id.
  const recipient = slackRecipientOf(claimed.teamId, claimed.email, looked.user)
  if (typeof recipient === 'string') {
    await settle({ state: 'failed' })
    return reply(409, allowed, { error: recipient })
  }
  // Everything the claim stood on is read once more, right before the post: a workspace disconnected, a reader taken off, a reviewer
  // replaced or an owner changed while Slack was finding the person stops the message here.
  const current = () => records.recheckSlackNotice(link, person, asked, claimed).catch(() => false)
  if (!await current()) {
    await settle({ state: 'failed' })
    return reply(409, allowed, { error: 'slack-withdrawn' })
  }
  const url = reviewNoticeLink(appOf(env), name, asked.version, claimed.linkMadeAt)
  const target = env.SLACK_INTERACTIONS && workspaces && !selfService && env.REVIEW_WRITES ? [name, asked.version, claimed.claimId].join('.') : undefined
  let file: string | undefined
  const upload = provider.uploadPrivate
  if (claimed.previewJson && upload) {
    try {
      const { uploadPreview } = await import('../slackPreview.ts')
      file = await uploadPreview(claimed.previewJson, image => upload(claimed.token, image, current), { animated: asked.animated, drawer: env.CARD })
    } catch (error) {
      // A renderer or file outage cannot have sent a DM. Keep the link available, and leave a trace of what was lost.
      console.error('slack preview fault', faultText(error))
    }
    if (!await current()) {
      await settle({ state: 'failed' })
      return reply(409, allowed, { error: 'slack-withdrawn' })
    }
  }
  const post = () => provider.postDirect(claimed.token, recipient.id, reviewNoticeMessage(asked.version, url), reviewBlocks(asked.version, url, target, file, asked.animated))
    .catch(() => ({ ok: false as const, reason: 'uncertain' as const }))
  let sent = await post()
  // Only a definitive block rejection is safe to retry. A timeout may have delivered the card.
  if (file && !sent.ok && sent.reason === 'failed' && sent.error === 'invalid_blocks' && await current()) {
    file = undefined
    sent = await post()
  }
  if (sent.ok) {
    await settle({ state: 'sent', ts: sent.ts, ...(target && sent.ts ? { recipient: recipient.id } : {}) })
    return reply(200, allowed, { state: 'sent', ...(asked.preview ? { preview: !!file } : {}) })
  }
  await settle({ state: sent.reason === 'limited' ? 'failed' : sent.reason })
  if (sent.reason === 'revoked') { await revoke(); return reply(409, allowed, { error: 'slack-revoked' }) }
  if (sent.reason === 'limited') return reply(429, allowed, { error: 'slack-limited' })
  // Slack did not say whether it posted: the claim stays, so a retry cannot tell the person twice.
  if (sent.reason === 'uncertain') return reply(200, allowed, { state: 'uncertain' })
  return reply(502, allowed, { error: wordOf(sent.error, 'slack-refused') })
}
