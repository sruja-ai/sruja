import type { LinkReview, ReviewView } from '../io/linkReview.ts'

/** Only review evidence already visible to readers. Omit personal capabilities and delivery state. */
export function reviewAudit(review: ReviewView) {
  const original = review.reviewers.map(person => person.by)
  for (const { from, to } of review.replaced.toReversed()) {
    const slot = original.indexOf(to)
    if (slot !== -1) original[slot] = from
  }
  const events: { at: string; by: string; action: string; note: string; reviewers?: string[]; from?: string; to?: string }[] = [
    { at: review.askedAt, by: review.askedBy, action: 'Requested review', reviewers: original, note: review.note },
    ...review.replaced.map(({ at, by, from, to }) => ({ at, by, action: 'Replaced reviewer', from, to, note: '' })),
    ...(review.comments ?? []).map(({ at, by, text, chat }) => ({ at, by, action: chat ? 'Commented via Google Chat' : 'Commented via Slack', note: text })),
    ...review.decisions.map(({ at, by, outcome, reason }) => ({ at, by, action: outcome === 'approve' ? 'Approved' : 'Requested changes', note: reason })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return {
    version: review.version,
    publishedBy: review.publishedBy,
    outcome: review.outcome,
    reviewers: review.reviewers.map(({ by, decision }) => ({
      by, decision: decision && { by: decision.by, at: decision.at, outcome: decision.outcome, reason: decision.reason },
    })),
    events,
  }
}

export function reviewReport(share: string, state: LinkReview) {
  return {
    share, linkMadeAt: state.linkMadeAt, exportedAt: new Date().toISOString(),
    latestVersion: state.version, reviews: state.reviews.map(reviewAudit),
  }
}
