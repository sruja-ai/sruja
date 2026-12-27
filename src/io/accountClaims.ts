/*
 * Reads who is signed in from the claims of a Firebase user. Loaded with Firebase, so the first page load does not carry it.
 */

import type { SignedIn } from './firebaseAuth.ts'
import { pageStorage } from './storage.ts'
import type { StorageLike } from './storage.ts'

export type UserLite = {
  uid: string
  email: string | null
  getIdToken(force?: boolean): Promise<string>
  getIdTokenResult(): Promise<{ claims: Record<string, unknown> }>
}

function hdOf(claims: Record<string, unknown>): string | null {
  const hd = claims.hd
  return typeof hd === 'string' && hd !== '' ? hd : null
}

/** Where the note of a sign-in left unconfirmed is kept, so a reload does not make a doubtful account look personal. */
const UNSURE = 'sruja:auth:unsure'

/** Whether the last sign-in left this person's Workspace unconfirmed. Kept where the browser keeps its notes, under this person's id: claims that say nothing of a Workspace are not, by themselves, a personal account — and a note is nobody's but its own. */
export function leftUnsure(storage: StorageLike = pageStorage(), uid: string): boolean {
  return storage.getItem(UNSURE) === uid
}

/** Writes the note of a sign-in whose confirm did not go through, or takes it away when the Workspace is confirmed or the person signs out. A browser that keeps no notes still tells the truth for this visit. */
export function noteUnsure(storage: StorageLike = pageStorage(), uid: string, unsure: boolean): void {
  try {
    if (unsure) storage.setItem(UNSURE, uid)
    else storage.removeItem(UNSURE)
  } catch {
    // The note is not worth a broken page.
  }
}

/** Reads a GitHub sign-in. Google's claims can remain on the same user and are ignored. Only the address the service confirmed is used. */
function githubAccountOf(uid: string, { githubSub, githubEmail, githubCheckedAt }: Record<string, unknown>): SignedIn {
  const email = typeof githubEmail === 'string' && githubEmail !== '' ? githubEmail : null
  const isConfirmed = email !== null && typeof githubSub === 'string' && githubSub !== '' && typeof githubCheckedAt === 'number' && !leftUnsure(pageStorage(), uid)
  return { uid, email, hd: null, provider: 'github', ...(isConfirmed ? { personalGithub: true } : { sessionFailed: true }) }
}

/** Reads who a Firebase user is from the claims of their ID token. */
export async function ofUser(user: UserLite | null, hdHint: string | null): Promise<SignedIn | null> {
  if (!user) return null
  const claims = await user
    .getIdTokenResult()
    .then((result) => result.claims)
    .catch(() => null)
  // The same uid can have changed provider, so nothing that depends on it is kept.
  if (!claims) return { uid: user.uid, email: user.email, hd: null, provider: 'unknown', sessionFailed: true }
  const { sign_in_provider: provider, identities } = (claims.firebase ?? {}) as { sign_in_provider?: unknown; identities?: Record<string, unknown> }
  const both = identities?.['google.com'] && identities['github.com'] ? { hasBothProviders: true as const } : {}
  if (provider === 'github.com') return { ...githubAccountOf(user.uid, claims), ...both }
  const hd = hdOf(claims) ?? hdHint
  // The claims say nothing of a Workspace: a personal account — unless this person's last sign-in left its confirm unfinished.
  if (hd !== null) return { uid: user.uid, email: user.email, hd, ...both }
  return { uid: user.uid, email: user.email, hd, ...(leftUnsure(pageStorage(), user.uid) ? { sessionFailed: true } : claims.personalGoogle === true ? { personalGoogle: true } : {}), ...both }
}
