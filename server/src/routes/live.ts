import type { Allowed } from '../http.ts'
import { reply, withinReadBudget } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { admitTeammate } from './team.ts'

/*
 * `GET /s/<name>/live`: whether a live session is running on the link, for someone who may open the link. The reader's
 * page asks this to offer joining; the owner's to offer starting. It names the session and its last frame, and carries
 * no diagram. The socket itself is opened on the same path, and `main.ts` hands its upgrade to the live sessions.
 */

export async function teamLive(request: Request, env: Env, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  // Every open page asks this four times a minute, and each ask reads the session document, so it takes the read budget.
  if (!(await withinReadBudget(env, access.who.uid))) return reply(429, allowed, { error: 'often' })
  return reply(200, allowed, await env.LIVE!.status(access.record))
}
