import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { slackAuthorizeUrl, slackProvider, type Post } from './slackProvider.ts'

const SETTINGS = { clientId: '1234.5678', clientSecret: 'fake-secret' }
const USER = { ok: true, user: { id: 'U1', team_id: 'T1', profile: { email: 'ben@example.org' } } }

/** A line that answers every ask with one status and body. */
const line = (status: number, body: string): Post => vi.fn(async () => new Response(body, { status }))
const JSON_TYPE = 'application/json; charset=utf-8'

describe('the Slack provider', () => {
  it('names the page Slack owns, with the two scopes and the state that binds it to a link', () => {
    const url = new URL(slackAuthorizeUrl('1234.5678', 'https://share.example/slack/callback', 'state-1'))
    expect(`${url.origin}${url.pathname}`).toBe('https://slack.com/oauth/v2/authorize')
    expect(url.searchParams.get('client_id')).toBe('1234.5678')
    // Slack's guidance writes the scopes as a comma-separated list; users:read.email is requested together with users:read.
    expect(url.searchParams.get('scope')).toBe('chat:write,users:read,users:read.email')
    expect(url.search).toContain('scope=chat%3Awrite%2Cusers%3Aread%2Cusers%3Aread.email')
    expect(url.searchParams.get('redirect_uri')).toBe('https://share.example/slack/callback')
    expect(url.searchParams.get('state')).toBe('state-1')
    expect(slackProvider(SETTINGS).authorizeUrl('https://share.example/cb', 's')).toContain('state=s')
  })

  it('exchanges a code for the bot token, and keeps nothing of a refused or empty answer', async () => {
    const post = line(200, JSON.stringify({ ok: true, access_token: 'xoxb-1', scope: 'chat:write,users:read,users:read.email', team: { id: 'T1', name: 'Acme' }, authed_user: { id: 'U9', scope: 'identity.basic' } }))
    const installed = await slackProvider(SETTINGS, post).install('1.2.3', 'https://share.example/cb')
    expect(installed).toEqual({ teamId: 'T1', teamName: 'Acme', token: 'xoxb-1', scopes: ['chat:write', 'users:read', 'users:read.email'], authedUserId: 'U9' })
    // What Slack says it granted is kept as it comes, so a token held back a scope is known before anything is sent.
    const granted = async (scope: unknown) => ((await slackProvider(SETTINGS, line(200, JSON.stringify({ ok: true, access_token: 'xoxb-1', scope, team: { id: 'T1', name: 'Acme' }, authed_user: { id: 'U9' } }))).install('c', 'r')) as { scopes?: string[] }).scopes
    expect(await granted('chat:write, users:read.email')).toEqual(['chat:write', 'users:read.email'])
    expect(await granted('chat:write users:read users:read.email')).toEqual(['chat:write', 'users:read', 'users:read.email'])
    expect(await granted(undefined)).toEqual([])

    const [url, init] = vi.mocked(post).mock.calls[0]!
    expect(url).toBe('https://slack.com/api/oauth.v2.access')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' })
    const form = init.body as URLSearchParams
    expect(form.get('client_id')).toBe('1234.5678')
    expect(form.get('client_secret')).toBe('fake-secret')
    expect(form.get('code')).toBe('1.2.3')
    expect(form.get('redirect_uri')).toBe('https://share.example/cb')
    expect(init.redirect).toBe('manual')

    // An install that names no account that approved is not kept: nobody could be shown to have been the owner.
    for (const [status, body] of [[200, { ok: false, error: 'invalid_code' }], [200, { ok: true, team: { id: 'T1', name: 'Acme' } }], [200, { ok: true, access_token: 'xoxb-1' }], [400, 'nope'], [429, ''], [200, { ok: true, access_token: 'xoxb-1', team: { id: 'T1', name: 'Acme' }, authed_user: { id: '' } }], [200, { ok: true, access_token: 'xoxb-1', team: { id: 'T1', name: 'Acme' } }]] as const) {
      expect(await slackProvider(SETTINGS, line(status, JSON.stringify(body))).install('c', 'r')).toEqual({ ok: false, reason: 'invalid' })
    }
    // Nothing heard back, or a fault after which the code may have been spent, is uncertain rather than a refusal.
    expect(await slackProvider(SETTINGS, vi.fn(async () => { throw new Error('socket hang up') })).install('c', 'r')).toEqual({ ok: false, reason: 'uncertain' })
    expect(await slackProvider(SETTINGS, line(503, '{}')).install('c', 'r')).toEqual({ ok: false, reason: 'uncertain' })
  })

  it('finds a user by address with the token in a header, and sorts every refusal', async () => {
    const post = line(200, JSON.stringify(USER))
    expect(await slackProvider(SETTINGS, post).lookupByEmail('xoxb-1', 'ben@example.org')).toEqual({ ok: true, user: USER.user })
    const [url, init] = vi.mocked(post).mock.calls[0]!
    expect(url).toBe('https://slack.com/api/users.lookupByEmail?email=ben%40example.org')
    expect(init.method).toBe('GET')
    expect(init.headers).toEqual({ Authorization: 'Bearer xoxb-1' })
    expect(init.redirect).toBe('manual')

    const refused = async (status: number, body: string) => (await slackProvider(SETTINGS, line(status, body)).lookupByEmail('xoxb-1', 'ben@example.org')) as { ok: false; reason: string }
    expect(await refused(200, JSON.stringify({ ok: false, error: 'users_not_found' }))).toEqual({ ok: false, reason: 'unmapped', error: 'users_not_found' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'invalid_auth' }))).toEqual({ ok: false, reason: 'revoked', error: 'invalid_auth' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'token_revoked' }))).toMatchObject({ reason: 'revoked' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'missing_scope' }))).toMatchObject({ reason: 'failed', error: 'missing_scope' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'ratelimited' }))).toMatchObject({ reason: 'limited' })
    expect(await refused(429, '')).toMatchObject({ reason: 'limited' })
    expect(await refused(503, '{}')).toMatchObject({ reason: 'failed' })
    expect(await refused(403, 'Forbidden')).toMatchObject({ reason: 'revoked' })
    expect(await refused(200, 'not json')).toMatchObject({ reason: 'failed' })
    // Nothing was sent by a lookup, so a fault is only a failure, and the token is not echoed in what is kept.
    const thrown = await slackProvider(SETTINGS, vi.fn(async () => { throw new Error('xoxb-1 leaked') })).lookupByEmail('xoxb-1', 'ben@example.org') as { ok: false; reason: string }
    expect(thrown).toEqual({ ok: false, reason: 'failed' })
    // An error word that is not a word is dropped: the rest of a body can echo the token.
    expect(await refused(200, JSON.stringify({ ok: false, error: 'xoxb-1 is bad' }))).toEqual({ ok: false, reason: 'failed' })
  })

  it('posts one direct message with previews off, and says when the outcome is not known', async () => {
    const post = line(200, JSON.stringify({ ok: true, ts: '1700000000.000100', channel: 'D1' }))
    expect(await slackProvider(SETTINGS, post).postDirect('xoxb-1', 'U1', 'Please review version 2 in Sruja: https://app.example/#s=x&v=2&m=y')).toEqual({ ok: true, ts: '1700000000.000100' })
    const [url, init] = vi.mocked(post).mock.calls[0]!
    expect(url).toBe('https://slack.com/api/chat.postMessage')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ Authorization: 'Bearer xoxb-1', 'Content-Type': JSON_TYPE })
    expect(JSON.parse(init.body as string)).toEqual({ channel: 'U1', text: 'Please review version 2 in Sruja: https://app.example/#s=x&v=2&m=y', unfurl_links: false, unfurl_media: false })
    expect(init.signal).toBeInstanceOf(AbortSignal)

    const refused = async (status: number, body: string) => (await slackProvider(SETTINGS, line(status, body)).postDirect('xoxb-1', 'U1', 'hi')) as { ok: false; reason: string }
    expect(await refused(200, JSON.stringify({ ok: false, error: 'invalid_auth' }))).toMatchObject({ reason: 'revoked' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'channel_not_found' }))).toEqual({ ok: false, reason: 'failed', error: 'channel_not_found' })
    expect(await refused(429, '')).toMatchObject({ reason: 'limited' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'ratelimited' }))).toMatchObject({ reason: 'limited' })
    // A post that Slack did not confirm may have landed: it is uncertain, never a plain failure.
    expect(await refused(503, '{}')).toMatchObject({ reason: 'uncertain' })
    expect(await refused(200, JSON.stringify({ ok: false, error: 'internal_error' }))).toMatchObject({ reason: 'uncertain' })
    expect(await refused(200, 'not json')).toMatchObject({ reason: 'uncertain' })
    expect(await slackProvider(SETTINGS, vi.fn(async () => { throw new Error('socket hang up') })).postDirect('xoxb-1', 'U1', 'hi')).toEqual({ ok: false, reason: 'uncertain' })
    expect(await refused(200, JSON.stringify({ ok: true }))).toEqual({ ok: true, ts: '' })
  })

  it('cuts off a line that does not answer within the timeout', async () => {
    const hanging: Post = (_url, init) => new Promise((_done, refuse) => init.signal?.addEventListener('abort', () => refuse(new Error('aborted'))))
    expect(await slackProvider(SETTINGS, hanging, 10).lookupByEmail('xoxb-1', 'ben@example.org')).toEqual({ ok: false, reason: 'failed' })
    expect(await slackProvider(SETTINGS, hanging, 10).postDirect('xoxb-1', 'U1', 'hi')).toEqual({ ok: false, reason: 'uncertain' })
  })

  it('opens the review form with a trigger on the fixed Slack endpoint', async () => {
    const post = line(200, '{"ok":true}')
    const view = { type: 'modal' }
    expect(await slackProvider(SETTINGS, post).openModal!('bot', 'trigger', view)).toBe(true)
    expect(post).toHaveBeenCalledWith('https://slack.com/api/views.open', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ trigger_id: 'trigger', view }),
      headers: { Authorization: 'Bearer bot', 'Content-Type': JSON_TYPE },
    }))
  })

  it('limits Slack API calls to installation, lookup, notification, private upload and opening a modal', () => {
    // `users:read` is asked for because Slack requires it beside `users:read.email`. It would also allow listing a workspace's
    // people; this holds the provider to the addresses a connect and a notice need, as the wording test holds the words.
    const source = readFileSync(new URL('./slackProvider.ts', import.meta.url), 'utf8')
    const literal = [...source.matchAll(/https:\/\/slack\.com\/[A-Za-z0-9./]+/g)].map((one) => one[0]).toSorted()
    expect(literal).toEqual(['https://slack.com/api/', 'https://slack.com/api/oauth.v2.access', 'https://slack.com/oauth/v2/authorize'])
    // Check every method built on the API root.
    expect([...source.matchAll(/\$\{API\}([A-Za-z.]+)/g)].map((one) => one[1]).toSorted()).toEqual(['chat.postMessage', 'files.completeUploadExternal', 'files.getUploadURLExternal', 'users.lookupByEmail', 'views.open'])
    expect(source).not.toMatch(/users\.(list|info)\b|conversations\.|search\.|team\.info|auth\.revoke/)
  })
})

it('does not transfer bytes to other hosts or after a failed access check', async () => {
  for (const url of ['https://files.slack.com.evil.example/upload/a', 'https://files.slack.com/upload/a']) {
    const post = line(200, JSON.stringify({ ok: true, file_id: 'F1', upload_url: url }))
    const current = vi.fn(async () => false)
    expect(await slackProvider(SETTINGS, post).uploadPrivate!('bot', new Uint8Array(1), current)).toBeUndefined()
    expect(post).toHaveBeenCalledTimes(1)
    expect(current).toHaveBeenCalledTimes(url.includes('evil') ? 0 : 1)
  }
})
