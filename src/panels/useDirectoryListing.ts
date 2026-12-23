import { useCallback, useEffect, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { shareRefusalReason } from '../io/share.ts'
import type { Refusal, Reply } from '../io/share.ts'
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

/** Stands for a request that was not sent. It is never shown. */
const NOT_SENT = { ok: false, reason: 'no-answer' } as const

/** Runs a request with this person's token. Returns null when nobody is signed in, and `no-answer` when the token could not be renewed, as happens offline. */
async function withToken<T>(ask: (token: string) => Promise<Reply<T>>): Promise<Reply<T> | null> {
  let token: string | null
  try {
    token = await firebaseAuth().idToken()
  } catch {
    return { ok: false, reason: 'no-answer' }
  }
  return token === null ? null : await ask(token)
}

/** Reads and changes whether a team link is in the Workspace directory. An answer for an earlier link or sign-in is dropped. */
export function useDirectoryListing(id: string): DirectoryListingState {
  const [listing, setListing] = useState<DirectoryListing | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // Goes up with each read that is sent and each change of account, so that a late answer to an earlier one is known.
  const session = useRef(0)
  // Goes up with each read, sent or not.
  const latestRead = useRef(0)
  // The token of the request that is under way or was answered well, or null when the next read must ask.
  const askedWith = useRef<string | null>(null)

  const read = useCallback(async () => {
    const began = ++latestRead.current
    let at = 0
    const heard = await withToken(async (token) => {
      // Firebase tells of one sign-in several times as a sheet opens. The request already sent for it is enough.
      if (began !== latestRead.current || token === askedWith.current) return NOT_SENT
      askedWith.current = token
      at = ++session.current
      return await fetchDirectoryListing(id, token)
    })
    if (heard === NOT_SENT) return
    if (at === 0) {
      // Nobody is signed in, or the token could not be renewed. A later read says it instead of this one.
      if (began !== latestRead.current) return
      session.current++
    } else if (at !== session.current) return
    if (!heard?.ok) askedWith.current = null
    setIsSaving(false)
    setListing(heard?.ok ? heard.value : null)
    setTrouble(heard && !heard.ok && WORTH_RETRY.includes(heard.reason) ? 'Could not check whether this link is in the Workspace directory.' : null)
  }, [id])

  useEffect(() => {
    if (!firebaseAuth().available) return
    askedWith.current = null
    let account = firebaseAuth().current()?.uid
    // This calls back at once as well, which makes the first read.
    return firebaseAuth().whenChanged((who) => {
      // What the last account could see goes away at once, not when the answer for the next one comes.
      if (who?.uid !== account) {
        session.current++
        askedWith.current = null
        setListing(null)
        setTrouble(null)
        setIsSaving(false)
      }
      account = who?.uid
      void read()
    })
  }, [read])

  const setListed = (isListed: boolean) => {
    if (isSaving) return
    const at = session.current
    setIsSaving(true)
    setTrouble(null)
    void (async () => {
      const saved = await withToken((token) => setDirectoryListed(id, isListed, token))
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
