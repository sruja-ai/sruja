import { describe, expect, it } from 'vitest'
import {
  buildTeamsReviewCard,
  buildTeamsReviewVersionLink,
  isExactTeamsReviewLink,
  isLinkMadeAt,
  normalizeTrustedTeamsServiceUrl,
  redactTeamsDiagnostics,
  TEAMS_ADAPTIVE_CARD_MAX_BYTES,
  TEAMS_CARD_CONTENT_TYPE,
  verifyTeamsAccountBinding,
  verifyTeamsInstallation,
  verifyTeamsRecipient,
  verifyTeamsRequestSnapshot,
  type TeamsAccountBinding,
  type TeamsDirectoryUser,
  type TeamsInstallation,
  type TeamsReviewRequest,
} from './teamsReviewRules.ts'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_TENANT_ID = '22222222-2222-4222-8222-222222222222'
const BOT_APP_ID = '33333333-3333-4333-8333-333333333333'
const OWNER_OID = '44444444-4444-4444-8444-444444444444'
const REVIEWER_OID = '55555555-5555-4555-8555-555555555555'
const OTHER_OID = '66666666-6666-4666-8666-666666666666'
const SHARE_ID = 'AbCdEfGh12345678'
const LINK_MADE_AT = '2026-12-27T08:00:00.000Z'
const PAGE_URL = 'https://sruja.example/app/'

const makeInstallation = (overrides: Partial<TeamsInstallation> = {}): TeamsInstallation => ({
  installationId: 'inst-1',
  installationGeneration: 1,
  tenantId: TENANT_ID,
  botAppId: BOT_APP_ID,
  botId: `28:${BOT_APP_ID}`,
  serviceUrl: 'https://smba.trafficmanager.net/amer/',
  ownerUid: 'owner-uid-1',
  installedByUid: 'owner-uid-1',
  installerBinding: {
    verified: true,
    verifiedBy: 'owner-session-and-entra-oid',
    tenantId: TENANT_ID,
    entraObjectId: OWNER_OID,
    boundAt: '2026-12-27T07:50:00.000Z',
  },
  ownershipEpoch: 0,
  state: 'active',
  installedAt: '2026-12-27T07:50:00.000Z',
  ...overrides,
})

const makeBinding = (overrides: Partial<TeamsAccountBinding> = {}): TeamsAccountBinding => ({
  srujaUid: 'reviewer-uid-1',
  tenantId: TENANT_ID,
  entraObjectId: REVIEWER_OID,
  teamsUserId: '29:reviewerTeamsUserId12345',
  verified: true,
  verificationSource: 'oidc-signed-binding',
  boundAt: '2026-12-27T07:55:00.000Z',
  ...overrides,
})

const makeDirectoryUser = (overrides: Partial<TeamsDirectoryUser> = {}): TeamsDirectoryUser => ({
  id: REVIEWER_OID,
  tenantId: TENANT_ID,
  userType: 'Member',
  userPrincipalName: 'reviewer@example.test',
  mail: 'reviewer@example.test',
  displayName: 'Synthetic Reviewer',
  accountEnabled: true,
  isBot: false,
  ...overrides,
})

const makeRequest = (overrides: Partial<TeamsReviewRequest> = {}): TeamsReviewRequest => ({
  shareId: SHARE_ID,
  linkMadeAt: LINK_MADE_AT,
  version: 3,
  assignmentGeneration: 0,
  currentOwnerUid: 'owner-uid-1',
  currentOwnershipEpoch: 0,
  senderUid: 'owner-uid-1',
  senderAuthorized: true,
  reviewLive: true,
  versionInHistory: true,
  reviewerUid: 'reviewer-uid-1',
  reviewerAssigned: true,
  reviewerDecided: false,
  reviewerCanOpenLink: true,
  recipientBinding: makeBinding(),
  pageUrl: PAGE_URL,
  ...overrides,
})

