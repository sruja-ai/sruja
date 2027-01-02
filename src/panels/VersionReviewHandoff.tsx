import { ReviewDelivery } from './ReviewDelivery.tsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { versionLinkTo } from '../io/versionLink.ts'
import type { LinkAccess } from '../io/linkAccess.ts'
import type { ReviewerView } from '../io/linkReview.ts'
import { copyText } from '../io/systemClipboard.ts'
import { fetchLinkAccess } from '../io/teamAccess.ts'
import { followForAccount, type Followed } from './followForAccount.ts'
import { useFollowing } from './useFollowing.ts'
import { VersionReviewSlack } from './VersionReviewSlack.tsx'
import { VersionReviewTeams } from './VersionReviewTeams.tsx'
import { handoffAccessState, openTeamsShare, reviewHandoffMessage } from './versionReviewHandoff.ts'
import './version-review-handoff.css'

type Props = {
  share: string
  linkMadeAt: string
  version: number
  /** The reviewers of the version, for the private Slack notice beside each one still to decide. */
  reviewers: ReviewerView[]
}

type Notice = { tone: 'info' | 'warning'; text: string }

const COPIED_FOR_MS = 2000

/**
 * One-time chat handoff actions for an existing version review request. Checks who can open the link before enabling
 * user-initiated sharing; makes no automatic posts and never changes link access.
 */
export function VersionReviewHandoff({ share, linkMadeAt, version, reviewers }: Props) {
  const pageUrl = typeof window === 'undefined' ? '' : window.location.href
  const reviewUrl = versionLinkTo(pageUrl, share, version, linkMadeAt)
  if (reviewUrl === null) {
    return (
      <section className="version-review-handoff" aria-label={`Share version ${version} for review`}>
        <p className="version-review-handoff__heading">Share version {version} for review</p>
        <p className="share__note is-warning" role="status">Could not build a verified link to version {version}. Your review request is still saved.</p>
      </section>
    )
  }
  return <VerifiedHandoff share={share} linkMadeAt={linkMadeAt} version={version} reviewers={reviewers} reviewUrl={reviewUrl} />
}

