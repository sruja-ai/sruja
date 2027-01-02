import { reviewAudit } from './reviewAudit.ts'
import { useState } from 'react'
import { sendReviewChange, tellSendSettled } from './discussionSends.ts'
import type { LinkReview, ReviewDecision, ReviewView } from '../io/linkReview.ts'
import { CommentTime } from './CommentTime.tsx'
import { VersionChanges } from './VersionChanges.tsx'
import { VersionReviewDecision } from './VersionReviewDecision.tsx'
import { VersionReviewHandoff } from './VersionReviewHandoff.tsx'
import { VersionReviewTeams } from './VersionReviewTeams.tsx'
import { VersionReviewReplace } from './VersionReviewReplace.tsx'
import type { ReviewAction } from './versionReviewOpen.ts'
import { approvedBefore, outcomeWords } from './versionReviewWords.ts'

type Props = {
  share: string
  state: LinkReview
  review: ReviewView
  /** The version being opened, or null. */
  openingVersion: number | null
  onOpen: (version: number, action: ReviewAction) => void
}

/** The review of one version: who asked, what each reviewer decided, what changed, and the form for a person who can decide. */
export function VersionReviewCard({ share, state, review, openingVersion, onOpen }: Props) {
  const { version, inHistory, reviewers, replaced, canDecide, canReplace } = review
  const isToDecide = canDecide && review.mine === null
  // Told only to people who may ask for a review. For everyone else `canOpen` is left out.
  const shutOut = reviewers.filter((one) => one.canOpen === false && one.decision?.outcome !== 'approve')
  const since = approvedBefore(version, state.reviews)
  return (
    <li className="discussion__thread">
      <div className="version-review__head">
        <h3 className="discussion__about">Version {version}{version === state.version ? ', the latest' : ''}</h3>
        <span className={`version-review__outcome is-${isToDecide ? 'mine' : review.outcome}`}>{outcomeWords(review)}</span>
      </div>
      <p className="discussion__place">Published by {review.publishedBy || 'someone whose address was not kept'}. Review asked for by {review.askedBy}, <CommentTime at={review.askedAt} /></p>
      {review.note !== '' && <p className="comments__words">{review.note}</p>}
      {version < state.version && isToDecide && <p className="share__note">Version {state.version} is newer. What you decide here counts for version {version} only.</p>}
      <ul className="discussion__messages version-review__reviewers" aria-label={`Reviewers of version ${version}`}>
        {reviewers.map((one, at) => (
          // By place: the row stays, and keeps the focus, when someone else takes it.
          <li key={at}>
            {one.decision === null ? <span className="comments__meta"><span className="comments__author">{one.by}</span> Not decided yet</span> : <Decision decision={one.decision} />}
            {one.canOpen === false && <p className="discussion__place">Can no longer open this link</p>}
            {canReplace && one.decision === null && <VersionReviewReplace share={share} linkMadeAt={state.linkMadeAt} version={version} reviewer={one.by} />}
          </li>
        ))}
      </ul>
      {review.comments?.map((one, index) => (
        <div key={index}>
          <span className="comments__meta"><span className="comments__author">{one.by}</span> Commented via {one.chat ? 'Google Chat' : 'Slack'} <CommentTime at={one.at} /></span>
          <p className="comments__words">{one.text}</p>
        </div>
      ))}
      {isToDecide && inHistory && review.chatActions !== undefined && review.chatRevision && (
        <ActionPermission chatRevision={review.chatRevision} share={share} linkMadeAt={state.linkMadeAt} version={version} enabled={review.chatActions} />
      )}
      {isToDecide && inHistory && review.slackActions !== undefined && (
        <ActionPermission share={share} linkMadeAt={state.linkMadeAt} version={version} enabled={review.slackActions} />
      )}
      {replaced.length > 0 && (
        <ul className="version-review__replaced" aria-label={`Changes to the reviewers of version ${version}`}>
          {replaced.map((one, at) => <li key={at} className="discussion__place">{one.by} asked {one.to} instead of {one.from}, <CommentTime at={one.at} /></li>)}
        </ul>
      )}
      {shutOut.length > 0 && review.outcome !== 'approved' && (
        <p className="share__note is-warning">This version cannot be approved while a reviewer cannot open the link. The owner can let them in again{canReplace && shutOut.every((one) => one.decision === null) ? ', or you can ask someone else instead' : ', or a publisher can publish a new version and ask other people'}.</p>
      )}
      {!inHistory && <p className="share__note">Version {version} is no longer kept, so it cannot be opened or decided on. Its decisions stay here.</p>}
      {inHistory && (
        <div className="discussion__buttons version-review__actions">
          <button type="button" className="button button--primary" aria-disabled={openingVersion !== null} onClick={() => onOpen(version, isToDecide ? 'decide' : 'view')}>
            {openingVersion === version ? `Opening version ${version}…` : `Open version ${version}`}
          </button>
          {import.meta.env.VITE_TEAM_DISCUSSION === '1' && (
            <button type="button" className="button" aria-disabled={openingVersion !== null} onClick={() => onOpen(version, 'discuss')}>
              Discuss version {version}
            </button>
          )}
        </div>
      )}
      {inHistory && state.canRequest && <VersionReviewHandoff share={share} linkMadeAt={state.linkMadeAt} version={version} reviewers={reviewers} />}
      {import.meta.env.VITE_TEAMS_NOTIFY === '1' && inHistory && !state.canRequest && (
        <VersionReviewTeams share={share} linkMadeAt={state.linkMadeAt} version={version} reviewers={reviewers} owner={false} canNotify={false} />
      )}
      {inHistory && since?.inHistory && <VersionChanges share={share} from={since.version} to={version} />}
      {inHistory && since !== null && !since.inHistory && <p className="share__note">Version {since.version} was approved before this one. It is no longer kept, so the changes since cannot be shown.</p>}
      {since === null && isToDecide && <p className="share__note">No version was approved before this one, so there is nothing to compare it with. Open it to see all of it.</p>}
      {canDecide && <VersionReviewDecision share={share} linkMadeAt={state.linkMadeAt} version={version} hasDecided={review.mine !== null} />}
      <ReviewAudit review={review} />
    </li>
  )
}

