import { REVIEWER_LIMIT } from '../../src/io/shareProtocol.ts'
import type { ReviewOutcome, ReviewRequest } from '../../src/io/linkReview.ts'
import { isAddress, mayReadAddress, type Person } from './accessRules.ts'
import { cleanText, hasVisibleCharacter } from './feedbackRules.ts'
import type { ShareRecord } from './records.ts'

/*
 * The rules of a review that need no store: what a request must look like, who may be named a reviewer, and how the
 * decisions on a version add up. `reviewRecords.ts` runs them inside the transaction that read the link as it is.
 */

/** How many decisions one reviewer can make on one version. A later one is refused: nothing decided is dropped, and nobody can use up what another reviewer needs. */
export const DECISION_LIMIT = 10
/** How many times the reviewers of one version can be changed. Each change is kept, so a later one is refused. */
export const REPLACE_LIMIT = 20
const REASON_LIMIT = 1000
const NOTE_LIMIT = 500

const emailOf = (text: string): string => text.trim().toLowerCase()
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The trimmed text, and whether it is within `limit` characters. A text of only spaces and format characters is ''. */
function words(value: unknown, limit: number): string | null {
  if (value === undefined) return ''
  if (typeof value !== 'string' || !cleanText(value)) return null
  const text = hasVisibleCharacter(value) ? value.trim() : ''
  return Array.from(text).length <= limit ? text : null
}

/** Reads one change to the reviews of a link, or the reason it cannot be read. */
export function readReview(value: unknown): ReviewRequest | 'reviewers' | 'feedback-message' | 'word' {
  if (!isRecord(value)) return 'word'
  const { action, version, linkMadeAt } = value
  if (typeof linkMadeAt !== 'string' || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return 'word'
  if (action === 'chat-actions' && typeof value.enable === 'boolean' && typeof value.revision === 'string') {
    return { action, version, linkMadeAt, enable: value.enable, revision: value.revision }
  }
  if (action === 'slack-actions' && typeof value.enable === 'boolean') return { action, version, linkMadeAt, enable: value.enable }
  if (action === 'approve' || action === 'changes') {
    const reason = words(value.reason, REASON_LIMIT)
    // Asking for changes says what they are; approving need not.
    if (reason === null || (action === 'changes' && reason === '')) return 'feedback-message'
    return { action, linkMadeAt, version, reason }
  }
  if (action === 'replace') {
    const { reviewer, by } = value
    return typeof reviewer === 'string' && typeof by === 'string' ? { action, linkMadeAt, version, reviewer: emailOf(reviewer), by } : 'reviewers'
  }
  if (action !== 'request' || !Array.isArray(value.reviewers)) return 'word'
  const note = words(value.note, NOTE_LIMIT)
  if (note === null) return 'feedback-message'
  const { reviewers } = value
  if (reviewers.length === 0 || reviewers.length > REVIEWER_LIMIT * 2 || !reviewers.every((one) => typeof one === 'string')) return 'reviewers'
  return { action, linkMadeAt, version, ...(typeof value.grantRevision === 'string' ? { grantRevision: value.grantRevision } : {}), reviewers: reviewers as string[], ...(note === '' ? {} : { note }) }
}

/**
 * The reviewers a request may name, each at most once: addresses that can open the link, other than the person asking
 * and the person who published the version, who cannot count as its independent reviewers. `'reviewers'` when one of
 * them cannot, or when none is left.
 */
export function reviewersOf(link: ShareRecord, person: Person, publishedBy: string, addresses: readonly string[]): { email: string }[] | 'reviewers' {
  const self = emailOf(person.email)
  const publisher = emailOf(publishedBy)
  const emails = [...new Set(addresses.map(emailOf))]
  if (emails.length === 0 || emails.length > REVIEWER_LIMIT) return 'reviewers'
  if (emails.some((email) => !isAddress(email) || email === self || email === publisher || !mayReadAddress(link, email))) return 'reviewers'
  return emails.map((email) => ({ email }))
}

/** How the review of a version stands: a change request blocks it, and every reviewer must approve for it to be approved. */
export function outcomeOf(standing: readonly (ReviewOutcome | undefined)[]): 'approved' | 'changes' | 'waiting' {
  if (standing.some((one) => one === 'changes')) return 'changes'
  return standing.length > 0 && standing.every((one) => one === 'approve') ? 'approved' : 'waiting'
}
