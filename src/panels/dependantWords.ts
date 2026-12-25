import type { Refusal } from '../io/shareRequest.ts'

/** Says why the systems that depend on this one could not be read. */
export function dependantRefusalWords(reason: Refusal): string {
  if (reason === 'often') return 'That was asked too often. Wait a minute, then try again.'
  if (reason === 'word') return 'Your sign-in is too old to show this. Sign in again.'
  if (reason === 'team') return 'Sign in with the Workspace account this system was shared with.'
  if (reason === 'none') return 'The team link of this system was stopped, has run out, or is closed to you.'
  if (reason === 'no-answer') return 'The share service did not answer.'
  return 'This could not be read just now.'
}
