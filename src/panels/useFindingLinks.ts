import { useCallback } from 'react'
import { versionLinkTo } from '../io/versionLink.ts'
import type { Finding } from '../rules/types.ts'
import { findingKey } from '../rules/types.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { followForAccount, type Followed } from './followForAccount.ts'
import { publishedFindings, type PublishedFindings } from './publishedFindings.ts'
import { useFollowing } from './useFollowing.ts'

/** What a link to one finding of the version is made from: the link and its version, and what the service says of that version. */
type VersionFindings = { share: string; version: number } & PublishedFindings

/** What the review holds of the version: what was read, or null while nothing has been. */
type Heard = { found: VersionFindings | null }

/** A link to one finding of the published version, or null where the version does not ask that finding. */
export type LinkToFinding = (finding: Finding) => string | null

/**
 * For the diagram `openId`, where it came from a team link: what the published version asks of it, read for the signed-in
 * account as every follower is, so another account is not shown the first one's. A version does not change, so it is read
 * once while the page lives: returning to the page or having a message answered asks for it again and is answered from what
 * was read, with the links standing meanwhile. The function returned gives the link to one finding of that version where the
 * version asks it, and null where it does not, so a card offers the link for a finding the version asks and for no other. It
 * gives null for everything where the diagram came from no team link, nobody is signed in, or the version could not be read.
 */
export function useFindingLinks(openId: string): LinkToFinding {
  const origin = teamOriginOf(openId)
  const share = origin?.share
  const version = origin?.version
  const follow = useCallback(
    (tell: (heard: Heard) => void) => {
      // What was heard of an origin the diagram no longer has is not to stand: the links go with it.
      if (share === undefined || version === undefined) {
        tell({ found: null })
        return null
      }
      return followForAccount(
        (token) => publishedFindings(share, version, openId, token),
        // What was heard stands while it is asked for again, and through a refusal that says nothing of the right to read; it goes with one that does.
        (state: Followed<PublishedFindings | null>) => tell({ found: state.heard ? { share, version, ...state.heard } : null }),
      )
    },
    [share, version, openId],
  )
  const { found } = useFollowing(follow, { found: null })
  return useCallback<LinkToFinding>(
    (finding) => {
      if (found === null || !found.asks.has(findingKey(finding))) return null
      const page = typeof window === 'undefined' ? '' : window.location.href
      return versionLinkTo(page, found.share, found.version, found.linkMadeAt, { diagram: found.diagram, rule: finding.ruleId, target: finding.targetId })
    },
    [found],
  )
}
