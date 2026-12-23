import { useCallback, useEffect, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { fetchDirectoryListing, setDirectoryListed } from '../io/workspaceDirectory.ts'
import type { DirectoryListing } from '../io/workspaceDirectory.ts'

/** The refusals that asking again can change. The others mean the link is not this person's to list. */
const WORTH_RETRY: readonly Refusal[] = ['no-answer', 'bad-answer', 'often']

export type DirectoryListingState = {
  /** Null while it is being read, and for anyone but the owner of the link. */
  listing: DirectoryListing | null
  isSaving: boolean
  /** Why the last request did nothing, or null. */
  trouble: string | null
  setListed: (isListed: boolean) => void
  retry: () => void
}

/** Reads and changes whether a team link is in the Workspace directory. An answer for an earlier link or sign-in is dropped. */
export function useDirectoryListing(id: string): DirectoryListingState {
  const [listing, setListing] = useState<DirectoryListing | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // Goes up with each change of link or sign-in, so that a late answer to an earlier one is known.
  const session = useRef(0)

  const read = useCallback(async () => {
    const at = ++session.current
    const token = await firebaseAuth().idToken()
    const heard = token ? await fetchDirectoryListing(id, token) : null
    if (at !== session.current) return
    setIsSaving(false)
    setListing(heard?.ok ? heard.value : null)
    setTrouble(heard && !heard.ok && WORTH_RETRY.includes(heard.reason) ? 'Could not check whether this link is in the Workspace directory.' : null)
  }, [id])

  useEffect(() => {
    if (!firebaseAuth().available) return
    void read()
    return firebaseAuth().whenChanged(() => void read())
  }, [read])

  const setListed = (isListed: boolean) => {
    if (isSaving) return
    const at = session.current
    setIsSaving(true)
    setTrouble(null)
    void (async () => {
      const token = await firebaseAuth().idToken()
      const saved = token ? await setDirectoryListed(id, isListed, token) : null
      if (at !== session.current) return
      setIsSaving(false)
      if (saved?.ok) setListing((current) => current && { ...current, listed: isListed })
      else setTrouble(saved === null ? 'Sign in again to change this.' : listingRefusalReason(saved.reason))
    })()
  }

  return { listing, isSaving, trouble, setListed, retry: () => void read() }
}

function listingRefusalReason(reason: Refusal): string {
  if (reason === 'none') return 'This link has been stopped or has run out, so it cannot be listed.'
  if (reason === 'no-answer') return 'The share service did not answer, so this may not have changed. Try again.'
  if (reason === 'word') return 'Sign in again to change this.'
  return shareRefusalReason(reason, 'publish')
}
