import type { FeedbackThread } from '../io/linkFeedback.ts'
import { CommentTime } from './CommentTime.tsx'
import { placeOf } from './discussionWords.ts'

/** One thread of the discussion of a team link: what it is about, what was said, and who last resolved or reopened it. */
export function DiscussionThread({ thread }: { thread: FeedbackThread }) {
  return (
    <li className="discussion__thread">
      <h3 className="discussion__about">{thread.words}</h3>
      <p className="discussion__place">{placeOf(thread)}</p>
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
    </li>
  )
}
