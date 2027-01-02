import { useState } from 'react'
import { ThreadFollowUp } from './ThreadFollowUp.tsx'
import { sendDiscussionChange } from './discussionSends.ts'
import { stateRefusalWords } from './discussionWords.ts'
import type { Ref } from 'react'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { useDiagram } from '../state/store.ts'
import { CommentTime } from './CommentTime.tsx'
import { DiscussionReply } from './DiscussionReply.tsx'
import { discussionDraft, replyPlace } from './discussionDrafts.ts'
import { DiscussionResolve } from './DiscussionResolve.tsx'
import { openWords, placeOf } from './discussionWords.ts'

type Props = {
  canComment?: boolean
  share: string
  thread: FeedbackThread
  onAnswer: () => void
  onMoved: (resolved: boolean) => void
  onOpenPlace: (thread: FeedbackThread) => void
  /** The thread whose version is being opened, or null. */
  openingId: string | null
  /** Called when the reply form of a resolved thread closes, since that thread then leaves the open ones. */
  onLateReplyClosed: (wasSent: boolean) => void
  /** Given to the thread the person asked to see, so that it can be brought into view. */
  itemRef?: Ref<HTMLLIElement>
}

/** One thread of the discussion of a team link: what it is about, what was said, and who last resolved or reopened it. */
export function DiscussionThread({ canComment = true, share, thread, onAnswer, onMoved, onOpenPlace, openingId, onLateReplyClosed, itemRef }: Props) {
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const packs = useDiagram((state) => state.packs)
  const hasDraft = discussionDraft(replyPlace(share, thread.id)) !== ''
  const isOpening = openingId === thread.id
  return (
    <li ref={itemRef} tabIndex={itemRef ? -1 : undefined} className={itemRef ? 'discussion__thread is-chosen' : 'discussion__thread'}>
      <h3 className="discussion__about">{thread.words}</h3>
      <p className="discussion__place">{placeOf(thread, packs)}</p>
      <div className="discussion__buttons">
        {thread.inHistory && (
          <button type="button" className="button" aria-label={isOpening ? undefined : `${openWords(thread)}: ${thread.words}`} aria-disabled={openingId !== null} onClick={() => onOpenPlace(thread)}>
            {isOpening ? `Opening version ${thread.version}…` : openWords(thread)}
          </button>
        )}
        {canComment && thread.canResolve && <DiscussionResolve share={share} thread={thread} onAnswer={onAnswer} onMoved={onMoved} />}
      </div>
      <ThreadFollowUp thread={thread} writable={canComment} busy={saving} send={async request => {
        if (saving) return
        setSaving(true)
        setProblem('')
        try {
          const reply = await sendDiscussionChange(share, request)
          if (!reply) setProblem('Sign in again to change this.')
          else if (!reply.ok) setProblem(reply.status === 409 ? 'The version or thread changed. Check the latest follow-up.' : stateRefusalWords(reply.reason, reply.status))
          else if (request.action === 'verify') onMoved(true)
        } catch {
          setProblem('Could not confirm this change. Check again before retrying.')
        } finally {
          setSaving(false)
          onAnswer()
        }
      }} />
      {problem && <p className="share__note is-warning" role="alert">{problem}</p>}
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
      {canComment && thread.resolved && hasDraft && <p className="share__note is-warning" role="status">This thread has been resolved. You can still send your reply.</p>}
      {canComment && (!thread.resolved || hasDraft) && <DiscussionReply share={share} thread={thread} onClosed={(wasSent) => thread.resolved && onLateReplyClosed(wasSent)} />}
    </li>
  )
}
