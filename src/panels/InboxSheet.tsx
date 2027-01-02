import { useState } from 'react'
import { collaborationInbox } from '../io/collaborationInbox.ts'
import type { InboxEntry } from '../io/collaborationInbox.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { CommentTime } from './CommentTime.tsx'
import { Dialog } from './Dialog.tsx'
import { refreshNotices } from './followNotices.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { useInboxReviews } from './useLinkReview.ts'
import { openInboxReview } from './versionReviewOpen.ts'
import { queueRefusalWords } from './versionReviewWords.ts'
import './inbox.css'

const NOTICES_REFUSED = 'The discussions could not be read just now.'

/**
 * The inbox: what waits for the signed-in account in one list, newest first — versions to decide on and discussions with
 * a question or a reply. A review row opens the exact version, one at a time; a notice row opens its thread and clears
 * the notice only once the read went through. A question row says an answer is still owed. Once a thread was read, its
 * notice leaves the list like any read one — the service stops holding it then — until a newer reply brings it back.
 * Someone with no Workspace is shown no reviews part at all, like in the Library.
 */
export function InboxSheet() {
  const [openingKey, setOpeningKey] = useState<string | null>(null)
  const notices = useNotices((state) => state.notices)
  const read = useNotices((state) => state.read)
  const refusal = useNotices((state) => state.refusal)
  const shownAt = useNotices((state) => state.shownAt)
  const reviews = useInboxReviews()
  const entries = collaborationInbox(reviews.heard?.waiting ?? [], notices, read)
  const reviewsMissing = reviews.refusal !== null && reviews.refusal !== 'team'
  const answered = reviews.status !== 'loading' && (reviews.refusal === null || reviews.refusal === 'team') && refusal === null
  return (
    <Dialog title="Inbox" onClose={() => useUi.getState().setInbox(false)}>
      {entries.length > 0 && (
        <ul className="inbox__list">
          {entries.map((entry) => <li key={entry.key}><InboxRow entry={entry} now={shownAt} opening={openingKey !== null} onOpen={openEntry} setOpening={setOpeningKey} /></li>)}
        </ul>
      )}
      {entries.length === 0 && reviews.status === 'loading' && <p className="inbox__state" role="status">Looking…</p>}
      {entries.length === 0 && answered && <p className="inbox__state" role="status">Nothing waits for you.</p>}
      {reviewsMissing && (
        <p className="inbox__state is-warning" role="status">
          {reviews.refusal !== null && queueRefusalWords(reviews.refusal)}
          {reviews.refusal === 'word'
            ? <SignInButtons then={reviews.refresh} />
            : <button type="button" className="button" aria-label="Try reviews again" onClick={reviews.refresh}>Try again</button>}
        </p>
      )}
      {refusal !== null && (
        <p className="inbox__state is-warning" role="status">
          {refusal === 'word' ? 'Your sign-in is too old to show the discussions. Sign in again.' : NOTICES_REFUSED}
          {refusal === 'word'
            ? <SignInButtons then={refreshNotices} />
            : <button type="button" className="button" aria-label="Try discussions again" onClick={() => refreshNotices()}>Try again</button>}
        </p>
      )}
    </Dialog>
  )
}

function openEntry(entry: InboxEntry, setOpening: (key: string | null) => void): void {
  if (entry.kind !== 'review') return
  setOpening(entry.key)
  void openInboxReview(entry.review).finally(() => setOpening(null))
}

function InboxRow({ entry, now, opening, onOpen, setOpening }: { entry: InboxEntry; now: number; opening: boolean; onOpen: (entry: InboxEntry, setOpening: (key: string | null) => void) => void; setOpening: (key: string | null) => void }) {
  if (entry.kind === 'review') {
    const one = entry.review
    return (
      <button
        type="button"
        className="inbox__row"
        aria-disabled={opening}
        aria-label={opening ? `Opening version ${one.version}…` : undefined}
        onClick={() => {
          if (!opening) onOpen(entry, setOpening)
        }}
      >
        <span className="inbox__kind">Review</span>
        <span className="inbox__what"><strong>{one.title || one.id}</strong>, version {one.version}</span>
        <span className="inbox__place">Asked by {one.askedBy} · <CommentTime at={one.askedAt} /></span>
        {one.note !== '' && <span className="inbox__note">{one.note}</span>}
      </button>
    )
  }
  const one = entry.notice
  return (
    <button
      type="button"
      className="inbox__row"
      onClick={() => {
        useUi.getState().setInbox(false)
        useUi.getState().setDiscussion(true, { share: one.link, title: one.title, thread: one.thread })
      }}
    >
      {entry.unread && <span className="inbox__unread" role="img" aria-label="Unread" />}
      <span className="inbox__kind">{one.kind === 'reply' ? 'Reply' : 'Question'}</span>
      <span className="inbox__what"><strong>{one.title}</strong> · {one.words}</span>
      <span className="inbox__place">{one.by} {one.kind === 'reply' ? 'replied' : 'asked a question'} · <CommentTime at={one.at} relative now={now} /></span>
      {entry.actionable && <span className="inbox__tag">Waiting for your answer</span>}
    </button>
  )
}