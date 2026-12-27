import { useEffect, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { useDirectorySearch } from '../state/directorySearch.ts'

/** The account whose Workspace directory can be searched, or why there is none. `clearing` lasts until the last account's search is gone. */
export type WorkspaceAccount = { state: 'signed-out' } | { state: 'clearing' } | { state: 'no-workspace'; note: string } | { state: 'ready'; owner: string }

/** Follows the sign-in, and keeps the search of the directory to that account. */
export function useWorkspaceAccount(): WorkspaceAccount {
  const [who, setWho] = useState<SignedIn | null>(() => firebaseAuth().current())
  const keepFor = useDirectorySearch((state) => state.keepFor)
  const owner = useDirectorySearch((state) => state.owner)

  useEffect(() => firebaseAuth().whenChanged(setWho), [])
  useEffect(() => keepFor(who), [keepFor, who])

  if (who === null) return { state: 'signed-out' }
  if (who.hd === null) {
    return {
      state: 'no-workspace',
      note: who.sessionFailed ? 'We could not confirm your Workspace just now, so its directory stays closed. Try again under My links.' : 'The directory is for Google Workspace accounts. You are signed in with a personal account.',
    }
  }
  // The account can have changed while the directory was closed. Nothing of the last search is shown before it is cleared.
  return owner === null || owner !== ownerOf(who) ? { state: 'clearing' } : { state: 'ready', owner }
}
