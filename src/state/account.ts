import { useEffect, useState } from 'react'
import { firebaseAuth, onSignInChange, ownerOf } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { noteDrawingAccount } from '../io/drawingResume.ts'
import { noteSignIn, SIGN_IN_NOTE, signInNote } from '../io/signInNote.ts'

/**
 * Who is signed in, as far as the page knows. `unknown` is a browser with no note of a sign-in yet, `checking` waits for
 * Firebase to confirm the note, and `unreachable` means Firebase could not be loaded to ask.
 */
export type Account = { state: 'unknown' | 'checking' | 'signed-out' | 'unreachable' } | { state: 'signed-in'; who: SignedIn }

/** Returns the signed-in person, or null while nobody is known to be signed in. */
export const signedInAs = (account: Account): SignedIn | null => (account.state === 'signed-in' ? account.who : null)

function accountNow(): Account {
  const who = firebaseAuth().current()
  if (who) return { state: 'signed-in', who }
  const note = signInNote()
  return { state: note === null ? 'unknown' : note ? 'checking' : 'signed-out' }
}

/** Returns whether Firebase may have a session saved here. True when the browser cannot say. */
async function mayHaveSession(): Promise<boolean> {
  try {
    return (await indexedDB.databases()).some((one) => one.name === 'firebaseLocalStorageDb')
  } catch {
    return true
  }
}

/**
 * Follows the sign-in like `whenChanged`, but loads Firebase only in a browser that had a sign-in, so other visitors do
 * not download it at startup. A later sign-in, here or in another tab, is still heard. Returns a function that stops it.
 */
export function followAccount(listen: (account: Account) => void): () => void {
  const auth = firebaseAuth()
  if (!auth.available) return () => {}
  let isOver = false
  const hear = (who: SignedIn | null) => {
    noteDrawingAccount(ownerOf(who))
    if (!isOver) listen(who ? { state: 'signed-in', who } : { state: 'signed-out' })
  }
  let stopAuth = onSignInChange(hear)
  let isLoading = false
  const load = () => {
    if (isOver || isLoading) return
    isLoading = true
    stopAuth()
    // whenChanged also calls back at once, before Firebase has looked for a session. A null then is not an answer.
    let isAnswer = false
    stopAuth = auth.whenChanged((who) => {
      if (isAnswer || who) hear(who)
    })
    isAnswer = true
    // whenChanged says nothing when Firebase cannot be loaded, so a token is asked for to find out.
    if (auth.current() === null) {
      auth.idToken().catch(() => {
        if (!isOver && auth.current() === null) listen({ state: 'unreachable' })
      })
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === SIGN_IN_NOTE && signInNote()) load()
  }
  globalThis.addEventListener?.('storage', onStorage)

  const { state } = accountNow()
  if (state === 'unknown') {
    void mayHaveSession().then((may) => {
      // The note can say so by now, when someone signed in meanwhile.
      if (may || signInNote()) return load()
      noteSignIn(false)
      hear(null)
    })
  } else if (state !== 'signed-out') load()

  return () => {
    isOver = true
    stopAuth()
    globalThis.removeEventListener?.('storage', onStorage)
  }
}

/** Returns the account and keeps it up to date. `checkAgain` retries after `unreachable`. */
export function useAccount(enabled = true): { account: Account; checkAgain: () => void } {
  const [account, setAccount] = useState(accountNow)
  const [checks, setChecks] = useState(0)
  useEffect(() => enabled ? followAccount(setAccount) : undefined, [checks, enabled])
  return {
    account,
    checkAgain: () => {
      setAccount({ state: 'checking' })
      setChecks((count) => count + 1)
    },
  }
}
