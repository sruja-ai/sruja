import { describe, expect, it, vi } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { TEAM_SESSION_MS } from '../routes/reader.ts'
import { digest, editor, ownerGrant } from './oauth.ts'
import { architectureTool } from './architecture.ts'
import { changeTool } from './changes.ts'
import { drawTool } from './drafts.ts'
import { readTool } from './endpoint.ts'
import { diagram, form, issuer, link, proposal, redeem, resource, signed, start, client, verifier, world } from '../../test/mcpWorld.ts'

describe('one diagram per browser grant', () => {
  it('advertises a canonical resource, issuer, public registration and S256', async () => {
    const { call } = world()
    const probe = await call('/mcp')
    expect(probe.status).toBe(401)
    expect(probe.headers.get('WWW-Authenticate')).toContain(issuer + '/.well-known/oauth-protected-resource/mcp')
    expect((await call('/.well-known/oauth-protected-resource/mcp')).body).toMatchObject({ resource, authorization_servers: [issuer] })
    expect((await call('/.well-known/oauth-authorization-server')).body).toMatchObject({ issuer, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true })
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

  it.each([
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'https://chatgpt.com/connector/oauth/JZr30P1cyix_',
  ])('binds OpenAI callback %s to its client, issuer and approved read-only grant', async callback => {
    const w = world()
    for (const other of [callback + '/', callback + '?next=x', callback + '#x', callback.replace('.com', '.com.example'), 'https://chatgpt.com/connector/oauth/other']) {
      expect((await w.register(other)).status).toBe(400)
    }
    await w.publish()
    const { params, request, approve } = await w.begin(callback)
    expect((await w.call('/mcp/authorize?' + request)).status).toBe(302)
    const otherCallback = callback.endsWith('_redirect')
      ? 'https://chatgpt.com/connector/oauth/JZr30P1cyix_'
      : 'https://chatgpt.com/connector_platform_oauth_redirect'
    const swapped = new URLSearchParams({ ...params, redirect_uri: otherCallback })
    expect((await w.call('/mcp/authorize?' + swapped)).status).toBe(400)
    const switched = new URLSearchParams({ ...params, redirect_uri: client })
    expect((await w.call('/mcp/authorize?' + switched)).status).toBe(400)
    const redirect = new URL((await approve()).body.redirect)
    expect(redirect.origin + redirect.pathname).toBe(callback)
    expect(redirect.searchParams.get('iss')).toBe(issuer)
    expect(redirect.searchParams.get('state')).toBe(params.state)
    const exchange = (redirect_uri: string) => w.call('/mcp/token', new URLSearchParams({
      grant_type: 'authorization_code', code: redirect.searchParams.get('code')!, code_verifier: verifier,
      client_id: params.client_id, redirect_uri, resource,
    }).toString(), form)
    expect((await exchange(client)).status).toBe(400)
    const { access_token, scope } = (await exchange(callback)).body
    expect(scope).toBe('diagram:read')
    expect((await w.read(access_token, 'tools/list')).body.result.tools).toMatchObject([{ name: 'read_diagram' }])
    expect((await exchange(callback)).status).toBe(400)
  })

  it('binds omitted ChatGPT resources only to the assigned production client and audience', async () => {
    const w = world()
    await w.publish()
    const redirect_uri = 'https://chatgpt.com/connector/oauth/JZr30P1cyix_'
    const { params, approve } = await w.begin(redirect_uri)
    const request = new URLSearchParams({ ...params, ui_locales: 'en-US', state: 's'.repeat(753) })
    request.delete('resource')
    const authorize = (p: URLSearchParams) => w.call('/mcp/authorize?' + p)
    expect((await authorize(request)).status).toBe(400)
    w.env.MCP!.issuer = 'https://mcp.sruja.ai'
    expect((await authorize(request)).status).toBe(302)
    const origin = 'https://connect.sruja.ai'
    w.env.MCP!.issuer = origin
    for (const uri of [client, 'https://chatgpt.com/connector_platform_oauth_redirect']) {
      const other = new URLSearchParams((await w.begin(uri)).params)
      other.delete('resource')
      expect((await authorize(other)).status).toBe(400)
      other.set('redirect_uri', redirect_uri)
      expect((await authorize(other)).status).toBe(400)
    }
    expect((await authorize(request)).status).toBe(302)
    const callback = new URL((await approve({ request: request.toString() })).body.redirect)
    expect(callback.searchParams.get('iss')).toBe(origin)
    const exchange = new URLSearchParams({
      grant_type: 'authorization_code', code: callback.searchParams.get('code')!, code_verifier: verifier,
      client_id: params.client_id, redirect_uri,
    })
    const token = (p: URLSearchParams) => w.call('/mcp/token', p.toString(), form)
    for (const values of [[''], [resource], [origin + '/mcp', origin + '/mcp']]) {
      const a = new URLSearchParams(request)
      const t = new URLSearchParams(exchange)
      for (const value of values) {
        a.append('resource', value)
        t.append('resource', value)
      }
      expect((await authorize(a)).status).toBe(400)
      expect((await token(t)).status).toBe(400)
    }
    const { access_token } = (await token(exchange)).body
    expect((await w.read(access_token, 'tools/list')).body.result.tools).toMatchObject([{ name: 'read_diagram' }])
    w.env.MCP!.issuer = 'https://mcp.sruja.ai'
    expect((await w.read(access_token, 'tools/list')).status).toBe(401)
    w.env.MCP!.issuer = issuer
    expect((await w.read(access_token, 'tools/list')).status).toBe(401)
  })

  it('asks a signed-in owner for the exact version and diagram, excluding other accounts', async () => {
    const { publish, choices, call, begin } = world()
    await publish()
    expect((await choices()).body).toEqual({ teamAccess: 'delegated', active: false, links: [{ id: link, title: 'Shop' }] })
    const path = '/mcp/diagrams?link=' + link
    expect((await call(path, undefined, signed)).body.diagrams[1]).toMatchObject({ id: '1', name: 'Checkout', blocks: 2, connections: 1 })
    expect((await call(path)).status).toBe(403)
    expect((await call(path, undefined, { Origin: editor })).status).toBe(401)
    expect((await call(path, undefined, { ...signed, Authorization: 'Bearer bob' })).status).toBe(404)
    const { approve } = await begin()
    for (const changes of [{ diagram: 'other' }, { version: 2 }, { createdAt: start - 1 }]) expect((await approve(changes)).status).toBe(409)
    expect((await approve({ request: '' })).status).toBe(400)
  })

  it('releases only the accepted statements the owner selected for this diagram and version', async () => {
    const w = world()
    await w.publish()
    const { request, approve } = await w.begin()
    const options = (await w.call('/mcp/diagrams?link=' + link, undefined, signed)).body.diagrams[1].decisions
    expect(options).toEqual([
      { key: expect.any(String), label: 'Block · Orders', target: 'a', statement: 'Use a queue.' },
      { key: expect.any(String), label: 'Connection · Orders → Store', target: 'ab', statement: 'Read the replica.' },
      { key: expect.any(String), label: 'Whole diagram', target: 'diagram', statement: 'Run in one region.' },
    ])
    const decisionKeys = [options[1].key, options[2].key]
    expect((await approve({ decisionKeys, diagram: '0' })).status).toBe(409)
    expect((await approve({ decisionKeys: ['unknown'] })).status).toBe(409)
    expect((await approve({ decisionKeys: [...decisionKeys, ...decisionKeys] })).status).toBe(400)
    expect((await approve({ decisionKeys, drafts: true, link: '' })).status).toBe(400)
    const approved = await approve({ decisionKeys })
    const token = (await redeem(w, request, approved.body.redirect)).body.access_token
    expect(JSON.stringify((await ownerGrant(w.db, 'alice').get()).data?.())).not.toContain('Read the replica.')
    const answer = JSON.parse((await w.read(token)).body.result.content[0].text)
    expect(answer.decisions).toEqual([
      { target: 'ab', statement: 'Read the replica.' },
      { target: 'diagram', statement: 'Run in one region.' },
    ])
    expect((await w.publish(1)).status).toBe(200)
    expect((await w.read(token)).status).toBe(401)
    expect((await approve({ decisionKeys, version: 2 })).status).toBe(409)
  })

  it('omits decisions with ambiguous diagram, block or connection targets', async () => {
    const w = world()
    const collision = { nodes: [{ id: 'diagram', type: 'service' }, { id: 'same', type: 'service' }],
      edges: [{ id: 'same', from: 'diagram', to: 'same' }],
      decisions: ['diagram', 'same'].map(target => ({ target, statement: 'Ambiguous', status: 'accepted' })) }
    expect((await w.call('/s/' + link, { title: 'Shop', days: 30, diagram: collision }, signed, 'PUT')).status).toBe(201)
    const response = await w.call('/mcp/diagrams?link=' + link, undefined, signed)
    expect(response.body.diagrams[0].decisions).toBeUndefined()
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
    expect((await call('/mcp/choices', undefined, signed)).status).toBe(429)
    expect((await call('/mcp/revoke', {}, signed)).status).toBe(401)
  })
})

describe('private hosted proposals', () => {
  it('permits a new account to create but never read team data, deduplicates and checks the owner', async () => {
    const w = world()
    const { request } = await w.begin()
    const approve = (raw: string) => w.call('/mcp/approve', { request: raw, drafts: true }, signed)
    const limited = new URLSearchParams(request)
    limited.set('scope', 'diagram:read')
    expect((await approve(limited.toString())).status).toBe(400)
    const issued = await redeem(w, request, (await approve(request)).body.redirect)
    expect(issued.body.scope).toBe('draft:create')
    const token = issued.body.access_token
    const draw = (input: unknown) => w.read(token, 'tools/call', { name: 'draw_diagram', arguments: input })
    const refused = (await w.read(token)).body.error
    expect(refused.code).toBe(-32602)
    expect(refused.message).toContain('no diagram selected')
    const { tools } = (await w.read(token, 'tools/list', {})).body.result
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual(['draw_diagram'])
    expect(tools[0].description).toContain('reconnecting Sruja with diagram read access')
    expect((await draw({ ...proposal, confirmed: true })).body.result.isError).toBe(true)
    const answer = (await draw(proposal)).body.result.content[0].text
    expect((await draw(proposal)).body.result.content[0].text).toBe(answer)
    const path = '/mcp/draft?id=' + answer.split('#draft=')[1]
    expect((await w.call(path, undefined, { ...signed, Authorization: 'Bearer bob' })).status).toBe(404)
    expect((await w.call(path, undefined, signed)).body.draft).toEqual(proposal)
    await w.call('/mcp/revoke', {}, signed)
    expect((await draw(proposal)).status).toBe(401)
    expect((await w.call(path, undefined, signed)).status).toBe(200)
    w.advance(86400000)
    w.env.verifyFirebase = async uid => ({ uid, hd: 'example.org', signInProvider: 'google.com', authTime: start / 1000 + 86400 })
    expect((await w.call(path, undefined, signed)).status).toBe(404)
  })

  it('keeps read-only grants read-only and requires a live snapshot for combined access', async () => {
    const w = world()
    const { exchange } = await w.pending()
    const params = { name: 'draw_diagram', arguments: proposal }
    expect((await w.read((await exchange()).body.access_token, 'tools/call', params)).body.error.code).toBe(-32602)
    const { request, approve } = await w.begin()
    const token = (await redeem(w, request, (await approve({ drafts: true })).body.redirect)).body.access_token
    expect((await w.read(token, 'tools/list')).body.result.tools).toHaveLength(3)
    expect((await w.read(token, 'tools/call', params)).body.result.content[0].text).toContain('#draft=')
    await w.publish(1)
    expect((await w.read(token, 'tools/call', params)).status).toBe(401)
  })

  it('cannot report an expired handoff while a concurrent code exchange succeeds', async () => {
    const w = world()
    const { request } = await w.begin()
    const origin = { Origin: editor }
    w.env.TURNSTILE_SECRET_KEY = 'test'
    w.env.TURNSTILE_SITE_KEY = 'test'
    w.env.UPLOADS = { limit: async () => ({ success: true }) }
    const verify = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      success: true, hostname: new URL(editor).hostname, action: 'mcp_temporary',
    }))
    try {
      const { key, redirect } = (await w.call('/mcp/temporary', { request, proof: 'test' }, origin)).body
      const gate = w.db.holdCommitsOf('mcp/grants/waiting/temporary-' + digest(digest(key)))
      const exchange = redeem(w, request, redirect)
      try {
        await vi.waitFor(() => expect(gate.asked).toBe(1))
        w.advance(60001)
        const status = w.call('/mcp/temporary/status', { key }, origin)
        await vi.waitFor(() => expect(gate.asked).toBe(2))
        gate.release()
        const [token, check] = await Promise.all([exchange, status])
        expect([[200, 'connected'], [400, 'expired']]).toContainEqual([token.status, check.body.status])
      } finally { gate.release() }
    } finally { verify.mockRestore() }
  })

  it('requires Turnstile on the editor host and enforces one browser, expiry, quota and early revocation', async () => {
    const w = world()
    const { request } = await w.begin()
    w.env.APP_ORIGIN = 'https://editor.example.org'
    w.env.ALLOWED_ORIGINS = w.env.APP_ORIGIN
    const origin = { Origin: w.env.APP_ORIGIN }
    const open = () => w.call('/mcp/temporary', { request, proof: 'test' }, origin)
    expect((await open()).status).toBe(503)
    w.env.TURNSTILE_SECRET_KEY = 'test'
    w.env.TURNSTILE_SITE_KEY = 'test'
    w.env.UPLOADS = { limit: async () => ({ success: true }) }
    const proof = { success: true, hostname: 'editor.example.org', action: 'mcp_temporary' }
    const verify = vi.spyOn(globalThis, 'fetch')
    try {
      for (const failure of [{ success: false }, { hostname: 'elsewhere.example' }, { action: 'share' }]) {
        verify.mockResolvedValueOnce(Response.json({ ...proof, ...failure }))
        expect((await open()).status).toBe(403)
      }
      const status = (key: string) => w.call('/mcp/temporary/status', { key }, origin)
      verify.mockResolvedValueOnce(Response.json(proof))
      const abandoned = (await open()).body
      expect((await status(abandoned.key)).body).toEqual({ status: 'pending' })
      w.advance(60001)
      expect((await status(abandoned.key)).body).toEqual({ status: 'expired' })
      expect((await ownerGrant(w.db, digest(abandoned.key), true).get()).exists).toBe(false)
      expect((await redeem(w, request, abandoned.redirect)).status).toBe(400)
      for (const end of ['stop', 'expire']) {
        verify.mockResolvedValueOnce(Response.json(proof))
        const { redirect, key } = (await open()).body
        const token = (await redeem(w, request, redirect)).body.access_token
        expect((await w.read(token)).body.error.code).toBe(-32602)
        expect((await status(key)).body).toEqual({ status: 'connected' })
        expect((await status(token)).body).toEqual({ status: 'expired' })
        const draw = (title: string) => w.read(token, 'tools/call', { name: 'draw_diagram', arguments: { ...proposal, title } })
        const text = (await draw('A')).body.result.content[0].text
        expect(text).toContain(origin.Origin + '/?mcp=1#temporary=')
        expect(text).not.toContain(key)
        expect(text).not.toContain(token)
        const id = text.split('#temporary=')[1]
        const load = (key: string) => w.call('/mcp/temporary/open', { key, id }, origin)
        expect((await load(token)).status).toBe(404)
        expect((await load(key)).body.draft.title).toBe('A')
        expect((await draw('A')).body.result.content[0].text).toBe(text)
        await draw('B')
        await draw('C')
        expect((await draw('D')).body.result.isError).toBe(true)
        if (end === 'stop') await w.call('/mcp/temporary/stop', { key }, origin)
        else w.advance(900000)
        expect((await status(key)).body).toEqual({ status: 'expired' })
        expect((await draw('A')).status).toBe(401)
        expect((await load(key)).status).toBe(404)
      }
    } finally { verify.mockRestore() }
  })
})

