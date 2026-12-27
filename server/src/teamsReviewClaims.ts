import { mayPublish, mayRead, mayReadAddress } from './accessRules.ts'
import type { LinkIdentity, ShareRecord } from './records.ts'
import { decidedBy, liveReview, reviewData, type StoredReview } from './reviewDocs.ts'
import { publishedVersionOf } from './reviewRecords.ts'
import type { ShareDb, ShareDoc, ShareTransaction } from './shareDb.ts'
import { belongsTo, fromData, isLive, isSameLink, readJson } from './shareDocs.ts'
import {
  ownershipEpochOf,
  readStoredTeamsBinding,
  readTeamsInstallation,
  teamsGenerationOf,
  teamsNoticeHistoryKey,
  type StoredTeamsBinding,
  type TeamsNoticeRecord,
} from './teamsReviewAuth.ts'
import {
  normalizeTeamsEmail,
  normalizeTrustedTeamsServiceUrl,
  verifyTeamsInstallation,
  type TeamsInstallation,
  type TeamsRefusalReason,
} from './teamsReviewRules.ts'
import type {
  TeamsClaimRefusalReason,
  TeamsClaimResult,
  TeamsClaimSettlement,
  TeamsInstallationLifecycle,
  TeamsNoticeClaimStore,
  TeamsPreSendGuard,
  TeamsSettleResult,
} from './teamsReviewDelivery.ts'

/*
 * Transactional claim store, mandatory pre-send guard, and generation-scoped revocation lifecycle for
 * private Microsoft Teams review notifications (#1079).
 */

/** Resolves an assigned reviewer to a verified Sruja account uid; never guesses from email alone. */
export function resolveAssignedReviewerUid(link: ShareRecord, review: StoredReview, email: string): string | undefined {
  const normalized = normalizeTeamsEmail(email)
  const reviewer = review.reviewers.find((one) => normalizeTeamsEmail(one.email) === normalized)
  if (!reviewer) return undefined
  if (reviewer.uid !== undefined) return reviewer.uid
  const bound = [...(link.access?.readers ?? []), ...(link.access?.publishers ?? [])]
    .find((entry) => entry.uid !== undefined && normalizeTeamsEmail(entry.email) === normalized)
  return bound?.uid
}

export type ReadyTeamsContext = {
  doc: ShareDoc
  review: StoredReview
  email: string
  recipientUid: string
  assignmentGeneration: number
  installation: TeamsInstallation
  ownershipEpoch: number
  binding: StoredTeamsBinding
}

/** Reads a verified, unrevoked binding pinned to this link, tenant, and active installation generation. */
export async function readTeamsBindingInTx(
  db: ShareDb,
  tx: ShareTransaction,
  link: ShareRecord,
  installation: TeamsInstallation,
  uid: string,
): Promise<StoredTeamsBinding | null> {
  const doc = db.collection(`shares/${link.id}/teamsBindings`).doc(uid)
  const data = (await tx.get(doc)).data?.()
  if (!data || !belongsTo(link, data.linkMadeAt, data.boundAt)) return null
  const binding = readStoredTeamsBinding(readJson(data.binding))
  if (!binding) return null
  if (
    binding.revokedAt !== undefined ||
    binding.srujaUid !== uid ||
    binding.tenantId.toLowerCase() !== installation.tenantId.toLowerCase() ||
    binding.installationId !== installation.installationId ||
    binding.installationGeneration !== installation.installationGeneration
  ) {
    return null
  }
  return binding
}

/** Re-verifies every prerequisite for one private Teams review notice inside a Firestore transaction. */
export async function readTeamsDueInTx(
  tx: ShareTransaction,
  db: ShareDb,
  current: ShareRecord,
  data: Record<string, unknown>,
  senderUid: string,
  asked: { linkMadeAt: string; version: number; reviewer: string },
  now: Date,
): Promise<ReadyTeamsContext | { error: TeamsRefusalReason }> {
  if (!mayPublish(current, senderUid, now)) return { error: 'sender-unauthorized' }
  if (asked.linkMadeAt !== current.createdAt.toISOString()) return { error: 'review-not-live' }
  const ownershipEpoch = ownershipEpochOf(data)
  const installation = current.teams
  if (!installation) return { error: 'installation-inactive' }
  const checkedInstall = verifyTeamsInstallation(installation, current.ownerUid, ownershipEpoch)
  if (!checkedInstall.ok) return { error: checkedInstall.reason }
  const doc = db.collection(`shares/${current.id}/reviews`).doc(String(asked.version))
  const row = (await tx.get(doc)).data?.()
  if (!liveReview(current, row, now)) return { error: 'review-not-live' }
  const review = JSON.parse(String(row.review)) as StoredReview
  if (!(await publishedVersionOf(db, tx, current.id, current, asked.version))) return { error: 'version-missing' }
  const email = normalizeTeamsEmail(asked.reviewer)
  const reviewer = review.reviewers.find((one) => normalizeTeamsEmail(one.email) === email)
  if (!reviewer) return { error: 'assignment-stale' }
  if (decidedBy(review, reviewer)) return { error: 'reviewer-decided' }
  const recipientUid = resolveAssignedReviewerUid(current, review, email)
  if (!recipientUid) return { error: 'teams-unmapped' }
  if (reviewer.uid === undefined ? !mayReadAddress(current, email) : !mayRead(current, reviewer.uid)) {
    return { error: 'reviewer-access-lost' }
  }
  if (!mayRead(current, recipientUid)) return { error: 'reviewer-access-lost' }
  const binding = await readTeamsBindingInTx(db, tx, current, installation, recipientUid)
  if (!binding) return { error: 'teams-unmapped' }
  return {
    doc,
    review,
    email,
    recipientUid,
    assignmentGeneration: teamsGenerationOf(review, email),
    installation,
    ownershipEpoch,
    binding,
  }
}

