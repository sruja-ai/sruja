import { useRef, useState } from 'react'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'
import { discussionDraft } from './discussionDrafts.ts'
import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'

/** The Reply button of a thread, and the box it opens. A reply already begun is open from the start. */
export function DiscussionReply({ share, thread, onAnswer }: { share: string; thread: FeedbackThread; onAnswer: () => void }) {
  const place = `${share}:${thread.id}`
  const [writing, setWriting] = useState(() => discussionDraft(place) !== '')
  const [sent, setSent] = useState(false)
  const row = useRef<HTMLDivElement>(null)

  const close = (wasSent: boolean) => {
    setWriting(false)
    setSent(wasSent)
    requestAnimationFrame(() => row.current?.querySelector('button')?.focus())
  }

  return (
    <div ref={row}>
      {writing ? (
        <DiscussionMessageBox
          label="Your reply"
          place={place}
          sendLabel="Send reply"
          send={(text) => withToken((token) => sendLinkFeedback(share, { action: 'reply', id: thread.id, text }, token))}
          onAnswer={onAnswer}
          onSent={() => close(true)}
          onCancel={() => close(false)}
        />
      ) : (
        <button type="button" className="button" aria-label={`Reply: ${thread.words}`} onClick={() => setWriting(true)}>Reply</button>
      )}
      <p className="visually-hidden" role="status">{sent && !writing ? 'Reply sent.' : ''}</p>
    </div>
  )
}