it('pins private changes to the consented snapshot, isolates the full base and refuses stale reviews', async () => {
  const w = world()
  await w.publish()
  const { request, approve } = await w.begin()
  const connect = async () => (await redeem(w, request, (await approve({ drafts: true })).body.redirect)).body.access_token
  const token = await connect()
  const focus = (focusBlock: string) => w.read(token, 'tools/call', { name: 'read_diagram', arguments: { focusBlock } })
  expect((await focus('other')).body.error.code).toBe(-32602)
  const response = (await focus('a')).body.result.content[0].text
  expect(response).not.toContain('Secret')
  const graph = JSON.parse(response)
  expect(graph).toMatchObject({ focus: 'a', version: 1, baseRevision: expect.any(String) })
  expect(graph.blocks.map((b: { id: string }) => b.id)).toEqual(['a', 'b'])
  const change = {
    baseRevision: graph.baseRevision, title: 'Publish receipts', proposal: 'Introduce asynchronous delivery',
    addBlocks: [{ id: 'events', name: 'Receipts', type: 'queue' }],
    addConnections: [{ id: 'send', from: 'a', to: 'events', interaction: 'sends' }],
    removeConnections: ['ab'], sources: ['checkout.ts:12'],
  }
  const propose = (changes = {}, access = token) => w.read(access, 'tools/call', { name: 'propose_change', arguments: { ...change, ...changes } })
  for (const bad of [{ baseRevision: 'x'.repeat(43) }, { removeConnections: ['ac'] }, { removeConnections: ['ab', 'ab'] },
    { addBlocks: [{ id: 'a', name: 'Replace', type: 'service' }] }, { addBlocks: [] }, { decisions: [] }]) {
    expect((await propose(bad)).body.result.isError).toBe(true)
  }
  const answer = (await propose()).body.result.content[0].text
  expect((await propose()).body.result.content[0].text).toBe(answer)
  const path = '/mcp/draft?id=' + answer.split('#draft=')[1]
  expect((await w.call(path, undefined, { ...signed, Authorization: 'Bearer bob' })).status).toBe(404)
  expect((await w.call(path, undefined, signed)).body).toEqual({ base: diagram.diagrams[1]!.model, name: 'Checkout', version: 1, change })
  const replacement = await connect()
  expect((await propose({}, replacement)).body.result.isError).toBe(true)
  await w.publish(1)
  expect((await propose({}, replacement)).status).toBe(401)
  expect((await w.call(path, undefined, signed)).status).toBe(409)
})

