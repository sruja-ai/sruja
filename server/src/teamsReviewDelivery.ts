import {
  buildTeamsReviewCard,
  normalizeTrustedTeamsServiceUrl,
  verifyTeamsAccountBinding,
  verifyTeamsInstallation,
  verifyTeamsRecipient,
  verifyTeamsRequestSnapshot,
  type TeamsInstallation,
  type TeamsRefusalReason,
  type TeamsReviewRequest,
} from './teamsReviewRules.ts'
import type { TeamsTransport } from './teamsReviewTransport.ts'

/*
 * Orchestrates private 1:1 Microsoft Teams delivery for one assigned version review.
 *
 * Enforced sequence (no channel fallback, no automatic email, no blind retry on uncertain sends):
 * 1. Validate installation (active, trusted serviceUrl, verified installer-to-owner binding, ownership epoch).
 * 2. Validate initial request snapshot, exact HTTPS `#s=<id>&v=<n>&m=<linkMadeAt>` link, and minimal card.
 * 3. Validate trusted Sruja-account-to-Entra binding (never email or display name alone).
 * 4. Look up directory user by immutable Entra object ID and verify tenant, member status, enabled, non-bot.
 * 5. Atomically re-authorize and claim AFTER lookup and BEFORE any send via the injected claim store.
 * 6. Acquire single-tenant Bot Framework token and open/reuse the 1:1 personal conversation.
 * 7. Run optional pre-send guard right before posting (catches mid-flight revocation, transfer, or replacement).
 * 8. Post the minimal Adaptive Card once.
 * 9. Settle the claim tied strictly to the exact installation and assignment generations.
 */

/** Deduplication and generation scope identifying one unique review notification attempt. */
export type TeamsNoticeClaimKey = {
  shareId: string
  linkMadeAt: string
  version: number
  tenantId: string
  installationId: string
  installationGeneration: number
  ownerUid: string
  ownershipEpoch: number
  recipientUid: string
  recipientEntraObjectId: string
  assignmentGeneration: number
}

export type TeamsDuplicateReason = 'already-sent' | 'already-pending' | 'already-uncertain'

export type TeamsClaimRefusalReason =
  | TeamsDuplicateReason
  | 'authorization-revoked'
  | 'ownership-changed'
  | 'installation-stale'
  | 'assignment-stale'
  | 'reviewer-decided'
  | 'reviewer-access-lost'
  | 'version-missing'
  | 'review-not-live'

export type TeamsClaimResult =
  | { ok: true; claimId: string }
  | { ok: false; reason: TeamsClaimRefusalReason }

export type TeamsClaimSettlementStatus = 'sent' | 'uncertain' | 'failed' | 'limited' | 'revoked' | 'not-installed'

export type TeamsClaimSettlement = {
  claimId: string
  key: TeamsNoticeClaimKey
  status: TeamsClaimSettlementStatus
  activityId?: string
  retryAfterMs?: number
  errorCode?: string
  settledAt: string
}

export type TeamsSettleResult = { ok: true } | { ok: false; reason: 'stale-claim' | 'not-found' }

/**
 * Transactional claim store interface to be backed by Firestore in shared integration wiring.
 * `claim` MUST re-verify current authorization, ownerUid, ownershipEpoch, active installation generation,
 * assignment generation, and deduplication state atomically before returning `ok: true`.
 */
export type TeamsNoticeClaimStore = {
  claim(input: { key: TeamsNoticeClaimKey; senderUid: string; claimedAt: string }): Promise<TeamsClaimResult>
  settle(settlement: TeamsClaimSettlement): Promise<TeamsSettleResult>
}

/** Optional installation lifecycle callback to persist revocation tied to the exact installation generation. */
export type TeamsInstallationLifecycle = {
  markRevoked(input: {
    shareId: string
    installationId: string
    installationGeneration: number
    errorCode?: string
    at: string
  }): Promise<void>
}

/** Optional final authorization check immediately before outbound activity POST. */
export type TeamsPreSendGuard = {
  verifyStillAuthorized(
    key: TeamsNoticeClaimKey,
    claimId: string,
  ): Promise<{ ok: true } | { ok: false; reason: TeamsRefusalReason }>
}

export type TeamsDeliveryDeps = {
  transport: TeamsTransport
  claimStore: TeamsNoticeClaimStore
  lifecycle?: TeamsInstallationLifecycle
  preSendGuard?: TeamsPreSendGuard
  nowIso?: () => string
}

type SettledState = true | 'stale-claim' | 'not-found'

/** Redacted outcome of a single private Teams delivery attempt. */
export type TeamsDeliveryResult =
  | { ok: true; status: 'sent'; sent: true; claimId: string; activityId: string; settled: SettledState }
  | { ok: false; status: 'duplicate'; sent: false; retryable: false; reason: TeamsDuplicateReason }
  | { ok: false; status: 'refused'; sent: false; retryable: false; reason: TeamsRefusalReason; claimId?: string; settled?: SettledState }
  | { ok: false; status: 'limited'; sent: false; retryable: true; retryAfterMs?: number; claimId?: string; settled?: SettledState; errorCode?: string }
  | { ok: false; status: 'uncertain'; sent: 'unknown'; retryable: false; claimId: string; settled: SettledState; errorCode?: string }
  | { ok: false; status: 'revoked'; sent: false; retryable: false; installationMarkedRevoked: boolean; claimId?: string; settled?: SettledState; errorCode?: string }
  | { ok: false; status: 'not-installed'; sent: false; retryable: false; claimId?: string; settled?: SettledState; errorCode?: string }
  | { ok: false; status: 'failed'; sent: false; retryable: false; claimId?: string; settled?: SettledState; errorCode?: string }

