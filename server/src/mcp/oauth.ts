import { createHash, randomBytes } from 'node:crypto'
import { isMcpCallback, SRUJA_CHATGPT_CALLBACK } from '../../../src/io/shareProtocol.ts'
import { fieldsOf } from '../../../src/io/directoryEntry.ts'
import { readToLimit, reply } from '../http.ts'
import type { ShareDb } from '../shareDb.ts'

const scopes = ['diagram:read', 'draft:create']
export const scope = scopes.join(' ')
export const editor = 'https://app.sruja.ai'
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url')
const secret = () => randomBytes(32).toString('base64url')
const key = /^[A-Za-z0-9_-]{43}$/
const invalid = (error = 'invalid_request') => reply(400, null, { error })

export type Context = { editor: string; issuer: string; db: ShareDb; at: number }
export type DiagramScope = { decisionKeys?: string[]; delegation?: string; link: string; createdAt: number; version: number; revision: string; diagram: string }
export type Selection = DiagramScope & { related?: DiagramScope[]; temporary?: boolean; drafts?: boolean; owner: string }
export type Grant = Selection & { resource: string; until: number; digest: string }
type Pending = Grant & { challenge: string; client: string; redirect: string; exchangeBy: number }

// The existing waiting.expiresAt TTL policy spans collection groups. This dedicated
// path is isolated from notices/{uid}/waiting, including all queries.
const grants = (db: ShareDb) => db.collection('mcp/grants/waiting')
export const ownerGrant = (db: ShareDb, owner: string, temporary = false) => grants(db).doc((temporary ? 'temporary-' : '') + digest(owner))

// Public clients have no secret. Their registration binds exactly the approved callback.
// No caller-provided branding or metadata URL is ever trusted or fetched.
function clientId(uri: string): string | null {
  return isMcpCallback(uri) ? digest('sruja-client:' + uri) : null
}

export async function bodyOf(request: Request, type = 'application/json', limit = 16384) {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== type) return null
  const body = await readToLimit(request, limit)
  return body.ok ? new TextDecoder().decode(body.bytes) : null
}

export async function jsonOf(request: Request, limit?: number) {
  try {
    return fieldsOf(JSON.parse(await bodyOf(request, 'application/json', limit) ?? 'null'))
  } catch {
    return {}
  }
}

// OpenCode registers the IPv4 and localhost spellings of one listener together.
// Bind this client to exactly that pair. Single-URI registrations stay distinct.
function pairedClient(uri: string) {
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1):/.test(uri) || !clientId(uri)) return null
  const ipv4 = uri.replace('://localhost:', '://127.0.0.1:')
  return { id: digest('sruja-loopback-pair:' + ipv4), other: ipv4 === uri ? uri.replace('://127.0.0.1:', '://localhost:') : ipv4 }
}

async function register(request: Request) {
  const { redirect_uris: uris } = await jsonOf(request)
  if (!Array.isArray(uris) || ![1, 2].includes(uris.length) || typeof uris[0] !== 'string') return invalid('invalid_redirect_uri')
  const pair = pairedClient(uris[0])
  const client = uris.length === 1 ? clientId(uris[0]) : pair?.other === uris[1] ? pair?.id : null
  if (!client) return invalid('invalid_redirect_uri')
  return reply(201, null, { client_id: client, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], scope })
}

function unique(params: URLSearchParams) {
  return new Set(params.keys()).size === params.size
}

// OpenAI's plugin portal can omit the resource even when supplied in the ZIP.
// Keep the previous production issuer usable during cutover and rollback.
// Only the configured issuer determines the default resource, never a request header.
// Never replace an explicit value. Both callers reject duplicate parameters.
function requestedResource(params: URLSearchParams, issuer: string) {
  const resource = params.get('resource')
  if (resource === null && (issuer === 'https://connect.sruja.ai' || issuer === 'https://mcp.sruja.ai')
      && params.get('redirect_uri') === SRUJA_CHATGPT_CALLBACK
      && params.get('client_id') === clientId(SRUJA_CHATGPT_CALLBACK)) return issuer + '/mcp'
  return resource
}

function authorization(params: URLSearchParams, issuer: string) {
  const redirect = params.get('redirect_uri') ?? ''
  const client = params.get('client_id')
  const challenge = params.get('code_challenge') ?? ''
  const state = params.get('state')
  const requested = (params.get('scope') ?? scope).split(' ')
  if (!requested.every(item => scopes.includes(item)) || new Set(requested).size !== requested.length) return null
  const resource = issuer + '/mcp'
  if (!client || !unique(params) || (clientId(redirect) !== client && pairedClient(redirect)?.id !== client) || params.get('response_type') !== 'code'
      || !state || state.length > 1024 || params.get('code_challenge_method') !== 'S256' || !key.test(challenge)
      || requestedResource(params, issuer) !== resource) return null
  return { client, redirect, challenge, state, resource }
}

