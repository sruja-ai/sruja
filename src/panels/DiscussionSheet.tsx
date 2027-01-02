import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { FeedbackThread } from '../io/linkFeedback.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { Origin } from '../state/teamLinks.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { useNotices } from '../state/notices.ts'
import { Dialog } from './Dialog.tsx'
import { DiscussionAsk } from './DiscussionAsk.tsx'
import { discussionDraft, replyPlace } from './discussionDrafts.ts'
import { openThreadPlace } from './discussionOpen.ts'
import { DiscussionThread } from './DiscussionThread.tsx'
import { markThreadsRead } from './markThreadsRead.ts'
import { Segmented } from './fields.tsx'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { useLinkFeedback } from './useLinkFeedback.ts'
import './discussion.css'

/**
 * What the readers of a team link ask and answer: the link of the open diagram, or that of the thread opened from the
 * Library. It is kept with the link, and never in the diagram.
 */
export function DiscussionSheet() {
  const openId = useDiagrams((state) => state.id)
  const origin = teamOriginOf(openId)
  const from = useUi((state) => state.discussionThread)
  return (
    <Dialog title="Team discussion" onClose={() => useUi.getState().setDiscussion(false)}>
      {from !== null ? (
        <Discussion key={`${from.share} ${from.thread}`} share={from.share} title={from.title} threadId={from.thread} />
      ) : origin === null ? (
        <p className="dialog__text">This diagram did not come from a team link, so it has no discussion.</p>
      ) : (
        <Discussion key={origin.share} share={origin.share} origin={origin} />
      )}
    </Dialog>
  )
}

