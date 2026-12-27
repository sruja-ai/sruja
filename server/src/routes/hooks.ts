import { readToLimit, reply, type Allowed } from '../http.ts'
import { hookHostOk, hostOf } from '../words.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'
import { workspaceWide } from '../accessRules.ts'
import { admitTeammate, ownerWriteRefusal } from './team.ts'

/*
 * The chat channels of a team link, behind `/s/<name>/hooks`: the one sub-resource the owner alone manages. It is
 * admitted the way every team route is, in `team.ts`.
 */

/** How many chat channels one team link may be told on. */
const HOOK_LIMIT = 3

// Only the owner can manage channels. A restricted link may still have old channels to inspect or delete.
export async function teamHooks(request: Request, env: Env, name: string, record: ShareRecord | null, gone: boolean, allowed: Allowed, now: () => number, sub: string | undefined, hookN: number | null): Promise<Response | null> {
  const access = await admitTeammate(request, env, record, gone, now(), allowed)
  if (access instanceof Response) return access
  const { record: link, who } = access
  if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
  const records = env.RECORDS!

  if ((request.method === 'PUT' || request.method === 'POST') && !workspaceWide(link)) return reply(403, allowed, { error: 'private-channel' })
  if (sub === 'hooks' && request.method === 'PUT') {
    // A webhook url is a line or two; anything longer is not one.
    const body = await readToLimit(request, 2048)
    if (!body.ok) return reply(400, allowed, { error: 'word' })
    let url = ''
    try {
      url = String((JSON.parse(new TextDecoder().decode(body.bytes)) as { url?: unknown }).url ?? '')
    } catch {
      return reply(400, allowed, { error: 'word' })
    }
    // The host is checked before anything is kept or asked of it: a channel is one that was named, or it is not.
    if (!hookHostOk(url)) return reply(400, allowed, { error: 'word' })
    const told = await records.hooks(name, link)
    if (told.length >= HOOK_LIMIT) return reply(400, allowed, { error: 'hooks' })
    const n = told.reduce((top, one) => Math.max(top, one.n), 0) + 1
    // The channel doc carries the expiry the link has at this moment, so a stopped link leaves no channel behind
    // for the TTL policy to trip over later.
    const outcome = await records.putHook(name, link, { n, url, failures: 0, disabled: false, createdAt: new Date(now()), expiresAt: link.expiresAt })
    if (outcome === 'restricted') return reply(403, allowed, { error: 'private-channel' })
    if (outcome !== 'ok') return ownerWriteRefusal(outcome, allowed)
    return reply(201, allowed, { n, host: hostOf(url), last4: url.slice(-4) })
  }

  if (sub === 'hooks' && request.method === 'GET') {
    const kept = await records.hooks(name, link)
    return reply(200, allowed, {
      hooks: kept.map((one) => ({ n: one.n, host: hostOf(one.url), last4: one.url.slice(-4), failures: one.failures, disabled: one.disabled })),
    })
  }

  if (hookN !== null && request.method === 'DELETE') {
    const kept = (await records.hooks(name, link)).find((one) => one.n === hookN)
    // A number that was never kept is a channel that is not there, like the link itself.
    if (!kept) return reply(404, allowed, { error: 'none' })
    const outcome = await records.deleteHook(name, link, hookN)
    return outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
  }

  if (hookN !== null && request.method === 'POST') {
    // Like every other write, the test counts against how often one person may act.
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `hook-test:${who.uid}` })).success) return reply(429, allowed, { error: 'often' })
    const kept = (await records.hooks(name, link)).find((one) => one.n === hookN)
    if (!kept) return reply(404, allowed, { error: 'none' })
    const current = await records.get(name)
    if (!current || current.ownerUid !== who.uid || current.createdAt.getTime() !== link.createdAt.getTime()) return reply(403, allowed, { error: 'word' })
    if (!workspaceWide(current)) return reply(403, allowed, { error: 'private-channel' })
    const told = env.NOTIFY
      ? await env.NOTIFY.post(kept.url, `Test from Sruja. Updates to ${link.title} will be told here.`).catch(() => false)
      : false
    return told ? reply(200, allowed, { sent: true }) : reply(502, allowed, { error: 'hook' })
  }

  return null
}
