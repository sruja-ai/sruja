import { describe, expect, it } from 'vitest'
import { TEAMS_BOT_FRAMEWORK_SCOPE, TEAMS_CARD_CONTENT_TYPE } from './teamsReviewRules.ts'
import {
  createBotConnectorTransport,
  parseRetryAfterMs,
  type TeamsFetch,
} from './teamsReviewTransport.ts'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_TENANT_ID = '22222222-2222-4222-8222-222222222222'
const BOT_APP_ID = '33333333-3333-4333-8333-333333333333'
const REVIEWER_OID = '55555555-5555-4555-8555-555555555555'
const SHARE_ID = 'AbCdEfGh12345678'
const LINK_MADE_AT = '2026-12-27T08:00:00.000Z'

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })

describe('parseRetryAfterMs', () => {
  it('parses delta-seconds and HTTP-date values with clamping', () => {
    expect(parseRetryAfterMs('12', 1_000_000)).toBe(12_000)
    expect(parseRetryAfterMs('999999', 1_000_000)).toBe(3_600_000)
    expect(parseRetryAfterMs('Sun, 27 Dec 2026 08:06:00 GMT', Date.parse('2026-12-27T08:05:00.000Z'))).toBe(60_000)
    expect(parseRetryAfterMs('invalid', 1_000_000)).toBeUndefined()
    expect(parseRetryAfterMs(null, 1_000_000)).toBeUndefined()
  })
})

