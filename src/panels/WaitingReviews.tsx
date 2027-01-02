import { useState } from 'react'
import type { WaitingReview } from '../io/linkReview.ts'
import { CommentTime } from './CommentTime.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { useWaitingReviews } from './useLinkReview.ts'
import { openWaitingReview } from './versionReviewOpen.ts'
import { queueRefusalWords } from './versionReviewWords.ts'
import './discussion.css'
import './version-review.css'

/** The versions that wait for this person's decision, in the Library. It is left out for someone who is not signed in, or has no Workspace. */
export function WaitingReviews() {
  const { status, heard, refusal, at, refresh } = useWaitingReviews()
  const [openingKey, setOpeningKey] = useState<string | null>(null)
  if (status === 'signed-out' || refusal === 'team') return null
  const keyOf = (one: WaitingReview) => `${one.id} ${one.version}`
  return (
    <section className="library__section" aria-label="Waiting for your review">
      <h3 className="help__heading">Waiting for your review</h3>
      <p className={refusal === null ? 'share__note' : 'share__note is-warning'} role="status">
        {refusal !== null ? queueRefusalWords(refusal) : heard === null ? 'Looking…' : heard.waiting.length === 0 ? 'No version waits for your review.' : ''}
      </p>
      {refusal === 'word' ? <SignInButtons then={refresh} /> : refusal !== null && <button type="button" className="button" onClick={refresh}>Try again</button>}
      {heard !== null && heard.waiting.length > 0 && (
        <ul className="share__list">
          {heard.waiting.map((one) => (
            <li key={keyOf(one)} className="share__row version-review__waiting">
              <span>
                <strong>{one.title || one.id}</strong>, version {one.version}
                <span className="discussion__place"> Asked by {one.askedBy}, {!at ? <CommentTime at={one.askedAt} /> : <CommentTime at={one.askedAt} relative now={at} />}{one.latestVersion > one.version ? `. Version ${one.latestVersion} is newer` : ''}</span>
              </span>
              <button
                type="button" className="button" aria-disabled={openingKey !== null}
                aria-label={openingKey === keyOf(one) ? undefined : `Review version ${one.version} of ${one.title || one.id}`}
                onClick={() => {
                  if (openingKey !== null) return
                  setOpeningKey(keyOf(one))
                  void openWaitingReview(one)
                }}
              >
                {openingKey === keyOf(one) ? `Opening version ${one.version}…` : 'Review'}
              </button>
              {one.note !== '' && <span className="share__row-note">{one.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {heard?.more && <p className="share__note">There are more. They appear here as you decide on these.</p>}
    </section>
  )
}
