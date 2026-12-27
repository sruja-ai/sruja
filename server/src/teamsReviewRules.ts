import { SHARE_ID } from '../../src/io/shareProtocol.ts'
import { buildTeamsReviewVersionLink, isLinkMadeAt } from './teamsReviewCard.ts'

export {
  buildTeamsReviewCard,
  buildTeamsReviewVersionLink,
  isExactTeamsReviewLink,
  isLinkMadeAt,
  redactTeamsDiagnostics,
  TEAMS_ADAPTIVE_CARD_MAX_BYTES,
  TEAMS_CARD_CONTENT_TYPE,
  TEAMS_CARD_SCHEMA_VERSION,
  type TeamsCardAttachment,
  type TeamsReviewCard,
} from './teamsReviewCard.ts'

/*
 * Pure validation, identity-binding, and authorization-snapshot rules for private Microsoft Teams
 * version-review notifications (#1079).
 *
 * This module has no network, storage, or #1077/#1078 branch imports. It implements the strict fail-closed
 * contract required before any Teams message can be dispatched.
 */

/** OAuth 2.0 scope for acquiring a single-tenant Bot Framework Connector access token. */
export const TEAMS_BOT_FRAMEWORK_SCOPE = 'https://api.botframework.com/.default'

/** Allowed exact Bot Connector hostnames for commercial, GCC, and DoD Teams clouds. */
export const TEAMS_TRUSTED_SERVICE_HOSTS = [
  'smba.trafficmanager.net',
  'smba.infra.gcc.teams.microsoft.com',
  'smba.infra.dod.teams.microsoft.com',
] as const

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BOT_ID_PATTERN = /^28:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TEAMS_USER_ID_PATTERN = /^29:[A-Za-z0-9_-]{8,200}$/
const MAX_EMAIL_LENGTH = 254
const MAX_UID_LENGTH = 128

/** Trusted provenance required for a link's Teams installation to be bound to the link owner. */
export type TeamsInstallerBinding = {
  verified: boolean
  verifiedBy: 'owner-session-and-entra-oid' | 'admin-verified-binding'
  tenantId: string
  entraObjectId: string
  boundAt: string
}

/** One link's single-tenant Teams bot installation record. */
export type TeamsInstallation = {
  installationId: string
  /** Monotonic counter (>= 1) incremented on every reinstall, reconnect, or rotation. */
  installationGeneration: number
  tenantId: string
  botAppId: string
  botId: string
  serviceUrl: string
  /** Sruja account ID of the link owner when this installation was authorized. */
  ownerUid: string
  /** Sruja account ID of the caller who completed installation. Must equal `ownerUid`. */
  installedByUid: string
  installerBinding: TeamsInstallerBinding | null
  /** Snapshot of the link's ownership epoch at installation time. */
  ownershipEpoch: number
  state: 'active' | 'revoked' | 'disconnected'
  installedAt: string
  revokedAt?: string
  disconnectedAt?: string
}

/** Trusted provenance for mapping a Sruja account to an Entra ID user within one tenant. */
export type TeamsBindingVerificationSource = 'oidc-signed-binding' | 'teams-sso-verified'

/** Verified binding between an assigned Sruja account and an Entra ID member in one Teams tenant. */
export type TeamsAccountBinding = {
  srujaUid: string
  tenantId: string
  entraObjectId: string
  /** Optional Bot Framework personal user ID (`29:...`) captured during app installation. */
  teamsUserId?: string
  /** Optional cached 1:1 personal conversation ID bound to this tenant, bot, and user. */
  conversationId?: string
  /** Optional regional Bot Connector service URL captured during app installation. */
  serviceUrl?: string
  verified: boolean
  verificationSource: TeamsBindingVerificationSource
  boundAt: string
  revokedAt?: string
}

/** Minimal user attributes returned by Microsoft Graph or directory verification. */
export type TeamsDirectoryUser = {
  id: unknown
  tenantId?: unknown
  userType?: unknown
  userPrincipalName?: unknown
  mail?: unknown
  displayName?: unknown
  accountEnabled?: unknown
  isBot?: unknown
  teamsUserId?: unknown
}

