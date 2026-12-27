import { create } from 'zustand'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { SignInError, signInErrorMessage } from '../io/signInError.ts'

/** Why a refused GitHub account was signed out, or null. Kept outside the buttons, because the sign-out can replace the sheet that held them. */
export const useSignInRefusal = create<{ message: string | null }>(() => ({ message: null }))

export const clearSignInRefusal = (): void => useSignInRefusal.setState({ message: null })

/** Keeps the message of a sign-in that ended in a sign-out, until someone is signed in. Returns false for any other error. */
export function keepSignInRefusal(error: unknown): boolean {
  if (!(error instanceof SignInError) || error.reason !== 'unverified-email') return false
  useSignInRefusal.setState({ message: signInErrorMessage(error) })
  // `whenChanged` can call back before it returns.
  let stop = () => {}
  stop = firebaseAuth().whenChanged((who) => {
    if (who === null) return
    clearSignInRefusal()
    stop()
  })
  return true
}
