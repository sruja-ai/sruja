import type { FeedbackThread } from '../io/linkFeedback.ts'
import { useDiagram } from '../state/store.ts'
import { CommentTime } from './CommentTime.tsx'
import { DiscussionReply } from './DiscussionReply.tsx'
import { discussionDraft, replyPlace } from './discussionDrafts.ts'
import { DiscussionResolve } from './DiscussionResolve.tsx'
import { openThreadPlace } from './discussionOpen.ts'
import { openWords, placeOf } from './discussionWords.ts'

type Props = {
  share: string
  thread: FeedbackThread
  onAnswer: () => void
  onMoved: (resolved: boolean) => void
  /** Called when the reply form of a resolved thread closes, since that thread then leaves the open ones. */
  onLateReplyClosed: (wasSent: boolean) => void
}

/** One thread of the discussion of a team link: what it is about, what was said, and who last resolved or reopened it. */
export function DiscussionThread({ share, thread, onAnswer, onMoved, onLateReplyClosed }: Props) {
  const packs = useDiagram((state) => state.packs)
  const hasDraft = discussionDraft(replyPlace(share, thread.id)) !== ''
  return (
    <li className="discussion__thread">
      <h3 className="discussion__about">{thread.words}</h3>
      <p className="discussion__place">{placeOf(thread, packs)}</p>
      <div className="discussion__buttons">
        {thread.inHistory && (
          <button type="button" className="button" aria-label={`${openWords(thread)}: ${thread.words}`} onClick={() => void openThreadPlace(share, thread)}>
            {openWords(thread)}
          </button>
        )}
        {thread.canResolve && <DiscussionResolve share={share} thread={thread} onAnswer={onAnswer} onMoved={onMoved} />}
      </div>
      <ol className="discussion__messages">
        {thread.messages.map((message, at) => (
          <li key={at}>
            <span className="comments__meta">
              <span className="comments__author">{message.by}</span>
              <CommentTime at={message.at} />
            </span>
            <p className="comments__words">{message.text}</p>
          </li>
        ))}
      </ol>
      {thread.changed && (
        <p className="discussion__place">
          {thread.resolved ? 'Resolved' : 'Reopened'} by {thread.changed.by}, <CommentTime at={thread.changed.at} />
        </p>
      )}
      {thread.resolved && hasDraft && <p className="share__note is-warning" role="status">This thread has been resolved. You can still send your reply.</p>}
      {(!thread.resolved || hasDraft) && <DiscussionReply share={share} thread={thread} onClosed={(wasSent) => thread.resolved && onLateReplyClosed(wasSent)} />}
    </li>
  )
}