/** Snapshot of a review notification request evaluated before lookup and again atomically at claim time. */
export type TeamsReviewRequest = {
  shareId: string
  linkMadeAt: string
  version: number
  assignmentGeneration: number
  currentOwnerUid: string
  currentOwnershipEpoch: number
  senderUid: string
  senderAuthorized: boolean
  reviewLive: boolean
  versionInHistory: boolean
  reviewerUid: string
  reviewerAssigned: boolean
  reviewerDecided: boolean
  reviewerCanOpenLink: boolean
  recipientBinding: TeamsAccountBinding | null
  pageUrl: string
  /** Optional defense-in-depth email cross-check; never sufficient to establish identity on its own. */
  expectedEmail?: string
}

/** Complete fail-closed refusal reasons emitted by validation, identity, authorization, and claim checks. */
export type TeamsRefusalReason =
  | 'invalid-request'
  | 'invalid-link'
  | 'invalid-card'
  | 'untrusted-service-url'
  | 'installation-inactive'
  | 'installation-revoked'
  | 'installation-disconnected'
  | 'installer-binding-missing'
  | 'installer-binding-unverified'
  | 'installer-owner-mismatch'
  | 'ownership-changed'
  | 'sender-unauthorized'
  | 'review-not-live'
  | 'version-missing'
  | 'reviewer-not-assigned'
  | 'reviewer-decided'
  | 'reviewer-access-lost'
  | 'teams-unmapped'
  | 'teams-binding-unverified'
  | 'teams-binding-revoked'
  | 'teams-tenant-mismatch'
  | 'teams-account-mismatch'
  | 'teams-guest'
  | 'teams-bot'
  | 'teams-disabled'
  | 'teams-email-mismatch'
  | 'teams-lookup-unavailable'
  | 'authorization-revoked'
  | 'installation-stale'
  | 'assignment-stale'
  | 'pre-send-guard-unavailable'
  | 'pre-send-guard-error'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonEmptyBounded = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

const isSafeNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const isSafePositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value))

const sameCaseInsensitive = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** Lowercases and trims an email address for secondary comparisons only. */
export const normalizeTeamsEmail = (value: string): string => value.trim().toLowerCase()

/** Whether `value` is a canonical GUID string used for Entra tenant IDs and object IDs. */
export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && GUID_PATTERN.test(value)
}

/**
 * Validates that a Bot Connector `serviceUrl` uses HTTPS on default port, has no credentials, query, or fragment,
 * and targets an exact allowlisted Microsoft Teams Bot Connector host. Returns the normalized URL without trailing
 * slashes, or null if untrusted.
 */
export function normalizeTrustedTeamsServiceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  if (parsed.search !== '' || parsed.hash !== '') return null
  const host = parsed.hostname.toLowerCase()
  if (!TEAMS_TRUSTED_SERVICE_HOSTS.some((allowed) => host === allowed)) return null
  const path = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${path}`
}

/** Whether `value` is a trusted Microsoft Teams Bot Connector HTTPS service URL. */
export function isTrustedTeamsServiceUrl(value: unknown): value is string {
  return normalizeTrustedTeamsServiceUrl(value) !== null
}

/**
 * Verifies a Teams installation is active, targets a trusted Bot Connector host, has a verified installer-to-owner
 * binding in the same tenant, and still belongs to the link's current owner and ownership epoch.
 */
export function verifyTeamsInstallation(
  installation: TeamsInstallation,
  currentOwnerUid: string,
  currentOwnershipEpoch: number,
): { ok: true; serviceUrl: string } | { ok: false; reason: TeamsRefusalReason } {
  if (!isNonEmptyBounded(installation.installationId, MAX_UID_LENGTH)) {
    return { ok: false, reason: 'installation-inactive' }
  }
  if (!isSafePositiveInt(installation.installationGeneration)) {
    return { ok: false, reason: 'installation-inactive' }
  }
  if (installation.state === 'revoked' || installation.revokedAt !== undefined) {
    return { ok: false, reason: 'installation-revoked' }
  }
  if (installation.state === 'disconnected' || installation.disconnectedAt !== undefined) {
    return { ok: false, reason: 'installation-disconnected' }
  }
  if (installation.state !== 'active') {
    return { ok: false, reason: 'installation-inactive' }
  }
  if (!isGuid(installation.tenantId) || !isGuid(installation.botAppId) || !BOT_ID_PATTERN.test(installation.botId)) {
    return { ok: false, reason: 'installation-inactive' }
  }
  if (!sameCaseInsensitive(installation.botId.slice(3), installation.botAppId)) {
    return { ok: false, reason: 'installation-inactive' }
  }
  const serviceUrl = normalizeTrustedTeamsServiceUrl(installation.serviceUrl)
  if (serviceUrl === null) {
    return { ok: false, reason: 'untrusted-service-url' }
  }
  if (!isNonEmptyBounded(currentOwnerUid, MAX_UID_LENGTH) || !isSafeNonNegativeInt(currentOwnershipEpoch)) {
    return { ok: false, reason: 'ownership-changed' }
  }
  if (!isNonEmptyBounded(installation.ownerUid, MAX_UID_LENGTH) || !isNonEmptyBounded(installation.installedByUid, MAX_UID_LENGTH)) {
    return { ok: false, reason: 'installer-binding-missing' }
  }
  if (installation.installedByUid !== installation.ownerUid) {
    return { ok: false, reason: 'installer-owner-mismatch' }
  }
  const binding = installation.installerBinding
  if (binding === null) {
    return { ok: false, reason: 'installer-binding-missing' }
  }
  const validProvenance = binding.verifiedBy === 'owner-session-and-entra-oid' || binding.verifiedBy === 'admin-verified-binding'
  if (binding.verified !== true || !validProvenance || !isGuid(binding.entraObjectId) || !isIsoTimestamp(binding.boundAt)) {
    return { ok: false, reason: 'installer-binding-unverified' }
  }
  if (!isGuid(binding.tenantId) || !sameCaseInsensitive(binding.tenantId, installation.tenantId)) {
    return { ok: false, reason: 'teams-tenant-mismatch' }
  }
  if (installation.ownerUid !== currentOwnerUid || installation.ownershipEpoch !== currentOwnershipEpoch) {
    return { ok: false, reason: 'ownership-changed' }
  }
  return { ok: true, serviceUrl }
}

/** Validates basic request fields and initial authorization flags before performing any network lookup. */
export function verifyTeamsRequestSnapshot(
  request: TeamsReviewRequest,
): { ok: true; link: string } | { ok: false; reason: TeamsRefusalReason } {
  if (!SHARE_ID.test(request.shareId) || !isSafePositiveInt(request.version) || !isLinkMadeAt(request.linkMadeAt)) {
    return { ok: false, reason: 'invalid-request' }
  }
  if (!isSafeNonNegativeInt(request.assignmentGeneration)) {
    return { ok: false, reason: 'invalid-request' }
  }
  if (!isNonEmptyBounded(request.senderUid, MAX_UID_LENGTH) || !isNonEmptyBounded(request.reviewerUid, MAX_UID_LENGTH)) {
    return { ok: false, reason: 'invalid-request' }
  }
  if (request.expectedEmail !== undefined && (!isNonEmptyBounded(request.expectedEmail, MAX_EMAIL_LENGTH) || !request.expectedEmail.includes('@'))) {
    return { ok: false, reason: 'invalid-request' }
  }
  if (request.senderAuthorized !== true) return { ok: false, reason: 'sender-unauthorized' }
  if (request.reviewLive !== true) return { ok: false, reason: 'review-not-live' }
  if (request.versionInHistory !== true) return { ok: false, reason: 'version-missing' }
  if (request.reviewerAssigned !== true) return { ok: false, reason: 'reviewer-not-assigned' }
  if (request.reviewerDecided === true) return { ok: false, reason: 'reviewer-decided' }
  if (request.reviewerCanOpenLink !== true) return { ok: false, reason: 'reviewer-access-lost' }
  const link = buildTeamsReviewVersionLink(request.pageUrl, request.shareId, request.version, request.linkMadeAt)
  if (link === null) return { ok: false, reason: 'invalid-link' }
  return { ok: true, link }
}

/**
 * Verifies a stored Sruja-account-to-Teams binding is explicitly verified from a trusted source, unrevoked,
 * and pinned to the expected Sruja account and single-tenant Entra ID tenant.
 */
export function verifyTeamsAccountBinding(
  binding: TeamsAccountBinding | null,
  expectedTenantId: string,
  expectedSrujaUid: string,
): { ok: true; binding: TeamsAccountBinding } | { ok: false; reason: TeamsRefusalReason } {
  if (binding === null) return { ok: false, reason: 'teams-unmapped' }
  if (binding.revokedAt !== undefined) return { ok: false, reason: 'teams-binding-revoked' }
  const trustedSource = binding.verificationSource === 'oidc-signed-binding' || binding.verificationSource === 'teams-sso-verified'
  if (binding.verified !== true || !trustedSource || !isIsoTimestamp(binding.boundAt)) {
    return { ok: false, reason: 'teams-binding-unverified' }
  }
  if (!isGuid(binding.entraObjectId) || !isGuid(binding.tenantId) || !isGuid(expectedTenantId)) {
    return { ok: false, reason: 'teams-unmapped' }
  }
  if (!sameCaseInsensitive(binding.tenantId, expectedTenantId)) {
    return { ok: false, reason: 'teams-tenant-mismatch' }
  }
  if (binding.srujaUid !== expectedSrujaUid) {
    return { ok: false, reason: 'teams-account-mismatch' }
  }
  if (binding.teamsUserId !== undefined && !TEAMS_USER_ID_PATTERN.test(binding.teamsUserId)) {
    return { ok: false, reason: 'teams-unmapped' }
  }
  if (binding.serviceUrl !== undefined && !isTrustedTeamsServiceUrl(binding.serviceUrl)) {
    return { ok: false, reason: 'untrusted-service-url' }
  }
  return { ok: true, binding }
}

/**
 * Verifies the directory user returned for a bound Entra object ID. Never accepts email or display name alone;
 * refuses guests, `#EXT#` UPNs, bots, disabled accounts, missing/mismatched tenants, mismatched object IDs,
 * and mismatched secondary email assertions when `expectedEmail` is provided.
 */
