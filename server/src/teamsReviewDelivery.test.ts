import { describe, expect, it } from 'vitest'
import {
  deliverTeamsReviewNotice,
  type TeamsClaimResult,
  type TeamsClaimSettlement,
  type TeamsInstallationLifecycle,
  type TeamsNoticeClaimKey,
  type TeamsNoticeClaimStore,
  type TeamsSettleResult,
} from './teamsReviewDelivery.ts'
import type {
  TeamsAccountBinding,
  TeamsDirectoryUser,
  TeamsInstallation,
  TeamsReviewRequest,
} from './teamsReviewRules.ts'
import type { TeamsTransport } from './teamsReviewTransport.ts'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const BOT_APP_ID = '33333333-3333-4333-8333-333333333333'
const OWNER_OID = '44444444-4444-4444-8444-444444444444'
const REVIEWER_OID = '55555555-5555-4555-8555-555555555555'
const SHARE_ID = 'AbCdEfGh12345678'
const LINK_MADE_AT = '2026-12-27T08:00:00.000Z'
const PAGE_URL = 'https://sruja.example/app/'
const NOW_ISO = '2026-12-27T08:05:00.000Z'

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

const claimKeyId = (key: TeamsNoticeClaimKey): string =>
  [
    key.shareId,
    key.linkMadeAt,
    key.version,
    key.tenantId,
    key.installationId,
    key.installationGeneration,
    key.recipientUid,
    key.assignmentGeneration,
  ].join('|')

class MemoryClaimStore implements TeamsNoticeClaimStore {
  readonly claims = new Map<string, { claimId: string; status: 'pending' | TeamsClaimSettlement['status']; key: TeamsNoticeClaimKey }>()
  readonly settlements: TeamsClaimSettlement[] = []
  private nextId = 1
  private activeInstallGeneration = 1
  private activeAssignmentGeneration = 0
  private beforeClaim?: (key: TeamsNoticeClaimKey) => TeamsClaimResult | null

  setActiveGenerations(installationGeneration: number, assignmentGeneration: number): void {
    this.activeInstallGeneration = installationGeneration
    this.activeAssignmentGeneration = assignmentGeneration
  }

  interceptClaim(fn: (key: TeamsNoticeClaimKey) => TeamsClaimResult | null): void {
    this.beforeClaim = fn
  }

  async claim(input: { key: TeamsNoticeClaimKey; senderUid: string; claimedAt: string }): Promise<TeamsClaimResult> {
    if (this.beforeClaim) {
      const overridden = this.beforeClaim(input.key)
      if (overridden !== null) return overridden
    }
    const id = claimKeyId(input.key)
    const existing = this.claims.get(id)
    if (existing) {
      if (existing.status === 'sent') return { ok: false, reason: 'already-sent' }
      if (existing.status === 'pending') return { ok: false, reason: 'already-pending' }
      if (existing.status === 'uncertain') return { ok: false, reason: 'already-uncertain' }
    }
    const claimId = `claim-${this.nextId++}`
    this.claims.set(id, { claimId, status: 'pending', key: input.key })
    return { ok: true, claimId }
  }

  async settle(settlement: TeamsClaimSettlement): Promise<TeamsSettleResult> {
    this.settlements.push(settlement)
    const id = claimKeyId(settlement.key)
    const existing = this.claims.get(id)
    if (!existing || existing.claimId !== settlement.claimId) {
      return { ok: false, reason: 'not-found' }
    }
    if (
      settlement.key.installationGeneration !== this.activeInstallGeneration ||
      settlement.key.assignmentGeneration !== this.activeAssignmentGeneration
    ) {
      return { ok: false, reason: 'stale-claim' }
    }
    existing.status = settlement.status
    return { ok: true }
  }
}