const bob = { ...signed, Authorization: 'Bearer bob' }
const admin = { ...signed, Authorization: 'Bearer admin' }
const settings = { access: 'readers', decisions: false, proposals: false }
const selectedDiagram = { link, version: 1, diagram: '1', createdAt: start }
const diagramPath = '/mcp/diagrams?link=' + link

it('makes team policy authoritative over owners and refuses self-appointed admins and stale changes', async () => {
  const w = world()
  await w.publish()
  const ref = w.db.collection('mcpPolicies').doc('example.org')
  await ref.set({ admins: ['admin'] })
  const config = (await w.call('/mcp/policy', undefined, admin)).body
  expect(config).toMatchObject({ access: 'off', canManage: true })
  expect((await w.choices()).body.links).toEqual([])
  expect((await w.call(diagramPath, undefined, signed)).status).toBe(404)
  const { approve } = await w.begin()
  expect((await approve()).status).toBe(409)
  const change = { ...settings, revision: config.revision }
  expect((await w.call('/mcp/policy', { ...change, admins: ['alice'] }, signed)).status).toBe(403)
  const enabled = await w.call('/mcp/policy', change, admin)
  expect(enabled.status).toBe(200)
  expect((await w.call('/mcp/policy', change, admin)).status).toBe(409)
  expect((await w.call(diagramPath, undefined, signed)).body.proposalsAllowed).toBe(false)
  expect((await w.call(diagramPath, undefined, signed)).body.diagrams[1].decisions).toBeUndefined()
  expect((await approve({ drafts: true })).status).toBe(409)
  expect((await approve({ decisionKeys: ['injected'] })).status).toBe(409)
  expect((await w.call(diagramPath, undefined, bob)).status).toBe(404)
  expect((await w.call('/s/' + link + '/listing', {}, signed, 'PUT')).status).toBe(200)
  expect((await w.call('/mcp/choices', undefined, bob)).body.links).toEqual([{ id: link, title: 'Shop', delegated: true }])
  const { request } = await w.begin()
  const approved = await w.call('/mcp/approve', { request, ...selectedDiagram, delegated: true }, bob)
  const token = (await redeem(w, request, approved.body.redirect)).body.access_token
  expect((await w.read(token)).status).toBe(200)
  const restricted = await w.call('/mcp/policy', { ...settings, access: 'off', revision: enabled.body.revision }, admin)
  expect(restricted.status).toBe(200)
  expect((await w.read(token)).status).toBe(401)
  expect((await w.call('/mcp/policy', { ...settings, revision: restricted.body.revision }, admin)).status).toBe(200)
  expect((await w.read(token)).status).toBe(401)
})

