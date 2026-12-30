import { sampleBase, sampleSelection } from './sample.ts'
import { revisionOf } from './changes.ts'
import { randomBytes } from 'node:crypto'
import { proves, reply, type Allowed } from '../http.ts'
import type { Env } from '../service.ts'
import { readDraft } from './drafts.ts'
import { approve, digest, jsonOf, ownerGrant, type Grant, type Context } from './oauth.ts'

const temporaryMs = 15 * 60_000

// The agent gets only the OAuth token. A separate browser secret retrieves previews
// and revokes this session. Neither credential appears in a draft URL or a stored record.
export async function temporary(request: Request, url: URL, env: Env, allowed: Allowed, context: Context) {
  const { editor } = context
  if (request.method !== 'POST' || allowed?.origin !== editor) return reply(403, null)
  const body = await jsonOf(request)
  const sample = url.pathname === '/mcp/temporary/sample'
  if (sample || url.pathname === '/mcp/temporary') {
    if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY || !env.UPLOADS) return reply(503, allowed)
    if (typeof body.request !== 'string' || body.request.length > 6000 || typeof body.proof !== 'string' || body.proof.length > 2048
      || !await proves(body.proof, env.clientAddress(request), env.TURNSTILE_SECRET_KEY, new URL(editor).hostname, 'mcp_temporary')) return reply(403, allowed)
    const key = randomBytes(32).toString('base64url')
    const owner = digest(key)
    const until = context.at + temporaryMs
    // Older editors only offered drafts. A new route makes read-only requests
    // fail closed against an older service that would ignore these choices.
    const selection = sampleSelection(owner, sample ? body.permissions : { checkout: false, shipping: false, drafts: true })
    if (!selection) return reply(400, allowed)
    const redirect = await approve(body.request, selection, context, until)
    return redirect ? reply(200, allowed, { redirect, key, until }) : reply(400, allowed)
  }
  if (typeof body.key !== 'string' || !/^[\w-]{43}$/.test(body.key)) return reply(404, allowed)
  const owner = digest(body.key)
  const access = ownerGrant(context.db, owner, true)
  if (url.pathname === '/mcp/temporary/stop') {
    await access.delete()
    return reply(200, allowed, { ok: true })
  }
  // A browser key is issued before the client has exchanged its code. Only the
  // exchange proves that a listener actually received the callback.
  if (url.pathname === '/mcp/temporary/status') {
    const status = await context.db.runTransaction(async tx => {
      const grant = (await tx.get(access)).data?.()
      if (!grant?.temporary || typeof grant.until !== 'number' || grant.until <= context.at) return 'expired'
      if (!('challenge' in grant)) return 'connected'
      if (typeof grant.exchangeBy === 'number' && grant.exchangeBy > context.at) return 'pending'
      // Serialize expiry with token exchange. An exchange already in flight
      // must not succeed after the browser has discarded its preview key.
      await tx.delete(access)
      return 'expired'
    })
    return reply(200, allowed, { status }, { 'Cache-Control': 'no-store' })
  }
  if (url.pathname !== '/mcp/temporary/open' || typeof body.id !== 'string') return reply(404, allowed)
  const grant = (await access.get()).data?.()
  if (grant?.temporary !== true || typeof grant.until !== 'number' || grant.until <= context.at || 'challenge' in grant) return reply(404, allowed)
  const draft = await readDraft(body.id, owner, context, true)
  if (draft && 'sampleChange' in draft && draft.sampleChange) {
    const session = grant as Grant
    const entry = sampleBase(session)
    if (!entry || !session.drafts || session.owner !== owner || draft.sampleChange.baseRevision !== revisionOf(session)) return reply(404, allowed)
    return reply(200, allowed, { change: draft.sampleChange, base: entry.model, name: entry.name, version: session.version })
  }
  return draft ? reply(200, allowed, { draft }) : reply(404, allowed)
}
