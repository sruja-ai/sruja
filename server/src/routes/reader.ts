import { bindReader, mayRead, needsBinding, type Person } from '../accessRules.ts'
import type { Who } from '../http.ts'
import type { LinkIdentity, ShareRecord, ShareStore } from '../records.ts'

/** A refresh token can keep an old Workspace claim after someone leaves the company. */
export function signInIsFresh(who: Who, now: number): boolean {
  return typeof who.authTime === 'number' && now - who.authTime * 1000 <= 7 * 24 * 60 * 60 * 1000
}

type ReadableLink = LinkIdentity & Pick<ShareRecord, 'id' | 'access' | 'expiresAt'>

export const verifiedPerson = (who: Who): Person => ({ uid: who.uid, email: (who.emailVerified && who.email) || '' })

/** Checks the caller before returning even a title or a count. Only the first use of a verified address needs a transaction. */
export async function mayOpen(records: ShareStore, link: ReadableLink, who: Who, at: number): Promise<boolean> {
  if (link.mode !== 'team' || link.expiresAt.getTime() <= at || !who.hd || who.hd !== link.teamDomain) return false
  if (who.signInProvider !== 'google.com' || !signInIsFresh(who, at)) return false
  const person = verifiedPerson(who)
  if (!needsBinding(link, person)) return mayRead(link, who.uid)
  const result = await records.changeAccess(link.id, link, (current) => bindReader(current, person))
  return result !== 'gone' && result.ok
}
