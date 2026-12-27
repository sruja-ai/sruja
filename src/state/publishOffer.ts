import { useEffect, useState, useSyncExternalStore } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { followAccount, signedInAs } from './account.ts'
import { originOf, ownedRecordOf, subscribeTeamLinks, teamLinkRevision } from './teamLinks.ts'

export function useTeamLinkRevision(): number {
  return useSyncExternalStore(subscribeTeamLinks, teamLinkRevision, teamLinkRevision)
}

/** Whether the signed-in account has the published version that this diagram's next publish stands on. */
export function hasPublishBase(diagramId: string): boolean {
  const from = originOf(diagramId)
  return from !== null && ownedRecordOf(from.share) !== null
}

/** Offers Publish when the signed-in Workspace account has this link's published base in this browser. */
export function usePublishOffer(openId: string): boolean {
  const [who, setWho] = useState(() => firebaseAuth().current())
  useEffect(() => followAccount((account) => setWho(signedInAs(account))), [])
  useTeamLinkRevision()
  return Boolean(who?.hd || who?.personalGoogle) && hasPublishBase(openId)
}
