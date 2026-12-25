import { readToLimit, reply, type Allowed } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import { readReview } from '../reviewRules.ts'
import type { Env } from '../service.ts'
import { verifiedPerson } from './reader.ts'
import { admitWithoutTelling } from './team.ts'

/* Who reviews a version of a team link, and how it stands: `GET` and `POST /s/{id}/review`. */

async function readChange(request: Request) {
  try {
    const body = await readToLimit(request, 8 * 1024)
    if (body.ok) return readReview(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes)))
  } catch {
    // A partial body or decoder error can contain private words.
  }
  return 'word' as const
}

export async function teamReview(request: Request, env: Env, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: number): Promise<Response> {
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed)
  if (access instanceof Response) return access
  const person = verifiedPerson(access.who)
  if (request.method === 'POST') {
    if (!env.REVIEW_WRITES) return reply(503, allowed, { error: 'setup' })
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `review:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
    // Every request and every decision is recorded with an address.
    if (!person.email) return reply(403, allowed, { error: 'word' })
  } else if (request.method !== 'GET') return reply(404, allowed, { error: 'unknown' })

  const asked = request.method === 'POST' ? await readChange(request) : undefined
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  // Keep errors from the store, including fragments of unreadable review data, out of request logs.
  const result = await env.RECORDS!.review(access.record, person, asked).catch(() => null)
  if (result === null) return reply(503, allowed, { error: 'unknown' })
  if (!result) return reply(403, allowed, { error: 'restricted' })
  if ('error' in result) {
    if (result.error === 'review-role') return reply(403, allowed, { error: 'word' })
    // A version that is not kept, a link made again under the id, or content that is not what was asked about: the link itself stays open.
    if (result.error === 'review-missing') return reply(409, allowed, { error: 'none' })
    if (result.error === 'review-exists') return reply(409, allowed, { error: 'review-exists' })
    return reply(400, allowed, result)
  }
  return reply(asked?.action === 'request' ? 201 : 200, allowed, result)
}