describe('exact version links and canonical timestamps', () => {
  it('accepts only canonical UTC ISO linkMadeAt values', () => {
    expect(isLinkMadeAt(LINK_MADE_AT)).toBe(true)
    expect(isLinkMadeAt('2026-12-27T08:00:00Z')).toBe(false)
    expect(isLinkMadeAt('2026-12-27T08:00:00.000+05:30')).toBe(false)
    expect(isLinkMadeAt('2026-02-30T08:00:00.000Z')).toBe(false)
  })

  it('builds exact #s=<id>&v=<n>&m=<linkMadeAt> links and drops query params and prior fragments', () => {
    const link = buildTeamsReviewVersionLink(
      'https://sruja.example/app/?token=secret&debug=1#s=old&k=leaked',
      SHARE_ID,
      3,
      LINK_MADE_AT,
    )
    expect(link).toBe(`https://sruja.example/app/#s=${SHARE_ID}&v=3&m=${encodeURIComponent(LINK_MADE_AT)}`)
    expect(link).not.toContain('secret')
    expect(link).not.toContain('leaked')
    expect(isExactTeamsReviewLink(link!, SHARE_ID, 3, LINK_MADE_AT)).toBe(true)
    expect(isExactTeamsReviewLink(link!, SHARE_ID, 4, LINK_MADE_AT)).toBe(false)
  })

  it('rejects insecure URLs, embedded credentials, invalid share IDs, and non-positive versions', () => {
    expect(buildTeamsReviewVersionLink('http://sruja.example/app/', SHARE_ID, 1, LINK_MADE_AT)).toBeNull()
    expect(buildTeamsReviewVersionLink('https://user:pass@sruja.example/app/', SHARE_ID, 1, LINK_MADE_AT)).toBeNull()
    expect(buildTeamsReviewVersionLink('javascript:alert(1)', SHARE_ID, 1, LINK_MADE_AT)).toBeNull()
    expect(buildTeamsReviewVersionLink(PAGE_URL, 'short', 1, LINK_MADE_AT)).toBeNull()
    expect(buildTeamsReviewVersionLink(PAGE_URL, SHARE_ID, 0, LINK_MADE_AT)).toBeNull()
    expect(buildTeamsReviewVersionLink(PAGE_URL, SHARE_ID, 1.5, LINK_MADE_AT)).toBeNull()
  })
})

describe('trusted Bot Connector service URLs', () => {
  it('accepts official commercial, GCC, and DoD endpoints without trailing slashes', () => {
    expect(normalizeTrustedTeamsServiceUrl('https://smba.trafficmanager.net/amer/')).toBe('https://smba.trafficmanager.net/amer')
    expect(normalizeTrustedTeamsServiceUrl('https://smba.infra.gcc.teams.microsoft.com/teams')).toBe('https://smba.infra.gcc.teams.microsoft.com/teams')
    expect(normalizeTrustedTeamsServiceUrl('https://smba.infra.dod.teams.microsoft.com/teams')).toBe('https://smba.infra.dod.teams.microsoft.com/teams')
  })

  it('rejects non-HTTPS, custom ports, lookalike hosts, credentials, queries, and fragments', () => {
    expect(normalizeTrustedTeamsServiceUrl('http://smba.trafficmanager.net/amer/')).toBeNull()
    expect(normalizeTrustedTeamsServiceUrl('https://smba.trafficmanager.net:8443/amer/')).toBeNull()
    expect(normalizeTrustedTeamsServiceUrl('https://smba.trafficmanager.net.evil.example/amer/')).toBeNull()
    expect(normalizeTrustedTeamsServiceUrl('https://user:pass@smba.trafficmanager.net/amer/')).toBeNull()
    expect(normalizeTrustedTeamsServiceUrl('https://smba.trafficmanager.net/amer/?x=1')).toBeNull()
    expect(normalizeTrustedTeamsServiceUrl('https://smba.trafficmanager.net/amer/#frag')).toBeNull()
  })
})

describe('installation verification and ownership transfer invalidation', () => {
  it('accepts an active installation with verified owner binding matching current owner and epoch', () => {
    expect(verifyTeamsInstallation(makeInstallation(), 'owner-uid-1', 0)).toEqual({
      ok: true,
      serviceUrl: 'https://smba.trafficmanager.net/amer',
    })
  })

  it('refuses revoked, disconnected, and untrusted service URL installations', () => {
    expect(verifyTeamsInstallation(makeInstallation({ state: 'revoked' }), 'owner-uid-1', 0)).toEqual({
      ok: false,
      reason: 'installation-revoked',
    })
    expect(verifyTeamsInstallation(makeInstallation({ disconnectedAt: LINK_MADE_AT }), 'owner-uid-1', 0)).toEqual({
      ok: false,
      reason: 'installation-disconnected',
    })
    expect(verifyTeamsInstallation(makeInstallation({ serviceUrl: 'https://attacker.example/v3' }), 'owner-uid-1', 0)).toEqual({
      ok: false,
      reason: 'untrusted-service-url',
    })
  })

  it('refuses missing, unverified, mismatched-owner, and cross-tenant installer bindings', () => {
    expect(verifyTeamsInstallation(makeInstallation({ installerBinding: null }), 'owner-uid-1', 0)).toEqual({
      ok: false,
      reason: 'installer-binding-missing',
    })
    expect(verifyTeamsInstallation(makeInstallation({ installedByUid: 'other-uid' }), 'owner-uid-1', 0)).toEqual({
      ok: false,
      reason: 'installer-owner-mismatch',
    })
    expect(
      verifyTeamsInstallation(
        makeInstallation({
          installerBinding: {
            verified: false,
            verifiedBy: 'owner-session-and-entra-oid',
            tenantId: TENANT_ID,
            entraObjectId: OWNER_OID,
            boundAt: LINK_MADE_AT,
          },
        }),
        'owner-uid-1',
        0,
      ),
    ).toEqual({ ok: false, reason: 'installer-binding-unverified' })
    expect(
      verifyTeamsInstallation(
        makeInstallation({
          installerBinding: {
            verified: true,
            verifiedBy: 'owner-session-and-entra-oid',
            tenantId: OTHER_TENANT_ID,
            entraObjectId: OWNER_OID,
            boundAt: LINK_MADE_AT,
          },
        }),
        'owner-uid-1',
        0,
      ),
    ).toEqual({ ok: false, reason: 'teams-tenant-mismatch' })
  })

  it('invalidates installation after ownership transfer or epoch bump', () => {
    expect(verifyTeamsInstallation(makeInstallation(), 'new-owner-uid', 0)).toEqual({
      ok: false,
      reason: 'ownership-changed',
    })
    expect(verifyTeamsInstallation(makeInstallation(), 'owner-uid-1', 1)).toEqual({
      ok: false,
      reason: 'ownership-changed',
    })
  })
})

