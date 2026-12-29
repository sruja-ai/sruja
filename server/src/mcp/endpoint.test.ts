import { describe, expect, it } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { TEAM_SESSION_MS } from '../routes/reader.ts'
import { digest, editor, ownerGrant, scope } from './oauth.ts'
import { mcp } from './endpoint.ts'

const issuer = 'https://share.example'
const resource = issuer + '/mcp'
const link = 'link000000000001'
const verifier = 'a'.repeat(43)
const start = Date.UTC(2026, 11, 29)
const client = 'http://127.0.0.1:4567/callback/nEMKfb-uUN4'
const form = { 'Content-Type': 'application/x-www-form-urlencoded' }
const signed = { Origin: editor, Authorization: 'Bearer alice' }
const diagram = { diagrams: [
  { id: 'first', name: 'Private', model: { nodes: [{ id: 'other', type: 'service', name: 'Secret' }] } },
  { id: 'second', name: 'Checkout', model: {
    nodes: [
      { id: 'a', type: 'service', name: 'Orders', props: { token: 'Secret' } },
      { id: 'b', type: 'database', name: 'Store', notes: 'Secret' },
      { id: 'c', type: 'note', name: 'Secret' },
    ],
    edges: [{ id: 'ab', from: 'a', to: 'b', label: 'reads', props: { team: 'Secret' } }, { id: 'ac', from: 'a', to: 'c' }],
  } },
] }

function world() {
  let at = start
  const db = aFakeDb()
  const env: Env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    MCP: { db, issuer, handle: mcp }, ALLOWED_ORIGINS: editor, RECORDS: shareRecords(db, () => new Date(at)),
    verifyFirebase: async uid => ({ uid, hd: 'example.org', signInProvider: 'google.com', authTime: start / 1000 }),
    clientAddress: () => '192.0.2.1',
  }
  async function call(path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') {
    const request = new Request(issuer + path, {
      method, headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    const response = await answer(request, env, () => at)
    const value = await response.text()
    return { status: response.status, headers: response.headers, body: value ? JSON.parse(value) : null }
  }
  const publish = (version?: number) => call('/s/' + link, { title: 'Shop', days: 30, diagram },
    { ...signed, ...(version ? { [VERSION_HEADER]: String(version) } : {}) }, 'PUT')
  const register = (uri: string) => call('/mcp/register', { redirect_uris: [uri] })
  const choices = () => call('/mcp/choices', undefined, signed)
  const read = (token: string, method = 'tools/call', params: unknown = { name: 'read_diagram' }) =>
    call('/mcp', { method, id: 5, params, jsonrpc: '2.0' }, { Authorization: 'Bearer ' + token })
  async function begin(redirect_uri = client) {
    const { client_id } = (await register(redirect_uri)).body
    const params = { client_id, redirect_uri, response_type: 'code', resource, scope, state: 'state value', code_challenge_method: 'S256', code_challenge: digest(verifier) }
    const request = new URLSearchParams(params).toString()
    const approve = (changes = {}) => call('/mcp/approve', { request, link, version: 1, createdAt: start, diagram: '1', ...changes }, signed)
    return { params, request, approve }
  }
  async function pending() {
    expect((await publish()).status).toBe(201)
    const { params, approve } = await begin()
    const callback = new URL((await approve()).body.redirect)
    const code = callback.searchParams.get('code')!
    const exchange = (changes = {}) => call('/mcp/token', new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier, client_id: params.client_id, redirect_uri: client, resource, ...changes,
    }).toString(), form)
    return { callback, code, exchange }
  }
  return { env, db, call, publish, register, choices, read, begin, pending, advance: (ms: number) => { at += ms } }
}