const toClaimRefusal = (reason: TeamsRefusalReason): TeamsClaimRefusalReason => {
  switch (reason) {
    case 'ownership-changed':
    case 'installation-stale':
    case 'assignment-stale':
    case 'reviewer-decided':
    case 'reviewer-access-lost':
    case 'version-missing':
    case 'review-not-live':
    case 'authorization-revoked':
      return reason
    default:
      return 'authorization-revoked'
  }
}

/** Builds Firestore-backed `claimStore`, mandatory `preSendGuard`, and generation-scoped `lifecycle`. */
export function createTeamsDeliveryDeps(
  db: ShareDb,
  clock: () => Date,
  link: LinkIdentity,
  asked: { linkMadeAt: string; version: number; reviewer: string },
): { claimStore: TeamsNoticeClaimStore; preSendGuard: TeamsPreSendGuard; lifecycle: TeamsInstallationLifecycle } {
  const at = (id: string) => db.collection('shares').doc(id)

  const claimStore: TeamsNoticeClaimStore = {
    async claim({ key, senderUid, claimedAt }): Promise<TeamsClaimResult> {
      return db.runTransaction<TeamsClaimResult>(async (tx) => {
        const kept = await tx.get(at(key.shareId))
        const data = kept.data?.() ?? {}
        const now = clock()
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, now)) return { ok: false, reason: 'review-not-live' }
        const current = fromData(key.shareId, data)
        const due = await readTeamsDueInTx(tx, db, current, data, senderUid, asked, now)
        if ('error' in due) return { ok: false, reason: toClaimRefusal(due.error) }
        if (current.ownerUid !== key.ownerUid || due.ownershipEpoch !== key.ownershipEpoch) return { ok: false, reason: 'ownership-changed' }
        if (due.installation.installationId !== key.installationId || due.installation.installationGeneration !== key.installationGeneration) {
          return { ok: false, reason: 'installation-stale' }
        }
        if (due.recipientUid !== key.recipientUid || due.binding.entraObjectId.toLowerCase() !== key.recipientEntraObjectId.toLowerCase()) {
          return { ok: false, reason: 'authorization-revoked' }
        }
        if (due.assignmentGeneration !== key.assignmentGeneration) return { ok: false, reason: 'assignment-stale' }
        const historyKey = teamsNoticeHistoryKey({
          tenantId: key.tenantId,
          installationId: key.installationId,
          installationGeneration: key.installationGeneration,
          assignmentGeneration: key.assignmentGeneration,
          recipientUid: key.recipientUid,
        })
        const existing = due.review.teamsNotifiedByKey?.[historyKey]
        if (existing?.state === 'sent') return { ok: false, reason: 'already-sent' }
        if (existing?.state === 'pending') return { ok: false, reason: 'already-pending' }
        if (existing?.state === 'uncertain') return { ok: false, reason: 'already-uncertain' }
        const claimId = crypto.randomUUID()
        const entry: TeamsNoticeRecord = {
          claimId,
          installationId: key.installationId,
          installationGeneration: key.installationGeneration,
          tenantId: key.tenantId.toLowerCase(),
          ownerUid: key.ownerUid,
          ownershipEpoch: key.ownershipEpoch,
          senderUid,
          recipientUid: key.recipientUid,
          recipientEntraObjectId: key.recipientEntraObjectId.toLowerCase(),
          assignmentGeneration: key.assignmentGeneration,
          state: 'pending',
          at: claimedAt,
        }
        await tx.set(due.doc, reviewData(current, {
          ...due.review,
          teamsNotifiedByKey: { ...(due.review.teamsNotifiedByKey ?? {}), [historyKey]: entry },
        }))
        return { ok: true, claimId }
      })
    },

    async settle(settlement: TeamsClaimSettlement): Promise<TeamsSettleResult> {
      return db.runTransaction<TeamsSettleResult>(async (tx) => {
        const { key, claimId } = settlement
        const doc = db.collection(`shares/${key.shareId}/reviews`).doc(String(key.version))
        const row = (await tx.get(doc)).data?.()
        if (!row || !belongsTo(link, row.linkMadeAt, row.askedAt)) return { ok: false, reason: 'not-found' }
        const review = JSON.parse(String(row.review)) as StoredReview
        const historyKey = teamsNoticeHistoryKey({
          tenantId: key.tenantId,
          installationId: key.installationId,
          installationGeneration: key.installationGeneration,
          assignmentGeneration: key.assignmentGeneration,
          recipientUid: key.recipientUid,
        })
        const existing = review.teamsNotifiedByKey?.[historyKey]
        if (!existing) return { ok: false, reason: 'not-found' }
        if (
          existing.state !== 'pending' ||
          existing.claimId !== claimId ||
          existing.installationId !== key.installationId ||
          existing.installationGeneration !== key.installationGeneration ||
          existing.assignmentGeneration !== key.assignmentGeneration
        ) {
          return { ok: false, reason: 'stale-claim' }
        }
        const nextEntry: TeamsNoticeRecord = {
          ...existing,
          state: settlement.status,
          settledAt: settlement.settledAt,
          ...(settlement.activityId === undefined ? {} : { activityId: settlement.activityId }),
          ...(settlement.retryAfterMs === undefined ? {} : { retryAfterMs: settlement.retryAfterMs }),
          ...(settlement.errorCode === undefined ? {} : { errorCode: settlement.errorCode }),
        }
        await tx.update(doc, {
          review: JSON.stringify({
            ...review,
            teamsNotifiedByKey: { ...review.teamsNotifiedByKey, [historyKey]: nextEntry },
          }),
        })
        return { ok: true }
      })
    },
  }

  const preSendGuard: TeamsPreSendGuard = {
    async verifyStillAuthorized(input) {
      return db.runTransaction(async (tx) => {
        const { key, claimId, senderUid, recipientBinding, serviceUrl } = input
        if (senderUid !== key.senderUid) return { ok: false, reason: 'sender-unauthorized' }
        const kept = await tx.get(at(key.shareId))
        const data = kept.data?.() ?? {}
        const now = clock()
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, now)) return { ok: false, reason: 'review-not-live' }
        const current = fromData(key.shareId, data)
        const due = await readTeamsDueInTx(tx, db, current, data, senderUid, asked, now)
        if ('error' in due) return { ok: false, reason: due.error }
        if (current.ownerUid !== key.ownerUid || due.ownershipEpoch !== key.ownershipEpoch) return { ok: false, reason: 'ownership-changed' }
        if (due.installation.installationId !== key.installationId || due.installation.installationGeneration !== key.installationGeneration) {
          return { ok: false, reason: 'installation-stale' }
        }
        if (
          due.binding.entraObjectId.toLowerCase() !== recipientBinding.entraObjectId.toLowerCase() ||
          due.binding.entraObjectId.toLowerCase() !== key.recipientEntraObjectId.toLowerCase()
        ) {
          return { ok: false, reason: 'teams-account-mismatch' }
        }
        if (due.binding.tenantId.toLowerCase() !== key.tenantId.toLowerCase()) return { ok: false, reason: 'teams-tenant-mismatch' }
        const expectedServiceUrl = normalizeTrustedTeamsServiceUrl(due.binding.serviceUrl ?? due.installation.serviceUrl)
        if (expectedServiceUrl === null || expectedServiceUrl !== normalizeTrustedTeamsServiceUrl(serviceUrl)) {
          return { ok: false, reason: 'untrusted-service-url' }
        }
        if (due.assignmentGeneration !== key.assignmentGeneration) return { ok: false, reason: 'assignment-stale' }
        const historyKey = teamsNoticeHistoryKey({
          tenantId: key.tenantId,
          installationId: key.installationId,
          installationGeneration: key.installationGeneration,
          assignmentGeneration: key.assignmentGeneration,
          recipientUid: key.recipientUid,
        })
        const entry = due.review.teamsNotifiedByKey?.[historyKey]
        if (!entry || entry.state !== 'pending' || entry.claimId !== claimId) return { ok: false, reason: 'assignment-stale' }
        return { ok: true }
      })
    },
  }

  const lifecycle: TeamsInstallationLifecycle = {
    async markRevoked({ shareId, installationId, installationGeneration, at: revokedAt }) {
      await db.runTransaction(async (tx) => {
        const data = (await tx.get(at(shareId))).data?.()
        const installation = data && readTeamsInstallation(readJson(data.teams))
        if (
          !data ||
          !isSameLink(data, link) ||
          !installation ||
          installation.installationId !== installationId ||
          installation.installationGeneration !== installationGeneration ||
          installation.ownerUid !== String(data.ownerUid ?? '') ||
          installation.state !== 'active'
        ) {
          return
        }
        await tx.update(at(shareId), { teams: JSON.stringify({ ...installation, state: 'revoked', revokedAt }) })
      })
    },
  }

  return { claimStore, preSendGuard, lifecycle }
}
