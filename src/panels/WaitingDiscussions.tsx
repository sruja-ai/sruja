import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { NoticeRow } from './NoticeRow.tsx'
import './waiting-discussions.css'

/** The discussions with a question or a reply for this person, at the head of the Library. Draws nothing when none waits. */
export function WaitingDiscussions() {
  const notices = useNotices((state) => state.notices)
  const shownAt = useNotices((state) => state.shownAt)
  if (notices.length === 0) return null
  return (
    <section className="library__section" aria-labelledby="library-waiting-discussions">
      <h3 id="library-waiting-discussions" className="help__heading">Discussions waiting for you</h3>
      <ul className="waiting-discussions">
        {notices.map((notice) => (
          <li key={notice.thread}>
            <NoticeRow
              notice={notice}
              now={shownAt === 0 ? undefined : shownAt}
              onOpen={(one) => useUi.getState().setDiscussion(true, { share: one.link, title: one.title, thread: one.thread })}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
