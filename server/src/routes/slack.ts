import { mayPublish } from '../accessRules.ts'
import { counted as countedAddress, readToLimit, reply, type Allowed } from '../http.ts'
import type { ShareRecord, SlackSettlement } from '../records.ts'
import { readSlackConnect, readSlackNotice, slackRecipientOf, slackWorkspaceOf, type SlackPending } from '../slackRules.ts'
import type { Env } from '../service.ts'
import { reviewNoticeLink, reviewNoticeMessage } from '../words.ts'
import { verifiedPerson } from './reader.ts'
import { admitWithoutTelling, ownerWriteRefusal } from './team.ts'

/*
 * `GET`, `POST` and `DELETE /s/{id}/slack`: the Slack workspace a link is connected to, the connect that starts in a window
 * Slack owns, and one private notice to a reviewer. `GET /s/{id}/slack/callback` is the page Slack sends the person back to.
 * Nothing here changes who may open the link, and no decision is made anywhere but in Sruja.
 */

/** Slack's words for an installation that was granted less than a notice needs: the owner must connect again. */
const NO_SCOPE = new Set(['missing_scope', 'no_permission', 'not_allowed_token_type', 'team_access_not_granted', 'app_access_restricted'])
const STATE = /^[A-Za-z0-9-]{1,64}$/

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

/** Where the app lives, for the link a notice carries. The default is the one the channel notices use. */
const appOf = (env: Env): string => env.APP_ORIGIN ?? 'https://app.sruja.ai'

/**
 * The one page the service shows: the end of a connect, in the window Slack sent back. It says whether the link is connected and
 * nothing of the code, the token or the fault. Nothing on it is loaded from anywhere.
 */
function callbackPage(connected: boolean, back: string | null): Response {
  const title = connected ? 'Slack connected to Sruja' : 'Slack was not connected'
  const words = connected
    ? 'This link can now tell its reviewers in Slack. Return to Sruja and press Check again.'
    : 'The link is unchanged. Return to Sruja and connect again.'
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>` +
    `<body><h1>${title}</h1><p>${words}</p>${back === null ? '' : `<p><a href="${back}">Open Sruja</a></p>`}</body></html>`
  return new Response(html, {
    status: connected ? 200 : 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', Vary: 'Origin',
    },
  })
}

/** The address the callback page offers back to the app, or null where the app's address is not one to put on a page. */
function backTo(env: Env, name: string): string | null {
  try {
    const { protocol } = new URL(appOf(env))
    return protocol === 'https:' || protocol === 'http:' ? `${appOf(env)}/#s=${name}` : null
  } catch {
    return null
  }
}

/**
 * Slack's answer to a connect. The code is spent only where the state it carries is the one waiting on this link, started by its
 * owner within the last ten minutes; the link is written only where the same is still true in the transaction. Anything else is
 * the page that says nothing was connected.
 */
async function answerCallback(request: Request, env: Env, name: string, now: number): Promise<Response> {
  const asked = new URL(request.url).searchParams
  const code = asked.get('code') ?? ''
  const state = asked.get('state') ?? ''
  const provider = env.SLACK
  const records = env.RECORDS
  const at = new Date(now)
  let connected = false
  // Nobody is signed in on this page, so it is counted by address, as an anonymous put is: one address cannot hammer the lookup.
  const counted = env.UPLOADS ? (await env.UPLOADS.limit({ key: `slack-callback:${countedAddress(env.clientAddress(request))}` })).success : true
  if (counted && provider && records && code !== '' && code.length <= 512 && STATE.test(state)) {
    const record = await records.get(name).catch(() => null)
    if (record && record.mode === 'team' && record.expiresAt.getTime() > now) {
      const pending = await records.pendingSlackConnect(name, state, at).catch(() => null)
      const installed = pending ? await provider.install(code, pending.redirect) : null
      if (pending && installed && 'teamId' in installed) connected = (await records.finishSlackConnect(name, record, state, installed, pending.by, at).catch(() => 'refused')) === 'ok'
    }
  }
  return callbackPage(connected, backTo(env, name))
}