const isDuplicateReason = (reason: TeamsClaimRefusalReason): reason is TeamsDuplicateReason =>
  reason === 'already-sent' || reason === 'already-pending' || reason === 'already-uncertain'

async function settleClaim(
  claimStore: TeamsNoticeClaimStore,
  claimId: string,
  key: TeamsNoticeClaimKey,
  status: TeamsClaimSettlementStatus,
  settledAt: string,
  extra: { activityId?: string; retryAfterMs?: number; errorCode?: string } = {},
): Promise<SettledState> {
  const result = await claimStore.settle({ claimId, key, status, settledAt, ...extra })
  return result.ok ? true : result.reason
}

async function finishClaimFailure(
  deps: TeamsDeliveryDeps,
  context: { shareId: string; installation: TeamsInstallation; claimId: string; key: TeamsNoticeClaimKey; nowIso: () => string },
  failure: { reason: 'revoked' | 'not-installed' | 'limited' | 'failed' | 'uncertain'; retryAfterMs?: number; errorCode?: string },
): Promise<TeamsDeliveryResult> {
  const code = failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }
  const retry = failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }

  if (failure.reason === 'revoked') {
    await deps.lifecycle?.markRevoked({
      shareId: context.shareId,
      installationId: context.installation.installationId,
      installationGeneration: context.installation.installationGeneration,
      ...code,
      at: context.nowIso(),
    })
    const settled = await settleClaim(deps.claimStore, context.claimId, context.key, 'revoked', context.nowIso(), code)
    return {
      ok: false,
      status: 'revoked',
      sent: false,
      retryable: false,
      installationMarkedRevoked: deps.lifecycle !== undefined,
      claimId: context.claimId,
      settled,
      ...code,
    }
  }
  const settled = await settleClaim(deps.claimStore, context.claimId, context.key, failure.reason, context.nowIso(), {
    ...retry,
    ...code,
  })
  if (failure.reason === 'uncertain') {
    return { ok: false, status: 'uncertain', sent: 'unknown', retryable: false, claimId: context.claimId, settled, ...code }
  }
  if (failure.reason === 'limited') {
    return { ok: false, status: 'limited', sent: false, retryable: true, claimId: context.claimId, settled, ...retry, ...code }
  }
  if (failure.reason === 'not-installed') {
    return { ok: false, status: 'not-installed', sent: false, retryable: false, claimId: context.claimId, settled, ...code }
  }
  return { ok: false, status: 'failed', sent: false, retryable: false, claimId: context.claimId, settled, ...code }
}

/**
 * Attempts one private Teams review notification for an assigned Sruja reviewer.
 * Fails closed at every prerequisite, performs no channel fallback or automatic email, and never
 * blind-retries an uncertain send.
 */
