import { pageStorage } from './storage.ts'

/** Holds "1" while someone is signed in on this browser and "0" once nobody is. It never says who. */
export const SIGN_IN_NOTE = 'sruja:auth:signed-in'

/** Returns whether someone was signed in here when Firebase last answered, or null when it never has. */
export function signInNote(): boolean | null {
  try {
    const note = pageStorage().getItem(SIGN_IN_NOTE)
    return note === null ? null : note === '1'
  } catch {
    return null
  }
}

/** Notes whether someone is signed in, so the next page load knows without loading Firebase. */
export function noteSignIn(isSignedIn: boolean): void {
  try {
    pageStorage().setItem(SIGN_IN_NOTE, isSignedIn ? '1' : '0')
  } catch {
    // Without the note, the next page load looks for a saved session instead.
  }
}
