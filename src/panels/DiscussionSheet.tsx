import { RefreshCw } from 'lucide-react'
import { useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { Origin } from '../state/teamLinks.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { DiscussionAsk } from './DiscussionAsk.tsx'
import { DiscussionThread } from './DiscussionThread.tsx'
import { Segmented } from './fields.tsx'
import { SignInWithGoogle } from './MyLinks.tsx'
import { useLinkFeedback } from './useLinkFeedback.ts'
import './discussion.css'

/** What the readers of the open diagram's team link ask and answer. It is kept with the link, and never in the diagram. */
export function DiscussionSheet() {
  const openId = useDiagrams((state) => state.id)
  const origin = teamOriginOf(openId)
  return (
    <Dialog title="Team discussion" onClose={() => useUi.getState().setDiscussion(false)}>
      {origin === null ? <p className="dialog__text">This diagram did not come from a team link, so it has no discussion.</p> : <Discussion key={origin.share} origin={origin} />}
    </Dialog>
  )
}

function Discussion({ origin }: { origin: Origin }) {
  const { share } = origin
  const { status, feedback, trouble, refresh } = useLinkFeedback(share)
  const [shown, setShown] = useState('open')
  const [moved, setMoved] = useState('')
  const filters = useRef<HTMLDivElement>(null)

  if (status === 'signed-out') {
    return (
      <div className="discussion">
        <p className="dialog__text">Sign in to read what your team says about this link.</p>
        <SignInWithGoogle then={refresh} />
      </div>
    )
  }
  // The thread leaves the list on show, and its button with it, so the focus goes to the list it was in.
  const onMoved = (isResolved: boolean) => {
    setMoved(isResolved ? 'Thread resolved. It is now under Resolved.' : 'Thread reopened. It is now under Open.')
    filters.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
  }
  const uid = firebaseAuth().current()?.uid
  const open = feedback?.threads.filter((thread) => !thread.resolved) ?? []
  const resolved = feedback?.threads.filter((thread) => thread.resolved) ?? []
  return (
    <div className="discussion">
      <p className="share__note">
        Questions and answers between the people who can open this team link. They stay with the link, not in the diagram, and do not count as review answers or approval.
      </p>
      <div ref={filters} className="discussion__bar">
        {feedback && (
          <Segmented
            ariaLabel="Threads"
            options={[{ value: 'open', label: `Open (${open.length})` }, { value: 'resolved', label: `Resolved (${resolved.length})` }]}
            value={shown}
            onChange={setShown}
          />
        )}
        <button type="button" className="button" aria-disabled={status === 'loading'} onClick={() => status !== 'loading' && refresh()}>
          <RefreshCw size={14} aria-hidden="true" />
          {status === 'refused' ? 'Try again' : 'Check again'}
        </button>
      </div>
      <p className={trouble === null ? 'share__note' : 'share__note is-warning'} role="status">
        {status === 'loading' ? 'Reading the discussion…' : trouble}
      </p>
      <p className="visually-hidden" role="status">{moved}</p>
      {feedback && <DiscussionAsk key={`ask ${uid}`} origin={origin} linkMadeAt={feedback.linkMadeAt} onAnswer={refresh} onSent={() => setShown('open')} />}
      {feedback && <Threads key={uid} share={share} onAnswer={refresh} onMoved={onMoved} threads={shown === 'open' ? open : resolved} nothing={shown === 'open' ? 'No open threads.' : 'Nothing is resolved yet.'} />}
    </div>
  )
}

function Threads({ share, onAnswer, onMoved, threads, nothing }: { share: string; onAnswer: () => void; onMoved: (resolved: boolean) => void; threads: readonly FeedbackThread[]; nothing: string }) {
  if (threads.length === 0) return <p className="dialog__text">{nothing}</p>
  return (
    <ul className="discussion__threads">
      {threads.map((thread) => (
        <DiscussionThread key={thread.id} share={share} thread={thread} onAnswer={onAnswer} onMoved={onMoved} />
      ))}
    </ul>
  )
}
