import { afterEach, describe, expect, it, vi } from 'vitest'
import { assistantMessage, assistantPrompt } from '../../src/io/assistantPrompt.ts'
import { aFakeDb } from '../test/shareDb.ts'
import { assistant } from './assistant.ts'
import * as adapters from './drawingAdapters.ts'
import { DAY } from './http.ts'
import { answer, type Env } from './service.ts'

const origin = 'https://app.example.org'
const issuer = 'https://share.example.org'
const drawingEndpoint = 'https://api.openai.com/v1/responses'
const address = '192.0.2.1'
const now = Date.UTC(2026, 11, 30)
const team = { Authorization: 'Bearer member' }
const budget = { providers: ['anthropic'], daily: 3, perAddress: 2 }
const policy = { daily: 4, temporary: { providers: ['openai'], daily: 2, perAddress: 1 }, workspaces: { 'example.org': budget } }
const config = {
  LIMIT_HASH_KEY: 'hash-test', ASSISTANT_POLICY: JSON.stringify(policy),
  ASSISTANT_OPENAI_KEY: 'openai-secret', ASSISTANT_OPENAI_MODEL: 'openai-model',
  ASSISTANT_ANTHROPIC_KEY: 'anthropic-secret', ASSISTANT_ANTHROPIC_MODEL: 'anthropic-model',
}
const proof = { success: true, hostname: 'app.example.org', action: 'assistant' }
const input = { provider: 'openai', context: '', intent: 'ask', question: 'What will fail?', proof: 'human' }
const draft = { provider: 'anthropic', context: 'Orders -> Queue', intent: 'draft', question: 'Draw this' }
const text = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'A draft' }] }
const token = { uid: 'user', hd: 'example.org', signInProvider: 'google.com', authTime: now / 1000 }

const graph = {
  title: 'Orders', proposal: 'Assume a web client. Persist orders before acknowledging checkout.',
  blocks: [
    { id: 'web', type: 'client', name: 'Storefront' },
    { id: 'api', type: 'service', name: 'Order service' },
    { id: 'db', type: 'database', name: 'Orders' },
  ],
  connections: [
    { from: 'web', to: 'api', interaction: 'call', label: 'Place order' },
    { from: 'api', to: 'db', interaction: 'writes', label: 'Save order' },
  ],
}
const toolResponse = (args: object, name = 'draw_diagram') => ({
  status: 'completed', output: [
    { type: 'function_call', status: 'completed', name, arguments: JSON.stringify({ scope: 'product', subject: 'order service', ...args }) },
  ],
})

function setup(options: NodeJS.ProcessEnv = config, route = '/assistant') {
  const db = aFakeDb()
  const env: Env = {
    ASSISTANT: assistant(db, options), APP_ORIGIN: origin, ALLOWED_ORIGINS: origin + ',https://other.example.org',
    TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret', UPLOADS: { limit: async () => ({ success: true }) },
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    clientAddress: () => address, verifyFirebase: async id => id === 'member' ? token : null,
  }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') return Response.json(route === '/assistant/draw' ? { ...proof, action: 'drawing' } : proof)
    if (url === drawingEndpoint && route === '/assistant/draw') return Response.json(toolResponse(graph))
    if (url === 'https://api.openai.com/v1/chat/completions') return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'Answer' } }] })
    if (url === 'https://api.anthropic.com/v1/messages') return Response.json(text)
    throw new Error('Unexpected provider')
  })
  function call(body?: object, headers: Record<string, string> = {}, at = now) {
    return answer(new Request(issuer + route, {
      method: body ? 'POST' : 'GET', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }), env, () => at)
  }
  return { env, fetch, db, call }
}

afterEach(() => vi.restoreAllMocks())

