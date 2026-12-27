import { askShareService, sharingOn } from './share.ts'

/*
 * Whether the share service accepts GitHub accounts. It is asked once, when the first screen with a sign-in opens, and
 * the answer is kept for as long as the page is open.
 */

/** Shown before GitHub asks for consent. */
export const GITHUB_EMAIL_NOTE = 'Sruja reads your GitHub email address, even if it is private.'

let isOn: boolean | null = null

/** Whether the service has said that it accepts GitHub accounts. False until it has answered. */
export const isGithubSignInOn = (): boolean => isOn === true

/** Records what the service said of GitHub sign-in, or forgets it with null (tests). */
export function githubSignInIs(on: boolean | null): void {
  isOn = on
}

/** Returns whether the service accepts GitHub accounts. False when it cannot be reached, and then the next call asks again. */
export async function askGithubSignIn(): Promise<boolean> {
  if (isOn !== null || !sharingOn()) return isGithubSignInOn()
  const asked = await askShareService()
  if (asked.ok) isOn = asked.value.githubSignIn === true
  return isGithubSignInOn()
}

/** Asks for the sign-in a team link needs. It names Google only while that is the only choice. */
export const signInForTeamLinksMessage = (): string => (isGithubSignInOn() ? 'Sign in to make a team link.' : 'Sign in with Google to make a team link.')
