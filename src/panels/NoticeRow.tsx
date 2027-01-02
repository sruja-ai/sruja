import type { Notice } from '../io/linkNotices.ts'
import { CommentTime } from './CommentTime.tsx'

/**
 * One discussion that waits: who wrote, whether they asked or replied, and the words that triggered it — falling back to
 * the place the question was asked about where no words were kept — with the diagram, the block and how long ago beside
 * it. The marks say how the inbox sees the row; without them every row shown is unread and a question, as in the Library.
 */
export function NoticeRow({ notice, now, marks, onOpen }: {
  notice: Notice
  /** The moment the list holding this notice was heard, so the age is said by one clock. Left out for the exact time. */
  now?: number
  marks?: { unread: boolean; actionable: boolean }
  onOpen: (notice: Notice) => void
}) {
  const { title, kind, words, preview, by, at } = notice
  return (
    <button type="button" className="waiting-discussions__row" onClick={() => onOpen(notice)}>
      {marks?.unread && <span className="notice-row__unread" role="img" aria-label="Unread" />}
      <span className={preview === undefined ? undefined : 'waiting-discussions__preview'}>
        {by} {kind === 'reply' ? 'replied' : 'asked a question'}{preview === undefined ? ' about' : ':'} <strong>{preview ?? words}</strong>
      </span>
      <span className="waiting-discussions__place">
        {title}
        {preview === undefined ? '' : <> · {words}</>}
        {' · '}
        {now === undefined ? <CommentTime at={at} /> : <CommentTime at={at} relative now={now} />}
      </span>
      {marks?.actionable && <span className="notice-row__tag">Waiting for your answer</span>}
    </button>
  )
}