describe('account binding and recipient verification', () => {
  it('accepts a verified Member matching tenantId and bound Entra object ID', () => {
    expect(
      verifyTeamsRecipient({
        expectedTenantId: TENANT_ID,
        expectedSrujaUid: 'reviewer-uid-1',
        binding: makeBinding(),
        directoryUser: makeDirectoryUser(),
      }),
    ).toEqual({
      ok: true,
      entraObjectId: REVIEWER_OID,
      teamsUserId: '29:reviewerTeamsUserId12345',
    })
  })

  it('allows valid object ID binding even if displayName or mail changed when expectedEmail is omitted', () => {
    expect(
      verifyTeamsRecipient({
        expectedTenantId: TENANT_ID,
        expectedSrujaUid: 'reviewer-uid-1',
        binding: makeBinding(),
        directoryUser: makeDirectoryUser({ displayName: 'Renamed Person', mail: 'renamed@example.test' }),
      }),
    ).toMatchObject({ ok: true, entraObjectId: REVIEWER_OID })
  })

  it('refuses email-only or display-name-only match when object ID does not match or is missing', () => {
    expect(
      verifyTeamsRecipient({
        expectedTenantId: TENANT_ID,
        expectedSrujaUid: 'reviewer-uid-1',
        binding: makeBinding(),
        directoryUser: makeDirectoryUser({ id: OTHER_OID, mail: 'reviewer@example.test', displayName: 'Synthetic Reviewer' }),
        expectedEmail: 'reviewer@example.test',
      }),
    ).toEqual({ ok: false, reason: 'teams-account-mismatch' })

    expect(
      verifyTeamsRecipient({
        expectedTenantId: TENANT_ID,
        expectedSrujaUid: 'reviewer-uid-1',
        binding: makeBinding(),
        directoryUser: makeDirectoryUser({ id: undefined, mail: 'reviewer@example.test' }),
      }),
    ).toEqual({ ok: false, reason: 'teams-unmapped' })
  })

  it('refuses unmapped, unverified, revoked, cross-account, and cross-tenant bindings', () => {
    expect(verifyTeamsAccountBinding(null, TENANT_ID, 'reviewer-uid-1')).toEqual({ ok: false, reason: 'teams-unmapped' })
    expect(verifyTeamsAccountBinding(makeBinding({ verified: false }), TENANT_ID, 'reviewer-uid-1')).toEqual({
      ok: false,
      reason: 'teams-binding-unverified',
    })
    expect(verifyTeamsAccountBinding(makeBinding({ revokedAt: LINK_MADE_AT }), TENANT_ID, 'reviewer-uid-1')).toEqual({
      ok: false,
      reason: 'teams-binding-revoked',
    })
    expect(verifyTeamsAccountBinding(makeBinding({ srujaUid: 'someone-else' }), TENANT_ID, 'reviewer-uid-1')).toEqual({
      ok: false,
      reason: 'teams-account-mismatch',
    })
    expect(verifyTeamsAccountBinding(makeBinding({ tenantId: OTHER_TENANT_ID }), TENANT_ID, 'reviewer-uid-1')).toEqual({
      ok: false,
      reason: 'teams-tenant-mismatch',
    })
  })

  it('refuses guests, #EXT# UPNs, missing userType, bots, disabled accounts, wrong tenant, and mismatched expectedEmail', () => {
    const check = (user: Partial<TeamsDirectoryUser>, expectedEmail?: string) =>
      verifyTeamsRecipient({
        expectedTenantId: TENANT_ID,
        expectedSrujaUid: 'reviewer-uid-1',
        binding: makeBinding(),
        directoryUser: makeDirectoryUser(user),
        ...(expectedEmail === undefined ? {} : { expectedEmail }),
      })

    expect(check({ userType: 'Guest' })).toEqual({ ok: false, reason: 'teams-guest' })
    expect(check({ userType: undefined })).toEqual({ ok: false, reason: 'teams-guest' })
    expect(check({ userPrincipalName: 'alice_external.test#EXT#@contoso.onmicrosoft.com' })).toEqual({
      ok: false,
      reason: 'teams-guest',
    })
    expect(check({ tenantId: undefined })).toEqual({ ok: false, reason: 'teams-tenant-mismatch' })
    expect(check({ tenantId: OTHER_TENANT_ID })).toEqual({ ok: false, reason: 'teams-tenant-mismatch' })
    expect(check({ accountEnabled: false })).toEqual({ ok: false, reason: 'teams-disabled' })
    expect(check({ accountEnabled: undefined })).toEqual({ ok: false, reason: 'teams-disabled' })
    expect(check({ isBot: true })).toEqual({ ok: false, reason: 'teams-bot' })
    expect(check({ mail: 'other@example.test' }, 'reviewer@example.test')).toEqual({
      ok: false,
      reason: 'teams-email-mismatch',
    })
  })
})