describe('deliverTeamsReviewNotice orchestration and safeguards', () => {
  it('enforces lookup -> post-lookup claim -> token -> conversation -> pre-send guard -> send -> generation-scoped settle', async () => {
    const order: string[] = []
    const store = new MemoryClaimStore()
    const origClaim = store.claim.bind(store)
    store.claim = async (input) => {
      order.push('claim')
      return origClaim(input)
    }
    const origSettle = store.settle.bind(store)
    store.settle = async (settlement) => {
      order.push('settle')
      return origSettle(settlement)
    }
    const transport: TeamsTransport = {
      async lookupUser() {
        order.push('lookup')
        return { ok: true, user: makeDirectoryUser() }
      },
      async acquireBotToken() {
        order.push('token')
        return { ok: true, accessToken: 'bot-tok' }
      },
      async createPersonalConversation() {
        order.push('conversation')
        return { ok: true, conversationId: 'a:personal-1' }
      },
      async sendPersonalCard() {
        order.push('send')
        return { ok: true, activityId: 'act-1' }
      },
    }
    const result = await deliverTeamsReviewNotice(
      {
        transport,
        claimStore: store,
        nowIso: () => NOW_ISO,
        preSendGuard: {
          async verifyStillAuthorized() {
            order.push('pre-send-guard')
            return { ok: true }
          },
        },
      },
      makeInstallation(),
      makeRequest(),
    )

    expect(order).toEqual(['lookup', 'claim', 'token', 'conversation', 'pre-send-guard', 'send', 'settle'])
    expect(result).toEqual({
      ok: true,
      status: 'sent',
      sent: true,
      claimId: 'claim-1',
      activityId: 'act-1',
      settled: true,
    })
    expect(store.settlements[0]?.key.installationGeneration).toBe(1)
    expect(store.settlements[0]?.key.assignmentGeneration).toBe(0)
  })

  it('refuses stale, replaced, or ownership-transferred assignments discovered after lookup without sending', async () => {
    const store = new MemoryClaimStore()
    store.interceptClaim(() => ({ ok: false, reason: 'assignment-stale' }))
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        return { ok: true, activityId: 'act' }
      },
    }
    const stale = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    store.interceptClaim(() => ({ ok: false, reason: 'ownership-changed' }))
    const transferredDuringLookup = await deliverTeamsReviewNotice(
      { transport, claimStore: store, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    expect(stale).toEqual({ ok: false, status: 'refused', sent: false, retryable: false, reason: 'assignment-stale' })
    expect(transferredDuringLookup).toEqual({
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: 'ownership-changed',
    })
    expect(sendCalls).toBe(0)
  })

  it('blocks send when ownership changes or installation revokes mid-flight before activity POST', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        return { ok: true, activityId: 'act' }
      },
    }
    const result = await deliverTeamsReviewNotice(
      {
        transport,
        claimStore: store,
        nowIso: () => NOW_ISO,
        preSendGuard: {
          verifyStillAuthorized: async () => ({ ok: false, reason: 'ownership-changed' }),
        },
      },
      makeInstallation(),
      makeRequest(),
    )
    expect(result).toEqual({
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: 'ownership-changed',
      claimId: 'claim-1',
      settled: true,
    })
    expect(sendCalls).toBe(0)
  })

  it('deduplicates sent, pending, and uncertain attempts and allows a new assignmentGeneration', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    let duplicateWhilePending: Awaited<ReturnType<typeof deliverTeamsReviewNotice>> | undefined
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        if (sendCalls === 1) {
          duplicateWhilePending = await deliverTeamsReviewNotice(
            { transport, claimStore: store, nowIso: () => NOW_ISO },
            makeInstallation(),
            makeRequest(),
          )
        }
        return sendCalls === 1 ? { ok: true, activityId: 'act-1' } : { ok: true, activityId: 'act-2' }
      },
    }

    const first = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const duplicate = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    store.setActiveGenerations(1, 1)
    const reassigned = await deliverTeamsReviewNotice(
      { transport, claimStore: store, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest({ assignmentGeneration: 1 }),
    )

    expect(first.status).toBe('sent')
    expect(duplicateWhilePending).toEqual({
      ok: false,
      status: 'duplicate',
      sent: false,
      retryable: false,
      reason: 'already-pending',
    })
    expect(duplicate).toEqual({ ok: false, status: 'duplicate', sent: false, retryable: false, reason: 'already-sent' })
    expect(reassigned.status).toBe('sent')
    expect(sendCalls).toBe(2)
  })

  it('never blind-retries an uncertain send and blocks subsequent retries', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        return { ok: false, reason: 'uncertain', errorCode: 'ServiceUnavailable' }
      },
    }

    const first = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const retry = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())

    expect(first).toEqual({
      ok: false,
      status: 'uncertain',
      sent: 'unknown',
      retryable: false,
      claimId: 'claim-1',
      settled: true,
      errorCode: 'ServiceUnavailable',
    })
    expect(retry).toEqual({ ok: false, status: 'duplicate', sent: false, retryable: false, reason: 'already-uncertain' })
    expect(sendCalls).toBe(1)
  })

  it('allows explicit retry after throttling (429) without blind looping', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        return sendCalls === 1
          ? { ok: false, reason: 'limited', retryAfterMs: 30_000, errorCode: 'Throttled' }
          : { ok: true, activityId: 'act-retry' }
      },
    }

    const first = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const second = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())

    expect(first).toEqual({
      ok: false,
      status: 'limited',
      sent: false,
      retryable: true,
      retryAfterMs: 30_000,
      claimId: 'claim-1',
      settled: true,
      errorCode: 'Throttled',
    })
    expect(second).toMatchObject({ ok: true, status: 'sent', activityId: 'act-retry' })
    expect(sendCalls).toBe(2)
  })

  it('marks exact installation generation revoked on 401/403 and surfaces stale-claim on superseded settlement', async () => {
    const store = new MemoryClaimStore()
    const revoked: Array<{ shareId: string; installationId: string; installationGeneration: number; errorCode?: string; at: string }> = []
    const lifecycle: TeamsInstallationLifecycle = {
      markRevoked: async (input) => {
        revoked.push(input)
      },
    }
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        store.setActiveGenerations(2, 0)
        return { ok: false, reason: 'revoked', errorCode: 'InvalidAuthenticationToken' }
      },
    }

    const result = await deliverTeamsReviewNotice(
      { transport, claimStore: store, lifecycle, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    expect(revoked).toEqual([
      {
        shareId: SHARE_ID,
        installationId: 'inst-1',
        installationGeneration: 1,
        errorCode: 'InvalidAuthenticationToken',
        at: NOW_ISO,
      },
    ])
    expect(result).toEqual({
      ok: false,
      status: 'revoked',
      sent: false,
      retryable: false,
      installationMarkedRevoked: true,
      claimId: 'claim-1',
      settled: 'stale-claim',
      errorCode: 'InvalidAuthenticationToken',
    })
  })

  it('refuses guests, unmapped users, ownership transfer, and missing bindings without claiming or sending', async () => {
    const store = new MemoryClaimStore()
    let claimCalls = 0
    let sendCalls = 0
    const origClaim = store.claim.bind(store)
    store.claim = async (input) => {
      claimCalls++
      return origClaim(input)
    }
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser({ userType: 'Guest' }) }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        sendCalls++
        return { ok: true, activityId: 'act' }
      },
    }

    const guest = await deliverTeamsReviewNotice({ transport, claimStore: store, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const unmapped = await deliverTeamsReviewNotice(
      { transport, claimStore: store, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest({ recipientBinding: null }),
    )
    const transferred = await deliverTeamsReviewNotice(
      { transport, claimStore: store, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest({ currentOwnerUid: 'owner-uid-2' }),
    )

    expect(guest).toMatchObject({ ok: false, status: 'refused', reason: 'teams-guest' })
    expect(unmapped).toMatchObject({ ok: false, status: 'refused', reason: 'teams-unmapped' })
    expect(transferred).toMatchObject({ ok: false, status: 'refused', reason: 'ownership-changed' })
    expect(claimCalls).toBe(0)
    expect(sendCalls).toBe(0)
  })
})
