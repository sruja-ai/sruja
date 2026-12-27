import { signInIsFresh } from './reader.ts'
import { NOTICE_LIMIT, type NoticeList, type NoticesRead } from '../../../src/io/linkNotices.ts'
import { isThreadId } from '../feedbackRules.ts'
import { isPersonalAccount, readToLimit, reply, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import { mayOpen } from './reader.ts'
import { signInForTeam } from './team.ts'

/* The discussions that wait for the caller, on every link: `GET /me/notices`, and `POST /me/notices/read` once they are read. */

/** Returns the caller, or the answer that refuses them. */
async function signedInCaller(request: Request, env: Env, allowed: Allowed, now: number): Promise<Who | Response> {
  const who = env.RECORDS ? await signInForTeam(request, env, now) : null
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  return who.hd || (isPersonalAccount(who) && signInIsFresh(who, now)) ? who : reply(403, allowed, { error: 'team' })
}

/** Lists what the caller may open now. What is left out is not counted either, so a lost link does not show even as a number. */
export async function myNotices(request: Request, env: Env, allowed: Allowed, now: number): Promise<Response> {
  const who = await signedInCaller(request, env, allowed, now)
  if (who instanceof Response) return who
  const records = env.RECORDS!
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `notices:${who.uid}` })).success) return reply(429, allowed, { error: 'often' })
  try {
    const notices = await records.noticesFor(who.uid, (link) => mayOpen(records, link, who, now))
    return reply(200, allowed, { notices } satisfies NoticeList)
  } catch {
    // An error of the store can hold private words, which must stay out of request logs.
    return reply(503, allowed, { error: 'unknown' })
  }
}

function isRead(value: unknown): value is NoticesRead {
  const threads = (value as { threads?: unknown } | null)?.threads
  return Array.isArray(threads) && threads.length > 0 && threads.length <= NOTICE_LIMIT
    && threads.every((one) => isThreadId(one?.id) && Number.isSafeInteger(one.messages) && one.messages > 0)
}

async function readBody(request: Request): Promise<NoticesRead | null> {
  try {
    const body = await readToLimit(request, 8 * 1024)
    const value: unknown = body.ok ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes)) : null
    return isRead(value) ? value : null
  } catch {
    return null
  }
}

/** Answers the same whether a thread was waiting or not, so it says nothing about a link the caller has lost. */
export async function markNoticesRead(request: Request, env: Env, allowed: Allowed, now: number): Promise<Response> {
  if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })
  const who = await signedInCaller(request, env, allowed, now)
  if (who instanceof Response) return who
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `notices-read:${who.uid}` })).success) return reply(429, allowed, { error: 'often' })
  const read = await readBody(request)
  if (!read) return reply(400, allowed, { error: 'word' })
  try {
    const records = env.RECORDS!
    if (who.signInProvider !== 'google.com') {
      // One Firebase user can hold both sign-ins, so GitHub may clear only the notices it can see.
      const shown = new Set((await records.noticesFor(who.uid, (link) => mayOpen(records, link, who, now))).map((one) => one.thread))
      read.threads = read.threads.filter((one) => shown.has(one.id))
    }
    await records.markNoticesRead(who.uid, read)
    return reply(200, allowed, { ok: true })
  } catch {
    return reply(503, allowed, { error: 'unknown' })
  }
}
