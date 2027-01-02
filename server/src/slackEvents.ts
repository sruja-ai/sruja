import { readToLimit, reply } from './http.ts'
import type { SlackWorkspaces } from './slackWorkspaces.ts'

const encoder = new TextEncoder()
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function signedSlackBody(signingSecret: string) {
  if (!signingSecret.trim()) throw new Error('Missing Slack signing secret')
  const key = crypto.subtle.importKey('raw', encoder.encode(signingSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return async (request: Request, now: number) => {
    const timestamp = request.headers.get('x-slack-request-timestamp') ?? ''
    const signature = request.headers.get('x-slack-signature') ?? ''
    if (!/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300 || !/^v0=[0-9a-f]{64}$/.test(signature)) return reply(401, null)
    const body = await readToLimit(request, 32768)
    if (!body.ok) return reply(400, null)
    const prefix = encoder.encode('v0:' + timestamp + ':')
    const input = new Uint8Array(prefix.length + body.bytes.length)
    input.set(prefix)
    input.set(body.bytes, prefix.length)
    const tag = Uint8Array.from(signature.slice(3).match(/../g)!, pair => parseInt(pair, 16))
    if (!await crypto.subtle.verify('HMAC', await key, tag, input)) return reply(401, null)
    return { text: new TextDecoder().decode(body.bytes), timestamp: Number(timestamp) }
  }
}

/** Only signed Slack events can clear a workspace. Verify the raw body before parsing or returning a challenge. */
export function slackEvents(workspaces: SlackWorkspaces, signingSecret: string) {
  const verify = signedSlackBody(signingSecret)
  return async (request: Request, now: number) => {
    const body = await verify(request, now)
    if (body instanceof Response) return body
    const { timestamp } = body
    let data: unknown
    try { data = JSON.parse(body.text) } catch { return reply(400, null) }
    if (!record(data)) return reply(400, null)
    if (data.type === 'url_verification' && typeof data.challenge === 'string') return reply(200, null, { challenge: data.challenge })
    const { event, team_id, event_time } = data
    if (data.type !== 'event_callback' || data.api_app_id !== workspaces.app || !record(event) ||
      typeof team_id !== 'string' || !/^T[A-Z0-9]{2,63}$/.test(team_id) || typeof event_time !== 'number' || !Number.isSafeInteger(event_time) || event_time <= 0 || event_time > Number(timestamp) + 300) return reply(400, null)
    const botRevoked = event.type === 'tokens_revoked' && record(event.tokens) && Array.isArray(event.tokens.bot) && event.tokens.bot.length > 0
    if (event.type === 'app_uninstalled' || botRevoked) await workspaces.remove(team_id, { eventTime: event_time })
    return reply(200, null, { ok: true })
  }
}
