import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { CommentTime } from './CommentTime.tsx'
import './for-you.css'

/** The discussions with a question or a reply for this person, at the head of the Library. Draws nothing when none waits. */
export function ForYou() {
  const notices = useNotices((state) => state.notices)
  if (notices.length === 0) return null
  return (
    <section className="library__section" aria-labelledby="library-for-you">
      <h3 id="library-for-you" className="help__heading">For you</h3>
      <ul className="for-you">
        {notices.map((notice) => <NoticeRow key={notice.thread} notice={notice} />)}
      </ul>
    </section>
  )
}

function NoticeRow({ notice: { link, title, thread, kind, words, by, at } }: { notice: Notice }) {
  return (
    <li>
      <button type="button" className="for-you__row" onClick={() => useUi.getState().setDiscussion(true, { share: link, title, thread })}>
        <span>{by} {kind === 'reply' ? 'replied' : 'asked a question'} about <strong>{words}</strong></span>
        <span className="for-you__place">{title} · <CommentTime at={at} /></span>
      </button>
    </li>
  )
}
