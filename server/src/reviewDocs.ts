import type { LinkReview, ReviewDecision, ReviewerReplacement, ReviewView } from '../../src/io/linkReview.ts'
import { mayPublish, mayRead, mayReadAddress, type Person } from './accessRules.ts'
import type { ShareRecord } from './records.ts'
import { DECISION_LIMIT, outcomeOf } from './reviewRules.ts'
import { belongsTo, madeFor, when } from './shareDocs.ts'
import { generationOf, noticeEntryFor, slackInstalledBy } from './slackRules.ts'
import { reviewerBinding, type ReviewerBindings } from './teamsReviewer.ts'
import { staleTeamsClaim, teamsGenerationOf, teamsInstallationActiveFor, teamsNoticeHistoryKey, type TeamsNoticeRecord } from './teamsReviewAuth.ts'

/* The document of one review, and what a reader is told of it. `reviewRecords.ts` reads and writes the documents. */

type Fields = Record<string, unknown>

/**
 * One Slack notice to a reviewer as the review document keeps it, by the address it was sent to. Keyed by the workspace and the
 * assignment generation, so a retry finds it and a new assignment does not. `pending` is a claim not yet settled: it may have been
 * sent. `claimId` names that claim alone and `slackId` the installation it was made under, so a result that comes back late settles
 * or revokes nothing but its own.
 */
export type SlackNoticeRecord = { recipient?: string; claimId: string; slackId: string; teamId: string; generation: number; state: 'pending' | 'sent' | 'failed' | 'uncertain' | 'revoked'; at: string; by: string; ts?: string }

/**
 * A review of one version, as its document keeps it: who asked, who was asked, and every decision since. Account ids stay
 * here; answers give addresses only.
 */
export type StoredReview = {
  version: number
  /** Of the version's diagram as it was published. A decision that finds other content under the same number is refused. */
  fingerprint: string
  chat?: Record<string, {
    claim: string; generation: number; uid: string; user: string; space: string; message?: string
    revision: string; owner: string; epoch: number; at: string; state: 'sending' | 'uncertain' | 'sent'
    grant?: { authTime: number; until: number; since: number }
  }>
  slackGrants?: Record<string, { uid: string; authTime: number; until: number; revision: string; nonce: string }>
  comments?: { chat?: true; by: string; at: string; text: string; viewId: string }[]
  asked: { uid: string; by: string; at: string }
  publishedBy: string
  /** The account that published the version. Missing where the version was published before accounts were kept beside it. */
  publisherUid?: string
  note: string
  /** Each is bound to an account at their first decision: from then on that account decides, whoever holds the address. */
  reviewers: { email: string; uid?: string }[]
  decisions: (ReviewDecision & { uid: string })[]
  /** Missing until a reviewer is replaced. */
  replaced?: (ReviewerReplacement & { uid: string })[]
  /** Missing until a reviewer is told in Slack. Latest entry per address for older records and readers. */
  notified?: Record<string, SlackNoticeRecord>
  /** Missing until a reviewer is told in Slack. Keyed by workspace, generation and address so reconnecting to an earlier workspace keeps its dedupe record. */
  notifiedByWorkspace?: Record<string, SlackNoticeRecord>
  /** Missing until a reviewer is told in Teams. Keyed by tenant, installation, installationGeneration, assignmentGeneration and recipientUid. */
  teamsNotifiedByKey?: Record<string, TeamsNoticeRecord>
}

/** A short digest of a version's diagram. Uses the digest every runtime has, so this file stays out of the server's imports. */
export async function fingerprintOf(diagramJson: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(diagramJson))
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The data of a review's document. The review itself is one JSON string, like a thread, so nothing inside it can be asked
 * for in a query. Firestore indexes the start of that string all the same, as it does every field that is not exempted.
 */
export const reviewData = (link: ShareRecord, review: StoredReview): Fields =>
  madeFor(link, {
    n: review.version, review: JSON.stringify(review), askedAt: new Date(review.asked.at), expiresAt: link.expiresAt,
    // The one field a query asks for: the addresses still to decide, so a person can be shown what waits for them on every link.
    waitingFor: review.reviewers.filter((one) => !decidedBy(review, one)).map((one) => one.email),
  })

