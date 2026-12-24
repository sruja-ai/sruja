import type { FeedbackThread } from '../io/linkFeedback.ts'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'
import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'
import { DiscussionWriter } from './DiscussionWriter.tsx'

/** The Reply button of a thread, and the form it opens. */
export function DiscussionReply({ share, thread, onAnswer }: { share: string; thread: FeedbackThread; onAnswer: () => void }) {
  const place = `${share}:${thread.id}`
  return (
    <DiscussionWriter place={place} opener="Reply" openerLabel={`Reply: ${thread.words}`} sentWords="Reply sent.">
      {(close) => (
        <DiscussionMessageBox
          label="Your reply"
          place={place}
          sendLabel="Send reply"
          send={(text) => withToken((token) => sendLinkFeedback(share, { action: 'reply', id: thread.id, text }, token))}
          onAnswer={onAnswer}
          onSent={() => close(true)}
          onCancel={() => close(false)}
        />
      )}
    </DiscussionWriter>
  )
}
