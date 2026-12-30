import {
  isGuid,
  normalizeTrustedTeamsServiceUrl,
  TEAMS_BOT_FRAMEWORK_SCOPE,
  type TeamsCardAttachment,
  type TeamsDirectoryUser,
} from './teamsReviewRules.ts'

/*
 * Injectable HTTP transport for private Microsoft Teams 1:1 review delivery via the single-tenant Azure Bot
 * Connector REST API v3 and Microsoft Graph user verification endpoint.
 *
 * Every outbound request disables redirects (`redirect: 'manual'`), applies an explicit timeout, validates
 * Bot Connector hosts against the allowlist, and discards raw error bodies so tokens or personal data can
 * never leak into results or logs.
 */

/** Minimal subset of `fetch` required by the transport so tests can inject deterministic fakes. */
export type TeamsFetch = (url: string, options: RequestInit) => Promise<Response>

/** Token provider for Microsoft Graph calls, returning the verified Entra tenant ID from the token itself. */
export type TeamsGraphTokenProvider = (
  tenantId: string,
) => Promise<
  | { ok: true; accessToken: string; tenantId: string }
  | { ok: false; reason: 'revoked' | 'limited' | 'failed'; retryAfterMs?: number; errorCode?: string }
>

export type TeamsTokenResult =
  | { ok: true; accessToken: string }
  | { ok: false; reason: 'revoked' | 'limited' | 'failed'; retryAfterMs?: number; errorCode?: string }

export type TeamsLookupResult =
  | { ok: true; user: TeamsDirectoryUser }
  | { ok: false; reason: 'unmapped' | 'revoked' | 'limited' | 'failed'; retryAfterMs?: number; errorCode?: string }

export type TeamsConversationResult =
  | { ok: true; conversationId: string }
  | { ok: false; reason: 'revoked' | 'not-installed' | 'limited' | 'failed'; retryAfterMs?: number; errorCode?: string }

/** Outcome of posting a card activity. `'uncertain'` means Teams may have delivered it and callers must not blind-retry. */
export type TeamsSendResult =
  | { ok: true; activityId: string }
  | { ok: false; reason: 'revoked' | 'not-installed' | 'limited' | 'failed' | 'uncertain'; retryAfterMs?: number; errorCode?: string }

/** Transport interface injected into `deliverTeamsReviewNotice`. */
export type TeamsTransport = {
  acquireBotToken(tenantId: string): Promise<TeamsTokenResult>
  lookupUser(tenantId: string, entraObjectId: string): Promise<TeamsLookupResult>
  createPersonalConversation(params: {
    accessToken: string
    serviceUrl: string
    botId: string
    tenantId: string
    recipientId: string
  }): Promise<TeamsConversationResult>
  sendPersonalCard(params: {
    accessToken: string
    serviceUrl: string
    conversationId: string
    botId: string
    recipientId: string
    cardAttachment: TeamsCardAttachment
    summary: string
  }): Promise<TeamsSendResult>
}

export type BotConnectorTransportSettings = {
  tenantId: string
  botAppId: string
  botClientSecret: string
  getGraphToken: TeamsGraphTokenProvider
  fetchImpl?: TeamsFetch
  timeoutMs?: number
  nowMs?: () => number
}

const DEFAULT_TIMEOUT_MS = 5000
const MAX_RETRY_AFTER_MS = 60 * 60 * 1000
const GRAPH_USER_SELECT = 'id,userType,userPrincipalName,mail,accountEnabled'
const SAFE_ERROR_CODE = /^[A-Za-z0-9_.-]{1,64}$/
const REVOKED_CODES = new Set([
  'InvalidAuthenticationToken',
  'TokenExpired',
  'Authorization_RequestDenied',
  'invalid_client',
  'unauthorized_client',
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) into bounded milliseconds. */
export function parseRetryAfterMs(headerValue: string | null, nowMs = Date.now()): number | undefined {
  if (headerValue === null) return undefined
  const trimmed = headerValue.trim()
  if (trimmed === '') return undefined
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    if (!Number.isFinite(seconds)) return undefined
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
  }
  const dateMs = Date.parse(trimmed)
  if (!Number.isFinite(dateMs)) return undefined
  return Math.min(Math.max(0, dateMs - nowMs), MAX_RETRY_AFTER_MS)
}

/** Extracts only a short safe provider error code and discards free-form error text that may echo secrets. */
function extractSafeErrorCode(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined
  const subCode = isRecord(body.error) ? body.error.subCode ?? body.subCode : body.subCode
  if (typeof subCode === 'string' && SAFE_ERROR_CODE.test(subCode)) return subCode
  const nested = isRecord(body.error) ? body.error.code : body.error
  if (typeof nested === 'string' && SAFE_ERROR_CODE.test(nested)) return nested
  if (typeof body.code === 'string' && SAFE_ERROR_CODE.test(body.code)) return body.code
  return undefined
}

