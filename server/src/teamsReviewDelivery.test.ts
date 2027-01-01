import { describe, expect, it } from 'vitest'
import {
  deliverTeamsReviewNotice,
  type TeamsClaimResult,
  type TeamsClaimSettlement,
  type TeamsDeliveryDeps,
  type TeamsInstallationLifecycle,
  type TeamsNoticeClaimKey,
  type TeamsNoticeClaimStore,
  type TeamsPreSendCheckInput,
  type TeamsPreSendGuard,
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

const allowPreSendGuard: TeamsPreSendGuard = {
  verifyStillAuthorized: async () => ({ ok: true }),
}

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

// Deduplication omits senderUid intentionally so two authorized publishers do not notify the same assignment twice.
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
  it('enforces guard check -> lookup -> post-lookup claim -> token -> conversation -> fresh lookup -> mandatory pre-send guard -> send -> settle', async () => {
    const order: string[] = []
    let receivedGuardInput: TeamsPreSendCheckInput | undefined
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
      lookupUser: async () => { order.push('lookup'); return { ok: true, user: makeDirectoryUser() } },
      acquireBotToken: async () => { order.push('token'); return { ok: true, accessToken: 'bot-tok' } },
      createPersonalConversation: async () => { order.push('conversation'); return { ok: true, conversationId: 'a:personal-1' } },
      sendPersonalCard: async () => { order.push('send'); return { ok: true, activityId: 'act-1' } },
    }
    const result = await deliverTeamsReviewNotice(
      {
        transport,
        claimStore: store,
        nowIso: () => NOW_ISO,
        preSendGuard: {
          async verifyStillAuthorized(input) {
            order.push('pre-send-guard')
            receivedGuardInput = input
            return { ok: true }
          },
        },
      },
      makeInstallation(),
      makeRequest({ senderUid: 'publisher-uid-9' }),
    )

    expect(order).toEqual(['lookup', 'claim', 'token', 'conversation', 'lookup', 'pre-send-guard', 'send', 'settle'])
    expect(receivedGuardInput).toMatchObject({
      claimId: 'claim-1',
      senderUid: 'publisher-uid-9',
      serviceUrl: 'https://smba.trafficmanager.net/amer',
      key: {
        senderUid: 'publisher-uid-9',
        ownerUid: 'owner-uid-1',
        ownershipEpoch: 0,
        installationId: 'inst-1',
        installationGeneration: 1,
        recipientUid: 'reviewer-uid-1',
        recipientEntraObjectId: REVIEWER_OID,
        assignmentGeneration: 0,
      },
      recipientBinding: { srujaUid: 'reviewer-uid-1', entraObjectId: REVIEWER_OID },
    })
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

  it('fails closed at runtime when preSendGuard is missing or invalid without lookup, claim, or send', async () => {
    const store = new MemoryClaimStore()
    let lookupCalls = 0
    let claimCalls = 0
    let sendCalls = 0
    const origClaim = store.claim.bind(store)
    store.claim = async (input) => { claimCalls++; return origClaim(input) }
    const transport: TeamsTransport = {
      lookupUser: async () => { lookupCalls++; return { ok: true, user: makeDirectoryUser() } },
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { sendCalls++; return { ok: true, activityId: 'act' } },
    }
    const depsMissing = { transport, claimStore: store, nowIso: () => NOW_ISO } as unknown as TeamsDeliveryDeps
    const result = await deliverTeamsReviewNotice(depsMissing, makeInstallation(), makeRequest())

    expect(result).toEqual({
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: 'pre-send-guard-unavailable',
    })
    expect(lookupCalls).toBe(0)
    expect(claimCalls).toBe(0)
    expect(sendCalls).toBe(0)
  })

  it('blocks send and revokes exact generation when installation is revoked during conversation creation', async () => {
    const store = new MemoryClaimStore()
    let revokedDuringConversation = false
    let sendCalls = 0
    const revoked: Array<{ shareId: string; installationId: string; installationGeneration: number; errorCode?: string; at: string }> = []
    const lifecycle: TeamsInstallationLifecycle = {
      markRevoked: async (input) => { revoked.push(input) },
    }
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => {
        revokedDuringConversation = true
        return { ok: true, conversationId: 'a:conv' }
      },
      sendPersonalCard: async () => { sendCalls++; return { ok: true, activityId: 'act' } },
    }
    const result = await deliverTeamsReviewNotice(
      {
        transport,
        claimStore: store,
        lifecycle,
        nowIso: () => NOW_ISO,
        preSendGuard: {
          verifyStillAuthorized: async () => (revokedDuringConversation ? { ok: false, reason: 'installation-revoked' } : { ok: true }),
        },
      },
      makeInstallation(),
      makeRequest(),
    )

    expect(result).toEqual({
      ok: false,
      status: 'revoked',
      sent: false,
      retryable: false,
      installationMarkedRevoked: true,
      claimId: 'claim-1',
      settled: true,
      errorCode: 'installation-revoked',
    })
    expect(revoked).toEqual([
      {
        shareId: SHARE_ID,
        installationId: 'inst-1',
        installationGeneration: 1,
        errorCode: 'installation-revoked',
        at: NOW_ISO,
      },
    ])
    expect(store.settlements[0]?.status).toBe('revoked')
    expect(sendCalls).toBe(0)
  })

  it('blocks send and settles claim safely when preSendGuard throws, returns malformed data, or settle itself fails', async () => {
    const makeTransport = (onSend: () => void): TeamsTransport => ({
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { onSend(); return { ok: true, activityId: 'act' } },
    })

    let sendCalls = 0
    const store1 = new MemoryClaimStore()
    const thrown = await deliverTeamsReviewNotice(
      {
        transport: makeTransport(() => { sendCalls++ }),
        claimStore: store1,
        nowIso: () => NOW_ISO,
        preSendGuard: { verifyStillAuthorized: async () => { throw new Error('store unavailable') } },
      },
      makeInstallation(),
      makeRequest(),
    )
    expect(thrown).toEqual({
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: 'pre-send-guard-error',
      claimId: 'claim-1',
      settled: true,
    })
    expect(store1.settlements[0]).toMatchObject({ status: 'failed', errorCode: 'pre-send-guard-error' })

    const store2 = new MemoryClaimStore()
    store2.settle = async () => { throw new Error('settle write failed') }
    const malformed = await deliverTeamsReviewNotice(
      {
        transport: makeTransport(() => { sendCalls++ }),
        claimStore: store2,
        nowIso: () => NOW_ISO,
        preSendGuard: {
          verifyStillAuthorized: async () => ({ ok: false } as unknown as { ok: true }),
        },
      },
      makeInstallation(),
      makeRequest(),
    )
    expect(malformed).toEqual({
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: 'pre-send-guard-error',
      claimId: 'claim-1',
      settled: 'failed',
    })
    expect(sendCalls).toBe(0)
  })

  it('refuses stale, replaced, or ownership-transferred assignments discovered after lookup without sending', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { sendCalls++; return { ok: true, activityId: 'act' } },
    }
    store.interceptClaim(() => ({ ok: false, reason: 'assignment-stale' }))
    const stale = await deliverTeamsReviewNotice(
      { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    store.interceptClaim(() => ({ ok: false, reason: 'ownership-changed' }))
    const transferred = await deliverTeamsReviewNotice(
      { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    expect(stale).toEqual({ ok: false, status: 'refused', sent: false, retryable: false, reason: 'assignment-stale' })
    expect(transferred).toEqual({ ok: false, status: 'refused', sent: false, retryable: false, reason: 'ownership-changed' })
    expect(sendCalls).toBe(0)
  })

  it('blocks send when sender eligibility, ownership, binding, or access fails in preSendGuard', async () => {
    const store = new MemoryClaimStore()
    let sendCalls = 0
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { sendCalls++; return { ok: true, activityId: 'act' } },
    }
    for (const reason of ['sender-unauthorized', 'ownership-changed', 'teams-binding-revoked', 'reviewer-access-lost'] as const) {
      const result = await deliverTeamsReviewNotice(
        {
          transport,
          claimStore: store,
          nowIso: () => NOW_ISO,
          preSendGuard: { verifyStillAuthorized: async () => ({ ok: false, reason }) },
        },
        makeInstallation(),
        makeRequest(),
      )
      expect(result).toMatchObject({ ok: false, status: 'refused', sent: false, retryable: false, reason, settled: true })
    }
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
            { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
            makeInstallation(),
            makeRequest({ senderUid: 'other-authorized-publisher' }),
          )
        }
        return sendCalls === 1 ? { ok: true, activityId: 'act-1' } : { ok: true, activityId: 'act-2' }
      },
    }

    const first = await deliverTeamsReviewNotice(
      { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    const duplicate = await deliverTeamsReviewNotice(
      { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest({ senderUid: 'other-authorized-publisher' }),
    )
    store.setActiveGenerations(1, 1)
    const reassigned = await deliverTeamsReviewNotice(
      { transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest({ assignmentGeneration: 1 }),
    )

    expect(first.status).toBe('sent')
    expect(duplicateWhilePending).toEqual({ ok: false, status: 'duplicate', sent: false, retryable: false, reason: 'already-pending' })
    expect(duplicate).toEqual({ ok: false, status: 'duplicate', sent: false, retryable: false, reason: 'already-sent' })
    expect(reassigned.status).toBe('sent')
    expect(sendCalls).toBe(2)
  })

  it.each(['token', 'conversation', 'send', 'revoke'])('settles the claim when %s throws', async (stage) => {
    const claimStore = new MemoryClaimStore()
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => {
        if (stage === 'token') throw new Error('offline')
        if (stage === 'revoke') return { ok: false, reason: 'revoked' }
        return { ok: true, accessToken: 'tok' }
      },
      createPersonalConversation: async () => {
        if (stage === 'conversation') throw new Error('offline')
        return { ok: true, conversationId: 'a:conv' }
      },
      sendPersonalCard: async () => { throw new Error('lost response') },
    }
    let atRevocation: string | undefined
    const lifecycle = { markRevoked: async () => {
      atRevocation = claimStore.settlements[0]?.status
      throw new Error('write unavailable')
    } }
    const attempt = () => deliverTeamsReviewNotice({ transport, claimStore, lifecycle, preSendGuard: allowPreSendGuard }, makeInstallation(), makeRequest())
    const status = stage === 'send' ? 'uncertain' : stage === 'revoke' ? 'revoked' : 'failed'
    expect(await attempt()).toMatchObject({ status, settled: true })
    expect(claimStore.settlements[0]?.status).toBe(status)
    if (stage === 'revoke') expect(atRevocation).toBe('revoked')
    if (stage === 'send') expect(await attempt()).toMatchObject({ reason: 'already-uncertain' })
  })

  it('never blind-retries an uncertain send, allows explicit retry after 429, and marks exact generation revoked on 401/403', async () => {
    const uncertainStore = new MemoryClaimStore()
    let uncertainCalls = 0
    const uncertainTransport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { uncertainCalls++; return { ok: false, reason: 'uncertain', errorCode: 'ServiceUnavailable' } },
    }
    const u1 = await deliverTeamsReviewNotice({ transport: uncertainTransport, claimStore: uncertainStore, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const u2 = await deliverTeamsReviewNotice({ transport: uncertainTransport, claimStore: uncertainStore, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    expect(u1).toMatchObject({ ok: false, status: 'uncertain', sent: 'unknown', retryable: false, settled: true })
    expect(u2).toEqual({ ok: false, status: 'duplicate', sent: false, retryable: false, reason: 'already-uncertain' })
    expect(uncertainCalls).toBe(1)

    const limitStore = new MemoryClaimStore()
    let limitCalls = 0
    const limitTransport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        limitCalls++
        return limitCalls === 1 ? { ok: false, reason: 'limited', retryAfterMs: 30_000, errorCode: 'Throttled' } : { ok: true, activityId: 'act-retry' }
      },
    }
    const l1 = await deliverTeamsReviewNotice({ transport: limitTransport, claimStore: limitStore, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const l2 = await deliverTeamsReviewNotice({ transport: limitTransport, claimStore: limitStore, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    expect(l1).toMatchObject({ ok: false, status: 'limited', retryable: true, retryAfterMs: 30_000, settled: true })
    expect(l2).toMatchObject({ ok: true, status: 'sent', activityId: 'act-retry' })
    expect(limitCalls).toBe(2)

    const revokeStore = new MemoryClaimStore()
    const revoked: Array<{ shareId: string; installationId: string; installationGeneration: number; errorCode?: string; at: string }> = []
    const revokeTransport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser() }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => {
        revokeStore.setActiveGenerations(2, 0)
        return { ok: false, reason: 'revoked', errorCode: 'InvalidAuthenticationToken' }
      },
    }
    const r1 = await deliverTeamsReviewNotice(
      { transport: revokeTransport, claimStore: revokeStore, preSendGuard: allowPreSendGuard, lifecycle: { markRevoked: async (input) => { revoked.push(input) } }, nowIso: () => NOW_ISO },
      makeInstallation(),
      makeRequest(),
    )
    expect(revoked).toEqual([{ shareId: SHARE_ID, installationId: 'inst-1', installationGeneration: 1, errorCode: 'InvalidAuthenticationToken', at: NOW_ISO }])
    expect(r1).toMatchObject({ ok: false, status: 'revoked', installationMarkedRevoked: true, settled: 'stale-claim' })
  })

  it('refuses guests, unmapped users, and ownership transfer before claiming or sending', async () => {
    const store = new MemoryClaimStore()
    let claimCalls = 0
    let sendCalls = 0
    const origClaim = store.claim.bind(store)
    store.claim = async (input) => { claimCalls++; return origClaim(input) }
    const transport: TeamsTransport = {
      lookupUser: async () => ({ ok: true, user: makeDirectoryUser({ userType: 'Guest' }) }),
      acquireBotToken: async () => ({ ok: true, accessToken: 'tok' }),
      createPersonalConversation: async () => ({ ok: true, conversationId: 'a:conv' }),
      sendPersonalCard: async () => { sendCalls++; return { ok: true, activityId: 'act' } },
    }
    const guest = await deliverTeamsReviewNotice({ transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest())
    const unmapped = await deliverTeamsReviewNotice({ transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest({ recipientBinding: null }))
    const transferred = await deliverTeamsReviewNotice({ transport, claimStore: store, preSendGuard: allowPreSendGuard, nowIso: () => NOW_ISO }, makeInstallation(), makeRequest({ currentOwnerUid: 'owner-uid-2' }))
    expect(guest).toMatchObject({ ok: false, status: 'refused', reason: 'teams-guest' })
    expect(unmapped).toMatchObject({ ok: false, status: 'refused', reason: 'teams-unmapped' })
    expect(transferred).toMatchObject({ ok: false, status: 'refused', reason: 'ownership-changed' })
    expect(claimCalls).toBe(0)
    expect(sendCalls).toBe(0)
  })
})