export async function approve(raw: string, selection: Selection, { db, issuer, at }: Context, deadline: number) {
  const auth = authorization(new URLSearchParams(raw), issuer)
  const requested = (new URLSearchParams(raw).get('scope') ?? scope).split(' ')
  if (!auth || (selection.drafts && !requested.includes('draft:create')) || (selection.link && !requested.includes('diagram:read'))) return null
  const { state, redirect, ...binding } = auth
  const code = secret()
  const until = Math.min(at + 3600_000, deadline)
  const grant: Pending = { ...selection, ...binding, redirect, digest: digest(code), exchangeBy: Math.min(at + 60_000, until), until }
  await ownerGrant(db, selection.owner, selection.temporary).set({ ...grant, expiresAt: new Date(grant.exchangeBy) })
  const callback = new URL(redirect)
  callback.search = new URLSearchParams({ code, state, iss: issuer }).toString()
  return callback.href
}

async function lookup(db: ShareDb, value: string) {
  if (!key.test(value)) return null
  const result = await grants(db).where('digest', '==', digest(value)).get()
  return result.docs[0] ?? null
}

export async function connection(db: ShareDb, owner: string, at: number) {
  const grant = (await ownerGrant(db, owner).get()).data?.() as Pending | Grant | undefined
  if (!grant || grant.until <= at || ('exchangeBy' in grant && grant.exchangeBy <= at)) return null
  return grant
}

export async function bearer(request: Request, { db, issuer, at }: Context) {
  const token = /^Bearer ([\w-]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1] ?? ''
  const row = await lookup(db, token)
  const grant = row?.data() as Grant | undefined
  return grant && !('challenge' in grant) && grant.until > at && grant.resource === issuer + '/mcp' ? grant : null
}

async function exchange(request: Request, { db, at, issuer }: Context) {
  const params = new URLSearchParams(await bodyOf(request, 'application/x-www-form-urlencoded') ?? '')
  const code = params.get('code') ?? ''
  const audience = requestedResource(params, issuer)
  const verifier = params.get('code_verifier') ?? ''
  if (!unique(params) || params.get('grant_type') !== 'authorization_code' || !/^[\w.~-]{43,128}$/.test(verifier)
      || audience !== issuer + '/mcp') return invalid()
  const row = await lookup(db, code)
  if (!row) return invalid('invalid_grant')
  const token = secret()
  // Re-read inside the transaction. Replays, replacement and concurrent disconnects must all lose.
  const issued = await db.runTransaction(async tx => {
    const doc = grants(db).doc(row.id)
    const pending = (await tx.get(doc)).data?.() as Pending | undefined
    if (!pending || pending.digest !== digest(code) || pending.challenge !== digest(verifier)
        || pending.client !== params.get('client_id') || pending.redirect !== params.get('redirect_uri')
        || pending.resource !== audience || pending.exchangeBy <= at) return null
    const { owner, link, diagram, version, createdAt, revision, resource, until, drafts = false, temporary = false, decisionKeys, delegation, related } = pending
    await tx.set(doc, { ...(delegation && { delegation }), ...(related && { related }), ...(decisionKeys && { decisionKeys }), drafts, temporary, owner, link, diagram, version, createdAt, revision, resource, until, digest: digest(token), expiresAt: new Date(until) })
    return { until, scope: [link && 'diagram:read', drafts && 'draft:create'].filter(Boolean).join(' ') }
  })
  return issued ? reply(200, null, { access_token: token, token_type: 'Bearer', expires_in: Math.floor((issued.until - at) / 1000), scope: issued.scope }) : invalid('invalid_grant')
}

export function oauth(request: Request, url: URL, context: Context) {
  const { issuer, editor } = context
  const get = request.method === 'GET'
  if (get && ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(url.pathname)) {
    return reply(200, null, { resource: issuer + '/mcp', authorization_servers: [issuer], scopes_supported: scopes, bearer_methods_supported: ['header'] })
  }
  if (get && url.pathname === '/.well-known/oauth-authorization-server') {
    return reply(200, null, {
      issuer, authorization_endpoint: issuer + '/mcp/authorize', token_endpoint: issuer + '/mcp/token',
      registration_endpoint: issuer + '/mcp/register', token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: scopes, response_types_supported: ['code'], grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true,
    })
  }
  if (get && url.pathname === '/mcp/authorize') {
    if (url.search.length > 6000 || !authorization(url.searchParams, issuer)) return invalid()
    return reply(302, null, undefined, { Location: editor + '/?mcp=1#' + url.searchParams.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  }
  if (request.method === 'POST' && url.pathname === '/mcp/register') return register(request)
  if (request.method === 'POST' && url.pathname === '/mcp/token') return exchange(request, context)
  return null
}