/** The standing decision of a reviewer: their latest, or undefined until they have made one. */
export const decidedBy = (review: StoredReview, reviewer: StoredReview['reviewers'][number]): (ReviewDecision & { uid: string }) | undefined =>
  reviewer.uid === undefined ? undefined : review.decisions.findLast((one) => one.uid === reviewer.uid)

/**
 * The place of a person among the reviewers, or undefined where they are not one. The person who asked and the person
 * who published the version are never its reviewers, however they are named: an account can change its address. An account
 * that decided keeps that one place, so someone named under two addresses decides once, and the other place stays open.
 */
export function reviewerFor(review: StoredReview, person: Person): StoredReview['reviewers'][number] | undefined {
  const self = person.email.trim().toLowerCase()
  if (review.asked.uid === person.uid || review.publisherUid === person.uid || review.publishedBy === self) return undefined
  return review.reviewers.find((one) => one.uid === person.uid) ?? review.reviewers.find((one) => one.uid === undefined && one.email === self)
}

/** How many decisions this account has made on the version. */
export const decisionsBy = (review: StoredReview, uid: string): number => review.decisions.filter((one) => one.uid === uid).length

/**
 * Whether a person may put someone else in the place of a reviewer who has not decided: the owner or the person who asked,
 * while they may publish. Never one of the reviewers, who could otherwise choose who else must agree.
 */
export function mayReplaceReviewer(review: StoredReview, link: ShareRecord, person: Person, now: Date): boolean {
  const self = person.email.trim().toLowerCase()
  return self !== '' && mayPublish(link, person.uid, now) && (person.uid === link.ownerUid || person.uid === review.asked.uid) &&
    !review.reviewers.some((one) => one.uid === person.uid || one.email === self)
}

/** Whether a review document belongs to this link, and not to an earlier one under the same id, and its time has not run out. */
export function liveReview(link: ShareRecord, data: Fields | undefined, now: Date): data is Fields {
  return !!data && data.linkMadeAt !== undefined && belongsTo(link, data.linkMadeAt, undefined) && when(data.expiresAt) > now
}

/** The decision as other readers are told: no account id. */
const visible = ({ by, at, outcome, reason }: ReviewDecision): ReviewDecision => ({ by, at, outcome, reason })

/** How a reader is told of a Slack notice to a reviewer: sent, on its way, or one Slack did not confirm. A failure is not told: the button stands. */
const notifiedView = (entry: SlackNoticeRecord | undefined): ReviewView['reviewers'][number]['notified'] | undefined =>
  entry === undefined || entry.state === 'failed' || entry.state === 'revoked' ? undefined
    : { state: entry.state === 'pending' ? 'sending' : entry.state, at: entry.at }

const teamsNotifiedView = (entry: TeamsNoticeRecord | undefined, now: Date): ReviewView['reviewers'][number]['teamsNotified'] | undefined =>
  entry === undefined || entry.state === 'failed' || entry.state === 'limited' || entry.state === 'revoked' || entry.state === 'not-installed'
    ? undefined
    : { state: entry.state === 'pending' ? (staleTeamsClaim(entry, now) ? 'uncertain' : 'sending') : entry.state, at: entry.at }

/**
 * What a reader is told of one review: who asked, who was asked and what each decided, and what the caller themself may do.
 * `kept` is the set of version numbers that can still be opened. Only the people who may ask for a review are told that a
 * reviewer can no longer open the link: who can is otherwise the owner's to know.
 */
