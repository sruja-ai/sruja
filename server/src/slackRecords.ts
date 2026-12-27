import { mayPublish, mayRead, mayReadAddress, type Person } from './accessRules.ts'
import type { LinkIdentity, OwnerWrite, ShareRecord, SlackClaim, SlackRefusal, SlackSettlement } from './records.ts'
import { publishedVersionOf } from './reviewRecords.ts'
import { decidedBy, liveReview, reviewData, type StoredReview } from './reviewDocs.ts'
import { withReader } from './readerTransaction.ts'
import { alreadyNotified, generationOf, readSlack, readSlackPending, SLACK_CONNECT_FOR, slackCanNotify, type SlackNoticeRequest, type SlackPending } from './slackRules.ts'
import { belongsTo, isLive, isSameLink, isSameOwner, readJson } from './shareDocs.ts'
import type { SlackInstall } from './slackProvider.ts'
import type { ShareDb } from './shareDb.ts'

/*
 * The Slack side of a team link, kept on the link's own document: `slack`, one JSON string with the installation, and
 * `slackPending`, the one-time state of a connect while Slack has not answered. A notice to a reviewer is claimed on the
 * review's document before anything is sent, and settled there afterwards. Nothing here speaks to Slack: `routes/slack.ts`
 * does, between the claim and the settlement.
 */

const pendingIn = (data: Record<string, unknown>) => readSlackPending(readJson(data.slackPending))

export function slackRecords(db: ShareDb, clock: () => Date = () => new Date()) {
  const at = (id: string) => db.collection('shares').doc(id)
  return {
    async pendingSlackConnect(id: string, state: string, now: Date): Promise<{ by: string; redirect: string } | null> {
      const data = (await at(id).get()).data?.()
      if (!data) return null
      const pending = pendingIn(data)
      // The owner alone starts a connect, and the link must still be theirs when Slack answers.
      if (!pending || pending.state !== state || pending.by !== data.ownerUid || now.getTime() - Date.parse(pending.at) > SLACK_CONNECT_FOR) return null
      return { by: pending.by, redirect: pending.redirect }
    },
    async beginSlackConnect(id: string, link: LinkIdentity, pending: SlackPending): Promise<OwnerWrite> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        if (!isLive(data, clock())) return 'gone'
        await tx.update(at(id), { slackPending: JSON.stringify(pending) })
        return 'ok'
      })
    },
    async finishSlackConnect(id: string, link: LinkIdentity, state: string, installation: SlackInstall, by: string, now: Date): Promise<OwnerWrite | 'refused'> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link) || data.ownerUid !== by) return 'refused'
        if (!isLive(data, now)) return 'gone'
        const pending = pendingIn(data)
        // The state Slack sent back must be the one waiting on this link, for this owner, and still within its ten minutes.
        if (!pending || pending.state !== state || pending.by !== by || now.getTime() - Date.parse(pending.at) > SLACK_CONNECT_FOR) return 'refused'
        await tx.update(at(id), { slack: JSON.stringify({ ...installation, by, at: now.toISOString() }), slackPending: db.deleteField })
        return 'ok'
      })
    },
    async clearSlack(id: string, link: LinkIdentity): Promise<OwnerWrite> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        await tx.update(at(id), { slack: db.deleteField, slackPending: db.deleteField })
        return 'ok'
      })
    },
    async claimSlackNotice(link: ShareRecord, sender: Person, asked: SlackNoticeRequest): Promise<SlackClaim | SlackRefusal | false> {
      return withReader(db, clock, link.id, link, sender.uid, async (tx, current, _data, now) => {
        // Only someone who may publish now may tell a reviewer: the person who asked may have lost that since.
        if (!mayPublish(current, sender.uid, now)) return { error: 'review-role' }
        const linkMadeAt = current.createdAt.toISOString()
        if (asked.linkMadeAt !== linkMadeAt) return { error: 'review-missing' }
        const installation = current.slack
        if (!installation || installation.revoked) return { error: 'slack-none' }
        if (!slackCanNotify(installation)) return { error: 'slack-scope' }
        const doc = db.collection(`shares/${link.id}/reviews`).doc(String(asked.version))
        const row = (await tx.get(doc)).data?.()
        if (!liveReview(current, row, now)) return { error: 'review-missing' }
        const review = JSON.parse(String(row.review)) as StoredReview
        // The version's own copy must still be kept: a link to one that left the history opens nothing.
        if (!(await publishedVersionOf(db, tx, link.id, current, asked.version))) return { error: 'review-missing' }
        const email = asked.reviewer
        const reviewer = review.reviewers.find((one) => one.email === email)
        // Replaced meanwhile, or never named: the address sent is not on the review.
        if (!reviewer) return { error: 'reviewer-gone' }
        if (decidedBy(review, reviewer)) return { error: 'reviewer-decided' }
        // Access is rechecked on the link as it is now: a reader taken off the link is not told where it is.
        if (reviewer.uid === undefined ? !mayReadAddress(current, email) : !mayRead(current, reviewer.uid)) return { error: 'reviewer-shut-out' }
        const generation = generationOf(review, email)
        const before = alreadyNotified(review, installation.teamId, email, generation)
        if (before) return { error: 'slack-duplicate', state: before, at: review.notified?.[email]?.at ?? now.toISOString() }
        review.notified = { ...(review.notified ?? {}), [email]: { teamId: installation.teamId, generation, state: 'pending', at: now.toISOString(), by: sender.uid } }
        await tx.set(doc, reviewData(current, review))
        return { token: installation.token, teamId: installation.teamId, email, generation, linkMadeAt, version: asked.version }
      })
    },
    async settleSlackNotice(id: string, link: Pick<LinkIdentity, 'createdAt'>, version: number, email: string, outcome: SlackSettlement): Promise<void> {
      await db.runTransaction(async (tx) => {
        const doc = db.collection(`shares/${id}/reviews`).doc(String(version))
        const row = (await tx.get(doc)).data?.()
        // A review of an earlier link under the id, or one gone since, is left alone.
        if (!row || !belongsTo(link, row.linkMadeAt, row.askedAt)) return
        const review = JSON.parse(String(row.review)) as StoredReview
        const entry = review.notified?.[email]
        // Only the claim still waiting is settled: a later claim to the same place is not written over.
        if (!entry || entry.state !== 'pending') return
        await tx.update(doc, { review: JSON.stringify({ ...review, notified: { ...review.notified, [email]: { ...entry, ...outcome } } }) })
      })
    },
    async revokeSlack(id: string, link: LinkIdentity): Promise<void> {
      await db.runTransaction(async (tx) => {
        const data = (await tx.get(at(id))).data?.()
        const installation = data && readSlack(readJson(data.slack))
        if (!data || !isSameLink(data, link) || !installation || installation.revoked) return
        await tx.update(at(id), { slack: JSON.stringify({ ...installation, revoked: true }) })
      })
    },
  }
}