it('limits reader delegation to one diagram and version and invalidates proposals on withdrawal', async () => {
  const w = world()
  await w.publish()
  await w.call('/s/' + link + '/listing', {}, signed, 'PUT')
  const ownerView = async () => (await w.call(diagramPath, undefined, signed)).body
  const accessRevision = (await ownerView()).accessRevision
  const permission = { ...selectedDiagram, enabled: true, accessRevision }
  expect((await w.call('/mcp/delegation', permission, bob)).status).toBe(409)
  expect((await w.call('/mcp/delegation', permission, signed)).status).toBe(200)
  expect((await w.call('/mcp/delegation', permission, signed)).status).toBe(409)
  const view = (await w.call(diagramPath, undefined, bob)).body
  expect(view.delegated).toBe(true)
  expect(view.diagrams).toEqual([{ id: '1', name: 'Checkout', blocks: 2, connections: 1 }])
  const { request } = await w.begin()
  const approve = (overrides = {}) => w.call('/mcp/approve', { request, ...selectedDiagram, delegated: true, drafts: true, ...overrides }, bob)
  expect((await approve({ diagram: '0' })).status).toBe(409)
  expect((await approve({ delegated: false })).status).toBe(409)
  const key = (await ownerView()).diagrams[1].decisions[0].key
  expect((await approve({ decisionKeys: [key] })).status).toBe(409)
  const token = (await redeem(w, request, (await approve()).body.redirect)).body.access_token
  const response = (await w.read(token)).body.result.content[0].text
  expect(response).not.toContain('Secret')
  const proposal = { baseRevision: JSON.parse(response).baseRevision, title: 'Refactor', proposal: 'Queue jobs',
    addBlocks: [{ id: 'q', name: 'Queue', type: 'queue' }], addConnections: [], removeConnections: [] }
  const created = await w.read(token, 'tools/call', { name: 'propose_change', arguments: proposal })
  const path = '/mcp/draft?id=' + created.body.result.content[0].text.split('#draft=')[1]
  expect((await w.call(path, undefined, bob)).status).toBe(200)
  expect((await w.call(path, undefined, signed)).status).toBe(404)
  const toggle = async (enabled: boolean) => w.call('/mcp/delegation', { ...permission, enabled, accessRevision: (await ownerView()).accessRevision }, signed)
  expect((await toggle(false)).status).toBe(200)
  expect((await w.read(token)).status).toBe(401)
  expect((await toggle(true)).status).toBe(200)
  expect((await w.read(token)).status).toBe(401)
  expect((await w.call(path, undefined, bob)).status).toBe(409)
  await w.publish(1)
  expect((await w.call(diagramPath, undefined, bob)).status).toBe(404)
})

