import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import type { StoredReview } from './reviewDocs.ts'
import {
  isGuid,
  isLinkMadeAt,
  isTrustedTeamsServiceUrl,
  normalizeTeamsEmail,
  normalizeTrustedTeamsServiceUrl,
  verifyTeamsAccountBinding,
  type TeamsAccountBinding,
  type TeamsInstallation,
} from './teamsReviewRules.ts'
import type { TeamsTransport } from './teamsReviewTransport.ts'

/*
 * Pure codecs, state/PKCE helpers, and request parsers for Teams installation, verified account binding,
 * and private review notification routes (#1079). No store or network calls happen here.
 */

/** How long a one-time Teams connect or account-binding state remains valid. */
export const TEAMS_CONNECT_FOR = 10 * 60 * 1000

// A crashed sender may have handed off the card. Never reclaim its slot.
export const staleTeamsClaim = (entry: TeamsNoticeRecord, now: Date) =>
  !(Date.parse(entry.at) + 5 * 60 * 1000 > now.getTime())

/** State format: `<shareId>.<purpose>.<uuid>`, binding callbacks to one link and one flow (`connect` or `bind`). */
export const TEAMS_STATE = /^([A-Za-z0-9_-]{16})\.(c|b)\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
export type TeamsStatePurpose = 'connect' | 'bind'

export const teamsStateOf = (shareId: string, purpose: TeamsStatePurpose, nonce: string): string =>
  `${shareId}.${purpose === 'connect' ? 'c' : 'b'}.${nonce}`

export function parseTeamsState(state: unknown): { id: string; purpose: TeamsStatePurpose; nonce: string } | null {
  const matched = typeof state === 'string' ? TEAMS_STATE.exec(state) : null
  if (!matched) return null
  return { id: matched[1]!, purpose: matched[2] === 'c' ? 'connect' : 'bind', nonce: matched[3]! }
}

/** Pending owner installation handshake kept on `shares/{id}.teamsPending` until finished or expired. */
export type TeamsPendingConnect = {
  state: string
  by: string
  tenantId: string
  redirect: string
  nonce: string
  codeVerifier: string
  at: string
  expectedTenantId?: string
  finishId?: string
}

/** Pending reviewer/owner self-binding handshake kept at `shares/{id}/teamsBindPending/{uid}`. */
export type TeamsPendingBind = {
  state: string
  srujaUid: string
  tenantId: string
  installationId: string
  installationGeneration: number
  redirect: string
  nonce: string
  codeVerifier: string
  at: string
  finishId?: string
}

/** Stored verified account binding pinned to one link, installation generation, and tenant. */
export type StoredTeamsBinding = TeamsAccountBinding & {
  srujaEmail: string
  installationId: string
  installationGeneration: number
}

/** Stored notification claim/settlement record on `shares/{id}/reviews/{n}`. */
export type TeamsNoticeRecord = {
  claimId: string
  installationId: string
  installationGeneration: number
  tenantId: string
  ownerUid: string
  ownershipEpoch: number
  senderUid: string
  recipientUid: string
  recipientEntraObjectId: string
  assignmentGeneration: number
  state: 'pending' | 'sent' | 'uncertain' | 'failed' | 'limited' | 'revoked' | 'not-installed'
  at: string
  settledAt?: string
  activityId?: string
  retryAfterMs?: number
  errorCode?: string
}

/** Verified identity claims returned after exchanging an Entra OAuth2 authorization code with PKCE + nonce. */
export type VerifiedEntraIdentity = {
  tenantId: string
  entraObjectId: string
  nonce: string
  teamsUserId?: string
  mail?: string
}

export type TeamsCodeExchangeResult =
  | { ok: true; identity: VerifiedEntraIdentity }
  | { ok: false; reason: 'invalid' | 'limited' | 'revoked' | 'uncertain'; errorCode?: string }

/** Auth provider paired with `TeamsTransport` when `TEAMS_NOTIFY=true` is configured in production or tests. */
export type TeamsAuthProvider = {
  botAppId: string
  botId: string
  serviceUrl: string
  authorizeUrl(params: { tenantId: string; redirectUri: string; state: string; nonce: string; codeChallenge: string }): string
  exchangeCode(params: { tenantId: string; code: string; redirectUri: string; codeVerifier: string; expectedNonce: string }): Promise<TeamsCodeExchangeResult>
}