function ReviewAudit({ review }: { review: ReviewView }) {
  const { events } = reviewAudit(review)
  return (
    <details className="version-review__earlier">
      <summary>Review audit trail · Version {review.version}</summary>
      <p className="share__note">{review.decisions.length > 1 ? `All ${review.decisions.length} decisions, oldest first.` : review.decisions.length ? 'One decision recorded.' : 'No decisions yet.'} Only each reviewer’s latest decision counts. History is kept for the life of this link.</p>
      <ol className="discussion__messages">
        {events.map((event, index) => (
          <li key={index}>
            <time className="share__note" dateTime={event.at}>{new Date(event.at).toISOString()}</time>
            <div><strong>{event.by}</strong> · {event.action}
              {event.reviewers && ` from ${event.reviewers.join(', ')}`}
              {event.from && ` · ${event.from} → ${event.to}`}
            </div>
            {event.note && <p className="comments__words">{event.note}</p>}
          </li>
        ))}
      </ol>
    </details>
  )
}

function Decision({ decision }: { decision: ReviewDecision }) {
  return (
    <>
      <span className="comments__meta">
        <span className="comments__author">{decision.by}</span> {decision.outcome === 'approve' ? 'Approved' : 'Asked for changes'}
        <CommentTime at={decision.at} />
      </span>
      {decision.reason !== '' && <p className="comments__words">{decision.reason}</p>}
    </>
  )
}

function ActionPermission({ chatRevision, share, linkMadeAt, version, enabled }: {
  chatRevision?: string; share: string; linkMadeAt: string; version: number; enabled: boolean
}) {
  const name = chatRevision ? 'Google Chat' : 'Slack'
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const change = async () => {
    if (saving) return
    setSaving(true)
    const target = { version, linkMadeAt, enable: !enabled }
    const result = await sendReviewChange(share, chatRevision
      ? { ...target, action: 'chat-actions', revision: chatRevision }
      : { ...target, action: 'slack-actions' }).catch(() => null)
    setMessage(result?.ok ? (enabled ? `${name} actions disabled.` : `Return to the ${name} message to review this version.`)
      : 'Could not confirm the change. Check again before retrying.')
    setSaving(false)
    tellSendSettled()
  }
  return (
    <div>
      <p className="share__note">The {name} account that received your DM can comment or decide on version {version} {enabled ? 'while enabled' : 'for up to 24 hours if you enable it'}. Only enable this if you received the DM yourself.</p>
      <button type="button" className="button" disabled={saving} onClick={() => void change()}>
        {saving ? 'Saving…' : enabled ? `Disable ${name} actions` : `Enable ${name} actions`}
      </button>
      <span className="share__note" role="status">{message}</span>
    </div>
  )
}
