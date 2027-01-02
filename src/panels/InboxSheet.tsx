import { useState } from 'react'
import { collaborationInbox } from '../io/collaborationInbox.ts'
import type { InboxEntry } from '../io/collaborationInbox.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { CommentTime } from './CommentTime.tsx'
import type { HistoryEntry } from './discussionHistory.ts'
import { readHistory } from './discussionHistory.ts'
import { Dialog } from './Dialog.tsx'
import { refreshNotices } from './followNotices.ts'
import { NoticeRow } from './NoticeRow.tsx'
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
 * notice leaves the list like any read one — the service stops holding it then — until a newer reply brings it back, to
 * the waiting rows alone and not also under recently read.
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
  const recent = readHistory().filter((one) => !entries.some((entry) => entry.kind === 'notice' && entry.notice.link === one.link && entry.notice.thread === one.thread))
  return (
    <Dialog title="Inbox" onClose={() => useUi.getState().setInbox(false)}>
      {entries.length > 0 && (
        <ul className="inbox__list">
          {entries.map((entry) => <li key={entry.key}><InboxRow entry={entry} now={shownAt} reviewAt={reviews.at} opening={openingKey !== null} onOpen={openEntry} setOpening={setOpeningKey} /></li>)}
        </ul>
      )}
      {entries.length === 0 && reviews.status === 'loading' && <p className="inbox__state" role="status">Looking…</p>}
      {entries.length === 0 && answered && <p className="inbox__state" role="status">Nothing waits for you.</p>}
      {recent.length > 0 && (
        <section className="inbox__recent" aria-labelledby="inbox-recent">
          <h3 id="inbox-recent" className="help__heading">Recently read</h3>
          <ul className="inbox__list">
            {recent.map((one) => <li key={`${one.link}:${one.thread}`}><RecentRow entry={one} now={shownAt} /></li>)}
          </ul>
        </section>
      )}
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

/** A discussion that was already read, so the person can go back to it: nothing here is unread, and reopening re-checks access at the thread itself. */
function RecentRow({ entry, now }: { entry: HistoryEntry; now: number }) {
  return (
    <button
      type="button"
      className="waiting-discussions__row"
      onClick={() => {
        useUi.getState().setInbox(false)
        useUi.getState().setDiscussion(true, { share: entry.link, title: entry.title, thread: entry.thread })
      }}
    >
      <span><strong>{entry.title}</strong> · {entry.words}</span>
      <span className="waiting-discussions__place">
        {now === 0 ? <CommentTime at={entry.at} /> : <CommentTime at={entry.at} relative now={now} />} · {entry.messages} {entry.messages === 1 ? 'message' : 'messages'}
      </span>
    </button>
  )
}

function InboxRow({ entry, now, reviewAt, opening, onOpen, setOpening }: { entry: InboxEntry; now: number; reviewAt?: number; opening: boolean; onOpen: (entry: InboxEntry, setOpening: (key: string | null) => void) => void; setOpening: (key: string | null) => void }) {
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
        <span className="inbox__place">Asked by {one.askedBy} · {!reviewAt ? <CommentTime at={one.askedAt} /> : <CommentTime at={one.askedAt} relative now={reviewAt} />}</span>
        {one.note !== '' && <span className="inbox__note">{one.note}</span>}
      </button>
    )
  }
  const one = entry.notice
  return (
    <NoticeRow
      notice={one}
      now={now}
      marks={{ unread: entry.unread, actionable: entry.actionable }}
      onOpen={(one) => {
        useUi.getState().setInbox(false)
        useUi.getState().setDiscussion(true, { share: one.link, title: one.title, thread: one.thread })
      }}
    />
  )
}