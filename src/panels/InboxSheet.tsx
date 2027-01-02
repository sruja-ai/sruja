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
 * a question or a reply. A review row opens the exact version; a notice row opens its thread and clears the notice only
 * once the read went through. Read-but-unanswered questions stay, marked, until they are answered.
 */
export function InboxSheet() {
  const notices = useNotices((state) => state.notices)
  const read = useNotices((state) => state.read)
  const refusal = useNotices((state) => state.refusal)
  const reviews = useInboxReviews()
  const entries = collaborationInbox(reviews.heard?.waiting ?? [], notices, read)
  const answered = reviews.status !== 'loading' && reviews.refusal === null && refusal === null
  return (
    <Dialog title="Inbox" onClose={() => useUi.getState().setInbox(false)}>
      {entries.length > 0 && (
        <ul className="inbox__list">
          {entries.map((entry) => <li key={entry.key}><InboxRow entry={entry} /></li>)}
        </ul>
      )}
      {entries.length === 0 && reviews.status === 'loading' && <p className="inbox__state" role="status">Looking…</p>}
      {entries.length === 0 && answered && <p className="inbox__state" role="status">Nothing waits for you.</p>}
      {reviews.refusal !== null && (
        <p className="inbox__state is-warning" role="status">
          {queueRefusalWords(reviews.refusal)}
          <button type="button" className="button" aria-label="Try reviews again" onClick={reviews.refresh}>Try again</button>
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

function InboxRow({ entry }: { entry: InboxEntry }) {
  if (entry.kind === 'review') {
    const one = entry.review
    return (
      <button type="button" className="inbox__row" onClick={() => void openInboxReview(one)}>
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
      <span className="inbox__place">{one.by} {one.kind === 'reply' ? 'replied' : 'asked a question'} · <CommentTime at={one.at} /></span>
      {entry.actionable && <span className="inbox__tag">Waiting for your answer</span>}
    </button>
  )
}