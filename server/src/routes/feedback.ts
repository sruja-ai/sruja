import { readFeedback } from '../feedbackRules.ts'
import { readToLimit, reply, withinReadBudget, type Allowed } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { verifiedPerson } from './reader.ts'
import { admitWithoutTelling } from './team.ts'

async function readChange(request: Request) {
  try {
    const body = await readToLimit(request, 24 * 1024)
    if (body.ok) return readFeedback(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes)))
  } catch {
    // A partial body or decoder error can contain private words.
  }
  return 'word' as const
}

export async function teamFeedback(request: Request, env: Env, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: number): Promise<Response> {
  const access = await admitWithoutTelling(request, env, record, gone, now, allowed)
  if (access instanceof Response) return access
  const person = verifiedPerson(access.who)
  if (request.method === 'POST') {
    if (!env.FEEDBACK_WRITES) return reply(503, allowed, { error: 'setup' })
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `feedback:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
    if (!person.email) return reply(403, allowed, { error: 'word' })
  } else if (request.method === 'GET') {
    // The full list costs a link read and up to a hundred thread reads, so it is counted like a write. The tasks
    // projection costs the same store read, but the portfolio scan calls it once per link, so it takes the account's
    // wider read budget instead (#1002).
    if (new URL(request.url).searchParams.get('view') === 'tasks') {
      if (!(await withinReadBudget(env, person.uid))) return reply(429, allowed, { error: 'often' })
    } else if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `feedback-read:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  } else return reply(404, allowed, { error: 'unknown' })

  const asked = request.method === 'POST' ? await readChange(request) : undefined
  if (typeof asked === 'string') return reply(400, allowed, { error: asked })
  const tasksOnly = !asked && new URL(request.url).searchParams.get('view') === 'tasks'
  // Keep errors from the store, including fragments of unreadable thread data, out of request logs.
  const result = await env.RECORDS!.feedback(access.record, person, tasksOnly ? 'tasks' : asked, env.NOTICE_WRITES).catch(() => null)
  if (result === null) return reply(503, allowed, { error: 'unknown' })
  if (!result) return reply(403, allowed, { error: 'restricted' })
  if ('error' in result) {
    if (result.error === 'feedback-role') return reply(403, allowed, { error: 'word' })
    if (result.error === 'feedback-stale') return reply(409, allowed, { error: 'none' })
    // A missing target or thread leaves the link itself open.
    if (result.error === 'feedback-target' || result.error === 'feedback-missing') return reply(409, allowed, { error: 'none' })
    return reply(400, allowed, result)
  }
  if (tasksOnly) return 'tasks' in result ? reply(200, allowed, result) : reply(503, allowed, { error: 'unknown' })
  return reply(asked?.action === 'start' ? 201 : 200, allowed, result)
}
