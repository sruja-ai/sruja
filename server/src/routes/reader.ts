import { bindReader, mayRead, needsBinding, type Person } from '../accessRules.ts'
import type { Env } from '../service.ts'
import { signedIn, type Who } from '../http.ts'
import type { LinkIdentity, ShareRecord, ShareStore } from '../records.ts'

/** A refresh token can keep an old Workspace claim after someone leaves the company. */
export function signInIsFresh(who: Who, now: number): boolean {
  return typeof who.authTime === 'number' && now - who.authTime * 1000 <= 7 * 24 * 60 * 60 * 1000
}

type ReadableLink = LinkIdentity & Pick<ShareRecord, 'id' | 'access' | 'expiresAt'>

export function matchesTeam(link: Pick<ShareRecord, 'personalTeam' | 'teamDomain' | 'access'>, who: Who, at: number): boolean {
  if (link.personalTeam) {
    return link.teamDomain === undefined && link.access?.audience === 'named' &&
      !!verifiedPerson(who).email && signInIsFresh(who, at) && who.signInProvider === 'google.com'
  }
  return !!who.hd && who.hd === link.teamDomain
}

export const verifiedPerson = (who: Who): Person => ({ uid: who.uid, email: (who.emailVerified && who.email) || '' })

/** Checks the caller before returning even a title or a count. Only the first use of a verified address needs a transaction. */
export async function mayOpen(records: ShareStore, link: ReadableLink, who: Who, at: number): Promise<boolean> {
  if (link.mode !== 'team' || link.expiresAt.getTime() <= at || !matchesTeam(link, who, at)) return false
  if (who.signInProvider !== 'google.com' || !signInIsFresh(who, at)) return false
  const person = verifiedPerson(who)
  if (!needsBinding(link, person)) return mayRead(link, who.uid)
  const result = await records.changeAccess(link.id, link, (current) => bindReader(current, person))
  return result !== 'gone' && result.ok
}

/**
 * Who may use a team link right now. Workspace links require a Google sign-in, a Workspace `hd`, and a sign-in newer than
 * seven days — a refresh token keeps minting tokens with the old `hd` long after someone left the company.
 */
export async function signInForTeam(request: Request, env: Env, at: number): Promise<Who | 'refused' | null> {
  const auth = await signedIn(request, env)
  if (auth === 'refused') return 'refused'
  if (auth === null) return null
  // Named-only personal links check freshness in matchesTeam or on first publish.
  if (!auth.hd && !auth.personalGoogle) return auth
  if (!signInIsFresh(auth, at)) return 'refused'
  return auth
}
