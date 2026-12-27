import {
  buildTeamsReviewCard,
  normalizeTrustedTeamsServiceUrl,
  verifyTeamsAccountBinding,
  verifyTeamsInstallation,
  verifyTeamsRecipient,
  verifyTeamsRequestSnapshot,
  type TeamsAccountBinding,
  type TeamsInstallation,
  type TeamsRefusalReason,
  type TeamsReviewRequest,
} from './teamsReviewRules.ts'
import type { TeamsTransport } from './teamsReviewTransport.ts'

// Verify the recipient before claiming. Recheck access after opening the personal conversation.
// Settle only the original assignment and installation. Never retry an uncertain send automatically.

/**
 * Claim context identifying one review notification attempt.
 * Deduplication must key on `(shareId, linkMadeAt, version, tenantId, installationId, installationGeneration,
 * recipientUid, assignmentGeneration)` — not `senderUid`. `senderUid` is carried on the claim so the mandatory
 * pre-send guard can re-verify the original sender's eligibility before the activity POST.
 */
export type TeamsNoticeClaimKey = {
  shareId: string
  linkMadeAt: string
  version: number
  tenantId: string
  installationId: string
  installationGeneration: number
  ownerUid: string
  ownershipEpoch: number
  senderUid: string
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
 * `claim` MUST re-verify current authorization, original `senderUid`, `ownerUid`, `ownershipEpoch`, active
 * installation generation, assignment generation, and deduplication state atomically before returning `ok: true`.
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

export type TeamsPreSendCheckInput = {
  claimId: string
  key: TeamsNoticeClaimKey
  senderUid: string
  recipientBinding: TeamsAccountBinding
  serviceUrl: string
}

/** Mandatory final authorization check executed immediately before the outbound activity POST. */
export type TeamsPreSendGuard = {
  verifyStillAuthorized(
    input: TeamsPreSendCheckInput,
  ): Promise<{ ok: true } | { ok: false; reason: TeamsRefusalReason }>
}

export type TeamsDeliveryDeps = {
  transport: TeamsTransport
  claimStore: TeamsNoticeClaimStore
  lifecycle?: TeamsInstallationLifecycle
  /** Mandatory final guard run after token/conversation work and before posting the card. */
  preSendGuard: TeamsPreSendGuard
  nowIso?: () => string
}

type SettledState = true | 'stale-claim' | 'not-found' | 'failed'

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

const hasPreSendGuard = (guard: unknown): guard is TeamsPreSendGuard =>
  typeof guard === 'object' && guard !== null && typeof (guard as TeamsPreSendGuard).verifyStillAuthorized === 'function'

async function settleClaim(
  claimStore: TeamsNoticeClaimStore,
  claimId: string,
  key: TeamsNoticeClaimKey,
  status: TeamsClaimSettlementStatus,
  settledAt: string,
  extra: { activityId?: string; retryAfterMs?: number; errorCode?: string } = {},
): Promise<SettledState> {
  try {
    const result = await claimStore.settle({ claimId, key, status, settledAt, ...extra })
    return result.ok ? true : result.reason
  } catch {
    return 'failed'
  }
}

async function runPreSendGuard(
  deps: TeamsDeliveryDeps,
  context: { shareId: string; installation: TeamsInstallation; claimId: string; key: TeamsNoticeClaimKey; nowIso: () => string },
  input: TeamsPreSendCheckInput,
): Promise<{ ok: true } | { ok: false; result: TeamsDeliveryResult }> {
  const failGuard = async (reason: TeamsRefusalReason): Promise<{ ok: false; result: TeamsDeliveryResult }> => {
    const settled = await settleClaim(deps.claimStore, context.claimId, context.key, 'failed', context.nowIso(), {
      errorCode: reason,
    })
    return { ok: false, result: { ok: false, status: 'refused', sent: false, retryable: false, reason, claimId: context.claimId, settled } }
  }
  if (!hasPreSendGuard(deps.preSendGuard)) return failGuard('pre-send-guard-unavailable')
  let check: { ok: true } | { ok: false; reason: TeamsRefusalReason }
  try {
    check = await deps.preSendGuard.verifyStillAuthorized(input)
  } catch {
    return failGuard('pre-send-guard-error')
  }
  if (typeof check !== 'object' || check === null) return failGuard('pre-send-guard-error')
  if (check.ok === true) return { ok: true }
  if (check.ok !== false || typeof check.reason !== 'string' || check.reason.trim() === '') {
    return failGuard('pre-send-guard-error')
  }
  if (check.reason === 'installation-revoked') {
    return { ok: false, result: await finishClaimFailure(deps, context, { reason: 'revoked', errorCode: 'installation-revoked' }) }
  }
  return failGuard(check.reason)
}

async function finishClaimFailure(
  deps: TeamsDeliveryDeps,
  context: { shareId: string; installation: TeamsInstallation; claimId: string; key: TeamsNoticeClaimKey; nowIso: () => string },
  failure: { reason: 'revoked' | 'not-installed' | 'limited' | 'failed' | 'uncertain'; retryAfterMs?: number; errorCode?: string },
): Promise<TeamsDeliveryResult> {
  const code = failure.errorCode === undefined ? {} : { errorCode: failure.errorCode }
  const retry = failure.retryAfterMs === undefined ? {} : { retryAfterMs: failure.retryAfterMs }

  if (failure.reason === 'revoked') {
    const settled = await settleClaim(deps.claimStore, context.claimId, context.key, 'revoked', context.nowIso(), code)
    let installationMarkedRevoked = false
    try {
      if (deps.lifecycle) {
        await deps.lifecycle.markRevoked({
          shareId: context.shareId, installationId: context.installation.installationId,
          installationGeneration: context.installation.installationGeneration, ...code, at: context.nowIso(),
        })
        installationMarkedRevoked = true
      }
    } catch { /* The claim is settled independently of the installation write. */ }
    return {
      ok: false,
      status: 'revoked',
      sent: false,
      retryable: false,
      installationMarkedRevoked,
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

export async function deliverTeamsReviewNotice(
  deps: TeamsDeliveryDeps,
  installation: TeamsInstallation,
  request: TeamsReviewRequest,
): Promise<TeamsDeliveryResult> {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString())

  if (!hasPreSendGuard(deps.preSendGuard)) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: 'pre-send-guard-unavailable' }
  }

  const checkedInstall = verifyTeamsInstallation(installation, request.currentOwnerUid, request.currentOwnershipEpoch)
  if (!checkedInstall.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: checkedInstall.reason }
  }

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
      reason: lookup.reason === 'unmapped' ? 'teams-unmapped' : 'teams-lookup-unavailable',
    }
  }

  const verifyRecipient = (directoryUser: typeof lookup.user) => verifyTeamsRecipient({
    expectedTenantId: installation.tenantId,
    expectedSrujaUid: request.reviewerUid,
    binding: checkedBinding.binding,
    directoryUser,
    ...(request.expectedEmail === undefined ? {} : { expectedEmail: request.expectedEmail }),
  })
  const verifiedRecipient = verifyRecipient(lookup.user)
  if (!verifiedRecipient.ok) {
    return { ok: false, status: 'refused', sent: false, retryable: false, reason: verifiedRecipient.reason }
  }

  const claimKey: TeamsNoticeClaimKey = {
    shareId: request.shareId,
    linkMadeAt: request.linkMadeAt,
    version: request.version,
    tenantId: installation.tenantId.toLowerCase(),
    installationId: installation.installationId,
    installationGeneration: installation.installationGeneration,
    ownerUid: request.currentOwnerUid,
    ownershipEpoch: request.currentOwnershipEpoch,
    senderUid: request.senderUid,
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

  let posting = false
  try {
    const botToken = await deps.transport.acquireBotToken(installation.tenantId)
    if (!botToken.ok) return finishClaimFailure(deps, context, botToken)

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

    // Conversation creation can take time. Refresh directory eligibility before the final Sruja guard.
    const freshLookup = await deps.transport.lookupUser(installation.tenantId, checkedBinding.binding.entraObjectId)
    if (!freshLookup.ok) {
      if (freshLookup.reason === 'unmapped') {
        // An unmapped recheck is the same refusal as the first lookup: settle as failed, never as not-installed.
        const settled = await settleClaim(deps.claimStore, claimed.claimId, claimKey, 'failed', nowIso(), { errorCode: 'teams-unmapped' })
        return { ok: false, status: 'refused', sent: false, retryable: false, reason: 'teams-unmapped', claimId: claimed.claimId, settled }
      }
      const { reason, retryAfterMs, errorCode } = freshLookup
      return finishClaimFailure(deps, context, {
        reason,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        ...(errorCode === undefined ? {} : { errorCode }),
      })
    }
    const freshRecipient = verifyRecipient(freshLookup.user)
    if (!freshRecipient.ok || (freshRecipient.teamsUserId ?? freshRecipient.entraObjectId) !== recipientId) {
      const reason = freshRecipient.ok ? 'teams-account-mismatch' : freshRecipient.reason
      const settled = await settleClaim(deps.claimStore, claimed.claimId, claimKey, 'failed', nowIso(), { errorCode: reason })
      return { ok: false, status: 'refused', sent: false, retryable: false, reason, claimId: claimed.claimId, settled }
    }
    const guardResult = await runPreSendGuard(deps, context, {
      claimId: claimed.claimId,
      key: claimKey,
      senderUid: request.senderUid,
      recipientBinding: checkedBinding.binding,
      serviceUrl,
    })
    if (!guardResult.ok) return guardResult.result

    // The POST may have reached Teams even when the response is lost.
    posting = true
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
  } catch {
    return finishClaimFailure(deps, context, { reason: posting ? 'uncertain' : 'failed' })
  }
}
