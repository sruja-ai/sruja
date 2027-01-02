import { generationOf, noticeEntryFor, slackInstalledBy } from './slackRules.ts'
import { reviewerBindings } from './teamsReviewer.ts'
import type { ReviewRequest } from '../../src/io/linkReview.ts'
import { grantReviewReaders, mayPublish, mayReadAddress, type Person } from './accessRules.ts'
import type { ReviewResult, ShareRecord } from './records.ts'
import { approvedIn, decidedBy, decisionsBy, fingerprintOf, liveReview, mayReplaceReviewer, reviewData, reviewerFor, reviewView, type StoredReview } from './reviewDocs.ts'
import { DECISION_LIMIT, outcomeOf, REPLACE_LIMIT, reviewersOf } from './reviewRules.ts'
import { belongsTo } from './shareDocs.ts'
import type { ShareDb, ShareTransaction } from './shareDb.ts'

/*
 * The reviews of one team link, a document per version at `shares/{id}/reviews/{n}`, read and written only inside the
 * transaction that read the link as it is now. A review is asked for by a publisher and decided by the readers they
 * named; each decision is bound to the version it is about.
 */

type Fields = Record<string, unknown>

/**
 * The diagram and the publisher of one numbered version of a link, or undefined where its copy is no longer kept, or does not say
 * who published it: nobody could be told apart from its publisher. Called only inside the transaction that read the link.
 */
export async function publishedVersionOf(db: ShareDb, tx: ShareTransaction, id: string, link: ShareRecord, n: number): Promise<{ diagramJson: string; publishedBy: string; publisherUid?: string } | undefined> {
  if (n > (link.version ?? 1)) return undefined
  const stored = (await tx.get(db.collection(`shares/${id}/versions`).doc(String(n)))).data?.()
  if (!stored || Number(stored.n) !== n || !belongsTo(link, stored.linkMadeAt, stored.publishedAt) || typeof stored.diagramJson !== 'string') return undefined
  const publisherUid = typeof stored.publisherUid === 'string' ? stored.publisherUid : undefined
  const publishedBy = String(stored.publishedBy ?? '').trim().toLowerCase()
  if (publisherUid === undefined && publishedBy === '') return undefined
  return { diagramJson: stored.diagramJson, publishedBy, ...(publisherUid === undefined ? {} : { publisherUid }) }
}

