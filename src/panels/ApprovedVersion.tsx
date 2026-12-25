import { useLinkReview } from './useLinkReview.ts'
import { approvalWords } from './versionReviewWords.ts'

/** Which version of a team link is approved, for the head of its history. Quiet where nobody asked for a review: they are optional. */
export function ApprovedVersion({ share }: { share: string }) {
  const { status, heard } = useLinkReview(share)
  if (heard !== null) return heard.reviews.length === 0 ? null : <p className="share__note" role="status">{approvalWords(heard)}</p>
  if (status === 'refused') return <p className="share__note is-warning" role="status">Which version is approved could not be read just now.</p>
  return <p className="share__note" role="status">{status === 'loading' ? 'Looking for the approved version…' : ''}</p>
}
