import type { Who } from '../../server/src/http.ts'
import { watchingList } from '../../server/src/routes/session.ts'
import { answer } from '../../server/src/service.ts'
import { shareRecords } from '../../server/src/shareRecords.ts'
import { aFakeDb } from '../../server/test/shareDb.ts'
import type { Env } from '../../server/src/service.ts'

/** The real share service with team links, over a database in memory. A request signs in with the person's id as its token. `over` adds what a walk needs, such as a Slack provider that stands in for Slack. */
export function fakeTeamService(now: () => number = Date.now, dependants = false, over: Partial<Env> = {}) {
  const records = over.RECORDS ?? shareRecords(aFakeDb(), () => new Date(now()))
  const people = new Map<string, Who>()
  const signUp = (uid: string, hd?: string, email = `${uid}@${hd ?? 'mail.example'}`) => {
    people.set(uid, { uid, hd, personalGoogle: !hd, email, emailVerified: true, authTime: now() / 1000, signInProvider: 'google.com' })
  }
  const request = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const asked = new Request(input, init)
    // The Node server answers this path itself, outside `answer`.
    if (new URL(asked.url).pathname === '/me/watching') {
      const who = people.get(asked.headers.get('Authorization')?.replace('Bearer ', '') ?? '')
      return who ? Response.json({ watching: await watchingList(records, who, now()) }) : Response.json({ error: 'word' }, { status: 401 })
    }
    return answer(asked, {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      RECORDS: records,
      verifyFirebase: async (token) => people.get(token) ?? null,
      clientAddress: () => '192.0.2.1',
      FEEDBACK_WRITES: true,
      REVIEW_WRITES: true,
      DEPENDANTS: dependants,
      NOTICE_WRITES: true,
      ...over,
    }, now)
  }
  return { signUp, request }
}