it('traces explicit cross-team references without fetching unrelated targets or merging equal names', async () => {
  const w = world()
  const other = 'link000000000002'
  const hidden = 'link000000000003'
  const put = async (id: string, data: object, user: typeof signed, update = false) =>
    w.call('/s/' + id, { title: 'Product', days: 30, diagram: data },
      { ...user, ...(update && { [VERSION_HEADER]: '1' }) }, 'PUT')
  const primary = { nodes: [{ id: 'api', name: 'Checkout', type: 'service' }, { id: 'delivery', name: 'Orders', type: 'service' }],
    edges: [{ id: 'call', from: 'api', to: 'delivery' }],
    linkedSystems: [{ block: 'delivery', link: other, target: { diagram: 'worker', block: 'api' } },
      { block: 'api', link: hidden, target: { block: 'secret' } }] }
  const partner = { diagrams: [
    { id: 'worker', name: 'Receipt delivery', model: {
      nodes: [{ id: 'api', name: 'Orders', type: 'service' }, { id: 'mail', name: 'Mailer', type: 'job' }],
      edges: [{ id: 'queue', from: 'api', to: 'mail', label: 'queues' }],
      decisions: [{ id: 'private', status: 'accepted', target: 'api', statement: 'Hidden decision' }],
    } },
    { id: 'elsewhere', name: 'Secret system', model: { nodes: [] } },
  ] }
  expect((await put(link, primary, signed)).status).toBe(201)
  expect((await put(other, partner, bob)).status).toBe(201)
  const { approve, request } = await w.begin()
  const related = [{ ...selectedDiagram, link: other, diagram: '0', delegated: true }]
  const args = { diagram: '0', drafts: true, related }
  expect((await approve(args)).status).toBe(409)
  expect((await approve({ ...args, related: [...related, ...related] })).status).toBe(400)
  expect((await approve({ ...args, related: Array(6).fill(related[0]) })).status).toBe(400)
  await w.call('/s/' + other + '/listing', {}, bob, 'PUT')
  const view = (await w.call('/mcp/diagrams?link=' + other, undefined, bob)).body
  expect((await w.call('/mcp/delegation', { ...related[0], enabled: true, accessRevision: view.accessRevision }, bob)).status).toBe(200)
  const token = (await redeem(w, request, (await approve(args)).body.redirect)).body.access_token
  const read = (input: object) => w.read(token, 'tools/call', { name: 'architecture_context', arguments: input })
  const context = async (input: object) => {
    const text = (await read(input)).body.result.content[0].text
    for (const forbidden of [link, other, hidden, 'Secret system', 'Hidden decision', 'secret']) expect(text).not.toContain(forbidden)
    return JSON.parse(text).items
  }
  expect(await context({})).toContainEqual({ kind: 'linked-system', from: { diagram: 'd0', block: 'delivery' }, to: { diagram: 'd1', block: 'api' } })
  expect(await context({ query: 'ORDERS' })).toHaveLength(2)
  expect(await context({ diagram: 'd0', focusBlock: 'api' })).toContainEqual(expect.objectContaining({ diagram: 'd1', id: 'mail', hops: 3 }))
  expect((await read({ diagram: other })).body.error.code).toBe(-32602)
  const graph = JSON.parse((await w.read(token)).body.result.content[0].text)
  const change = { title: 'New queue', proposal: 'Use a queue', baseRevision: graph.baseRevision,
    addBlocks: [{ id: 'q', name: 'Events', type: 'queue' }], addConnections: [], removeConnections: [] }
  const created = await w.read(token, 'tools/call', { name: 'propose_change', arguments: change })
  const path = '/mcp/draft?id=' + created.body.result.content[0].text.split('#draft=')[1]
  expect((await w.call(path, undefined, signed)).status).toBe(200)
  expect((await put(other, partner, bob, true)).status).toBe(200)
  expect((await read({})).status).toBe(401)
  expect((await w.read(token)).status).toBe(401)
  expect((await w.call(path, undefined, signed)).status).toBe(409)
})

