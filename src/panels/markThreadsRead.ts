import { sendNoticesRead } from '../io/discussionNotices.ts'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { NOTICE_LIMIT } from '../io/linkNotices.ts'
import { withToken } from '../io/withToken.ts'
import { recordReadThreads } from './discussionHistory.ts'
import { useNotices } from '../state/notices.ts'

/*
 * Marks as read the discussions a person was just shown, where they were waiting. Only the discussion sheet loads this, so
 * that a blank canvas never asks for it nor for the read history it keeps: the notices list forgets a thread once it is
 * read, and the history remembers where the person was, ids alone.
 */

/** The threads being marked now, so that one shown again meanwhile is not sent twice. */
const sending = new Set<string>()

/**
 * Marks the threads that were just shown as read, where they were waiting. A reply newer than the messages shown stays. One
 * that could not be marked keeps waiting, and is tried again when it is next shown.
 */
export async function markThreadsRead(shown: readonly FeedbackThread[]): Promise<void> {
  const waiting = new Map(useNotices.getState().notices.map((one) => [one.thread, one.messages]))
  const threads = shown
    .filter((one) => (waiting.get(one.id) ?? Infinity) <= one.messages.length && !sending.has(one.id))
    .slice(0, NOTICE_LIMIT)
    .map((one) => ({ id: one.id, messages: one.messages.length }))
  if (threads.length === 0) return
  const owner = ownerOf(firebaseAuth().current())
  for (const { id } of threads) sending.add(id)
  try {
    const reply = await withToken(async (token) => (ownerOf(firebaseAuth().current()) === owner ? await sendNoticesRead({ threads }, token) : null))
    if (reply?.ok && ownerOf(firebaseAuth().current()) === owner) {
      // The service forgets a notice once it is read; the history keeps where the person just was, ids alone.
      const told = new Map(useNotices.getState().notices.map((one) => [one.thread, one]))
      recordReadThreads(threads.flatMap(({ id, messages }) => {
        const one = told.get(id)
        return one === undefined ? [] : [{ link: one.link, thread: one.thread, title: one.title, words: one.words, at: one.at, messages }]
      }))
      useNotices.getState().markRead(threads)
    }
  } finally {
    for (const { id } of threads) sending.delete(id)
  }
}