export function verifyTeamsRecipient(params: {
  expectedTenantId: string
  expectedSrujaUid: string
  binding: TeamsAccountBinding | null
  directoryUser: TeamsDirectoryUser
  expectedEmail?: string
}): { ok: true; entraObjectId: string; teamsUserId?: string } | { ok: false; reason: TeamsRefusalReason } {
  const checkedBinding = verifyTeamsAccountBinding(params.binding, params.expectedTenantId, params.expectedSrujaUid)
  if (!checkedBinding.ok) return checkedBinding

  const user = params.directoryUser
  if (!isRecord(user)) return { ok: false, reason: 'teams-unmapped' }
  if (!isGuid(user.id)) return { ok: false, reason: 'teams-unmapped' }
  if (!sameCaseInsensitive(user.id, checkedBinding.binding.entraObjectId)) {
    return { ok: false, reason: 'teams-account-mismatch' }
  }
  if (!isGuid(user.tenantId) || !sameCaseInsensitive(user.tenantId, params.expectedTenantId)) {
    return { ok: false, reason: 'teams-tenant-mismatch' }
  }
  if (user.isBot === true) return { ok: false, reason: 'teams-bot' }
  if (user.accountEnabled !== true) return { ok: false, reason: 'teams-disabled' }
  if (user.userType !== 'Member') return { ok: false, reason: 'teams-guest' }
  if (typeof user.userPrincipalName === 'string' && user.userPrincipalName.toLowerCase().includes('#ext#')) {
    return { ok: false, reason: 'teams-guest' }
  }
  if (params.expectedEmail !== undefined) {
    if (typeof user.mail !== 'string' || normalizeTeamsEmail(user.mail) !== normalizeTeamsEmail(params.expectedEmail)) {
      return { ok: false, reason: 'teams-email-mismatch' }
    }
  }
  const candidateTeamsUserId = typeof user.teamsUserId === 'string' ? user.teamsUserId : checkedBinding.binding.teamsUserId
  if (candidateTeamsUserId !== undefined && !TEAMS_USER_ID_PATTERN.test(candidateTeamsUserId)) {
    return { ok: false, reason: 'teams-unmapped' }
  }
  return {
    ok: true,
    entraObjectId: checkedBinding.binding.entraObjectId.toLowerCase(),
    ...(candidateTeamsUserId === undefined ? {} : { teamsUserId: candidateTeamsUserId }),
  }
}