it('requires team permission and explicit reader consent to send a decision, and unlisting ends the grant', async () => {
  const w = world()
  await w.publish()
  const config = (await w.call('/mcp/policy', undefined, admin)).body
  await w.call('/mcp/policy', { ...settings, decisions: true, revision: config.revision }, admin)
  const listing = '/s/' + link + '/listing'
  await w.call(listing, {}, signed, 'PUT')
  const view = (await w.call(diagramPath, undefined, bob)).body
  expect(view.readerDecisions).toBe(true)
  const { request } = await w.begin()
  const approve = async (decisionKeys: string[]) => {
    const consent = await w.call('/mcp/approve', { request, ...selectedDiagram, delegated: true, decisionKeys }, bob)
    return (await redeem(w, request, consent.body.redirect)).body.access_token
  }
  expect((await w.read(await approve([]))).body.result.content[0].text).not.toContain('Use a queue.')
  const token = await approve([view.diagrams[1].decisions[0].key])
  const read = (await w.read(token)).body.result.content[0].text
  expect(read).toContain('Use a queue.')
  expect(read).not.toContain('Read the replica.')
  expect((await w.call(listing, undefined, signed, 'DELETE')).status).toBe(204)
  expect((await w.read(token)).status).toBe(401)
  await w.call(listing, {}, signed, 'PUT')
  expect((await w.read(token)).status).toBe(401)
})

