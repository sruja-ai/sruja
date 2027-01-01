import { isPersonalAccount, readToLimit, reply, type Allowed } from '../http.ts'
import type { Env } from '../service.ts'
import { signInForTeam } from './reader.ts'

const MAX_PLANS = 10
const MAX_BYTES = 700_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

type Summary = { id: string; version: string; name: string; at: number }
type Change = { version: string | null; value: { name: string; text: string } | null }
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

async function readChange(request: Request): Promise<Change | 'size' | 'shape'> {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return 'shape'
  try {
    // JSON escaping can double the diagram bytes inside the request envelope.
    const body = await readToLimit(request, request.method === 'DELETE' ? 1024 : MAX_BYTES * 2 + 4096)
    if (!body.ok) return body.reason === 'size' ? 'size' : 'shape'
    const change: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.bytes))
    if (!object(change)) return 'shape'
    const { version, name, text } = change
    if (version !== null && (typeof version !== 'string' || !UUID.test(version))) return 'shape'
    if (request.method === 'DELETE') return version ? { version, value: null } : 'shape'
    if (typeof name !== 'string' || !name.trim() || name.length > 160 || typeof text !== 'string') return 'shape'
    if (new TextEncoder().encode(text).length > MAX_BYTES) return 'size'
    // The editor handles format versions. Store one bounded JSON object as text, never arbitrary Firestore fields.
    if (!object(JSON.parse(text))) return 'shape'
    return { version, value: { name, text } }
  } catch {
    return 'shape'
  }
}

/** The verified Firebase uid alone determines the namespace, including for Workspace members. */
export async function privatePlans(request: Request, env: Env, allowed: Allowed, now: number, path: string): Promise<Response> {
  const db = env.PLAN_DB
  const id = path.slice('/plans/'.length)
  const read = request.method === 'GET'
  if (!db || !(path === '/plans' && read || UUID.test(id) && (read || request.method === 'PUT' || request.method === 'DELETE'))) {
    return reply(404, allowed, { error: 'unknown' })
  }
  if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })
  try {
    const who = await signInForTeam(request, env, now)
    if (!who || who === 'refused' || !who.uid) return reply(401, allowed, { error: 'word' })
    if (!who.hd && !isPersonalAccount(who)) return reply(403, allowed, { error: 'team' })
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: 'plans:' + who.uid })).success) return reply(429, allowed, { error: 'often' })

    const owner = 'account-' + encodeURIComponent(who.uid)
    const index = db.collection('planAccounts').doc(owner)
    if (!id) return reply(200, allowed, { plans: (await index.get()).data?.()?.plans ?? [] })
    const plan = db.collection('planAccounts/' + owner + '/plans').doc(id)
    if (read) {
      const record = (await plan.get()).data?.()
      return record ? reply(200, allowed, record) : reply(404, allowed, { error: 'none' })
    }

    const change = await readChange(request)
    if (change === 'size') return reply(413, allowed, { error: 'size' })
    if (change === 'shape') return reply(400, allowed, { error: 'shape' })
    // The small account index is both the list and the transaction lock. Concurrent creations cannot exceed the limit.
    return await db.runTransaction(async (tx) => {
      const plans = ((await tx.get(index)).data?.()?.plans ?? []) as Summary[]
      const current = plans.find(plan => plan.id === id)
      if ((current?.version ?? null) !== change.version) return reply(409, allowed, { error: 'changed' })
      const others = plans.filter(plan => plan.id !== id)
      if (!change.value) {
        await tx.delete(plan)
        if (others.length) await tx.set(index, { plans: others })
        else await tx.delete(index)
        return reply(200, allowed, { ok: true })
      }
      if (others.length >= MAX_PLANS) return reply(409, allowed, { error: 'full' })
      const summary = { id, version: crypto.randomUUID(), name: change.value.name, at: now }
      await tx.set(plan, { ...summary, text: change.value.text })
      await tx.set(index, { plans: [summary, ...others] })
      return reply(200, allowed, summary)
    })
  } catch {
    // Store errors may contain private drawings.
    return reply(503, allowed, { error: 'unknown' })
  }
}
