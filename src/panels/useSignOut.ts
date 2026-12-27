import { useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'

/** Signs out. `onTrouble` is told why it did not go through, and null when a new try starts. */
export function useSignOut(onTrouble: (reason: string | null) => void): { signingOut: boolean; signOut: () => Promise<void> } {
  const [signingOut, setSigningOut] = useState(false)
  const signOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    onTrouble(null)
    try {
      await firebaseAuth().signOut()
    } catch {
      onTrouble('Could not sign you out. You are still signed in on this browser. Try again.')
    } finally {
      setSigningOut(false)
    }
  }
  return { signingOut, signOut }
}