type HttpOutcome =
  | { kind: 'response'; status: number; body: unknown; retryAfterMs?: number; validJson: boolean }
  | { kind: 'unreached' }

async function executeJsonRequest(
  fetchImpl: TeamsFetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  nowMs: () => number,
): Promise<HttpOutcome> {
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), nowMs())
    const text = await response.text()
    let body: unknown = null
    let validJson = false
    if (text.trim() !== '') {
      try {
        body = JSON.parse(text)
        validJson = true
      } catch {
        validJson = false
      }
    }
    return { kind: 'response', status: response.status, body, validJson, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) }
  } catch {
    return { kind: 'unreached' }
  }
}

function classifyFailure(
  outcome: HttpOutcome,
  options: { isSend: boolean; isLookup?: boolean; isConversation?: boolean },
): { reason: 'revoked' | 'not-installed' | 'unmapped' | 'limited' | 'failed' | 'uncertain'; retryAfterMs?: number; errorCode?: string } {
  if (outcome.kind === 'unreached') {
    return { reason: options.isSend ? 'uncertain' : 'failed' }
  }
  const errorCode = extractSafeErrorCode(outcome.body)
  const retry = outcome.retryAfterMs === undefined ? {} : { retryAfterMs: outcome.retryAfterMs }
  const code = errorCode === undefined ? {} : { errorCode }

  if (outcome.status === 429) {
    return { reason: 'limited', ...retry, ...code }
  }
  if (outcome.status >= 500) {
    return { reason: options.isSend ? 'uncertain' : 'failed', ...retry, ...code }
  }
  if (outcome.status === 401) {
    return { reason: 'revoked', ...code }
  }
  if (outcome.status === 403) {
    // Personal conversation denials usually apply to just one recipient.
    if ((options.isConversation || options.isSend) && (!errorCode || !REVOKED_CODES.has(errorCode))) {
      return { reason: 'not-installed', ...code }
    }
    return { reason: 'revoked', ...code }
  }
  if (outcome.status === 404) {
    return { reason: options.isLookup ? 'unmapped' : 'not-installed', ...code }
  }
  if (errorCode !== undefined && REVOKED_CODES.has(errorCode)) {
    return { reason: 'revoked', ...code }
  }
  return { reason: 'failed', ...code }
}

/**
 * Creates a single-tenant Bot Connector + Microsoft Graph transport backed by `fetchImpl`.
 * Refuses multi-tenant endpoints (`botframework.com` / `common`) and untrusted `serviceUrl` values.
 */
