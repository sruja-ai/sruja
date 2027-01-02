import { READER_LIMIT } from '../../../src/io/shareProtocol.ts'
import type { AccessRequest, AccessRequestOn } from '../../../src/io/linkAccess.ts'
import { readToLimit, reply, withinReadBudget, type Allowed } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { accessFor, changeAccess, changeShownAccess, mayPublish, mayRead, workspaceWide, type AccessOutcome } from '../accessRules.ts'
import { matchesTeam, verifiedPerson } from './reader.ts'
import { admitWithoutTelling, signInForTeam } from './team.ts'

/* Who may read, publish or take ownership of a team link: `GET` and `POST /s/{id}/access`. */

const WITH_EMAIL = ['invite', 'remove', 'offer', 'add-reader', 'remove-reader']
const WITHOUT_EMAIL = ['withdraw', 'accept-invitation', 'decline-invitation', 'leave', 'accept-ownership', 'decline-ownership']

function readChange(value: unknown): AccessRequest | null {
  const { action, email, audience } = value as { action?: unknown; email?: unknown; audience?: unknown }
  if (typeof action !== 'string') return null
  if (action === 'set-audience') return audience === 'workspace' || audience === 'named' ? { action, audience } : null
  if (WITH_EMAIL.includes(action)) return typeof email === 'string' ? ({ action, email } as AccessRequest) : null
  return WITHOUT_EMAIL.includes(action) ? ({ action } as AccessRequest) : null
}

/** Reads a change, or one on the access the person was shown. A page from before revisions sends the change alone. */
async function readRequest(request: Request): Promise<AccessRequest | AccessRequestOn | null> {
  const body = await readToLimit(request, 1024 + READER_LIMIT * 1024)
  if (!body.ok) return null
  try {
    const asked = JSON.parse(new TextDecoder().decode(body.bytes)) as { change?: unknown; revision?: unknown }
    const { revision } = asked
    // Bulk grants require the exact revision reviewed by the owner. Legacy single
    // requests keep their original size limit and cannot ask for batch changes.
    const batch = asked.change as { action?: unknown; emails?: unknown } | undefined
    if (batch?.action === 'add-readers' || batch?.action === 'add-viewers') {
      const emails = batch.emails
      if (typeof revision !== 'string' || !Array.isArray(emails) || !emails.length || emails.length > READER_LIMIT ||
        !emails.every(email => typeof email === 'string' && email.length <= 255)) return null
      return { change: { action: batch.action, emails }, revision }
    }
    if (body.bytes.length > 1024) return null
    if (batch?.action === 'grant-role' || batch?.action === 'set-role') {
      const { role, email } = batch as { role?: unknown; email?: unknown }
      if (typeof revision !== 'string' || typeof email !== 'string' || (role !== 'viewer' && role !== 'commenter')) return null
      return { change: { action: batch.action, email, role }, revision }
    }
    if (asked.change === undefined) return readChange(asked)
    if ((asked.change as { action?: unknown }).action === 'settle') return { change: { action: 'settle' } }
    const change = readChange(asked.change)
    return change !== null && typeof revision === 'string' ? { change, revision } : null
  } catch {
    return null
  }
}

const REFUSALS: Record<Extract<AccessOutcome, { ok: false }>['reason'], [number, string]> = {
  'not-allowed': [403, 'word'],
  // The invitation or offer was withdrawn, answered or has lapsed.
  'nothing-open': [409, 'none'],
  // The access is no longer the one this person was shown.
  changed: [409, 'changed'],
  'bad-request': [400, 'address'],
  full: [400, 'full'],
  'readers-full': [400, 'readers-full'],
}

/** Returns only the audience that the current owner may confirm to renew an expired link. */
async function renewalAccess(request: Request, env: Env, record: ShareRecord | null, allowed: Allowed, at: number): Promise<Response> {
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (!record || record.mode !== 'team' || !matchesTeam(record, who, at) ||
    record.ownerUid !== who.uid || !mayPublish(record, who.uid, new Date(at))) return reply(404, allowed, { error: 'none' })
  if (!(await withinReadBudget(env, who.uid))) return reply(429, allowed, { error: 'often' })
  return reply(200, allowed, { part: 'owner', audience: workspaceWide(record) ? 'workspace' : 'named' })
}

/** Tells a teammate their part in a link, or makes one change to who may do what. Returns null for any other method. */
export async function teamAccess(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number): Promise<Response | null> {
  if (gone && request.method === 'GET' && new URL(request.url).searchParams.get('for') === 'renewal') {
    return renewalAccess(request, env, record, allowed, now())
  }
  const access = await admitWithoutTelling(request, env, record, gone, now(), allowed, request.method === 'GET')
  if (access instanceof Response) return access
  // An invitation or an offer is for whoever holds the address, so one that is not verified counts as none.
  const person = verifiedPerson(access.who)
  if (request.method === 'GET') {
    if (!(await withinReadBudget(env, person.uid))) return reply(429, allowed, { error: 'often' })
    return reply(200, allowed, accessFor(access.record, person, now()))
  }
  if (request.method !== 'POST') return null

  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `access:${person.uid}` })).success) return reply(429, allowed, { error: 'often' })
  // Every change is recorded with an address, so an account without a verified one can only read.
  const asked = person.email === '' ? null : await readRequest(request)
  if (asked === null) return reply(400, allowed, { error: 'word' })
  const outcome = await env.RECORDS!.changeAccess(name, access.record, (link) =>
    'change' in asked ? changeShownAccess(link, person, asked, now()) : changeAccess(link, person, asked, now()))
  if (outcome === 'gone') return reply(404, allowed, { error: 'none' })
  // Leaving as publisher can end the caller's last right to see even an outstanding offer.
  if (outcome.ok) return mayRead(outcome, person.uid) ? reply(200, allowed, accessFor({ ...access.record, ...outcome }, person, now())) : reply(204, allowed)
  const [status, error] = REFUSALS[outcome.reason]
  return reply(status, allowed, { error })
}
