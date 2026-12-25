import { firebaseAuth } from './firebaseAuth.ts'
import type { Reply } from './shareRequest.ts'

/** Runs a request with this person's token. Returns null when nobody is signed in, and `no-answer` when the token could not be renewed, as happens offline. */
export async function withToken<T>(ask: (token: string) => Promise<Reply<T> | null>): Promise<Reply<T> | null> {
  let token: string | null
  try {
    token = await firebaseAuth().idToken()
  } catch {
    return { ok: false, reason: 'no-answer' }
  }
  return token === null ? null : await ask(token)
}
