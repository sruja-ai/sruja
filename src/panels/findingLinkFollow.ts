import { followForAccount, type Followed } from './followForAccount.ts'
import { publishedFindings, type PublishedFindings } from './publishedFindings.ts'
import { versionLinkTo } from '../io/versionLink.ts'
import type { Finding } from '../rules/types.ts'
import { findingKey } from '../rules/types.ts'
import { bindOriginTo, originMadeAtOf, originTrustedHere } from '../state/teamLinks.ts'
import { teamHolderOf } from '../state/teamOrigin.ts'

/*
 * The reading behind the links to a finding, apart from the hook that shows them: it is fetched only for a diagram that
 * came from a team link and is bound to its link instance, so the review of any other diagram loads none of it.
 */

/** What a link to one finding of the version is made from: the link and its version, and what the service says of that version. */
export type VersionFindings = { share: string; version: number } & PublishedFindings

/** A link to one finding of the published version, or null where the version does not ask that finding. */
export type LinkToFinding = (finding: Finding) => string | null

/** What the reading tells: what the version asks, with the link to one finding of it, or null where nothing can be made. */
export type FindingLinks = { found: VersionFindings; linkTo: LinkToFinding } | null

/**
 * The links to one finding of what was read: a link for each finding the version asks about, and null for any other. The
 * page's own address is the base, as the person would copy it.
 */
function linksTo(found: VersionFindings): LinkToFinding {
  return (finding) => {
    if (!found.asks.has(findingKey(finding))) return null
    const page = typeof window === 'undefined' ? '' : window.location.href
    return versionLinkTo(page, found.share, found.version, found.linkMadeAt, { diagram: found.diagram, rule: finding.ruleId, target: finding.targetId })
  }
}

/**
 * Reads what the published version asks of the copy `openId`, where the diagram came from a team link and its origin can be
 * relied on in this page as to which link it means, and tells `tell` each change until stopped; where it cannot, tells
 * nothing and asks nothing. A copy bound to the link instance it came from is told nothing of a version the service says
 * is of a link made at another time: the share's name was given to a new link. A copy this page opened or published, not
 * yet bound, is bound by the first reading of its link, whose naming of it was this page's own doing. Asked again when the
 * person comes back to the page, so a read that could not be made is tried again; what was read stands meanwhile.
 */
export function followFindingLinks(openId: string, tell: (links: FindingLinks) => void): () => void {
  const holder = teamHolderOf(openId)
  if (holder === null || !originTrustedHere(holder.id)) {
    tell(null)
    return () => {}
  }
  const { share, version } = holder.origin
  const bound = originMadeAtOf(holder.id)
  const follower = followForAccount(
    (token) => publishedFindings(share, version, openId, token, bound),
    // What was heard stands while it is asked for again, and through a refusal that says nothing of the right to read; it goes with one that does.
    (state: Followed<PublishedFindings | null>) => {
      const found = state.heard ? { share, version, ...state.heard } : null
      if (bound === null && found !== null) bindOriginTo(holder.id, found.linkMadeAt)
      tell(found === null ? null : { found, linkTo: linksTo(found) })
    },
  )
  const onReturn = () => {
    if (document.visibilityState === 'visible') follower.refresh()
  }
  document.addEventListener('visibilitychange', onReturn)
  return () => {
    document.removeEventListener('visibilitychange', onReturn)
    follower.stop()
  }
}
