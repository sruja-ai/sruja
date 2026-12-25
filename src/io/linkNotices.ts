/** A question on a link the person owns, or a reply in a thread they wrote in. */
export type NoticeKind = 'question' | 'reply'

/**
 * One discussion that waits for the person. `by` and `at` are of the message they were told of last, and `messages` is
 * how many the thread held with it: 3 is the third message, the question itself being the first.
 */
export type Notice = {
  link: string
  title: string
  thread: string
  kind: NoticeKind
  words: string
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