describe('request snapshot, minimal Adaptive Card, and redaction', () => {
  it('checks authorization flags before lookup', () => {
    expect(verifyTeamsRequestSnapshot(makeRequest({ senderAuthorized: false }))).toEqual({
      ok: false,
      reason: 'sender-unauthorized',
    })
    expect(verifyTeamsRequestSnapshot(makeRequest({ reviewLive: false }))).toEqual({
      ok: false,
      reason: 'review-not-live',
    })
    expect(verifyTeamsRequestSnapshot(makeRequest({ versionInHistory: false }))).toEqual({
      ok: false,
      reason: 'version-missing',
    })
    expect(verifyTeamsRequestSnapshot(makeRequest({ reviewerAssigned: false }))).toEqual({
      ok: false,
      reason: 'reviewer-not-assigned',
    })
    expect(verifyTeamsRequestSnapshot(makeRequest({ reviewerDecided: true }))).toEqual({
      ok: false,
      reason: 'reviewer-decided',
    })
    expect(verifyTeamsRequestSnapshot(makeRequest({ reviewerCanOpenLink: false }))).toEqual({
      ok: false,
      reason: 'reviewer-access-lost',
    })
  })

  it('builds a minimal Adaptive Card containing only the version number and exact authorized link', () => {
    const link = buildTeamsReviewVersionLink(PAGE_URL, SHARE_ID, 3, LINK_MADE_AT)!
    const built = buildTeamsReviewCard({ shareId: SHARE_ID, version: 3, linkMadeAt: LINK_MADE_AT, link })
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.card.attachment.contentType).toBe(TEAMS_CARD_CONTENT_TYPE)
    expect(built.card.byteLength).toBeLessThan(TEAMS_ADAPTIVE_CARD_MAX_BYTES)
    expect(built.card.attachment.content.actions).toEqual([
      { type: 'Action.OpenUrl', title: 'Open version 3', url: link },
    ])
    const serialized = JSON.stringify(built.card).toLowerCase()
    expect(serialized).not.toContain('compliant')
    expect(serialized).not.toContain('passes')
    expect(serialized).not.toContain('fails')
    expect(serialized).not.toContain('@')
  })

  it('refuses cards with tampered or non-exact review links', () => {
    const built = buildTeamsReviewCard({
      shareId: SHARE_ID,
      version: 3,
      linkMadeAt: LINK_MADE_AT,
      link: `https://sruja.example/app/#s=${SHARE_ID}&v=3`,
    })
    expect(built).toEqual({ ok: false, reason: 'invalid-link' })
  })

  it('redacts tokens, secrets, emails, display names, notes, and review links from diagnostics', () => {
    const redacted = redactTeamsDiagnostics({
      status: 'failed',
      errorCode: 'Throttled',
      accessToken: 'eyJ-secret-token',
      clientSecret: 'super-secret',
      reviewerEmail: 'reviewer@example.test',
      displayName: 'Synthetic Reviewer',
      note: 'private architecture note',
      nested: {
        header: 'Bearer abc123',
        detail: 'see https://sruja.example/#s=AbCdEfGh12345678&v=1',
      },
    })
    const serialized = JSON.stringify(redacted)
    expect(serialized).not.toContain('eyJ-secret-token')
    expect(serialized).not.toContain('super-secret')
    expect(serialized).not.toContain('reviewer@example.test')
    expect(serialized).not.toContain('Synthetic Reviewer')
    expect(serialized).not.toContain('private architecture note')
    expect(serialized).not.toContain('Bearer abc123')
    expect(serialized).not.toContain('#s=')
    expect(redacted.status).toBe('failed')
    expect(redacted.errorCode).toBe('Throttled')
  })
})
