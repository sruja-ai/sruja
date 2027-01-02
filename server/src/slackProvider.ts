import { readGrantedScopes, SLACK_SCOPES, SLACK_SCOPE_SEPARATOR } from './slackRules.ts'

/*
 * Talks to Slack for one link's installation: exchanges the code of an install for its bot token, finds the user with an
 * address, and posts one direct message. `fetch` is taken as a parameter, so the running service gives the real one and
 * tests stand in. Every answer is sorted into what the caller can act on; the body of a fault is never kept or logged,
 * since Slack's errors can echo the token that was sent.
 */

/** The part of `fetch` the provider uses, so a test can stand in for it. */
export type Post = (url: string, options: RequestInit) => Promise<Response>

/** What an install gives back: the workspace, its bot token, and the Slack account that approved, which the owner must be able to stand for. */
export type SlackInstall = { teamId: string; teamName: string; token: string; scopes: string[]; authedUserId: string }
/** Why an install did not come back: `'invalid'` when Slack refused the code or named no token, `'uncertain'` when nothing answered. */
export type SlackInstallRefused = { ok: false; reason: 'invalid' | 'uncertain' }

/** The user with an address. Nothing is sent, so every refusal is final; `'unmapped'` is Slack's own "no such user". `error` is Slack's word for it, when it gave one. */
export type SlackLookup = { ok: true; user: unknown } | { ok: false; reason: 'unmapped' | 'revoked' | 'limited' | 'failed'; error?: string }
/** One direct message. `'uncertain'` means Slack may have posted it: a retry could tell the person twice. */
export type SlackSend = { ok: true; ts: string } | { ok: false; reason: 'revoked' | 'limited' | 'failed' | 'uncertain'; error?: string }

export type SlackProvider = {
  /** The page Slack owns where a person picks the workspace, bound to one link by `state` and sent back to `redirectUri`. */
  authorizeUrl(redirectUri: string, state: string): string
  install(code: string, redirectUri: string): Promise<SlackInstall | SlackInstallRefused>
  lookupByEmail(token: string, email: string): Promise<SlackLookup>
  uploadPrivate?(token: string, image: Uint8Array, current: () => Promise<boolean>): Promise<string | undefined>
  postDirect(token: string, userId: string, text: string, blocks?: unknown[]): Promise<SlackSend>
  openModal?(token: string, trigger: string, view: object): Promise<boolean>
}

export type SlackProviderSettings = { clientId: string; clientSecret: string; appId?: string }

const API = 'https://slack.com/api/'
const INSTALL = 'https://slack.com/api/oauth.v2.access'
/** Slack's words for a token that will never work again: the app was uninstalled, or its grant withdrawn. */
const WITHDRAWN = new Set(['invalid_auth', 'token_revoked', 'account_inactive', 'not_authed', 'token_expired'])
/** Its words for a limit that lifts by itself: nothing was posted, and a later ask is fine. */
const TOO_MANY = new Set(['ratelimited', 'rate_limited', 'message_limit_exceeded', 'accesslimited'])
/** Its words for a fault after which something may have happened after all. */
const MAYBE_DONE = new Set(['internal_error', 'fatal_error'])

/**
 * The page Slack sends the person back to after they choose a workspace, with the one-time state that binds it to one link. Slack's
 * own guidance writes the scopes as a comma-separated list; the encoding of the query is left to the URL, as Slack's own libraries do.
 */
export const slackAuthorizeUrl = (clientId: string, redirectUri: string, state: string): string =>
  `https://slack.com/oauth/v2/authorize?${new URLSearchParams({ client_id: clientId, scope: SLACK_SCOPES.join(SLACK_SCOPE_SEPARATOR), redirect_uri: redirectUri, state })}`

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** One answer from Slack: its status and body, or `'unreached'` when nothing came back that could be read. */
type Answer = { status: number; body: unknown } | 'unreached'

async function ask(post: Post, url: string, init: RequestInit, timeoutMs: number): Promise<Answer> {
  try {
    const back = await post(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
    const text = await back.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      // Not JSON: read below as an answer that cannot be trusted.
    }
    return { status: back.status, body }
  } catch {
    return 'unreached'
  }
}

/**
 * Sorts an answer by what it says about the token, a limit, and whether the thing asked may have happened. `posts` says
 * whether the call could have left something behind: for it, a fault or a silence is uncertain; for a read it is only a failure.
 */