describe('createBotConnectorTransport', () => {
  it('uses single-tenant token endpoint, Graph $select lookup by object ID, manual redirects, and personal activity POST', async () => {
    const calls: Array<{ url: string; method: string; redirect?: RequestRedirect; body?: string }> = []
    const fetchImpl: TeamsFetch = async (url, options) => {
      calls.push({
        url,
        method: options.method ?? 'GET',
        redirect: options.redirect,
        body: typeof options.body === 'string' ? options.body : undefined,
      })
      if (url.includes('/oauth2/v2.0/token')) {
        return jsonResponse(200, { access_token: 'bot-token-synthetic' })
      }
      if (url.includes('graph.microsoft.com/v1.0/users/')) {
        return jsonResponse(200, {
          id: REVIEWER_OID,
          userType: 'Member',
          userPrincipalName: 'reviewer@example.test',
          mail: 'reviewer@example.test',
          accountEnabled: true,
        })
      }
      if (url.endsWith('/v3/conversations')) {
        return jsonResponse(201, { id: 'a:1personal-conversation-id' })
      }
      if (url.includes('/activities')) {
        return jsonResponse(201, { id: 'activity-42' })
      }
      return jsonResponse(404, {})
    }

    const transport = createBotConnectorTransport({
      tenantId: TENANT_ID,
      botAppId: BOT_APP_ID,
      botClientSecret: 'synthetic-client-secret',
      getGraphToken: async (tenantId) => ({ ok: true, accessToken: 'graph-token-synthetic', tenantId }),
      fetchImpl,
    })

    const token = await transport.acquireBotToken(TENANT_ID)
    expect(token).toEqual({ ok: true, accessToken: 'bot-token-synthetic' })
    expect(calls[0]?.url).toBe(`https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`)
    expect(calls[0]?.body).toContain(encodeURIComponent(TEAMS_BOT_FRAMEWORK_SCOPE))
    expect(calls[0]?.redirect).toBe('manual')

    const user = await transport.lookupUser(TENANT_ID, REVIEWER_OID)
    expect(user).toMatchObject({ ok: true, user: { id: REVIEWER_OID, tenantId: TENANT_ID, userType: 'Member' } })
    expect(calls[1]?.url).toContain(`/v1.0/users/${REVIEWER_OID}?$select=`)
    expect(calls[1]?.url).toContain('userType')
    expect(calls[1]?.url).toContain('accountEnabled')
    expect(calls[1]?.url).not.toContain('@')
    expect(calls[1]?.redirect).toBe('manual')

    const conv = await transport.createPersonalConversation({
      accessToken: 'bot-token-synthetic',
      serviceUrl: 'https://smba.trafficmanager.net/amer/',
      botId: `28:${BOT_APP_ID}`,
      tenantId: TENANT_ID,
      recipientId: '29:reviewerTeamsUserId12345',
    })
    expect(conv).toEqual({ ok: true, conversationId: 'a:1personal-conversation-id' })
    expect(calls[2]?.body).toContain('"isGroup":false')
    expect(calls[2]?.body).toContain(`"tenant":{"id":"${TENANT_ID}"}`)
    expect(calls[2]?.redirect).toBe('manual')

    const send = await transport.sendPersonalCard({
      accessToken: 'bot-token-synthetic',
      serviceUrl: 'https://smba.trafficmanager.net/amer/',
      conversationId: 'a:1personal-conversation-id',
      botId: `28:${BOT_APP_ID}`,
      recipientId: '29:reviewerTeamsUserId12345',
      summary: 'You were asked to review version 3 in Sruja.',
      cardAttachment: {
        contentType: TEAMS_CARD_CONTENT_TYPE,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.5',
          body: [{ type: 'TextBlock', text: 'Version 3 review requested', wrap: true }],
          actions: [{ type: 'Action.OpenUrl', title: 'Open version 3', url: `https://sruja.example/app/#s=${SHARE_ID}&v=3&m=${encodeURIComponent(LINK_MADE_AT)}` }],
        },
      },
    })
    expect(send).toEqual({ ok: true, activityId: 'activity-42' })
    expect(calls[3]?.redirect).toBe('manual')
    expect(calls[3]?.url).toContain('/v3/conversations/a%3A1personal-conversation-id/activities')
  })

  it('fails closed when Graph token tenant disagrees or serviceUrl is untrusted', async () => {
    let fetchCalls = 0
    const transport = createBotConnectorTransport({
      tenantId: TENANT_ID,
      botAppId: BOT_APP_ID,
      botClientSecret: 'synthetic-client-secret',
      getGraphToken: async () => ({ ok: true, accessToken: 'graph-token', tenantId: OTHER_TENANT_ID }),
      fetchImpl: async () => {
        fetchCalls++
        return jsonResponse(200, {})
      },
    })
    expect(await transport.lookupUser(TENANT_ID, REVIEWER_OID)).toEqual({
      ok: false,
      reason: 'revoked',
      errorCode: 'TenantMismatch',
    })
    expect(
      await transport.createPersonalConversation({
        accessToken: 'tok',
        serviceUrl: 'https://evil.example/v3',
        botId: `28:${BOT_APP_ID}`,
        tenantId: TENANT_ID,
        recipientId: '29:user',
      }),
    ).toEqual({ ok: false, reason: 'failed', errorCode: 'UntrustedServiceUrl' })
    expect(fetchCalls).toBe(0)
  })

  it('classifies uncertain sends, 429 throttling, revocation, not-installed, and redacts raw error bodies', async () => {
    const base = {
      accessToken: 'tok',
      serviceUrl: 'https://smba.trafficmanager.net/amer/',
      conversationId: 'a:conv',
      botId: `28:${BOT_APP_ID}`,
      recipientId: '29:user',
      summary: 'summary',
      cardAttachment: {
        contentType: TEAMS_CARD_CONTENT_TYPE as typeof TEAMS_CARD_CONTENT_TYPE,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard' as const,
          version: '1.5' as const,
          body: [{ type: 'TextBlock' as const, text: 'hi', wrap: true }],
          actions: [{ type: 'Action.OpenUrl' as const, title: 'Open', url: 'https://sruja.example/' }],
        },
      },
    }
    const makeWith = (fetchImpl: TeamsFetch) =>
      createBotConnectorTransport({
        tenantId: TENANT_ID,
        botAppId: BOT_APP_ID,
        botClientSecret: 'secret-value-leak-check',
        getGraphToken: async (tenantId) => ({ ok: true, accessToken: 'g', tenantId }),
        fetchImpl,
      })

    expect(await makeWith(async () => { throw new Error('network reset') }).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'uncertain',
    })
    expect(await makeWith(async () => jsonResponse(503, { error: { code: 'ServiceUnavailable', message: 'secret-value-leak-check' } })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'uncertain',
      errorCode: 'ServiceUnavailable',
    })
    expect(await makeWith(async () => new Response('<html>bad gateway</html>', { status: 200 })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'uncertain',
      errorCode: 'AmbiguousSendResponse',
    })
    expect(await makeWith(async () => jsonResponse(201, { status: 'accepted' })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'uncertain',
      errorCode: 'AmbiguousSendResponse',
    })
    expect(await makeWith(async () => jsonResponse(429, { error: { code: 'Throttled' } }, { 'Retry-After': '15' })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'limited',
      retryAfterMs: 15_000,
      errorCode: 'Throttled',
    })
    expect(await makeWith(async () => jsonResponse(401, { error: { code: 'InvalidAuthenticationToken', message: 'echoed secret-value-leak-check' } })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'revoked',
      errorCode: 'InvalidAuthenticationToken',
    })
    expect(await makeWith(async () => jsonResponse(403, { error: { code: 'BotNotInConversationRoster' } })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'not-installed',
      errorCode: 'BotNotInConversationRoster',
    })
    for (const error of [
      { code: 'ForbiddenOperationException' }, { code: 'ConversationBlockedByUser' },
      { code: 'Forbidden', subCode: 'MessageWritesBlocked' }, { code: 'UnknownPersonalDenial' },
    ]) {
      const blocked = makeWith(async () => jsonResponse(403, { error }))
      const expected = { ok: false, reason: 'not-installed', errorCode: error.subCode ?? error.code }
      expect(await blocked.sendPersonalCard(base)).toEqual(expected)
      expect(await blocked.createPersonalConversation({ ...base, tenantId: TENANT_ID })).toEqual(expected)
    }
    expect(await makeWith(async () => jsonResponse(403, { error: { code: 'InvalidAuthenticationToken' } })).sendPersonalCard(base))
      .toMatchObject({ reason: 'revoked' })
    expect(await makeWith(async () => jsonResponse(404, { error: { code: 'ConversationNotFound' } })).sendPersonalCard(base)).toEqual({
      ok: false,
      reason: 'not-installed',
      errorCode: 'ConversationNotFound',
    })
  })
})