export type TeamsServiceProvider = {
  transport: TeamsTransport
  auth: TeamsAuthProvider
}

export type TeamsConnectRequest = { action: 'connect'; tenantId: string }
export type TeamsFinishRequest = { action: 'finish'; code: string; state: string }
export type TeamsBindStartRequest = { action: 'bind-start' }
export type TeamsBindFinishRequest = { action: 'bind-finish'; code: string; state: string }
export type TeamsUnbindRequest = { action: 'unbind'; uid?: string }
export type TeamsNotifyRequest = { action: 'notify'; linkMadeAt: string; version: number; reviewer: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const isSafeNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const isSafePositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const CODE_LIMIT = 2048
const UID_LIMIT = 128

const base64Url = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Generates a PKCE verifier and S256 challenge using Web Crypto. */
export async function createPkcePair(): Promise<{ codeVerifier: string; codeChallenge: string }> {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  const codeVerifier = base64Url(bytes)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  return { codeVerifier, codeChallenge: base64Url(new Uint8Array(digest)) }
}

/** Reads the current link ownership epoch, defaulting to 0 on links created before epochs were tracked. */
export const ownershipEpochOf = (data: Record<string, unknown>): number =>
  isSafeNonNegativeInt(data.ownershipEpoch) ? data.ownershipEpoch : 0

/** Reads the monotonic Teams installation sequence counter, defaulting to 0 when no installation has existed. */
export const teamsInstallSeqOf = (data: Record<string, unknown>): number =>
  isSafeNonNegativeInt(data.teamsInstallSeq) ? data.teamsInstallSeq : 0

/**
 * Stable deduplication key omitting `senderUid` so two authorized publishers never send duplicate cards
 * to the same assignment under the same installation generation.
 */
export const teamsNoticeHistoryKey = (params: {
  tenantId: string
  installationId: string
  installationGeneration: number
  assignmentGeneration: number
  recipientUid: string
}): string =>
  JSON.stringify([
    params.tenantId.toLowerCase(),
    params.installationId,
    params.installationGeneration,
    params.assignmentGeneration,
    params.recipientUid,
  ])

/** Assignment generation matching how many times this reviewer email was placed by replacement. */
export const teamsGenerationOf = (review: StoredReview, email: string): number =>
  (review.replaced ?? []).filter((one) => normalizeTeamsEmail(one.to) === normalizeTeamsEmail(email)).length

/** Reads a stored `TeamsInstallation` from JSON data, returning null if corrupted or incomplete. */
export function readTeamsInstallation(stored: unknown): TeamsInstallation | null {
  if (!isRecord(stored)) return null
  if (!isText(stored.installationId) || !isSafePositiveInt(stored.installationGeneration)) return null
  if (!isGuid(stored.tenantId) || !isGuid(stored.botAppId) || !isText(stored.botId)) return null
  const serviceUrl = normalizeTrustedTeamsServiceUrl(stored.serviceUrl)
  if (serviceUrl === null) return null
  if (!isText(stored.ownerUid) || !isText(stored.installedByUid) || !isSafeNonNegativeInt(stored.ownershipEpoch)) return null
  if (stored.state !== 'active' && stored.state !== 'revoked' && stored.state !== 'disconnected') return null
  if (!isTime(stored.installedAt)) return null
  let installerBinding: TeamsInstallation['installerBinding'] = null
  if (isRecord(stored.installerBinding)) {
    const b = stored.installerBinding
    if (
      typeof b.verified === 'boolean' &&
      (b.verifiedBy === 'owner-session-and-entra-oid' || b.verifiedBy === 'admin-verified-binding') &&
      isGuid(b.tenantId) &&
      isGuid(b.entraObjectId) &&
      isTime(b.boundAt)
    ) {
      installerBinding = {
        verified: b.verified,
        verifiedBy: b.verifiedBy,
        tenantId: b.tenantId,
        entraObjectId: b.entraObjectId,
        boundAt: b.boundAt,
      }
    }
  }
  return {
    installationId: stored.installationId,
    installationGeneration: stored.installationGeneration,
    tenantId: stored.tenantId,
    botAppId: stored.botAppId,
    botId: stored.botId,
    serviceUrl,
    ownerUid: stored.ownerUid,
    installedByUid: stored.installedByUid,
    installerBinding,
    ownershipEpoch: stored.ownershipEpoch,
    state: stored.state,
    installedAt: stored.installedAt,
    ...(isTime(stored.revokedAt) ? { revokedAt: stored.revokedAt } : {}),
    ...(isTime(stored.disconnectedAt) ? { disconnectedAt: stored.disconnectedAt } : {}),
  }
}

export function readTeamsPendingConnect(stored: unknown): TeamsPendingConnect | null {
  if (!isRecord(stored)) return null
  if (!isText(stored.state) || !isText(stored.by) || !isGuid(stored.tenantId) || !isText(stored.redirect)) return null
  if (!isText(stored.nonce) || !isText(stored.codeVerifier) || !isTime(stored.at)) return null
  if (stored.expectedTenantId !== undefined && !isGuid(stored.expectedTenantId)) return null
  if (stored.finishId !== undefined && !isText(stored.finishId)) return null
  return {
    state: stored.state,
    by: stored.by,
    tenantId: stored.tenantId.toLowerCase(),
    redirect: stored.redirect,
    nonce: stored.nonce,
    codeVerifier: stored.codeVerifier,
    at: stored.at,
    ...(stored.expectedTenantId === undefined ? {} : { expectedTenantId: stored.expectedTenantId.toLowerCase() }),
    ...(stored.finishId === undefined ? {} : { finishId: stored.finishId }),
  }
}

export function readTeamsPendingBind(stored: unknown): TeamsPendingBind | null {
  if (!isRecord(stored)) return null
  if (!isText(stored.state) || !isText(stored.srujaUid) || !isGuid(stored.tenantId)) return null
  if (!isText(stored.installationId) || !isSafePositiveInt(stored.installationGeneration)) return null
  if (!isText(stored.redirect) || !isText(stored.nonce) || !isText(stored.codeVerifier) || !isTime(stored.at)) return null
  if (stored.finishId !== undefined && !isText(stored.finishId)) return null
  return {
    state: stored.state,
    srujaUid: stored.srujaUid,
    tenantId: stored.tenantId.toLowerCase(),
    installationId: stored.installationId,
    installationGeneration: stored.installationGeneration,
    redirect: stored.redirect,
    nonce: stored.nonce,
    codeVerifier: stored.codeVerifier,
    at: stored.at,
    ...(stored.finishId === undefined ? {} : { finishId: stored.finishId }),
  }
}

export function readStoredTeamsBinding(stored: unknown): StoredTeamsBinding | null {
  if (!isRecord(stored)) return null
  if (!isText(stored.srujaEmail) || !normalizeTeamsEmail(stored.srujaEmail)) return null
  if (!isText(stored.srujaUid) || !isGuid(stored.tenantId) || !isGuid(stored.entraObjectId)) return null
  if (!isText(stored.installationId) || !isSafePositiveInt(stored.installationGeneration)) return null
  if (stored.verificationSource !== 'oidc-signed-binding' && stored.verificationSource !== 'teams-sso-verified') return null
  if (typeof stored.verified !== 'boolean' || !isTime(stored.boundAt)) return null
  if (stored.serviceUrl !== undefined && !isTrustedTeamsServiceUrl(stored.serviceUrl)) return null
  const binding: StoredTeamsBinding = {
    srujaEmail: normalizeTeamsEmail(stored.srujaEmail),
    srujaUid: stored.srujaUid,
    tenantId: stored.tenantId.toLowerCase(),
    entraObjectId: stored.entraObjectId.toLowerCase(),
    installationId: stored.installationId,
    installationGeneration: stored.installationGeneration,
    verified: stored.verified,
    verificationSource: stored.verificationSource,
    boundAt: stored.boundAt,
    ...(typeof stored.teamsUserId === 'string' ? { teamsUserId: stored.teamsUserId } : {}),
    ...(typeof stored.conversationId === 'string' ? { conversationId: stored.conversationId } : {}),
    ...(typeof stored.serviceUrl === 'string' ? { serviceUrl: stored.serviceUrl } : {}),
    ...(isTime(stored.revokedAt) ? { revokedAt: stored.revokedAt } : {}),
  }
  const checked = verifyTeamsAccountBinding(binding, binding.tenantId, binding.srujaUid)
  return checked.ok ? binding : null
}

/** Whether an installation belongs to the current link owner and ownership epoch and has not been revoked/disconnected. */
export const teamsInstallationActiveFor = (
  installation: TeamsInstallation | null | undefined,
  ownerUid: string,
  ownershipEpoch: number,
): installation is TeamsInstallation =>
  installation !== undefined &&
  installation !== null &&
  installation.state === 'active' &&
  installation.revokedAt === undefined &&
  installation.disconnectedAt === undefined &&
  installation.ownerUid === ownerUid &&
  installation.installedByUid === ownerUid &&
  installation.ownershipEpoch === ownershipEpoch &&
  installation.installerBinding?.verified === true

/** Reads the safe non-secret summary of a link's Teams connection exposed to senders. */
export function teamsConnectionSummary(
  installation: TeamsInstallation | null | undefined,
  ownerUid: string,
  ownershipEpoch: number,
): { connected: false; revoked: boolean; tenantId?: string } | { connected: true; revoked: false; installation: { id: string; tenantId: string; at: string } } {
  if (!installation || installation.ownerUid !== ownerUid || installation.installedByUid !== ownerUid || installation.ownershipEpoch !== ownershipEpoch) {
    return { connected: false, revoked: false }
  }
  if (installation.state === 'revoked' || installation.revokedAt !== undefined) {
    return { connected: false, revoked: true, tenantId: installation.tenantId }
  }
  if (installation.state !== 'active' || installation.disconnectedAt !== undefined || installation.installerBinding?.verified !== true) {
    return { connected: false, revoked: false }
  }
  return {
    connected: true,
    revoked: false,
    installation: { id: installation.installationId, tenantId: installation.tenantId, at: installation.installedAt },
  }
}

export function readTeamsConnect(value: unknown): TeamsConnectRequest | 'word' {
  if (!isRecord(value) || value.action !== 'connect' || !isGuid(value.tenantId)) return 'word'
  return { action: 'connect', tenantId: value.tenantId.toLowerCase() }
}

export function readTeamsFinish(value: unknown, shareId: string): TeamsFinishRequest | 'word' {
  if (!isRecord(value) || value.action !== 'finish') return 'word'
  const { code, state } = value
  const parsed = parseTeamsState(state)
  if (!isText(code) || code.length > CODE_LIMIT || !parsed || parsed.id !== shareId || parsed.purpose !== 'connect') return 'word'
  return { action: 'finish', code, state: state as string }
}

export function readTeamsBindStart(value: unknown): TeamsBindStartRequest | 'word' {
  return isRecord(value) && value.action === 'bind-start' ? { action: 'bind-start' } : 'word'
}

export function readTeamsBindFinish(value: unknown, shareId: string): TeamsBindFinishRequest | 'word' {
  if (!isRecord(value) || value.action !== 'bind-finish') return 'word'
  const { code, state } = value
  const parsed = parseTeamsState(state)
  if (!isText(code) || code.length > CODE_LIMIT || !parsed || parsed.id !== shareId || parsed.purpose !== 'bind') return 'word'
  return { action: 'bind-finish', code, state: state as string }
}

export function readTeamsUnbind(value: unknown): TeamsUnbindRequest | 'word' {
  if (!isRecord(value) || value.action !== 'unbind') return 'word'
  if (value.uid === undefined) return { action: 'unbind' }
  return isText(value.uid) && value.uid.length <= UID_LIMIT ? { action: 'unbind', uid: value.uid } : 'word'
}

export function readTeamsNotify(value: unknown, shareId: string): TeamsNotifyRequest | 'reviewers' | 'word' {
  if (!isRecord(value) || value.action !== 'notify' || !SHARE_ID.test(shareId)) return 'word'
  const { linkMadeAt, version, reviewer } = value
  if (!isLinkMadeAt(linkMadeAt) || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  if (typeof reviewer !== 'string' || reviewer.trim() === '' || reviewer.length > 254) return 'reviewers'
  return { action: 'notify', linkMadeAt, version, reviewer: normalizeTeamsEmail(reviewer) }
}