export function reviewView(review: StoredReview, link: ShareRecord, person: Person, now: Date, kept: ReadonlySet<number>, bindings?: ReviewerBindings): ReviewView {
  const mayAsk = person.email !== '' && mayPublish(link, person.uid, now)
  const activeTeam = slackInstalledBy(link.slack, link.ownerUid) && !link.slack!.revoked ? link.slack!.teamId : undefined
  const activeTeams = teamsInstallationActiveFor(link.teams, link.ownerUid, link.ownershipEpoch ?? 0) ? link.teams : undefined
  const reviewers = review.reviewers.map((one) => {
    const decision = decidedBy(review, one)
    const entry = activeTeam === undefined ? review.notified?.[one.email] : noticeEntryFor(review, activeTeam, one.email, generationOf(review, one.email))
    const chat = review.chat?.[one.email]
    const notified = mayAsk ? notifiedView(entry) : undefined
    const boundUid = reviewerBinding(link, one, bindings)?.srujaUid
    const teamsEntry = activeTeams && boundUid
      ? review.teamsNotifiedByKey?.[teamsNoticeHistoryKey({
          tenantId: activeTeams.tenantId,
          installationId: activeTeams.installationId,
          installationGeneration: activeTeams.installationGeneration,
          assignmentGeneration: teamsGenerationOf(review, one.email),
          recipientUid: boundUid,
        })]
      : undefined
    const teamsNotified = mayAsk ? teamsNotifiedView(teamsEntry, now) : undefined
    return {
      by: one.email,
      // A reviewer who lost access stays on the review, and is shown as unable to decide.
      ...(mayAsk ? { canOpen: one.uid === undefined ? mayReadAddress(link, one.email) : mayRead(link, one.uid) } : {}),
      ...(mayAsk && chat && chat.generation === generationOf(review, one.email)
        ? { chatNotified: { state: chat.state, at: chat.at } } : {}),
      ...(notified === undefined ? {} : { notified }),
      ...(teamsNotified === undefined ? {} : { teamsNotified }),
      decision: decision ? visible(decision) : null,
    }
  })
  const self = reviewerFor(review, person)
  const notice = activeTeam && self && self.email === person.email.toLowerCase() && !self.uid
    ? noticeEntryFor(review, activeTeam, self.email, generationOf(review, self.email)) : undefined
  const grant = notice && review.slackGrants?.[notice.claimId]
  const chat = self && !self.uid && self.email === person.email.toLowerCase() ? review.chat?.[self.email] : undefined
  const mine = review.decisions.findLast((one) => one.uid === person.uid)
  return {
    version: review.version,
    ...(chat?.state === 'sent' && chat.uid === person.uid && link.access?.revision && mayReadAddress(link, self!.email) &&
      chat.generation === generationOf(review, self!.email) && chat.owner === link.ownerUid && chat.epoch === (link.ownershipEpoch ?? 0)
      ? { chatRevision: link.access.revision, chatActions: chat.revision === link.access.revision && !!chat.grant && chat.grant.until > now.getTime() } : {}),
    ...(notice?.recipient && notice.state === 'sent' && notice.slackId === link.slack?.id && link.access?.revision
      ? { slackActions: !!grant && grant.uid === person.uid && grant.until > now.getTime() && grant.revision === link.access.revision } : {}),
    ...(review.comments?.length ? { comments: review.comments.map(({ by, at, text, chat }) => ({ by, at, text, ...(chat ? { chat } : {}) })) } : {}),
    inHistory: kept.has(review.version),
    askedBy: review.asked.by,
    askedAt: review.asked.at,
    note: review.note,
    publishedBy: review.publishedBy,
    reviewers,
    outcome: outcomeOf(reviewers.map((one) => one.decision?.outcome)),
    decisions: review.decisions.map(visible),
    replaced: (review.replaced ?? []).map(({ by, at, from, to }) => ({ by, at, from, to })),
    mine: mine ? visible(mine) : null,
    // The service refuses a decision on a version whose copy left the history, so the flag says so too.
    canDecide: person.email !== '' && kept.has(review.version) && reviewerFor(review, person) !== undefined && decisionsBy(review, person.uid) < DECISION_LIMIT,
    canReplace: kept.has(review.version) && mayReplaceReviewer(review, link, person, now),
  }
}

/** The newest approved version among reviews given newest first: who approved it, and when the last of them did. Null where none is. */
export function approvedIn(reviews: readonly ReviewView[]): LinkReview['approved'] {
  const approved = reviews.find((one) => one.outcome === 'approved')
  if (!approved) return null
  const approvals = approved.reviewers.flatMap((one) => (one.decision?.outcome === 'approve' ? [one.decision] : []))
  return { version: approved.version, by: approvals.map((one) => one.by), at: approvals.map((one) => one.at).sort().at(-1) ?? approved.askedAt }
}
