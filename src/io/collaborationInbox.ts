/*
 * One inbox for the signed-in account's collaboration: versions that wait for their review decision, and discussions
 * that wait for them. Pure combining of queues the caller already asked the share service for; it fetches nothing,
 * keeps no state and never touches storage, so the same list is rebuildable at any moment from the same queues.
 */

import type { Notice } from './linkNotices.ts'
import type { WaitingReview } from './linkReview.ts'

/**
 * One item of the inbox. `key` is stable and kind-specific, so a review and a notice that name the very same id never
 * share one: `review:<link>:<version>` and `notice:<link>:<thread>`. `at` is the item's newest activity, which orders
 * the list. The original queue record is kept whole, so `review` still names the exact version to open and `notice`
 * still names the exact thread.
 */
export type InboxEntry =
  | { kind: 'review'; key: string; at: string; actionable: true; review: WaitingReview }
  | { kind: 'notice'; key: string; at: string; unread: boolean; actionable: boolean; notice: Notice }

/**
 * A waiting review is always actionable, since sitting on the queue means a decision of theirs is still owed, and the
 * review queue carries no read status anywhere, so review entries have no `unread` at all rather than a guessed one. A
 * notice is unread while it holds more messages than the person was last shown, and actionable while it is a question
 * that still waits for their answer; a reply in a thread they wrote in is news, not a request. Reading never settles
 * either: only a recorded decision or a thread marked as read does, and this function records neither.
 */

/** Milliseconds since 1970. A stamp that cannot be read counts as the oldest, so bad data sinks instead of poisoning the sort. */
const activity = (at: string) => {
  const moment = Date.parse(at)
  return Number.isNaN(moment) ? Number.NEGATIVE_INFINITY : moment
}

/** How far the item has moved since it was raised: a newer version of the link, or a longer thread. */
const progress = (entry: InboxEntry) => (entry.kind === 'review' ? entry.review.latestVersion : entry.notice.messages)

/** Whether `one` should stand in the place of `than`: newer activity first, then the further progress on a tie. */
const isNewer = (one: InboxEntry, than: InboxEntry) => {
  const a = activity(one.at)
  const b = activity(than.at)
  return a === b ? progress(one) > progress(than) : a > b
}

/**
 * Newest activity first; entries tied on activity (or both carrying an unreadable stamp) order by key. The key compares
 * by code point rather than `localeCompare`, so the order stays the same wherever the list is built.
 */
const newestFirst = (a: InboxEntry, b: InboxEntry) => activity(b.at) - activity(a.at) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/**
 * Combines the current account's waiting reviews and discussion notices into one list, newest activity first.
 *
 * The caller hands in only queues of the signed-in account. This function never sees accounts, so queues of two
 * accounts handed in together would silently merge into one list that belongs to neither; scoping the queues, and
 * clearing them on sign-out or account switching, stays the caller's duty on purpose.
 *
 * Reviews dedupe on link and version, notices on link and thread, keeping the entry with the newest activity, so a
 * stale repeat of the same request, or a question later answered in one thread, appears once. `WaitingReview` carries
 * no `linkMadeAt` (the review service records it, but the queue does not return it), so review keys cannot tell a link
 * id reused by a later link apart the way review requests can; dedupe trusts the queue not to reuse an id. Equal
 * activity keeps the review with the newer `latestVersion` or the notice with the more messages; beyond that, the
 * first handed in stays.
 */
export function collaborationInbox(
  waiting: readonly WaitingReview[],
  notices: readonly Notice[],
  read: ReadonlyMap<string, number> = new Map(),
): InboxEntry[] {
  const kept = new Map<string, InboxEntry>()
  const keep = (entry: InboxEntry) => {
    const held = kept.get(entry.key)
    if (!held || isNewer(entry, held)) kept.set(entry.key, entry)
  }
  for (const one of waiting) {
    keep({ kind: 'review', key: `review:${one.id}:${one.version}`, at: one.askedAt, actionable: true, review: one })
  }
  for (const one of notices) {
    keep({
      kind: 'notice',
      key: `notice:${one.link}:${one.thread}`,
      at: one.at,
      unread: one.messages > (read.get(one.thread) ?? 0),
      actionable: one.kind === 'question',
      notice: one,
    })
  }
  return [...kept.values()].sort(newestFirst)
}