/** `origin` is given for the link of the open diagram only: a question is asked about what is on screen. `threadId` is the thread to open at. */
function Discussion({ share, origin, title, threadId }: { share: string; origin?: Origin; title?: string; threadId?: string }) {
  const { status, feedback, trouble, needsSignIn, refresh } = useLinkFeedback(share)
  const [chosen, setChosen] = useState<string | null>(null)
  const [moved, setMoved] = useState('')
  const [opening, setOpening] = useState<FeedbackThread | null>(null)
  const filters = useRef<HTMLDivElement>(null)
  const asked = feedback?.threads.find((thread) => thread.id === threadId)
  const shown = chosen ?? (asked?.resolved ? 'resolved' : 'open')
  const open = feedback?.threads.filter((thread) => !thread.resolved) ?? []
  const resolved = feedback?.threads.filter((thread) => thread.resolved) ?? []
  // Someone else can resolve a thread while this person writes a reply to it. It stays here until they send or cancel it.
  const openOrDrafted = feedback?.threads.filter((thread) => !thread.resolved || discussionDraft(replyPlace(share, thread.id)) !== '') ?? []
  const [search, setSearch] = useState('')
  const words = search.trim().toLowerCase()
  const visible = shown === 'open' ? openOrDrafted : resolved

  const threads = visible.filter(t => !words || [t.words, t.followUp?.task?.owner ?? '', t.followUp?.task?.text ?? '',
    ...t.messages.flatMap(m => [m.by, m.text])].some(value => value.toLowerCase().includes(words)))

  // The list to begin with is chosen once. The thread can be resolved while it is on show, and must not take the list with it.
  if (feedback && chosen === null) setChosen(shown)
  const isAnyWaiting = useNotices((state) => state.notices.length > 0)
  // From the Library only the thread that was chosen counts as read, so the others are not missed below it. Otherwise what
  // is on show does: a reply in a thread under Resolved still waits while Open is chosen. Runs after every draw, since the
  // answer, the list on show and what waits can each come last.
  useEffect(() => {
    if (status === 'ready' && isAnyWaiting) void markThreadsRead(threadId === undefined ? threads : threads.filter((thread) => thread.id === threadId))
  })
  // Once only, so that going between Open and Resolved leaves the focus where the person put it.
  const hasLanded = useRef(false)
  const landOn = useCallback((item: HTMLElement | null) => {
    if (item === null || hasLanded.current) return
    hasLanded.current = true
    item.focus()
  }, [])

  if (status === 'signed-out') {
    return (
      <div className="discussion">
        <p className="dialog__text">Sign in to read what your team says about this link.</p>
        <SignInButtons then={refresh} />
      </div>
    )
  }
  const onOpenPlace = (thread: FeedbackThread) => {
    if (opening !== null) return
    setOpening(thread)
    setMoved(`Opening version ${thread.version}…`)
    void openThreadPlace(share, thread)
  }
  // The thread leaves the list on show, and its button with it, so the focus goes to the list it was in.
  const threadLeft = (words: string) => {
    setMoved(words)
    filters.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
  }
  const onMoved = (isResolved: boolean) => threadLeft(isResolved ? 'Thread resolved. It is now under Resolved.' : 'Thread reopened. It is now under Open.')
  const onLateReplyClosed = (wasSent: boolean) => threadLeft(wasSent ? 'Reply sent. The thread is under Resolved.' : 'Reply cancelled. The thread is under Resolved.')
  const owner = ownerOf(firebaseAuth().current())
  return (
    <div className="discussion">
      {title !== undefined && <p className="dialog__text">About the team link <strong>{title}</strong>.</p>}
      <p className="share__note">
        Questions and answers between the people who can open this team link. They stay with the link, not in the diagram, and do not count as review answers or approval.
      </p>
      {feedback && <input className="text-input" name="discussion-search" type="search" aria-label="Search threads" placeholder="Search topic, author, owner or task" value={search} onChange={event => setSearch(event.target.value)} />}
      <div ref={filters} className="discussion__bar">
        {feedback && (
          <Segmented
            ariaLabel="Threads"
            options={[{ value: 'open', label: `Open (${open.length})` }, { value: 'resolved', label: `Resolved (${resolved.length})` }]}
            value={shown}
            onChange={setChosen}
          />
        )}
        {!needsSignIn && (
          <button ref={keepDialogFocus} type="button" className="button" aria-disabled={status === 'loading'} onClick={() => status !== 'loading' && refresh()}>
            <RefreshCw size={14} aria-hidden="true" />
            {status === 'refused' ? 'Try again' : 'Check again'}
          </button>
        )}
      </div>
      <p className={trouble === null ? 'share__note' : 'share__note is-warning'} role="status">
        {status === 'loading' ? 'Reading the discussion…' : trouble}
      </p>
      {needsSignIn && <SignInButtons then={refresh} />}
      <p className="visually-hidden" role="status">{moved}</p>
      {feedback && threadId !== undefined && !asked && <p className="share__note" role="status">The thread you chose is no longer in this discussion.</p>}
      {feedback?.canComment === false && <p className="share__note">You can view this discussion. Ask the owner for Commenter access to post.</p>}
      {feedback && feedback.canComment !== false && origin && <DiscussionAsk key={`ask ${owner}`} origin={origin} linkMadeAt={feedback.linkMadeAt} onSent={() => setChosen('open')} />}
      {feedback && <Threads canComment={feedback.canComment !== false} key={owner} share={share} onAnswer={refresh} onMoved={onMoved} onOpenPlace={onOpenPlace} openingId={opening?.id ?? null} onLateReplyClosed={onLateReplyClosed} threads={threads} askedId={threadId} landOn={landOn} nothing={words ? 'No matching threads.' : shown === 'open' ? 'No open threads.' : 'Nothing is resolved yet.'} />}
    </div>
  )
}

type ThreadsProps = Omit<ComponentProps<typeof DiscussionThread>, 'thread' | 'itemRef'> & { threads: readonly FeedbackThread[]; nothing: string; askedId?: string; landOn: (item: HTMLElement | null) => void }

function Threads({ threads, nothing, askedId, landOn, ...shared }: ThreadsProps) {
  if (threads.length === 0) return <p className="dialog__text">{nothing}</p>
  return (
    <ul className="discussion__threads">
      {threads.map((thread) => (
        <DiscussionThread key={thread.id} thread={thread} itemRef={thread.id === askedId ? landOn : undefined} {...shared} />
      ))}
    </ul>
  )
}
