import { REVIEWER_LIMIT } from '../io/shareProtocol.ts'
import type { LinkReview, ReviewView } from '../io/linkReview.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { mayHaveBeenSent } from './discussionWords.ts'

export const NOTE_LIMIT = 500
export const REASON_LIMIT = 1000

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' })
/** Names one after another: "Ana, Ben and Cat". */
const namesOf = (names: readonly string[]): string => listFormat.format(names).replace(', and ', ' and ')

/** Which version is approved, by whom and when, and whether the latest one is newer. */
export function approvalWords({ approved, version, reviews }: LinkReview): string {
  if (approved === null) return `No version has been approved yet. The latest is version ${version}.`
  // With the year: a link that is renewed can outlive one.
  const when = new Date(approved.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  const isLatest = approved.version === version
  const said = `Version ${approved.version}${isLatest ? ', the latest,' : ''} was approved by ${namesOf(approved.by)} on ${when}.`
  const isKept = reviews.find((one) => one.version === approved.version)?.inHistory !== false
  return [said, isLatest ? '' : `The latest is version ${version}. It is newer and has not been approved.`, isKept ? '' : `Version ${approved.version} is no longer kept, so it cannot be opened.`].filter(Boolean).join(' ')
}

/** How the review of one version stands, for the person reading it. */
export function outcomeWords(review: ReviewView): string {
  if (review.canDecide && review.mine === null) return 'Waiting for you'
  if (review.outcome === 'approved') return 'Approved'
  if (review.outcome === 'changes') return 'Changes asked for'
  const left = review.reviewers.filter((one) => one.decision === null).length
  return `Waiting for ${left} of ${review.reviewers.length} ${review.reviewers.length === 1 ? 'person' : 'people'}`
}

/** The version the changes of this one are shown since: the last one approved before it, or null where none was. */
export const approvedBefore = (version: number, reviews: readonly ReviewView[]): ReviewView | null =>
  reviews.filter((one) => one.version < version && one.outcome === 'approved').sort((a, b) => b.version - a.version)[0] ?? null

/** The addresses in a text, each once, in lower case. They can stand on lines of their own, or between commas, semicolons or spaces. */
export const addressesIn = (text: string): string[] => [...new Set(text.split(/[\s,;]+/).filter(Boolean).map((one) => one.toLowerCase()))]

/** What is wrong with a request before it is sent, or null. The service still decides who can be named. */
export function requestProblem(addresses: readonly string[], note: string, self: string | undefined): string | null {
  if (addresses.length === 0) return 'Write the email address of at least one person.'
  if (addresses.length > REVIEWER_LIMIT) return `Name up to ${REVIEWER_LIMIT} people. There are ${addresses.length} here.`
  const wrong = addresses.find((one) => !/^[^@]+@[^@]+$/.test(one))
  if (wrong !== undefined) return `“${wrong}” is not an email address.`
  if (self !== undefined && addresses.includes(self.toLowerCase())) return 'You are asking for this review, so you cannot also be a reviewer. Take your own address out.'
  return Array.from(note.trim()).length > NOTE_LIMIT ? `Keep the note to ${NOTE_LIMIT} characters.` : null
}

/** What is wrong with the address that takes the place of a reviewer before it is sent, or null. */
export function replaceProblem(text: string, self: string | undefined): string | null {
  const addresses = addressesIn(text)
  if (addresses.length > 1) return 'Write one email address.'
  if (self !== undefined && addresses[0] === self.toLowerCase()) return 'You cannot put yourself in as a reviewer. Name someone else.'
  return requestProblem(addresses, '', undefined)
}

/** What is wrong with a decision before it is sent, or null. */
export function decisionProblem(outcome: 'approve' | 'changes' | null, reason: string): string | null {
  if (outcome === null) return 'Choose whether you approve this version or ask for changes.'
  if (outcome === 'changes' && reason.trim() === '') return 'Say what needs to change.'
  return Array.from(reason.trim()).length > REASON_LIMIT ? `Keep the reason to ${REASON_LIMIT.toLocaleString('en')} characters.` : null
}

/** What every kind of change is refused for alike, or null. */
function sharedRefusalWords(reason: Refusal): string | null {
  if (mayHaveBeenSent(reason)) return 'There was no clear answer, so this may not have been sent. Choose Check again to see before you send it again.'
  if (reason === 'setup') return 'Reviews are switched off for now. Nothing was sent.'
  if (reason === 'often') return 'That is many changes in a minute. Nothing was sent. Wait a moment, then send it again.'
  return null
}

/** Why a review was not asked for, or may not have been, and what to do next. */
export function requestRefusalWords(reason: Refusal, status?: number): string {
  const shared = sharedRefusalWords(reason)
  if (shared !== null) return shared
  if (reason === 'reviewers') return 'Nobody was asked. Everyone you name must be able to open this link, and the person who published this version cannot review it. Check the addresses. For a restricted link, ask the owner to add missing readers.'
  if (reason === 'review-exists') return 'Someone has already asked for a review of this version. Choose Check again to see it.'
  if (reason === 'none' && status === 409) return 'This version can no longer be reviewed. It is not kept any more, or the link was made again. Nobody was asked.'
  if (reason === 'word' && status === 403) return 'Only the owner and the publishers of this link can ask for a review. Nobody was asked.'
  return shareRefusalReason(reason, 'open')
}

/** Why a reviewer was not replaced, or may not have been, and what to do next. */
export function replaceRefusalWords(reason: Refusal, status?: number): string {
  const shared = sharedRefusalWords(reason)
  if (shared !== null) return shared
  if (reason === 'reviews-full') return 'The reviewers of this version have already been changed as many times as they can be. Nothing was changed. Publish a new version to ask other people.'
  if (reason === 'reviewers') return 'Nothing was changed. The new person must be able to open this link and not be a reviewer already. The person who asked and the person who published this version cannot review it.'
  if (reason === 'none' && status === 409) return 'Nothing was changed. This person has decided or was replaced, or the version is no longer kept. Choose Check again to see.'
  if (reason === 'word' && status === 403) return 'You can no longer change the reviewers of this version. Nothing was changed.'
  return shareRefusalReason(reason, 'open')
}

/** Why a decision was not recorded, or may not have been, and what to do next. */
export function decisionRefusalWords(reason: Refusal, status?: number): string {
  const shared = sharedRefusalWords(reason)
  if (shared !== null) return shared
  if (reason === 'reviews-full') return 'You have already decided on this version as many times as you can. Nothing was recorded, and your last decision stands.'
  if (reason === 'none' && status === 409) return 'This version is no longer kept, or the link was made again, so nothing was recorded.'
  if (reason === 'word' && status === 403) return 'You are not one of the people who can review this version. Nothing was recorded.'
  return shareRefusalReason(reason, 'open')
}

/** Why what waits for this person could not be read. A person with no Workspace has nothing to wait for them. */
export const queueRefusalWords = (reason: Refusal): string =>
  reason === 'word' ? 'Your sign-in is too old to show this. Sign in again.' : 'What waits for your review could not be read just now.'
