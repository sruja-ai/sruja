import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { CommentTime } from './CommentTime.tsx'
import './waiting-discussions.css'

/** The discussions with a question or a reply for this person, at the head of the Library. Draws nothing when none waits. */
export function WaitingDiscussions() {
  const notices = useNotices((state) => state.notices)
  if (notices.length === 0) return null
  return (
    <section className="library__section" aria-labelledby="library-waiting-discussions">
      <h3 id="library-waiting-discussions" className="help__heading">Discussions waiting for you</h3>
      <ul className="waiting-discussions">
        {notices.map((notice) => <NoticeRow key={notice.thread} notice={notice} />)}
      </ul>
    </section>
  )
}

function NoticeRow({ notice: { link, title, thread, kind, words, by, at } }: { notice: Notice }) {
  return (
    <li>
      <button type="button" className="waiting-discussions__row" onClick={() => useUi.getState().setDiscussion(true, { share: link, title, thread })}>
        <span>{by} {kind === 'reply' ? 'replied' : 'asked a question'} about <strong>{words}</strong></span>
        <span className="waiting-discussions__place">{title} · <CommentTime at={at} /></span>
      </button>
    </li>
  )
}
