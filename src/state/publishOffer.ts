import { useEffect, useState, useSyncExternalStore } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { originOf, ownedRecordOf, subscribeTeamLinks, teamLinkRevision } from './teamLinks.ts'

export function useTeamLinkRevision(): number {
  return useSyncExternalStore(subscribeTeamLinks, teamLinkRevision, teamLinkRevision)
}

/** Offers Publish when the signed-in Workspace account has this link's published base in this browser. */
export function usePublishOffer(openId: string): boolean {
  const [who, setWho] = useState(() => firebaseAuth().current())
  useEffect(() => firebaseAuth().whenChanged(setWho), [])
  useTeamLinkRevision()
  const from = originOf(openId)
  return Boolean(who?.hd && from && ownedRecordOf(from.share))
}