function VerifiedHandoff({ share, linkMadeAt, version, reviewers, reviewUrl }: Props & { reviewUrl: string }) {
  const follow = useCallback(
    (tell: (state: Followed<LinkAccess>) => void) => followForAccount((token) => fetchLinkAccess(share, token), tell),
    [share],
  )
  const access = useFollowing(follow, { status: 'loading', heard: null, refusal: null })
  const state = handoffAccessState(access)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [copied, setCopied] = useState<'message' | 'link' | null>(null)
  const mounted = useRef(true)
  const refusalEpochRef = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (copied === null) return
    const timer = setTimeout(() => setCopied(null), COPIED_FOR_MS)
    return () => clearTimeout(timer)
  }, [copied])

  const ready = state.kind === 'ready'
  // The Slack block stays on screen while access is checked again after a notice: its answer must not vanish with the re-check.
  const slackShown = (state.kind === 'ready' || state.kind === 'checking') && (access.heard?.part === 'owner' || access.heard?.part === 'publisher')
  const teamsShown = (state.kind === 'ready' || state.kind === 'checking') && access.heard !== null
  // Who can open the link is said over what became of an earlier copy once the answer refuses it: a copy's word must not stand over a refusal or come back on the next check.
  const refused = !ready && state.kind !== 'checking'
  // Monotonic ref updated in an effect so a clipboard copy started before a refusal stays stale even after a new check begins.
  useEffect(() => {
    if (refused) refusalEpochRef.current += 1
  }, [refused])
  const [wasRefused, setWasRefused] = useState(false)
  if (refused !== wasRefused) {
    setWasRefused(refused)
    if (refused) {
      setNotice(null)
      setCopied(null)
    }
  }
  const message = state.kind === 'ready' ? '' : state.message
  const statusText = refused ? message : notice?.text ?? message
  const statusIsWarning = refused || notice?.tone === 'warning'

  const handleCopy = async (kind: 'message' | 'link') => {
    if (!ready) return
    const startedEpoch = refusalEpochRef.current
    const focused = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null
    const text = kind === 'message' ? reviewHandoffMessage(version, reviewUrl) : reviewUrl
    let ok = false
    try {
      ok = await copyText(text)
    } catch {
      ok = false
    }
    if (!mounted.current) return
    // The clipboard fallback selects a temporary textarea on body; restore focus so Escape and keyboard navigation keep working.
    if (focused && focused.isConnected && document.activeElement === document.body) focused.focus()
    if (refusalEpochRef.current !== startedEpoch) return
    if (ok) {
      setCopied(kind)
      setNotice({
        tone: 'info',
        text: kind === 'message'
          ? 'Review message copied. Nothing was sent—paste it into Slack or another chat to share it.'
          : 'Version link copied. Nothing was sent.',
      })
    } else {
      setCopied(null)
      setNotice({
        tone: 'warning',
        text: kind === 'message'
          ? 'Could not copy the review message. Your review request is still saved.'
          : 'Could not copy the link. Your review request is still saved.',
      })
    }
  }

  const handleShareToTeams = () => {
    if (!ready) return
    const outcome = openTeamsShare(reviewUrl, version, linkMadeAt)
    if (outcome === 'opened') {
      setNotice({ tone: 'info', text: 'Opened Microsoft Teams. Nothing is posted until you send it there.' })
    } else if (outcome === 'blocked') {
      setNotice({ tone: 'warning', text: 'Your browser blocked the Teams window. Your review request is still saved. Copy the review message or link instead.' })
    } else {
      setNotice({ tone: 'warning', text: 'Could not prepare a Teams link for this version. Your review request is still saved.' })
    }
  }

  return (
    <section className="version-review-handoff" aria-label={`Share version ${version} for review`}>
      {import.meta.env.VITE_SLACK_NOTIFY !== '1' && slackShown && reviewers.some(one => one.chatAvailable) && (
        <ReviewDelivery {...{ share, linkMadeAt, version, reviewers }} slack={false} />
      )}
      {import.meta.env.VITE_SLACK_NOTIFY === '1' && slackShown && (
        <VersionReviewSlack share={share} linkMadeAt={linkMadeAt} version={version} reviewers={reviewers} owner={access.heard?.part === 'owner'} />
      )}
      <p className="version-review-handoff__heading">Share version {version} for review</p>
      {state.kind === 'ready' && (
        <p className="share__note">
          {state.audienceNote} Shares only the version number and link—no diagram data, notes, or email addresses. Previews are turned off in Teams.
        </p>
      )}
      {state.kind === 'ready' || state.kind === 'checking' ? (
        <div className="discussion__buttons version-review-handoff__actions">
          <button type="button" className="button" aria-disabled={!ready} onClick={handleShareToTeams}>
            Share to Teams
          </button>
          <button type="button" className="button" aria-disabled={!ready} onClick={() => void handleCopy('message')}>
            {copied === 'message' ? 'Message copied' : 'Copy review message'}
          </button>
          <button type="button" className="button" aria-disabled={!ready} onClick={() => void handleCopy('link')}>
            {copied === 'link' ? 'Link copied' : 'Copy link'}
          </button>
        </div>
      ) : (
        <div className="discussion__buttons version-review-handoff__actions">
          <button type="button" className="button" onClick={() => { setNotice(null); access.refresh() }}>
            Check again
          </button>
        </div>
      )}
      <p className={statusIsWarning ? 'share__note is-warning' : 'share__note'} role="status">
        {statusText}
      </p>
      {import.meta.env.VITE_TEAMS_NOTIFY === '1' && teamsShown && (
        <VersionReviewTeams
          share={share}
          linkMadeAt={linkMadeAt}
          version={version}
          reviewers={reviewers}
          owner={access.heard?.part === 'owner'}
          canNotify={access.heard?.part === 'owner' || access.heard?.part === 'publisher'}
        />
      )}
    </section>
  )
}