export function reviewRecords(db: ShareDb, id: string) {
  const reviews = db.collection(`shares/${id}/reviews`)
  const versions = db.collection(`shares/${id}/versions`)

  const versionOf = (tx: ShareTransaction, link: ShareRecord, n: number) => publishedVersionOf(db, tx, id, link, n)

  /** Called only inside the transaction that checked the current link and its reader. */
  async function review(tx: ShareTransaction, link: ShareRecord, _data: Fields, person: Person, now: Date, asked?: ReviewRequest): Promise<ReviewResult> {
    if (person.external && (link.access?.audience !== 'named' || !link.access.readers.some(one =>
      one.external && one.uid === person.uid && one.email === person.email.toLowerCase()))) return { error: 'review-role' }
    const linkMadeAt = link.createdAt.toISOString()
    if (!asked) {
      const rows = (await reviews.get()).docs.map((one) => one.data()).filter((data) => liveReview(link, data, now))
      // Only the history's metadata is asked for. The link read in this transaction stands against a concurrent publish.
      const history = await versions.select('n', 'linkMadeAt', 'publishedAt').where('n', '<=', link.version ?? 1).get()
      const kept = new Set(history.docs.map((doc) => doc.data()).filter((row) => belongsTo(link, row.linkMadeAt, row.publishedAt)).map((row) => Number(row.n)))
      const bindings = link.teams && mayPublish(link, person.uid, now) ? await reviewerBindings(db, tx, link, now) : undefined
      const views = rows.map((data) => reviewView(JSON.parse(String(data.review)) as StoredReview, link, person, now, kept, bindings)).sort((a, b) => b.version - a.version)
      return {
        linkMadeAt,
        version: link.version ?? 1,
        canRequest: person.email !== '' && mayPublish(link, person.uid, now),
        approved: approvedIn(views),
        reviews: views,
      }
    }
    // A change written for an earlier link under this id reaches nothing of the one there now.
    if (asked.linkMadeAt !== linkMadeAt) return { error: 'review-missing' }
    const doc = reviews.doc(String(asked.version))
    if (asked.action === 'request') {
      if (!mayPublish(link, person.uid, now)) return { error: 'review-role' }
      const version = await versionOf(tx, link, asked.version)
      if (!version) return { error: 'review-missing' }
      // Two publishers asking about one version at once both find nothing here; the second to land finds the first.
      if (liveReview(link, (await tx.get(doc)).data?.(), now)) return { error: 'review-exists' }
      const grant = asked.grantRevision === undefined ? null : grantReviewReaders(link, person, asked.reviewers, asked.grantRevision, now)
      if (asked.grantRevision !== undefined && !grant) return { error: 'reviewers' }
      const reviewers = reviewersOf(grant ? { ...link, access: grant } : link, person, version.publishedBy, asked.reviewers)
      if (reviewers === 'reviewers') return { error: reviewers }
      const review: StoredReview = {
        version: asked.version,
        fingerprint: await fingerprintOf(version.diagramJson),
        asked: { uid: person.uid, by: person.email, at: now.toISOString() },
        publishedBy: version.publishedBy,
        ...(version.publisherUid === undefined ? {} : { publisherUid: version.publisherUid }),
        note: asked.note ?? '',
        reviewers,
        decisions: [],
      }
      // Commit both changes together. A failed review must never grant access.
      if (grant) tx.update(db.collection('shares').doc(id), { access: JSON.stringify(grant), mcpReaders: db.deleteField })
      await tx.set(doc, reviewData(link, review))
      return { version: review.version, outcome: 'waiting' }
    }
    const row = (await tx.get(doc)).data?.()
    if (!liveReview(link, row, now)) return { error: 'review-missing' }
    const review = JSON.parse(String(row.review)) as StoredReview
    // The decision belongs to the version as it was asked about: a copy that left the history, or that holds other
    // content under the same number by now, is not decided on.
    const version = await versionOf(tx, link, asked.version)
    if (!version || (await fingerprintOf(version.diagramJson)) !== review.fingerprint) return { error: 'review-missing' }
    if (asked.action === 'replace') {
      if (!mayReplaceReviewer(review, link, person, now)) return { error: 'review-role' }
      const place = review.reviewers.find((one) => one.email === asked.reviewer)
      // Decided meanwhile, or replaced by someone else already: what is on record is not changed.
      if (!place || place.uid !== undefined) return { error: 'review-missing' }
      const named = reviewersOf(link, person, version.publishedBy, [asked.by])
      if (named === 'reviewers') return { error: named }
      const [next] = named
      // The owner can correct a request someone else made. That person still cannot be its reviewer.
      if (!next || next.email === review.asked.by.trim().toLowerCase() || review.reviewers.some((one) => one.email === next.email)) return { error: 'reviewers' }
      const replaced = review.replaced ?? []
      if (replaced.length >= REPLACE_LIMIT) return { error: 'reviews-full' }
      review.replaced = [...replaced, { uid: person.uid, by: person.email, at: now.toISOString(), from: place.email, to: next.email }]
      place.email = next.email
      await tx.set(doc, reviewData(link, review))
      return { version: review.version, outcome: outcomeOf(review.reviewers.map((one) => decidedBy(review, one)?.outcome)) }
    }
    const reviewer = reviewerFor(review, person)
    if (!reviewer) return { error: 'review-role' }
    if (asked.action === 'chat-actions') {
      const entry = review.chat?.[reviewer.email]
      if (!entry || entry.state !== 'sent' || entry.uid !== person.uid || reviewer.uid || reviewer.email !== person.email.toLowerCase() ||
        entry.generation !== generationOf(review, reviewer.email) || !link.access?.revision || asked.revision !== link.access.revision || !mayReadAddress(link, reviewer.email) ||
        entry.owner !== link.ownerUid || entry.epoch !== (link.ownershipEpoch ?? 0) ||
        !person.actionAuthTime || !person.actionUntil || person.actionUntil <= now.getTime()) return { error: 'review-role' }
      // A changed audience invalidates consent, but the same recipient can opt in again on the existing DM.
      if (asked.enable) {
        entry.revision = link.access.revision
        entry.grant = { authTime: person.actionAuthTime, until: person.actionUntil, since: now.getTime() }
      } else delete entry.grant
      await tx.set(doc, reviewData(link, review))
      return { version: review.version, outcome: 'waiting' }
    }
    if (asked.action === 'slack-actions') {
      const install = link.slack
      if (!install || install.revoked || !slackInstalledBy(install, link.ownerUid) || !link.access?.revision ||
        !person.actionAuthTime || !person.actionUntil || person.actionUntil <= now.getTime() || reviewer.uid || reviewer.email !== person.email.toLowerCase()) return { error: 'review-role' }
      const notice = noticeEntryFor(review, install.teamId, reviewer.email, generationOf(review, reviewer.email))
      if (!notice?.recipient || notice.state !== 'sent' || notice.slackId !== install.id) return { error: 'review-role' }
      const grants = review.slackGrants ??= {}
      if (asked.enable) grants[notice.claimId] = { uid: person.uid, authTime: person.actionAuthTime, until: person.actionUntil, revision: link.access.revision, nonce: crypto.randomUUID() }
      else delete grants[notice.claimId]
      await tx.set(doc, reviewData(link, review))
      return { version: review.version, outcome: 'waiting' }
    }
    if (decisionsBy(review, person.uid) >= DECISION_LIMIT) return { error: 'reviews-full' }
    reviewer.uid = person.uid
    review.decisions.push({ uid: person.uid, by: person.email, at: now.toISOString(), outcome: asked.action, reason: asked.reason })
    await tx.set(doc, reviewData(link, review))
    return { version: review.version, outcome: outcomeOf(review.reviewers.map((one) => decidedBy(review, one)?.outcome)) }
  }
  return { review }
}

/** Provider callbacks share the same transaction, history, retention checks and comment budget. */
export async function saveReviewComment(db: ShareDb, tx: ShareTransaction, link: ShareRecord, review: StoredReview,
  email: string, text: string, viewId: string, at: Date, expired = () => false) {
  const comments = review.comments ??= []
  if (comments.some(one => one.viewId === viewId)) return true
  if (comments.length >= 50 || comments.filter(one => one.by === email).length >= 5) return 'full' as const
  const published = await publishedVersionOf(db, tx, link.id, link, review.version)
  if (!published || await fingerprintOf(published.diagramJson) !== review.fingerprint || expired()) return false
  comments.push({ by: email, text, at: at.toISOString(), viewId, ...(viewId.startsWith('chat:') ? { chat: true } : {}) })
  await tx.set(db.collection('shares/' + link.id + '/reviews').doc(String(review.version)), reviewData(link, review))
  return true
}
