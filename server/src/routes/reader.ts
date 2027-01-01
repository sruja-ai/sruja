import { bindReader, mayRead, needsBinding, type AccessOutcome, type Person } from '../accessRules.ts'
import type { Env } from '../service.ts'
import { isAcceptedSignIn, isPersonalAccount, signedIn, type Who } from '../http.ts'
import type { LinkIdentity, ShareRecord, ShareStore } from '../records.ts'

export const TEAM_SESSION_MS = 7 * 24 * 60 * 60 * 1000

/** A refresh token can keep an old Workspace claim after someone leaves the company. */
export function signInIsFresh(who: Who, now: number): boolean {
  return typeof who.authTime === 'number' && now - who.authTime * 1000 <= TEAM_SESSION_MS
}

type ReadableLink = LinkIdentity & Pick<ShareRecord, 'id' | 'access' | 'expiresAt'>

export function matchesTeam(link: Pick<ShareRecord, 'personalTeam' | 'teamDomain' | 'access'>, who: Who, at: number): boolean {
  if (link.personalTeam) {
    return link.teamDomain === undefined && link.access?.audience === 'named' &&
      !!verifiedPerson(who).email && signInIsFresh(who, at) && isAcceptedSignIn(who)
  }
  // Only Google can say which Workspace an account belongs to.
  return who.signInProvider === 'google.com' && !!who.hd && who.hd === link.teamDomain
}

export const verifiedPerson = (who: Who): Person => ({ uid: who.uid, email: (who.emailVerified && who.email) || '' })

/** Checks the caller before returning even a title or a count. Only the first use of a verified address needs a transaction. */
export async function mayOpen(records: ShareStore, link: ReadableLink, who: Who, at: number): Promise<boolean> {
  if (link.mode !== 'team' || link.expiresAt.getTime() <= at || !matchesTeam(link, who, at)) return false
  if (!isAcceptedSignIn(who) || !signInIsFresh(who, at)) return false
  const person = verifiedPerson(who)
  if (!needsBinding(link, person)) return mayRead(link, who.uid)
  return claim(records, link, person)
}

type Claim = { person: Person; resolve: (allowed: boolean) => void; reject: (error: unknown) => void }
const pending = new WeakMap<ShareStore, Map<string, Claim[]>>()

/** A team opening one link together would otherwise compete for the same document.
 * Only group requests for the same store and link generation. Never cache permission. */
function claim(records: ShareStore, link: ReadableLink, person: Person): Promise<boolean> {
  const queues = pending.get(records) ?? new Map<string, Claim[]>()
  pending.set(records, queues)
  const key = JSON.stringify([link.id, link.mode, link.personalTeam, link.teamDomain, link.createdAt.getTime()])
  return new Promise((resolve, reject) => {
    const item = { person, resolve, reject }
    const waiting = queues.get(key)
    if (waiting) {
      waiting.push(item)
      return
    }
    const queue = [item]
    queues.set(key, queue)
    void drain(records, link, queue, () => queues.delete(key))
  })
}

async function drain(records: ShareStore, link: ReadableLink, queue: Claim[], done: () => void) {
  // Collect calls arriving together. Later arrivals wait for the current commit.
  await Promise.resolve()
  while (queue.length) {
    const batch = queue.splice(0, 100)
    try {
      const result = await records.changeAccess(link.id, link, current => {
        let outcome: AccessOutcome = { ok: false, reason: 'not-allowed' }
        for (const { person } of batch) {
          const next = bindReader(outcome.ok ? outcome : current, person)
          if (next.ok) outcome = next
        }
        return outcome
      })
      // Firestore may retry the callback. Only the committed state can grant a read.
      for (const item of batch) item.resolve(result !== 'gone' && result.ok && mayRead(result, item.person.uid))
    } catch (error) {
      for (const item of batch) item.reject(error)
    }
  }
  done()
}

/**
 * Who may use a team link right now. Workspace links require a Google sign-in, a Workspace `hd`, and a sign-in newer than
 * seven days — a refresh token keeps minting tokens with the old `hd` long after someone left the company.
 */
export async function signInForTeam(request: Request, env: Env, at: number): Promise<Who | 'refused' | null> {
  const auth = await signedIn(request, env)
  return auth === null || auth === 'refused' || signInServesTeams(auth, at) ? auth : 'refused'
}

/** Whether a verified sign-in may be used for team links: confirmed since the last account change, and new enough. */
export function signInServesTeams(who: Who, at: number): boolean {
  if (who.needsSession) return false
  // Named-only personal links check freshness in matchesTeam or on first publish.
  return (!who.hd && !isPersonalAccount(who)) || signInIsFresh(who, at)
}
