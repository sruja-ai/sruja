import { SHARE_ID } from '../../src/io/shareProtocol.ts'

/*
 * Exact version-review link builder, minimal Adaptive Card v1.5 payload builder, and diagnostic redaction helper
 * for private Microsoft Teams version-review notifications (#1079).
 */

/** Adaptive Card attachment MIME type required by Microsoft Teams Bot Connector activities. */
export const TEAMS_CARD_CONTENT_TYPE = 'application/vnd.microsoft.card.adaptive'

/** Adaptive Card schema version targeted by Sruja review cards. */
export const TEAMS_CARD_SCHEMA_VERSION = '1.5'

/**
 * Conservative byte ceiling for serialized card payloads. Microsoft documents ~100 KB total message size
 * (HTTP 413 `MessageSizeTooBig`) and recommends staying under 80 KB.
 */
export const TEAMS_ADAPTIVE_CARD_MAX_BYTES = 80 * 1024

const CANONICAL_LINK_MADE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const SENSITIVE_KEY_PATTERN = /token|secret|password|authorization|cookie|email|mail|upn|principal|display.?name|note|diagram|body|header|url|link/i
const REDACTED = '[redacted]'

/** Adaptive Card attachment envelope for Bot Connector `message` activities. */
export type TeamsCardAttachment = {
  contentType: typeof TEAMS_CARD_CONTENT_TYPE
  content: {
    $schema: string
    type: 'AdaptiveCard'
    version: typeof TEAMS_CARD_SCHEMA_VERSION
    body: ReadonlyArray<{
      type: 'TextBlock'
      text: string
      weight?: 'Bolder'
      size?: 'Medium'
      wrap: boolean
    }>
    actions: ReadonlyArray<{
      type: 'Action.OpenUrl'
      title: string
      url: string
    }>
  }
}

export type TeamsReviewCard = {
  summary: string
  attachment: TeamsCardAttachment
  byteLength: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isSafePositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

/** Whether `value` is a canonical UTC ISO timestamp matching #1077's `linkMadeAt` pin format. */
export function isLinkMadeAt(value: unknown): value is string {
  if (typeof value !== 'string' || !CANONICAL_LINK_MADE_AT.test(value)) return false
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString() === value
}

/**
 * Builds the exact authorized version-review link matching #1077's `#s=<id>&v=<version>&m=<linkMadeAt>` format.
 * Requires HTTPS without embedded credentials, drops query parameters and any prior fragment, and returns null
 * if any input is invalid.
 */
export function buildTeamsReviewVersionLink(
  pageUrl: string,
  shareId: string,
  version: number,
  linkMadeAt: string,
): string | null {
  if (!SHARE_ID.test(shareId) || !isSafePositiveInt(version) || !isLinkMadeAt(linkMadeAt)) return null
  let parsed: URL
  try {
    parsed = new URL(pageUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  return `${parsed.origin}${parsed.pathname}#s=${shareId}&v=${version}&m=${encodeURIComponent(linkMadeAt)}`
}

/** Verifies whether `url` matches the exact expected `#s=<id>&v=<version>&m=<linkMadeAt>` link for this review. */
export function isExactTeamsReviewLink(url: string, shareId: string, version: number, linkMadeAt: string): boolean {
  const rebuilt = buildTeamsReviewVersionLink(url, shareId, version, linkMadeAt)
  return rebuilt !== null && rebuilt === url
}

/**
 * Builds the minimal Adaptive Card for one assigned version review. Contains only the version number and
 * the exact validated HTTPS review link — no diagram data, title, review note, email, or verdict words.
 */
export function buildTeamsReviewCard(input: {
  shareId: string
  version: number
  linkMadeAt: string
  link: string
}): { ok: true; card: TeamsReviewCard } | { ok: false; reason: 'invalid-link' | 'invalid-card' } {
  if (!isExactTeamsReviewLink(input.link, input.shareId, input.version, input.linkMadeAt)) {
    return { ok: false, reason: 'invalid-link' }
  }
  const summary = `You were asked to review version ${input.version} in Sruja.`
  const attachment: TeamsCardAttachment = {
    contentType: TEAMS_CARD_CONTENT_TYPE,
    content: {
      $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
      type: 'AdaptiveCard',
      version: TEAMS_CARD_SCHEMA_VERSION,
      body: [
        {
          type: 'TextBlock',
          text: `Version ${input.version} review requested`,
          weight: 'Bolder',
          size: 'Medium',
          wrap: true,
        },
        {
          type: 'TextBlock',
          text: summary,
          wrap: true,
        },
      ],
      actions: [
        {
          type: 'Action.OpenUrl',
          title: `Open version ${input.version}`,
          url: input.link,
        },
      ],
    },
  }
  const byteLength = new TextEncoder().encode(JSON.stringify(attachment)).byteLength
  if (byteLength > TEAMS_ADAPTIVE_CARD_MAX_BYTES) {
    return { ok: false, reason: 'invalid-card' }
  }
  return { ok: true, card: { summary, attachment, byteLength } }
}

/** Produces a redacted copy of diagnostic metadata with secrets, tokens, emails, notes, and URLs stripped. */
export function redactTeamsDiagnostics(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = REDACTED
    } else if (isRecord(value)) {
      out[key] = redactTeamsDiagnostics(value)
    } else if (typeof value === 'string' && (value.includes('Bearer ') || value.includes('#s=') || value.includes('@'))) {
      out[key] = REDACTED
    } else {
      out[key] = value
    }
  }
  return out
}
