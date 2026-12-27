import { useEffect, useState, useSyncExternalStore } from 'react'
import { subscribeTeamLinks, teamLinkRevision } from '../state/teamLinks.ts'
import type { LinkToFinding } from './findingLinkFollow.ts'

export type { LinkToFinding } from './findingLinkFollow.ts'

const NOTHING: LinkToFinding = () => null

/**
 * For the diagram `openId`, where it came from a team link and its copy can be relied on as to which link it means: what
 * the published version asks of it, read for the signed-in account, so another account is not shown the first one's. A
 * version does not change, so it is read once while the page lives: returning to the page asks for it again and is answered
 * from what was read, with the links standing meanwhile. The function returned gives the link to one finding of that
 * version where the version asks it, and null where it does not, so a card offers the link for a finding the version asks
 * and for no other; for everything else too, where the diagram came from no team link, nobody is signed in, the version
 * could not be read, or the copy is not bound to the link instance it came from. What the links are made from, and the
 * reading, are fetched only for a diagram that came from a link, and asked again as the kept links change.
 */
export function useFindingLinks(openId: string): LinkToFinding {
  const revision = useSyncExternalStore(subscribeTeamLinks, teamLinkRevision, teamLinkRevision)
  const [heard, setHeard] = useState<{ revision: number; linkTo: LinkToFinding } | null>(null)
  useEffect(() => {
    let stopped = false
    let stop = () => {}
    // A reading whose code could not be fetched leaves the links unoffered, and the review as it is.
    void import('./findingLinkFollow.ts')
      .then(({ followFindingLinks }) => {
        if (stopped) return
        stop = followFindingLinks(openId, (links) => setHeard({ revision, linkTo: links?.linkTo ?? NOTHING }))
      })
      .catch(() => {})
    return () => {
      stopped = true
      stop()
    }
  }, [openId, revision])
  // What was heard before the kept links last changed stands for nothing: the links go with the link they were made from.
  return heard !== null && heard.revision === revision ? heard.linkTo : NOTHING
}
