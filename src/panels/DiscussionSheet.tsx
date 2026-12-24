import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { DiscussionThread } from './DiscussionThread.tsx'
import { Segmented } from './fields.tsx'
import { SignInWithGoogle } from './MyLinks.tsx'
import { useLinkFeedback } from './useLinkFeedback.ts'
import './discussion.css'

/** What the readers of the open diagram's team link ask and answer. It is kept with the link, and never in the diagram. */
export function DiscussionSheet() {
  const openId = useDiagrams((state) => state.id)
  const share = teamOriginOf(openId)?.share
  return (
    <Dialog title="Team discussion" onClose={() => useUi.getState().setDiscussion(false)}>
      {share === undefined ? <p className="dialog__text">This diagram did not come from a team link, so it has no discussion.</p> : <Discussion key={share} share={share} />}
    </Dialog>
  )
}

function Discussion({ share }: { share: string }) {
  const { status, feedback, trouble, refresh } = useLinkFeedback(share)
  const [shown, setShown] = useState('open')

  if (status === 'signed-out') {
    return (
      <div className="discussion">
        <p className="dialog__text">Sign in to read what your team says about this link.</p>
        <SignInWithGoogle then={refresh} />
      </div>
    )
  }
  const open = feedback?.threads.filter((thread) => !thread.resolved) ?? []
  const resolved = feedback?.threads.filter((thread) => thread.resolved) ?? []
  return (
    <div className="discussion">
      <p className="share__note">
        Questions and answers between the people who can open this team link. They stay with the link, not in the diagram, and do not count as review answers or approval.
      </p>
      <div className="discussion__bar">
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
      {feedback && <Threads key={firebaseAuth().current()?.uid} share={share} onAnswer={refresh} threads={shown === 'open' ? open : resolved} nothing={shown === 'open' ? 'No open threads.' : 'Nothing is resolved yet.'} />}
    </div>
  )
}

function Threads({ share, onAnswer, threads, nothing }: { share: string; onAnswer: () => void; threads: readonly FeedbackThread[]; nothing: string }) {
  if (threads.length === 0) return <p className="dialog__text">{nothing}</p>
  return (
    <ul className="discussion__threads">
      {threads.map((thread) => (
        <DiscussionThread key={thread.id} share={share} thread={thread} onAnswer={onAnswer} />
      ))}
    </ul>
  )
}