export async function deliverTeamsReviewNotice(
  deps: TeamsDeliveryDeps,
  installation: TeamsInstallation,
  request: TeamsReviewRequest,
): Promise<TeamsDeliveryResult> {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString())

  // 1. Verify active single-tenant installation, trusted serviceUrl, installer-to-owner binding, and ownership epoch.
  const checkedInstall = verifyTeamsInstallation(installation, request.currentOwnerUid, request.currentOwnershipEpoch)
  if (!checkedInstall.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: checkedInstall.reason }
  }

  // 2. Verify request shape, initial authorization flags, exact `#s=<id>&v=<n>&m=<linkMadeAt>` link, and card size.
  const checkedSnapshot = verifyTeamsRequestSnapshot(request)
  if (!checkedSnapshot.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: checkedSnapshot.reason }
  }
  const builtCard = buildTeamsReviewCard({
    shareId: request.shareId,
    version: request.version,
    linkMadeAt: request.linkMadeAt,
    link: checkedSnapshot.link,
  })
  if (!builtCard.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: builtCard.reason }
  }

  // 3. Require a trusted, verified binding between the assigned Sruja account and an Entra ID object ID in this tenant.
  const checkedBinding = verifyTeamsAccountBinding(request.recipientBinding, installation.tenantId, request.reviewerUid)
  if (!checkedBinding.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: checkedBinding.reason }
  }
  const serviceUrl = checkedBinding.binding.serviceUrl !== undefined
    ? normalizeTrustedTeamsServiceUrl(checkedBinding.binding.serviceUrl)
    : checkedInstall.serviceUrl
  if (serviceUrl === null) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: 'untrusted-service-url' }
  }

  // 4. Verify recipient in the directory using the immutable Entra object ID (never email or display name).
  const lookup = await deps.transport.lookupUser(installation.tenantId, checkedBinding.binding.entraObjectId)
  if (!lookup.ok) {
    if (lookup.reason === 'revoked') {
      const code = lookup.errorCode === undefined ? {} : { errorCode: lookup.errorCode }
      await deps.lifecycle?.markRevoked({
        shareId: request.shareId,
        installationId: installation.installationId,
        installationGeneration: installation.installationGeneration,
        ...code,
        at: nowIso(),
      })
      return {
        ok: false,
        status: 'revoked',
        sent: false,
        retryable: false,
        installationMarkedRevoked: deps.lifecycle !== undefined,
        ...code,
      }
    }
    if (lookup.reason === 'limited') {
      return {
        ok: false,
        status: 'limited',
        sent: false,
        retryable: true,
        ...(lookup.retryAfterMs === undefined ? {} : { retryAfterMs: lookup.retryAfterMs }),
        ...(lookup.errorCode === undefined ? {} : { errorCode: lookup.errorCode }),
      }
    }
    return {
      ok: false,
      status: 'refused',
      sent: false,
      retryable: false,
      reason: lookup.reason === 'unmapped' ? 'teams-unmapped' : 'teams-lookup-failed',
    }
  }

  const verifiedRecipient = verifyTeamsRecipient({
    expectedTenantId: installation.tenantId,
    expectedSrujaUid: request.reviewerUid,
    binding: checkedBinding.binding,
    directoryUser: lookup.user,
    ...(request.expectedEmail === undefined ? {} : { expectedEmail: request.expectedEmail }),
  })
  if (!verifiedRecipient.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: verifiedRecipient.reason }
  }

  // 5. Re-authorize and claim atomically AFTER recipient lookup and BEFORE token/conversation/send calls.
  const claimKey: TeamsNoticeClaimKey = {
    shareId: request.shareId,
    linkMadeAt: request.linkMadeAt,
    version: request.version,
    tenantId: installation.tenantId.toLowerCase(),
    installationId: installation.installationId,
    installationGeneration: installation.installationGeneration,
    ownerUid: request.currentOwnerUid,
    ownershipEpoch: request.currentOwnershipEpoch,
    recipientUid: request.reviewerUid,
    recipientEntraObjectId: verifiedRecipient.entraObjectId,
    assignmentGeneration: request.assignmentGeneration,
  }
  const claimed = await deps.claimStore.claim({ key: claimKey, senderUid: request.senderUid, claimedAt: nowIso() })
  if (!claimed.ok) {
    return isDuplicateReason(claimed.reason)
      ? { ok: false, status: 'duplicate', sent: false, retryable: false, reason: claimed.reason }
      : { ok: false, status: 'refused', sent: false, retryable: false, reason: claimed.reason }
  }
  const context = { shareId: request.shareId, installation, claimId: claimed.claimId, key: claimKey, nowIso }

  // 6. Acquire single-tenant Bot Framework access token.
  const botToken = await deps.transport.acquireBotToken(installation.tenantId)
  if (!botToken.ok) return finishClaimFailure(deps, context, botToken)

  // 7. Reuse cached 1:1 conversation ID or create a personal conversation in this tenant (never a channel).
  const recipientId = verifiedRecipient.teamsUserId ?? verifiedRecipient.entraObjectId
  let conversationId = checkedBinding.binding.conversationId
  if (conversationId === undefined || conversationId.trim() === '') {
    const created = await deps.transport.createPersonalConversation({
      accessToken: botToken.accessToken,
      serviceUrl,
      botId: installation.botId,
      tenantId: installation.tenantId,
      recipientId,
    })
    if (!created.ok) return finishClaimFailure(deps, context, created)
    conversationId = created.conversationId
  }

  // 8. Final pre-send guard right before the non-idempotent POST catches mid-flight revocation, transfer, or replacement.
  if (deps.preSendGuard !== undefined) {
    const stillAllowed = await deps.preSendGuard.verifyStillAuthorized(claimKey, claimed.claimId)
    if (!stillAllowed.ok) {
      const settled = await settleClaim(deps.claimStore, claimed.claimId, claimKey, 'failed', nowIso(), {
        errorCode: stillAllowed.reason,
      })
      return {
        ok: false,
        status: 'refused',
        sent: false,
        retryable: false,
        reason: stillAllowed.reason,
        claimId: claimed.claimId,
        settled,
      }
    }
  }

  // 9. Send the minimal Adaptive Card once. Uncertain outcomes are settled as `'uncertain'` to prevent blind retries.
  const sent = await deps.transport.sendPersonalCard({
    accessToken: botToken.accessToken,
    serviceUrl,
    conversationId,
    botId: installation.botId,
    recipientId,
    cardAttachment: builtCard.card.attachment,
    summary: builtCard.card.summary,
  })
  if (!sent.ok) return finishClaimFailure(deps, context, sent)

  const settled = await settleClaim(deps.claimStore, claimed.claimId, claimKey, 'sent', nowIso(), {
    activityId: sent.activityId,
  })
  return { ok: true, status: 'sent', sent: true, claimId: claimed.claimId, activityId: sent.activityId, settled }
}
