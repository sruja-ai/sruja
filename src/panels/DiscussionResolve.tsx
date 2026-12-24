import { useState } from 'react'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'
import { stateRefusalWords } from './discussionWords.ts'

type Props = {
  share: string
  thread: FeedbackThread
  onAnswer: () => void
  /** Called once the service has kept the change, before the thread leaves the list on show. */
  onMoved: (resolved: boolean) => void
}

/** Resolves an open thread, or reopens a resolved one. Only for whoever the service says may: its starter and the publishers. */
export function DiscussionResolve({ share, thread, onAnswer, onMoved }: Props) {
  const [sending, setSending] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)
  const action = thread.resolved ? 'reopen' : 'resolve'
  const label = thread.resolved ? 'Reopen' : 'Resolve'

  const change = async () => {
    if (sending) return
    setSending(true)
    setTrouble(null)
    const reply = await withToken((token) => sendLinkFeedback(share, { action, id: thread.id }, token))
    setSending(false)
    if (reply?.ok) onMoved(!thread.resolved)
    else setTrouble(reply === null ? 'Sign in again to change this.' : stateRefusalWords(reply.reason, reply.status))
    onAnswer()
  }

  return (
    <>
      <button type="button" className="button" aria-label={`${label}: ${thread.words}`} aria-disabled={sending} onClick={() => void change()}>{label}</button>
      {trouble !== null && <p className="discussion__trouble share__note is-warning" role="alert">{trouble}</p>}
    </>
  )
}