/** What a sender is told of the connection: the workspace's id and name, and whether it still works. Never the token. */
function connectionOf(link: ShareRecord) {
  const installation = link.slack
  return {
    connected: installation !== undefined && installation !== null && installation.revoked !== true,
    revoked: installation?.revoked === true,
    ...(installation === undefined || installation === null ? {} : { workspace: slackWorkspaceOf(installation) }),
  }
}

export async function teamSlack(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: number, callback: boolean): Promise<Response> {
  if (callback) return request.method === 'GET' ? answerCallback(request, env, name, now) : reply(404, allowed, { error: 'unknown' })
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed)
  if (access instanceof Response) return access
  const { record: link, who } = access
  const person = verifiedPerson(who)
  const records = env.RECORDS!
  const provider = env.SLACK

  // Only someone who may ask for a review may hear which workspace is connected: it is theirs to use.
  if (request.method === 'GET') {
    return mayPublish(link, person.uid, new Date(now)) ? reply(200, allowed, connectionOf(link)) : reply(403, allowed, { error: 'word' })
  }
  // The owner alone connects and disconnects the workspace, as with channels.
  if (request.method === 'DELETE') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const outcome = await records.clearSlack(name, link).catch(() => null)
    return outcome === null ? reply(503, allowed, { error: 'unknown' }) : outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
  }
  if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' })
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `slack:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  // Every notice is sent with an address: the person who sent it is on record.
  if (!person.email) return reply(403, allowed, { error: 'word' })
  const body = await readBody(request)
  if (body === 'word') return reply(400, allowed, { error: 'word' })

  if (readSlackConnect(body) !== 'word') {
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const origin = (env.SLACK_CALLBACK_ORIGIN ?? '').replace(/\/+$/, '')
    // Without the app's two halves, or without an address Slack can send the person back to, nothing starts.
    if (!provider || !/^https:\/\/[^\s/]+/i.test(origin)) return reply(503, allowed, { error: 'setup' })
    const pending: SlackPending = { state: crypto.randomUUID(), by: who.uid, at: new Date(now).toISOString(), redirect: `${origin}/s/${name}/slack/callback` }
    const outcome = await records.beginSlackConnect(name, link, pending).catch(() => null)
    if (outcome === null) return reply(503, allowed, { error: 'unknown' })
    if (outcome !== 'ok') return ownerWriteRefusal(outcome, allowed)
    return reply(200, allowed, { url: provider.authorizeUrl(pending.redirect, pending.state) })
  }

  const asked = readSlackNotice(body)
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  if (!provider) return reply(503, allowed, { error: 'setup' })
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

  // The claim is kept: from here everything that happens is settled on it, whatever Slack says.
  const settle = (outcome: SlackSettlement) => records.settleSlackNotice(name, link, asked.version, claimed.email, outcome).catch(() => {})
  const revoke = () => records.revokeSlack(name, link).catch(() => {})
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
  const sent = await provider.postDirect(claimed.token, recipient.id, reviewNoticeMessage(asked.version, reviewNoticeLink(appOf(env), name, asked.version, claimed.linkMadeAt)))
    .catch(() => ({ ok: false as const, reason: 'uncertain' as const }))
  if (sent.ok) {
    await settle({ state: 'sent', ts: sent.ts })
    return reply(200, allowed, { state: 'sent' })
  }
  await settle({ state: sent.reason === 'limited' ? 'failed' : sent.reason })
  if (sent.reason === 'revoked') { await revoke(); return reply(409, allowed, { error: 'slack-revoked' }) }
  if (sent.reason === 'limited') return reply(429, allowed, { error: 'slack-limited' })
  // Slack did not say whether it posted: the claim stays, so a retry cannot tell the person twice.
  if (sent.reason === 'uncertain') return reply(200, allowed, { state: 'uncertain' })
  return reply(502, allowed, { error: wordOf(sent.error, 'slack-refused') })
}