describe('opt-in hosted assistant', () => {
  it.each([{}, { ...config, ASSISTANT_POLICY: '{' }, { ...config, LIMIT_HASH_KEY: '' },
    { ...config, ASSISTANT_ANTHROPIC_KEY: '' }, { ...config, ASSISTANT_POLICY: JSON.stringify({ daily: 0, temporary: budget }) },
    { ...config, ASSISTANT_POLICY: JSON.stringify({ daily: 2, temporary: { ...budget, providers: ['untrusted'] } }) },
    { ...config, ASSISTANT_POLICY: JSON.stringify({ daily: 2, workspaces: { '*': budget } }) },
    { ...config, ASSISTANT_POLICY: JSON.stringify({ daily: 2, temporary: { ...budget, perAddress: -1 } }) },
  ])('disables paid requests with missing or invalid configuration %#', async options => {
    const { call, fetch } = setup(options)
    expect(await (await call()).json()).toEqual({ mode: 'temporary', providers: [] })
    expect((await call(input)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('exposes only the configured models for the current audience', async () => {
    const { env, call, fetch } = setup()
    const anonymous = await call()
    expect(anonymous.headers.get('cache-control')).toBe('no-store')
    expect(await anonymous.json()).toEqual({ mode: 'temporary', turnstile: 'site', providers: [{ id: 'openai', model: 'openai-model' }] })
    expect(await (await call(undefined, team)).json()).toEqual({ mode: 'workspace', providers: [{ id: 'anthropic', model: 'anthropic-model' }] })
    expect((await call(undefined, { Origin: 'https://other.example.org' })).status).toBe(403)
    expect((await call(input, { Origin: '' })).status).toBe(403)
    expect((await call(input, { Authorization: 'Bearer invalid' })).status).toBe(401)
    expect((await call(input, { Authorization: 'bad' })).status).toBe(401)
    expect((await call(input, team)).status).toBe(400)
    for (const who of [{ ...token, hd: '' }, { ...token, hd: 'other.org' }, { ...token, authTime: 1 },
      { ...token, signInProvider: 'github.com', personalGithub: true }]) {
      env.verifyFirebase = async () => who
      expect((await call(draft, team)).status).toBe(403)
      expect((await call(input, team)).status).toBe(403)
    }
    env.TURNSTILE_SECRET_KEY = undefined
    expect((await call(input)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('checks the host and action before sending a bounded temporary request without an account', async () => {
    const { call, fetch } = setup()
    for (const mismatch of [{ success: false }, { hostname: 'elsewhere.org' }, { action: 'mcp_temporary' }]) {
      fetch.mockResolvedValueOnce(Response.json({ ...proof, ...mismatch }))
      expect((await call(input)).status).toBe(403)
    }
    expect(await (await call(input)).json()).toEqual({ answer: 'Answer' })
    expect(fetch).toHaveBeenCalledTimes(5)
    const [url, options] = fetch.mock.calls.at(-1)!
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer openai-secret')
    expect(options?.redirect).toBe('error')
    expect(JSON.parse(String(options?.body))).toEqual({
      model: 'openai-model', max_completion_tokens: 1200, store: false, messages: [
        { role: 'system', content: assistantPrompt('ask') }, { role: 'user', content: assistantMessage(input.question, '') },
      ],
    })
  })

  it('sends only approved input and never forwards the Firebase token or request metadata', async () => {
    const { call, fetch } = setup()
    expect(await (await call(draft, team)).json()).toEqual({ answer: 'A draft' })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]!
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    const headers = new Headers(options?.headers)
    expect(headers.get('x-api-key')).toBe('anthropic-secret')
    expect(headers.has('Authorization')).toBe(false)
    expect(JSON.parse(String(options?.body))).toEqual({
      model: 'anthropic-model', max_tokens: 3200, system: assistantPrompt('draft'),
      messages: [{ role: 'user', content: assistantMessage(draft.question, draft.context) }],
    })
  })

  it('rejects routing overrides, oversize inputs and absent or invalid proofs before verification', async () => {
    const { call, fetch } = setup()
    for (const values of [{ model: 'other' }, { url: origin }, { provider: 'anthropic' }, { question: ' ' }, { intent: 'edit' },
      { question: 'x'.repeat(2001) }, { context: 'x'.repeat(16001) }, { context: [] }, { context: 'x'.repeat(130000) }]) {
      expect((await call({ ...input, ...values })).status).toBe(400)
    }
    for (const bad of ['', undefined, 't'.repeat(2049)]) expect((await call({ ...input, proof: bad })).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not spend when the address or a counter is unavailable', async () => {
    const { call, env, db, fetch } = setup()
    db.failNextWrite()
    expect((await call(draft, team)).status).toBe(503)
    env.UPLOADS = { limit: async () => ({ success: false }) }
    expect((await call(draft, team)).status).toBe(429)
    env.clientAddress = () => ''
    expect((await call(draft, team)).status).toBe(403)
    env.UPLOADS = undefined
    expect((await call(draft, team)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reserves capacity across concurrent requests, addresses and both providers and resets at UTC midnight', async () => {
    const { call, env, db, fetch } = setup()
    const results = await Promise.all(Array.from({ length: 5 }, () => call(draft, team)))
    expect(results.map(r => r.status).sort()).toEqual([200, 200, 429, 429, 429])
    expect(fetch).toHaveBeenCalledTimes(2)
    env.clientAddress = () => '192.0.2.2'
    expect((await call(draft, team)).status).toBe(200)
    expect((await call(draft, team)).status).toBe(429)
    expect((await call(input)).status).toBe(200)
    env.clientAddress = () => '192.0.2.3'
    expect((await call(input)).status).toBe(429)
    expect((await call(input, {}, now + DAY)).status).toBe(200)
    for (const row of (await db.collection('uploadCounts').get()).docs) {
      expect(row.id).not.toContain('192.0.2.')
      expect(row.id).not.toContain('example.org')
      expect(Object.keys(row.data()).sort()).toEqual(['count', 'expireAt'])
    }
  })

  it('rejects oversized upstream bodies, oversized answers and invalid provider JSON', async () => {
    const { call, fetch, env } = setup()
    fetch.mockResolvedValueOnce(new Response('x'.repeat(192001)))
    expect((await call(draft, team)).status).toBe(502)
    fetch.mockResolvedValueOnce(Response.json({ ...text, content: [{ type: 'text', text: 'x'.repeat(32001) }] }))
    expect((await call(draft, team)).status).toBe(502)
    env.clientAddress = () => '192.0.2.3'
    fetch.mockResolvedValueOnce(new Response('provider-internal-error'))
    const response = await call(draft, team)
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('')
  })

  it('does not return upstream errors, incomplete answers or secrets, even on provider failure', async () => {
    const { call, fetch, env } = setup()
    fetch.mockResolvedValueOnce(new Response('SECRET', { status: 401 }))
    expect((await call(draft, team)).status).toBe(502)
    fetch.mockResolvedValueOnce(Response.json({ ...text, stop_reason: 'max_tokens' }))
    expect((await call(draft, team)).status).toBe(502)
    env.clientAddress = () => '192.0.2.2'
    fetch.mockResolvedValueOnce(Response.json({ ...text, content: [{ type: 'text', text: 'anthropic-secret' }] }))
    expect((await call(draft, team)).status).toBe(502)
    expect((await call(draft, team)).status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('optional public drawing', () => {
  const route = '/assistant/draw'
  const drawing = { message: 'Draw an order service', approved: true, proof: 'human' }
  const options = (daily = 100, perAddress = 100, global = 200) => ({
    ...config, ASSISTANT_DRAWING_MODEL: 'drawing-model', ASSISTANT_POLICY: JSON.stringify({ daily: global, drawing: { daily, perAddress } }),
  })

  it.each([config, options(101), { ...options(), ASSISTANT_DRAWING_MODEL: '' }, options(0), options(10, 0), { ...options(), ASSISTANT_OPENAI_KEY: '' }])('requires a separate valid policy %#', async settings => {
    const { call, fetch } = setup(settings, route)
    expect(await (await call()).json()).toEqual({ mode: 'temporary', enabled: false })
    expect((await call(drawing)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not enable public chat when only drawing is enabled', async () => {
    const { call, fetch } = setup(options())
    expect((await call(input)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  const signedDrawing = { message: drawing.message, approved: true }
  const testing = { ...options(), ASSISTANT_POLICY: 'drawing-only', ASSISTANT_DRAWING_TEST_START: new Date(now).toISOString() }
  const tester = { ...token, hd: 'sruja.ai', emailVerified: true, email: 'tester@sruja.ai' }

  it('selects only registered drawing agents on the server', async () => {
    const { call, fetch } = setup({ ...testing, ASSISTANT_DRAWING_AGENT: 'https://other.example.org' }, route)
    expect(await (await call()).json()).toEqual({ mode: 'temporary', enabled: false })
    expect((await call(signedDrawing, team)).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shares the same tool boundary and quota with a different wire format', async () => {
    const endpoint = 'https://drawing.example.org/generate'
    vi.spyOn(adapters, 'drawingAdapter').mockReturnValue({
      provider: 'anthropic', endpoint,
      authorize(headers, key) { headers.set('x-api-key', key) },
      body({ tool }, model, input) { return { operation: tool.name, model, input } },
      call(data) { return { name: 'draw_diagram', arguments: JSON.stringify(data) } },
    })
    const { call, fetch } = setup(options(2, 2), route)
    fetch.mockResolvedValueOnce(Response.json({ scope: 'product', subject: 'order service', ...graph }))
      .mockResolvedValueOnce(Response.json({ scope: 'product', subject: 'unrelated', ...graph }))
    expect((await call({ ...signedDrawing, agent: 'other' }, team)).status).toBe(400)
    expect((await call(signedDrawing, team)).status).toBe(200)
    expect((await call(signedDrawing, team)).status).toBe(422)
    expect((await call(signedDrawing, team)).status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe(endpoint)
      expect(new Headers(init?.headers).get('x-api-key')).toBe(config.ASSISTANT_ANTHROPIC_KEY)
      expect(JSON.parse(String(init?.body))).toEqual({
        operation: 'draw_diagram', model: 'drawing-model', input: assistantMessage(drawing.message, ''),
      })
    }
  })

  it('reports only fixed failure categories and status for drawing failures', async () => {
    const { call, fetch } = setup(testing, route)
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const code of ['model_not_found', 'untrusted diagnostic']) {
      fetch.mockResolvedValueOnce(Response.json({ error: { code, message: drawing.message, type: 'private' } }, { status: 404 }))
      expect((await call(signedDrawing, team)).status).toBe(502)
    }
    expect(log.mock.calls).toEqual([['drawing upstream', 404, 'model_not_found'], ['drawing upstream', 404, 'other']])
  })

  it('verifies signed callers for each request and never forwards identity or requests a challenge', async () => {
    const { env, call, fetch } = setup(testing, route)
    env.TURNSTILE_SECRET_KEY = undefined
    expect((await call(signedDrawing)).status).toBe(403)
    expect((await call(signedDrawing, { Authorization: 'Bearer invalid' })).status).toBe(401)
    expect((await call({ ...signedDrawing, hd: 'sruja.ai' }, team)).status).toBe(400)
    expect(await (await call(undefined, team)).json()).toEqual({ mode: 'signed-in', enabled: true, limit: 20 })
    expect((await call(signedDrawing, team)).status).toBe(200)
    env.verifyFirebase = async () => ({ ...token, signInProvider: 'github.com', personalGithub: true, uid: 'another' })
    expect((await call(signedDrawing, team)).status).toBe(200)
    env.verifyFirebase = async () => null
    expect((await call(signedDrawing, team)).status).toBe(401)
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe(drawingEndpoint)
      expect(JSON.parse(String(init?.body)).input).toEqual(assistantMessage(drawing.message, ''))
      expect(JSON.stringify(init)).not.toContain('Bearer member')
    }
  })

  it('requires a fresh verified Workspace identity and a fixed seven-day window for the testing allowance', async () => {
    const { call, env } = setup(testing, route)
    const limit = async (at = now) => (await (await call(undefined, team, at)).json()).limit
    for (const who of [
      { ...tester, hd: 'other.org' }, { ...tester, email: 'tester@other.org' }, { ...tester, emailVerified: false },
      { ...tester, signInProvider: 'github.com', personalGithub: true }, { ...tester, authTime: (now - 8 * DAY) / 1000 },
    ]) {
      env.verifyFirebase = async () => who
      expect(await limit()).toBe(20)
    }
    env.verifyFirebase = async () => tester
    expect(await limit(now - 1)).toBe(20)
    expect(await limit()).toBe(100)
    expect(await limit(now + 7 * DAY - 1)).toBe(100)
    expect(await limit(now + 7 * DAY)).toBe(20)
    const ordinary = setup(options(), route)
    ordinary.env.verifyFirebase = async () => tester
    expect((await (await ordinary.call(undefined, team)).json()).limit).toBe(20)
  })

  it('requires a valid UTC ISO timestamp to activate the testing budget', async () => {
    const limit = async (start: string) => {
      const { env, call } = setup({ ...testing, ASSISTANT_DRAWING_TEST_START: start }, route)
      env.verifyFirebase = async () => tester
      return (await (await call(undefined, team)).json()).limit
    }
    for (const start of ['12/30/2026', '2026-12-30', '2026-12-30T00:00:00', '2026-12-30T00:00:00+00:00',
      '2026-12-29T24:00:00Z', '2026-12-30T00:00:00Z ']) {
      expect(await limit(start), start).toBe(20)
    }
    expect(await limit('2026-12-30T00:00:00Z')).toBe(100)
    expect(await limit('2026-12-30T00:00:00.000Z')).toBe(100)
  })

  it('isolates 100 per tester and 200 per team from the public budget, including concurrent sends', async () => {
    const { env, call, fetch } = setup(testing, route)
    let uid = 'first'
    env.verifyFirebase = async () => ({ ...tester, uid })
    for (let i = 0; i < 100; i++) expect((await call(signedDrawing, team)).status).toBe(200)
    env.clientAddress = () => '192.0.2.12'
    expect((await call(signedDrawing, team)).status).toBe(429)
    uid = 'second'
    for (let i = 0; i < 99; i++) expect((await call(signedDrawing, team)).status).toBe(200)
    const last = await Promise.all([call(signedDrawing, team), call(signedDrawing, team)])
    expect(last.map(r => r.status).sort()).toEqual([200, 429])
    uid = 'third'
    expect((await call(signedDrawing, team)).status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(200)
    expect((await call(drawing)).status).toBe(200)
    expect((await call(signedDrawing, team, now + DAY)).status).toBe(200)
  })

  it('requires a dedicated proof and a validated drawing before inference', async () => {
    const { call, fetch } = setup(options(), route)
    expect(await (await call()).json()).toEqual({ mode: 'temporary', turnstile: 'site', enabled: true })
    for (const bad of [{ approved: false }, { message: '' }, { message: 'x'.repeat(2001) },
      { previous: {} }, { model: 'another' }, { context: 'private' }, { provider: 'anthropic' }, { question: 'custom' }]) {
      expect((await call({ ...drawing, ...bad })).status).toBe(400)
    }
    expect((await call({ ...drawing, proof: undefined })).status).toBe(403)
    expect((await call(drawing, team)).status).toBe(403)
    expect((await call(drawing, { Origin: 'https://other.example.org' })).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockResolvedValueOnce(Response.json(proof))
    expect((await call(drawing)).status).toBe(403)
    const first = await (await call(drawing)).json()
    expect(JSON.parse(first.answer)).toMatchObject({
      ...graph, checks: [{ blockType: 'service', outgoing: 'writes', suggestion: expect.stringContaining('replay') }],
    })
    expect(fetch.mock.calls.filter(([url]) => url === drawingEndpoint)).toHaveLength(1)
    const body = JSON.parse(String(fetch.mock.calls.at(-1)![1]?.body))
    expect(body.store).toBe(false)
    expect(body.max_output_tokens).toBe(3200)
    expect(body.tools[0].strict).toBe(true)
    expect(body.reasoning.effort).toBe('low')
    const schema = body.tools[0].parameters
    for (const shape of [schema, schema.properties.connections.items, schema.properties.checks.items, schema.properties.blocks.items]) {
      expect([...shape.required].sort()).toEqual(Object.keys(shape.properties).sort())
    }
    expect(body.model).toBe('drawing-model')
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(['draw_diagram'])
    expect(body.parallel_tool_calls).toBe(false)
    expect(body.instructions).toContain('name: sruja-drawing')
    expect(body.tools[0].parameters.properties.blocks.maxItems).toBe(16)
    expect(JSON.stringify(body.tools)).not.toMatch(/docsUrl|schemaUrl|source/)
    expect(JSON.parse(body.input)).toEqual({ question: drawing.message, context: '' })
    expect(body.instructions).toContain('Preserve unchanged IDs')
    expect(body.instructions).toContain('complete, editable architecture in the first response')
    expect(body.input).not.toContain('human')
  })

  it('revises a validated prior draft and refuses source metadata and the retired check route', async () => {
    const { call, env, fetch } = setup(options(), route)
    const previous = { title: 'Orders', proposal: 'Process orders', blocks: [{ id: 'api', type: 'service', name: 'API' }], connections: [] }
    expect((await call({ ...drawing, previous: { ...previous, blocks: [{ ...previous.blocks[0], source: 'repo' }] } })).status).toBe(400)
    expect((await answer(new Request(issuer + '/assistant/check', { headers: { Origin: origin } }), env)).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockResolvedValueOnce(Response.json({ ...proof, action: 'drawing' }))
      .mockResolvedValueOnce(Response.json(toolResponse({ ...graph, scope: 'revision', subject: 'worker' })))
    expect((await call({ ...drawing, previous, message: 'Add a worker' })).status).toBe(200)
    const body = JSON.parse(String(fetch.mock.calls.at(-1)![1]?.body))
    expect(JSON.parse(body.input)).toEqual({ question: 'Add a worker', context: {
      ...previous, blockFields: ['id', 'type', 'name'], blocks: [['api', 'service', 'API']],
      connectionFields: ['from', 'to', 'interaction', 'label'],
    } })
  })

  it('rejects pasted credentials, links, source code and private metadata before verification or inference', async () => {
    const { call, fetch } = setup(options(), route)
    for (const message of ['Draw https://example.org', 'Contact person@example.org', 'password=' + 'example', '```ts']) {
      expect((await call({ ...drawing, message })).status).toBe(400)
    }
    expect((await call({ ...drawing, previous: { ...graph, checks: [] } })).status).toBe(400)
    expect((await call({ ...drawing, previous: { ...graph, title: 'https://example.org' } })).status).toBe(400)
    expect((await call({ ...drawing, tools: [] })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('requires a product or edit grounded in the current message before accepting a valid graph', async () => {
    const { call, fetch } = setup(options(), route)
    for (const [message, scope, subject] of [
      ['Tell me a story', 'product', 'invented checkout app'],
      ['Draw a store and tell a joke', 'mixed', 'store'],
      ['Add a queue', 'revision', 'queue'],
      ['What is an API?', 'unrelated', 'API'],
      ['Hello', 'product', ''],
    ] as const) {
      fetch.mockResolvedValueOnce(Response.json({ ...proof, action: 'drawing' }))
        .mockResolvedValueOnce(Response.json(toolResponse({ ...graph, scope, subject })))
      expect((await call({ ...drawing, message })).status).toBe(422)
    }
    expect((await call({ ...drawing, previous: graph })).status).toBe(422)
    expect(fetch).toHaveBeenCalledTimes(12)
  })

  it('discards off-topic prose, tool injection and invalid drawings without retries or disclosure', async () => {
    const { call, fetch } = setup(options(), route)
    const double = toolResponse(graph)
    double.output.push(double.output[0]!)
    const replies = [
      { status: 'completed', output: [{ type: 'message', content: 'unrelated answer' }] },
      { ...toolResponse(graph), status: 'incomplete' },
      toolResponse(graph, 'read_diagram'), toolResponse(graph, 'propose_change'), double,
      toolResponse({ ...graph, blocks: [] }), toolResponse({ ...graph, proposal: config.ASSISTANT_OPENAI_KEY }),
      toolResponse({ ...graph, questions: ['https://example.org'] }),
      toolResponse({ ...graph, connections: [{ from: 'api', to: 'missing' }] }),
      toolResponse({ ...graph, blocks: [{ ...graph.blocks[0], source: 'private' }] }),
    ]
    for (const response of replies) {
      fetch.mockResolvedValueOnce(Response.json({ ...proof, action: 'drawing' })).mockResolvedValueOnce(Response.json(response))
      const denied = await call(drawing)
      expect(denied.status).toBe(422)
      expect(await denied.json()).toEqual({ error: 'drawing_only' })
    }
    expect(fetch).toHaveBeenCalledTimes(2 * replies.length)
  })

  it.each(['drawing-only', options().ASSISTANT_POLICY])('caps drawings and revisions at 20 per address, resetting at UTC midnight (%s)', async setting => {
    const settings = { ...options(), ASSISTANT_POLICY: setting }
    const { call, env, fetch } = setup(settings, route)
    for (let i = 0; i < 19; i++) expect((await call(drawing)).status).toBe(200)
    const revision = { ...drawing, previous: graph, message: 'Add a queue' }
    fetch.mockResolvedValueOnce(Response.json({ ...proof, action: 'drawing' }))
      .mockResolvedValueOnce(Response.json(toolResponse({ ...graph, scope: 'revision', subject: 'queue' })))
    expect((await call(revision)).status).toBe(200)
    expect((await call(drawing)).status).toBe(429)
    expect(fetch.mock.calls.filter(([url]) => url === drawingEndpoint)).toHaveLength(20)
    env.clientAddress = () => '192.0.2.2'
    expect((await call(drawing)).status).toBe(200)
    env.clientAddress = () => address
    expect((await call(drawing, {}, now + DAY)).status).toBe(200)
  })

  it('shares exactly 100 reservations across callers and concurrent requests per UTC day', async () => {
    const { call, env, fetch } = setup(options(), route)
    for (let i = 0; i < 99; i++) {
      env.clientAddress = () => '192.0.2.' + (1 + Math.floor(i / 20))
      expect((await call(drawing)).status).toBe(200)
    }
    env.clientAddress = () => '192.0.2.6'
    const last = await Promise.all([call(drawing), call(drawing), call(drawing)])
    expect(last.map(r => r.status).sort()).toEqual([200, 429, 429])
    expect(fetch.mock.calls.filter(([url]) => url === drawingEndpoint)).toHaveLength(100)
    expect((await call(drawing, {}, now + DAY)).status).toBe(200)
  })

  it('holds the global and per-address limits on provider errors and refuses an unavailable counter', async () => {
    const { call, env, fetch, db } = setup(options(100, 1, 2), route)
    db.failNextWrite()
    expect((await call(drawing)).status).toBe(503)
    fetch.mockResolvedValueOnce(Response.json({ ...proof, action: 'drawing' })).mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    expect((await call(drawing)).status).toBe(502)
    expect((await call(drawing)).status).toBe(429)
    env.clientAddress = () => '192.0.2.2'
    expect((await call(drawing)).status).toBe(200)
    env.clientAddress = () => '192.0.2.3'
    expect((await call(drawing)).status).toBe(429)
  })
})
