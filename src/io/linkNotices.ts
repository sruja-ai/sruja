/** A question on a link the person owns, or a reply in a thread they wrote in. */
export type NoticeKind = 'question' | 'reply'

/**
 * One discussion that waits for the person. `by` and `at` are of the message they were told of last, and `messages` is
 * how many the thread held with it: 3 is the third message, the question itself being the first. `preview` is that
 * message's words, as one short plain line; an older service answers without it.
 */
export type Notice = {
  link: string
  title: string
  thread: string
  kind: NoticeKind
  words: string
  preview?: string
  by: string
  at: string
  messages: number
}

/** The newest first. */
export type NoticeList = { notices: Notice[] }

/** How many messages of each thread the person has been shown. A reply after those stays unread. */
export type NoticesRead = { threads: { id: string; messages: number }[] }

/** The most threads that wait for one person, and the most one request marks as read. */
export const NOTICE_LIMIT = 50

/** The most code points a notice's preview holds, ellipsis included. */
export const NOTICE_PREVIEW_MAX = 140
