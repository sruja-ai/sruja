/*
 * The review of one published version of a team link: what the app asks the share service for, and what the service
 * answers. Types only, so the service's image needs nothing else from this folder.
 */

export type ReviewOutcome = 'approve' | 'changes'

/**
 * `linkMadeAt` is copied from the review state of the link, so a request written for one link cannot reach a later link
 * made under the same id. A decision always names the version it is about: it can never land on a newer one.
 */
export type ReviewRequest =
  | { action: 'chat-actions'; revision: string; linkMadeAt: string; version: number; enable: boolean }
  | { action: 'slack-actions'; linkMadeAt: string; version: number; enable: boolean }
  | { action: 'request'; linkMadeAt: string; version: number; reviewers: string[]; grantRevision?: string; note?: string }
  | { action: ReviewOutcome; linkMadeAt: string; version: number; reason: string }
  /** Puts the address `by` in the place of `reviewer`, who has not decided yet. */
  | { action: 'replace'; linkMadeAt: string; version: number; reviewer: string; by: string }

/** One decision on a version: who, when, what they decided and why. Kept for as long as the link is. */
export type ReviewDecision = { by: string; at: string; outcome: ReviewOutcome; reason: string }

/** One reviewer put in the place of another: who did it, when, and the two addresses. Kept for as long as the link is. */
export type ReviewerReplacement = { by: string; at: string; from: string; to: string }

export type ReviewerView = {
  by: string
  /** Whether they can still open the link, so can still decide. Told only to people who may ask for a review. A named reviewer who lost access is not dropped. */
  canOpen?: boolean
  /** Whether they were told in Slack for this assignment: sent, on its way, or one Slack did not confirm. Told only to people who may ask for a review. */
  chatAvailable?: boolean
  chatNotified?: ReviewerNotice
  notified?: ReviewerNotice
  /** Whether they were told in Microsoft Teams for this assignment under the active installation. Told only to people who may ask for a review. */
  teamsNotified?: ReviewerNotice
  /** Their standing decision, or null until they have made one. */
  decision: ReviewDecision | null
}

/** What became of a private Slack notice to a reviewer. */
export type ReviewerNotice = { state: 'sent' | 'sending' | 'uncertain'; at: string }

/** One version a publisher asked to have reviewed, and how its review stands. */
export type ReviewView = {
  chatRevision?: string
  chatActions?: boolean
  slackActions?: boolean
  comments?: { chat?: true; by: string; at: string; text: string }[]
  version: number
  /** Whether the version can still be opened. One that left the history keeps its decisions and loses its diagram. */
  inHistory: boolean
  askedBy: string
  askedAt: string
  note: string
  /** The address that published the version. That person cannot count as its reviewer. */
  publishedBy: string
  reviewers: ReviewerView[]
  /** `approved` once every reviewer's standing decision is to approve; `changes` while one asks for changes. */
  outcome: 'approved' | 'changes' | 'waiting'
  /** Every decision, oldest first. A later decision by the same person stands; the earlier ones are kept. */
  decisions: ReviewDecision[]
  /** Every change of a reviewer, oldest first. Every reader is told, so nobody is taken off a review unseen. */
  replaced: ReviewerReplacement[]
  /** The caller's standing decision, or null. */
  mine: ReviewDecision | null
  /** Whether the caller may decide on this version now: a named reviewer who is neither the person who asked nor the publisher of the version, with decisions left to make, while the version is still kept. */
  canDecide: boolean
  /** Whether the caller may put someone else in the place of a reviewer who has not decided. */
  canReplace: boolean
}

export type LinkReview = {
  linkMadeAt: string
  /** The newest published version. */
  version: number
  /** Whether the caller may publish now, so may ask for a review. */
  canRequest: boolean
  /** The newest version that every reviewer approved: which one, by whom, and when the last of them did. Null where none is. */
  approved: { version: number; by: string[]; at: string } | null
  /** Every version a review was asked for, newest first. */
  reviews: ReviewView[]
}

export type ReviewReceipt = { version: number; outcome: ReviewView['outcome'] }

/** One version that waits for the caller's decision, on any link of their Workspace. */
export type WaitingReview = Pick<ReviewView, 'version' | 'askedBy' | 'askedAt' | 'note'> & { id: string; title: string; latestVersion: number }

/** What waits for the caller, the newest request first. `more` says the list was cut. */
export type ReviewQueue = { waiting: WaitingReview[]; more: boolean }
