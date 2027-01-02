import { downloadBlob } from '../io/importExport.ts'
import { fetchLinkReview } from '../io/teamReview.ts'
import { withToken } from '../io/withToken.ts'
import { reviewReport } from './reviewAudit.ts'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { useLinkReview } from './useLinkReview.ts'
import { VersionReviewCard } from './VersionReviewCard.tsx'
import { openReviewedVersion, type ReviewAction } from './versionReviewOpen.ts'
import { VersionReviewRequest } from './VersionReviewRequest.tsx'
import { approvalWords } from './versionReviewWords.ts'
import './discussion.css'
import './version-review.css'

/** Which version of the open diagram's team link is approved, and the reviews behind it. They are kept with the link, and never in the diagram. */
export function VersionReviewSheet() {
  const openId = useDiagrams((state) => state.id)
  const origin = teamOriginOf(openId)
  return (
    <Dialog title="Version review" onClose={() => useUi.getState().setVersionReview(false)}>
      {origin === null ? <p className="dialog__text">This diagram did not come from a team link, so it has no versions to review.</p> : <LinkReviews key={origin.share} share={origin.share} />}
    </Dialog>
  )
}

function ReviewDownload({ share, linkMadeAt }: { share: string; linkMadeAt: string }) {
  const [state, setState] = useState<'idle' | 'reading' | 'unavailable'>('idle')
  const download = async (button: HTMLButtonElement) => {
    const owner = ownerOf(firebaseAuth().current())
    const current = () => button.isConnected && owner !== null && owner === ownerOf(firebaseAuth().current())
    setState('reading')
    try {
      const fresh = await withToken(token => current() ? fetchLinkReview(share, token) : Promise.resolve(null))
      if (!current()) return
      if (!fresh?.ok || fresh.value.linkMadeAt !== linkMadeAt) {
        setState('unavailable')
        return
      }
      const report = reviewReport(share, fresh.value)
      downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), 'review-history.json')
      setState('idle')
    } catch {
      if (current()) setState('unavailable')
    }
  }
  return (
    <div>
      <button type="button" className="button" disabled={state === 'reading'} onClick={event => void download(event.currentTarget)}>
        {state === 'reading' ? 'Checking latest decisions…' : 'Download review history'}
      </button>
      {state === 'unavailable' && <p className="share__note is-warning" role="alert">Couldn’t verify current decisions. Check access and try again.</p>}
      <p className="share__note">The JSON file includes reviewer emails, decisions and notes for all reviewed versions.</p>
    </div>
  )
}

function LinkReviews({ share }: { share: string }) {
  const { status, heard, refusal, refresh } = useLinkReview(share)
  const target = useUi((state) => state.reviewTarget)
  const openId = useDiagrams((state) => state.id)
  const [openingVersion, setOpeningVersion] = useState<number | null>(null)

  if (status === 'signed-out') {
    return (
      <div className="discussion">
        <p className="dialog__text">Sign in to see which version of this link is approved.</p>
        <SignInButtons then={refresh} />
      </div>
    )
  }
  const owner = ownerOf(firebaseAuth().current())
  const isAsked = heard?.reviews.some((one) => one.version === heard.version) === true
  const reviews = target
    ? heard?.reviews.filter((review) => target.id === openId && target.share === share && heard.linkMadeAt === target.linkMadeAt && review.version === target.version)
    : heard?.reviews
  const onOpen = (version: number, action: ReviewAction) => {
    if (openingVersion !== null) return
    setOpeningVersion(version)
    void openReviewedVersion(share, version, action)
  }
  return (
    <div className="discussion">
      <div className="version-review__summary">
        {heard && <p className="version-review__standing">{approvalWords(heard)}</p>}
        {refusal !== 'word' && (
          <button ref={keepDialogFocus} type="button" className="button" aria-disabled={status === 'loading'} onClick={() => status !== 'loading' && refresh()}>
            <RefreshCw size={14} aria-hidden="true" />
            {status === 'refused' ? 'Try again' : 'Check again'}
          </button>
        )}
      </div>
      <p className={refusal === null ? 'share__note' : 'share__note is-warning'} role="status">
        {status === 'loading' ? 'Reading the reviews…' : refusal === null ? '' : shareRefusalReason(refusal, 'open')}
      </p>
      {refusal === 'word' && <SignInButtons then={refresh} />}
      <p className="visually-hidden" role="status">{openingVersion === null ? '' : `Opening version ${openingVersion}…`}</p>
      {target && reviews && <p className="share__note">{reviews.length
        ? `Choose Open version ${target.version} to inspect the diagram. To return, choose More → Version review.`
        : `The requested review for version ${target.version} is unavailable.`}</p>}
      {!target && heard?.canRequest && !isAsked && <VersionReviewRequest key={`${owner} ${heard.linkMadeAt}`} share={share} linkMadeAt={heard.linkMadeAt} latestVersion={heard.version} />}
      {!target && heard && heard.reviews.length === 0 && !heard.canRequest && <p className="dialog__text">Nobody has asked for a review of a version yet. The owner and the publishers of this link can.</p>}
      {!target && heard && heard.reviews.length > 0 && status === 'ready' && (
        <ReviewDownload key={`download ${owner} ${heard.linkMadeAt}`} share={share} linkMadeAt={heard.linkMadeAt} />
      )}
      {heard && reviews && reviews.length > 0 && (
        <ul key={owner} className="discussion__threads">
          {reviews.map((review) => (
            <VersionReviewCard key={`${heard.linkMadeAt} ${review.version}`} share={share} state={heard} review={review} openingVersion={openingVersion} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </div>
  )
}
