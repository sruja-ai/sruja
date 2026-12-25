import { shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import type { LinkedSystemNamesState } from '../state/linkedSystemNames.ts'

/** What to show for the system a block stands for. `canRetry` is set when asking again may give another answer. */
export type LinkedSystemWords = { title?: string; team?: string; note?: string; canOpen: boolean; canRetry?: boolean }

const TEMPORARY: ReadonlySet<Refusal> = new Set<Refusal>(['no-answer', 'often', 'bad-answer', 'setup', 'unknown'])

function refusedWords(reason: Refusal): LinkedSystemWords {
  if (reason === 'no-answer') return { note: 'This system cannot be opened now: the share service did not answer. Your diagram works as before.', canOpen: false, canRetry: true }
  if (reason === 'none') return { note: 'This system cannot be opened. Its link was stopped or has run out.', canOpen: false }
  if (reason === 'team') return { note: 'This system cannot be opened with this account. Sign in with the Workspace account it was shared with.', canOpen: false }
  if (reason === 'word') return { note: 'Your sign-in is too old to look this system up. Open it to sign in again.', canOpen: true }
  return { note: `This system cannot be opened now. ${shareRefusalReason(reason, 'open')}`, canOpen: false, canRetry: TEMPORARY.has(reason) }
}

/** Says what is known of a linked system. The name and team are there only when the directory gave them to this person. */
export function linkedSystemWords(link: string, state: Pick<LinkedSystemNamesState, 'owner' | 'names' | 'unlisted' | 'refusal'>, hasSignIn: boolean): LinkedSystemWords {
  if (!hasSignIn) return { note: 'This copy of the app has no sign-in, so the system cannot be opened here.', canOpen: false }
  if (state.owner === null) return { note: 'Sign in to see which system this is.', canOpen: true }
  const known = state.names[link]
  if (known) return { title: known.title || 'Untitled system', team: known.team || 'Team unknown', canOpen: true }
  if (state.refusal !== null) return refusedWords(state.refusal)
  const access = state.unlisted[link]
  if (access === 'opens') return { note: 'This system is not in your Workspace directory, so its name is not shown. You can still open it.', canOpen: true }
  if (access) return refusedWords(access)
  return { note: 'Looking the system up…', canOpen: true }
}