it('accepts the OpenCode loopback pair and pins the selected callback for token exchange', async () => {
  const w = world()
  const uri = 'http://127.0.0.1:5000/callback'
  const other = uri.replace('127.0.0.1', 'localhost')
  const register = (redirect_uris: string[]) => w.call('/mcp/register', { redirect_uris })
  for (const bad of [uri, other + '/new', other.replace('5000', '5001'), 'https://claude.ai/api/mcp/auth_callback']) {
    expect((await register([uri, bad])).status).toBe(400)
  }
  const { client_id } = (await register([uri, other])).body
  const { params } = await w.begin(uri)
  expect(client_id).not.toBe(params.client_id)
  const request = String(new URLSearchParams({ ...params, client_id, redirect_uri: other }))
  expect((await w.call('/mcp/authorize?' + request)).status).toBe(302)
  const redirect = (await w.call('/mcp/approve', { request, drafts: true }, signed)).body.redirect
  const code = new URL(redirect).searchParams.get('code')!
  const exchange = (redirect_uri: string) => w.call('/mcp/token', String(new URLSearchParams({
    grant_type: 'authorization_code', code, code_verifier: verifier, client_id, redirect_uri, resource,
  })), form)
  expect((await exchange(uri)).status).toBe(400)
  expect((await exchange(other)).status).toBe(200)
})