function sorted(answer: Answer, posts: boolean): { ok: true; body: Record<string, unknown> } | { ok: false; reason: 'revoked' | 'limited' | 'failed' | 'uncertain' | 'unmapped'; error?: string } {
  if (answer === 'unreached') return { ok: false, reason: posts ? 'uncertain' : 'failed' }
  if (answer.status === 429) return { ok: false, reason: 'limited' }
  if (answer.status >= 500) return { ok: false, reason: posts ? 'uncertain' : 'failed' }
  if (answer.status === 401 || answer.status === 403) return { ok: false, reason: 'revoked' }
  // Any other refusal status did nothing; only an answer that cannot be read leaves it open whether it did.
  if (answer.status < 200 || answer.status >= 300) return { ok: false, reason: 'failed' }
  if (!isRecord(answer.body)) return { ok: false, reason: posts ? 'uncertain' : 'failed' }
  if (answer.body.ok === true) return { ok: true, body: answer.body }
  // Slack's word for a refusal is a short code; the rest of the body can echo the token sent, and is dropped here.
  const error = typeof answer.body.error === 'string' && /^[a-z_]{1,64}$/.test(answer.body.error) ? answer.body.error : undefined
  if (error !== undefined && WITHDRAWN.has(error)) return { ok: false, reason: 'revoked', error }
  if (error !== undefined && TOO_MANY.has(error)) return { ok: false, reason: 'limited', error }
  if (error === 'users_not_found') return { ok: false, reason: 'unmapped', error }
  if (error !== undefined && MAYBE_DONE.has(error)) return { ok: false, reason: posts ? 'uncertain' : 'failed', error }
  return { ok: false, reason: 'failed', ...(error === undefined ? {} : { error }) }
}

/** The provider, over `post`. `timeoutMs` cuts off a hang, so a slow Slack cannot hold a request up. */
export function slackProvider(settings: SlackProviderSettings, post: Post = (url, options) => fetch(url, options), timeoutMs = 5000): SlackProvider {
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
  return {
    authorizeUrl: (redirectUri, state) => slackAuthorizeUrl(settings.clientId, redirectUri, state),
    async install(code, redirectUri) {
      // The secret and the one-time code go to Slack alone, in a form body over TLS.
      const form = new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, code, redirect_uri: redirectUri })
      // Nothing heard back is not a refusal: Slack may have spent the code, and the person starts again either way.
      const answer = sorted(await ask(post, INSTALL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }, timeoutMs), true)
      if (!answer.ok) return { ok: false, reason: answer.reason === 'uncertain' ? 'uncertain' : 'invalid' }
      if (settings.appId && (answer.body.app_id !== settings.appId || answer.body.is_enterprise_install === true)) return { ok: false, reason: 'invalid' }
      const { access_token, scope, team, authed_user } = answer.body
      if (typeof access_token !== 'string' || access_token === '' || !isRecord(team) || typeof team.id !== 'string' || typeof team.name !== 'string') return { ok: false, reason: 'invalid' }
      // Without the account that approved, nobody can be shown to have been the owner: the install is not kept.
      if (!isRecord(authed_user) || typeof authed_user.id !== 'string' || authed_user.id === '') return { ok: false, reason: 'invalid' }
      return { teamId: team.id, teamName: team.name, token: access_token, scopes: readGrantedScopes(scope), authedUserId: authed_user.id }
    },
    async lookupByEmail(token, email) {
      const answer = sorted(await ask(post, `${API}users.lookupByEmail?${new URLSearchParams({ email })}`, { method: 'GET', headers: bearer(token) }, timeoutMs), false)
      return answer.ok ? { ok: true, user: answer.body.user } : { ok: false, reason: answer.reason === 'uncertain' ? 'failed' : answer.reason, ...(answer.error === undefined ? {} : { error: answer.error }) }
    },
    async openModal(token, trigger, view) {
      const answer = await ask(post, `${API}views.open`, {
        method: 'POST', headers: { ...bearer(token), 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ trigger_id: trigger, view }),
      }, Math.min(timeoutMs, 2000))
      return sorted(answer, true).ok
    },
    async uploadPrivate(token, image, current) {
      const headers = bearer(token)
      const ticket = sorted(await ask(post, `${API}files.getUploadURLExternal`, {
        method: 'POST', headers, body: new URLSearchParams({ filename: image[0] === 71 ? 'architecture.gif' : 'architecture.png', length: String(image.length) }),
      }, timeoutMs), false)
      if (!ticket.ok) return
      const { file_id: id, upload_url: url } = ticket.body
      if (typeof id !== 'string' || !/^F[A-Z0-9]+$/.test(id) || typeof url !== 'string' ||
        !url.startsWith('https://files.slack.com/upload/') || !await current()) return
      // The single-use URL needs no bearer token. Never follow a redirect with diagram bytes.
      const uploaded = await post(url, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(image),
      })
      if (uploaded.status !== 200 || !await current()) return
      // No channel or initial comment. Only chat.postMessage may notify the reviewer.
      const done = sorted(await ask(post, `${API}files.completeUploadExternal`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ files: [{ id }] }),
      }, timeoutMs), false)
      if (done.ok && Array.isArray(done.body.files) && done.body.files[0]?.id === id) return id
    },
    async postDirect(token, userId, text, blocks) {
      // A user's id as the channel opens a direct message with that user; previews are off, so the link stays a link.
      const answer = sorted(await ask(post, `${API}chat.postMessage`, {
        method: 'POST', headers: { ...bearer(token), 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ channel: userId, text, blocks, unfurl_links: false, unfurl_media: false }),
      }, timeoutMs), true)
      return answer.ok ? { ok: true, ts: typeof answer.body.ts === 'string' ? answer.body.ts : '' }
        : { ok: false, reason: answer.reason === 'unmapped' ? 'failed' : answer.reason, ...(answer.error === undefined ? {} : { error: answer.error }) }
    },
  }
}
