import type { FeedbackThread } from '../io/linkFeedback.ts'
import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'
import { replyPlace } from './discussionDrafts.ts'
import { sendDiscussionChange } from './discussionSends.ts'
import { DiscussionWriter } from './DiscussionWriter.tsx'

/** The Reply button of a thread, and the form it opens. `onClosed` is told once the form closes, and whether the reply was sent. */
export function DiscussionReply({ share, thread, onClosed }: { share: string; thread: FeedbackThread; onClosed: (wasSent: boolean) => void }) {
  const place = replyPlace(share, thread.id)
  return (
    <DiscussionWriter place={place} opener="Reply" openerLabel={`Reply: ${thread.words}`} sentWords="Reply sent.">
      {(close) => {
        const finish = (wasSent: boolean) => {
          close(wasSent)
          onClosed(wasSent)
        }
        return (
          <DiscussionMessageBox
            label="Your reply"
            place={place}
            sendLabel="Send reply"
            send={(text) => sendDiscussionChange(share, { action: 'reply', id: thread.id, text })}
            onSent={() => finish(true)}
            onCancel={() => finish(false)}
          />
        )
      }}
    </DiscussionWriter>
  )
}
