import { signInIsFresh } from './reader.ts'
import { isPersonalAccount, reply, type Allowed } from '../http.ts'
import type { Env } from '../service.ts'
import { signInForTeam } from './team.ts'

/**
 * Answers `POST /s/{id}/cancel`, sent when the answer to a first publish was lost: whether it made a link. Where it did not,
 * it no longer can. Someone else's link is answered like none.
 */
export async function cancelTeam(request: Request, env: Env, name: string, allowed: Allowed, at: number): Promise<Response> {
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!who.hd && !(isPersonalAccount(who) && signInIsFresh(who, at))) return reply(403, allowed, { error: 'team' })
  if (!env.RECORDS) return reply(503, allowed, { error: 'setup' })
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `access:${who.uid}` })).success) return reply(429, allowed, { error: 'often' })
  // One Firebase user can hold both sign-ins. GitHub is not told about a Workspace link that its user owns.
  if (who.signInProvider !== 'google.com') {
    const record = await env.RECORDS.get(name)
    if (record && !record.personalTeam) return reply(403, allowed, { error: 'team' })
  }
  return reply(200, allowed, { made: (await env.RECORDS.cancelFirstPublish(name, who.uid)) === 'made' })
}