describe('one diagram per browser grant', () => {
  it('advertises a canonical resource, issuer, public registration and S256', async () => {
    const { call } = world()
    const probe = await call('/mcp')
    expect(probe.status).toBe(401)
    expect(probe.headers.get('WWW-Authenticate')).toContain(issuer + '/.well-known/oauth-protected-resource/mcp')
    expect((await call('/.well-known/oauth-protected-resource/mcp')).body).toMatchObject({ resource, authorization_servers: [issuer] })
    expect((await call('/.well-known/oauth-authorization-server')).body).toMatchObject({ issuer, code_challenge_methods_supported: ['S256'] })
    expect((await call('/mcp', {}, signed)).status).toBe(401)
    expect((await call('/mcp', {}, { Origin: 'https://unknown.example' })).status).toBe(403)
  })

  it('allows only exact registered callbacks, a single scope, state, resource and PKCE', async () => {
    const { begin, call, register } = world()
    for (const uri of ['http://localhost:99999/callback', client + '?next=a', 'https://claude.ai.example/api/mcp/auth_callback', 'http://localhost:123/other']) {
      expect((await register(uri)).status).toBe(400)
    }
    expect((await call('/mcp/register', {})).status).toBe(400)
    for (const uri of [client, 'http://localhost:8000/callback', 'https://claude.ai/api/mcp/auth_callback']) {
      const { params, request } = await begin(uri)
      const location = (await call('/mcp/authorize?' + request)).headers.get('Location')
      expect(location).toBe(editor + '/?mcp=1#' + request)
      for (const changes of [{ redirect_uri: client + 'a' }, { scope: '*' }, { resource: issuer }, { state: '' }, { code_challenge_method: 'plain' }]) {
        expect((await call('/mcp/authorize?' + new URLSearchParams({ ...params, ...changes }))).status).toBe(400)
      }
      expect((await call('/mcp/authorize?' + request + '&state=b')).status).toBe(400)
    }
  })

  it('asks a signed-in owner for the exact version and diagram, excluding other accounts', async () => {
    const { publish, choices, call, begin } = world()
    await publish()
    expect((await choices()).body).toEqual({ active: false, links: [{ id: link, title: 'Shop' }] })
    const path = '/mcp/diagrams?link=' + link
    expect((await call(path, undefined, signed)).body.diagrams[1]).toEqual({ id: '1', name: 'Checkout', blocks: 2, connections: 1 })
    expect((await call(path)).status).toBe(403)
    expect((await call(path, undefined, { Origin: editor })).status).toBe(401)
    expect((await call(path, undefined, { ...signed, Authorization: 'Bearer bob' })).status).toBe(404)
    const { approve } = await begin()
    for (const changes of [{ diagram: 'other' }, { version: 2 }, { createdAt: start - 1 }]) expect((await approve(changes)).status).toBe(409)
    expect((await approve({ request: '' })).status).toBe(400)
  })

  it('redeems only once, checks every binding and never returns other diagrams, notes or properties', async () => {
    const { pending, read, db } = world()
    const { callback, code, exchange } = await pending()
    expect(callback.searchParams.get('state')).toBe('state value')
    expect(callback.searchParams.get('iss')).toBe(issuer)
    expect((await read(code)).status).toBe(401)
    for (const changes of [{ code_verifier: 'b'.repeat(43) }, { resource: issuer }, { code: 'bad' }, { client_id: 'other' }, { redirect_uri: client + 'a' }]) {
      expect((await exchange(changes)).status).toBe(400)
    }
    const replies = await Promise.all([exchange(), exchange()])
    expect(replies.map(r => r.status).sort()).toEqual([200, 400])
    const token = replies.find(r => r.status === 200)!.body.access_token
    const stored = JSON.stringify((await ownerGrant(db, 'alice').get()).data?.())
    for (const secret of [code, token, verifier, 'Orders', 'Secret']) expect(stored).not.toContain(secret)
    const result = await read(token)
    expect(JSON.parse(result.body.result.content[0].text)).toEqual({
      name: 'Checkout', blocks: [{ id: 'a', name: 'Orders', type: 'service' }, { id: 'b', name: 'Store', type: 'database' }],
      connections: [{ id: 'ab', from: 'a', to: 'b', label: 'reads' }],
    })
  })

  it('supports stateless streamable HTTP with just one tool and no arbitrary selection', async () => {
    const { pending, read, call } = world()
    const token = (await (await pending()).exchange()).body.access_token
    const auth = { Authorization: 'Bearer ' + token }
    expect((await read(token, 'initialize', { protocolVersion: '2025-06-18' })).body.result.protocolVersion).toBe('2025-06-18')
    expect((await read(token, 'ping')).body.result).toEqual({})
    expect((await read(token, 'tools/list')).body.result.tools).toHaveLength(1)
    expect((await read(token, 'tools/call', { name: 'read_diagram', arguments: { link } })).body.error.code).toBe(-32602)
    expect((await read(token, 'write')).body.error.code).toBe(-32601)
    expect((await call('/mcp', undefined, auth)).status).toBe(405)
    expect((await call('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, auth)).status).toBe(202)
    expect((await call('/mcp', {}, auth)).status).toBe(400)
    expect((await call('/mcp', { jsonrpc: '2.0', method: 'ping' }, auth)).status).toBe(400)
    expect((await call('/mcp', {}, { ...auth, 'MCP-Protocol-Version': 'unknown' })).status).toBe(400)
  })

  it('invalidates on publish, reapproval, explicit disconnect, and expiry', async () => {
    for (const action of ['publish', 'approve', 'revoke', 'expire']) {
      const { pending, publish, begin, read, call, advance, choices } = world()
      const token = (await (await pending()).exchange()).body.access_token
      expect((await choices()).body.active).toBe(true)
      if (action === 'publish') await publish(1)
      if (action === 'approve') await (await begin()).approve()
      if (action === 'revoke') await call('/mcp/revoke', {}, signed)
      if (action === 'expire') advance(3600_000)
      expect((await read(token)).status).toBe(401)
      expect((await choices()).body.active).toBe(action === 'approve')
    }
  })

  it('lets a linked sign-in revoke the same owner’s grant without disclosing Workspace links', async () => {
    const { pending, env, choices, call, read } = world()
    const token = (await (await pending()).exchange()).body.access_token
    env.verifyFirebase = async uid => ({ uid, personalGithub: true, signInProvider: 'github.com', authTime: start / 1000 })
    const bob = { ...signed, Authorization: 'Bearer bob' }
    expect((await call('/mcp/choices', undefined, bob)).body).toEqual({ links: [], active: false })
    await call('/mcp/revoke', {}, bob)
    expect((await read(token)).status).toBe(200)
    expect((await choices()).body).toEqual({ links: [], active: true })
    expect((await call('/mcp/diagrams?link=' + link, undefined, signed)).status).toBe(404)
    await call('/mcp/revoke', {}, signed)
    expect((await read(token)).status).toBe(401)
  })

  it('caps codes and tokens by the remaining sign-in lifetime', async () => {
    const { pending, advance, choices, begin, env, call } = world()
    const { exchange } = await pending()
    advance(60_000)
    expect((await exchange()).status).toBe(400)
    expect((await choices()).body.active).toBe(false)
    advance(TEAM_SESSION_MS - 61_000)
    await (await begin()).approve()
    advance(1001)
    expect((await choices()).status).toBe(401)
    env.UPLOADS = { limit: async ({ key }) => ({ success: key.startsWith('mcp:revoke:') }) }
    expect((await call('/mcp')).status).toBe(429)
    expect((await call('/mcp/revoke', {}, signed)).status).toBe(401)
  })
})