it('binds consent and draft links to the configured self-hosted editor only', async () => {
  const w = world()
  const origin = 'https://design.example.org'
  w.env.ALLOWED_ORIGINS = editor + ', ' + origin
  w.env.APP_ORIGIN = origin
  const { request } = await w.begin()
  expect((await w.call('/mcp/authorize?' + request)).headers.get('Location')).toBe(origin + '/?mcp=1#' + request)
  const body = { request, drafts: true }
  expect((await w.call('/mcp/approve', body, signed)).status).toBe(403)
  const response = await w.call('/mcp/approve', body, { ...signed, Origin: origin })
  const token = (await redeem(w, request, response.body.redirect)).body.access_token
  const result = await w.read(token, 'tools/call', { name: 'draw_diagram', arguments: proposal })
  expect(result.body.result.content[0].text).toContain(origin + '/?mcp=1#draft=')
  for (const invalid of ['http://design.example.org', origin + '/foo', 'https://other.example.org', '']) {
    w.env.APP_ORIGIN = invalid
    expect((await w.call('/mcp/authorize?' + request)).status).toBe(503)
  }
})

it.each([{ ownershipEpoch: 2 }, { listingId: 'new-listing' }])('ignores preserved reader permissions after %o', async change => {
  const w = world()
  await w.publish()
  await w.call('/s/' + link + '/listing', {}, signed, 'PUT')
  const { accessRevision } = (await w.call(diagramPath, undefined, signed)).body
  expect((await w.call('/mcp/delegation', { ...selectedDiagram, enabled: true, accessRevision }, signed)).status).toBe(200)
  const choices = async () => (await w.call('/mcp/choices', undefined, bob)).body.links
  expect(await choices()).toHaveLength(1)
  const doc = w.db.collection('shares').doc(link)
  await doc.set({ ...(await doc.get()).data?.(), ...change })
  expect(await choices()).toEqual([])
  expect((await w.call(diagramPath, undefined, bob)).status).toBe(404)
})

// Claude's hosted apps reach the service from addresses shared by all of their users.
it('lets a client connect when others have used up the limit for its address', async () => {
  const w = world()
  const { exchange } = await w.pending()
  w.env.UPLOADS = { limit: async ({ key }) => ({ success: !key.includes('192.0.2.1') }) }
  expect((await w.call('/mcp', {})).status).toBe(401)
  expect((await w.register(client)).status).toBe(201)
  expect((await w.call('/mcp/token', undefined, signed)).status).toBe(429)
  const { access_token } = (await exchange()).body
  expect((await w.read(access_token)).status).toBe(200)
})

it('limits tool calls for each account and refuses them when the limiter fails', async () => {
  const w = world()
  const connect = async (who: string) => {
    const { request } = await w.begin()
    const { redirect } = (await w.call('/mcp/approve', { request, drafts: true }, { ...signed, Authorization: 'Bearer ' + who })).body
    return (await redeem(w, request, redirect)).body.access_token as string
  }
  const [alice, bob] = [await connect('alice'), await connect('bob')]
  w.env.UPLOADS = { limit: async ({ key }) => ({ success: key !== 'mcp:tools:alice' }) }
  const refused = await w.read(alice, 'tools/list')
  expect([refused.status, refused.headers.get('Retry-After')]).toEqual([429, '60'])
  expect((await w.read(bob, 'tools/list')).status).toBe(200)
  w.env.UPLOADS = { limit: async () => ({ success: false }) }
  expect((await w.read(bob, 'tools/list')).status).toBe(429)
  expect((await w.read('x'.repeat(43), 'tools/list')).status).toBe(401)
})

it('gives every tool a title and says whether it only reads', () => {
  for (const tool of [readTool, architectureTool, drawTool, changeTool]) {
    expect(tool).toMatchObject({ title: expect.stringMatching(/\S/), annotations: { readOnlyHint: expect.any(Boolean), destructiveHint: false } })
  }
})