export function createBotConnectorTransport(settings: BotConnectorTransportSettings): TeamsTransport {
  const fetchImpl: TeamsFetch = settings.fetchImpl ?? ((url, options) => fetch(url, options))
  const timeoutMs = settings.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const nowMs = settings.nowMs ?? (() => Date.now())

  return {
    async acquireBotToken(tenantId) {
      if (!isGuid(tenantId) || tenantId.toLowerCase() !== settings.tenantId.toLowerCase()) {
        return { ok: false, reason: 'revoked', errorCode: 'TenantMismatch' }
      }
      if (!isGuid(settings.botAppId) || settings.botClientSecret.trim() === '') {
        return { ok: false, reason: 'failed', errorCode: 'InvalidClientConfig' }
      }
      const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`
      const form = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: settings.botAppId,
        client_secret: settings.botClientSecret,
        scope: TEAMS_BOT_FRAMEWORK_SCOPE,
      })
      const outcome = await executeJsonRequest(
        fetchImpl,
        tokenUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        },
        timeoutMs,
        nowMs,
      )
      if (outcome.kind === 'response' && outcome.status >= 200 && outcome.status < 300) {
        if (outcome.validJson && isRecord(outcome.body) && typeof outcome.body.access_token === 'string' && outcome.body.access_token !== '') {
          return { ok: true, accessToken: outcome.body.access_token }
        }
        return { ok: false, reason: 'failed', errorCode: 'InvalidTokenResponse' }
      }
      const failure = classifyFailure(outcome, { isSend: false })
      return {
        ok: false,
        reason: failure.reason === 'revoked' || failure.reason === 'limited' ? failure.reason : 'failed',
        ...(failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }),
        ...(failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }),
      }
    },

    async lookupUser(tenantId, entraObjectId) {
      if (!isGuid(tenantId) || tenantId.toLowerCase() !== settings.tenantId.toLowerCase()) {
        return { ok: false, reason: 'revoked', errorCode: 'TenantMismatch' }
      }
      if (!isGuid(entraObjectId)) {
        return { ok: false, reason: 'unmapped', errorCode: 'InvalidObjectId' }
      }
      const graphToken = await settings.getGraphToken(tenantId)
      if (!graphToken.ok) return graphToken
      // Fail closed if the Graph token's verified tenant claim does not match the expected single tenant.
      if (!isGuid(graphToken.tenantId) || graphToken.tenantId.toLowerCase() !== tenantId.toLowerCase()) {
        return { ok: false, reason: 'revoked', errorCode: 'TenantMismatch' }
      }
      const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(entraObjectId)}?$select=${encodeURIComponent(GRAPH_USER_SELECT)}`
      const outcome = await executeJsonRequest(
        fetchImpl,
        url,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${graphToken.accessToken}` },
        },
        timeoutMs,
        nowMs,
      )
      if (outcome.kind === 'response' && outcome.status >= 200 && outcome.status < 300) {
        if (!outcome.validJson || !isRecord(outcome.body)) {
          return { ok: false, reason: 'failed', errorCode: 'InvalidDirectoryResponse' }
        }
        return {
          ok: true,
          user: {
            id: outcome.body.id,
            tenantId: graphToken.tenantId,
            userType: outcome.body.userType,
            userPrincipalName: outcome.body.userPrincipalName,
            mail: outcome.body.mail,
            accountEnabled: outcome.body.accountEnabled,
          },
        }
      }
      const failure = classifyFailure(outcome, { isSend: false, isLookup: true })
      return {
        ok: false,
        reason: failure.reason === 'unmapped' || failure.reason === 'revoked' || failure.reason === 'limited' ? failure.reason : 'failed',
        ...(failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }),
        ...(failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }),
      }
    },

    async createPersonalConversation(params) {
      const trustedServiceUrl = normalizeTrustedTeamsServiceUrl(params.serviceUrl)
      if (trustedServiceUrl === null) {
        return { ok: false, reason: 'failed', errorCode: 'UntrustedServiceUrl' }
      }
      if (!isGuid(params.tenantId) || params.tenantId.toLowerCase() !== settings.tenantId.toLowerCase()) {
        return { ok: false, reason: 'revoked', errorCode: 'TenantMismatch' }
      }
      const outcome = await executeJsonRequest(
        fetchImpl,
        `${trustedServiceUrl}/v3/conversations`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'application/json; charset=utf-8',
          },
          body: JSON.stringify({
            isGroup: false,
            bot: { id: params.botId },
            members: [{ id: params.recipientId }],
            channelData: { tenant: { id: params.tenantId } },
          }),
        },
        timeoutMs,
        nowMs,
      )
      if (outcome.kind === 'response' && outcome.status >= 200 && outcome.status < 300) {
        if (outcome.validJson && isRecord(outcome.body) && typeof outcome.body.id === 'string' && outcome.body.id.trim() !== '') {
          return { ok: true, conversationId: outcome.body.id }
        }
        return { ok: false, reason: 'failed', errorCode: 'InvalidConversationResponse' }
      }
      const failure = classifyFailure(outcome, { isSend: false, isConversation: true })
      return {
        ok: false,
        reason: failure.reason === 'revoked' || failure.reason === 'not-installed' || failure.reason === 'limited' ? failure.reason : 'failed',
        ...(failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }),
        ...(failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }),
      }
    },

    async sendPersonalCard(params) {
      const trustedServiceUrl = normalizeTrustedTeamsServiceUrl(params.serviceUrl)
      if (trustedServiceUrl === null) {
        return { ok: false, reason: 'failed', errorCode: 'UntrustedServiceUrl' }
      }
      if (params.conversationId.trim() === '') {
        return { ok: false, reason: 'failed', errorCode: 'InvalidConversationId' }
      }
      const url = `${trustedServiceUrl}/v3/conversations/${encodeURIComponent(params.conversationId)}/activities`
      const outcome = await executeJsonRequest(
        fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'application/json; charset=utf-8',
          },
          body: JSON.stringify({
            type: 'message',
            from: { id: params.botId },
            recipient: { id: params.recipientId },
            summary: params.summary,
            attachments: [params.cardAttachment],
          }),
        },
        timeoutMs,
        nowMs,
      )
      if (outcome.kind === 'response' && outcome.status >= 200 && outcome.status < 300) {
        // An unreadable 2xx or missing activity ID leaves delivery ambiguous; never invite a blind retry.
        if (outcome.validJson && isRecord(outcome.body) && typeof outcome.body.id === 'string' && outcome.body.id.trim() !== '') {
          return { ok: true, activityId: outcome.body.id }
        }
        return { ok: false, reason: 'uncertain', errorCode: 'AmbiguousSendResponse' }
      }
      const failure = classifyFailure(outcome, { isSend: true })
      return {
        ok: false,
        reason:
          failure.reason === 'revoked' ||
          failure.reason === 'not-installed' ||
          failure.reason === 'limited' ||
          failure.reason === 'uncertain'
            ? failure.reason
            : 'failed',
        ...(failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }),
        ...(failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }),
      }
    },
  }
}
