import { afterEach, expect, it, vi } from 'vitest'
import { link, proposal, redeem, world } from '../../test/mcpWorld.ts'
import { editor } from './oauth.ts'
import { sampleBase, sampleSelection } from './sample.ts'

const origin = { Origin: editor }
const both = { checkout: true, shipping: true, drafts: true }

afterEach(() => { vi.restoreAllMocks() })

async function setup() {
  const w = world()
  const get = vi.spyOn(w.env.RECORDS!, 'get')
  w.env.TURNSTILE_SECRET_KEY = 'test'
  w.env.TURNSTILE_SITE_KEY = 'test'
  w.env.UPLOADS = { limit: async () => ({ success: true }) }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
    success: true, hostname: new URL(editor).hostname, action: 'mcp_temporary',
  }))
  const { request, params } = await w.begin()
  const start = (permissions: object, raw = request) => w.call('/mcp/temporary/sample', { request: raw, proof: 'test', permissions }, origin)
  async function connect(permissions: typeof both) {
    const { key, redirect } = (await start(permissions)).body
    const { access_token, scope } = (await redeem(w, request, redirect)).body
    const call = async (name: string, input: object = {}) => (await w.read(access_token, 'tools/call', { name, arguments: input })).body
    const tools = (await w.read(access_token, 'tools/list')).body.result.tools.map((t: { name: string }) => t.name)
    return { key, scope, tools, call, token: access_token }
  }
  return { w, get, params, start, connect }
}

it('requires explicit choices within the requested scope and rejects real share selectors', async () => {
  const { start, params } = await setup()
  for (const choices of [{}, { ...both, link }, { ...both, drafts: 1 }, { checkout: false, shipping: false, drafts: false }]) {
    expect((await start(choices)).status).toBe(400)
  }
  for (const scope of ['draft:create', 'diagram:read']) {
    expect((await start(both, new URLSearchParams({ ...params, scope }).toString())).status).toBe(400)
  }
  const grant = sampleSelection('owner', both)!
  expect(sampleBase({ ...grant, link })).toBeNull()
  expect(sampleBase({ ...grant, related: [{ ...grant.related![0]!, link }] })).toBeNull()
})

it('limits read-only sessions to the checked sample and refuses writes and publication', async () => {
  const { connect, get } = await setup()
  for (const checkout of [true, false]) {
    const { tools, call, scope } = await connect({ checkout, shipping: !checkout, drafts: false })
    expect(scope).toBe('diagram:read')
    expect(tools).toEqual(['read_diagram'])
    const graph = JSON.parse((await call('read_diagram')).result.content[0].text)
    expect(graph.name).toBe(checkout ? 'Checkout' : 'Shipping')
    expect(graph.baseRevision).toBeUndefined()
    expect(JSON.stringify(graph)).not.toContain(checkout ? 'Dispatch' : 'Orders')
    for (const name of ['architecture_context', 'draw_diagram', 'propose_change', 'publish', 'change_permissions']) {
      expect((await call(name, proposal)).error.code).toBe(-32602)
    }
  }
  expect((await connect({ checkout: false, shipping: false, drafts: true })).tools).toEqual(['draw_diagram'])
  expect(get).not.toHaveBeenCalled()
})

it('binds proposals to the browser, primary revision, shared quota and lifetime without reading team records', async () => {
  const { w, get, connect } = await setup()
  const { call, key, token, tools } = await connect(both)
  expect(tools).toEqual(['read_diagram', 'architecture_context', 'draw_diagram', 'propose_change'])
  const read = async () => JSON.parse((await call('read_diagram')).result.content[0].text)
  const graph = await read()
  expect(graph.connections).toContainEqual(expect.objectContaining({ from: 'orders', to: 'store' }))
  const page = JSON.parse((await call('architecture_context', { query: 'Dispatch' })).result.content[0].text)
  expect(page.items).toContainEqual(expect.objectContaining({ diagram: 'd1', name: 'Dispatch' }))
  const change = { title: 'Receipt queue', proposal: 'Send receipt messages', baseRevision: graph.baseRevision,
    addBlocks: [{ id: 'queue', type: 'queue', name: 'Receipts' }],
    addConnections: [{ id: 'edge', from: 'orders', to: 'queue', interaction: 'sends' }], removeConnections: [] }
  const id = (await call('propose_change', change)).result.content[0].text.split('#temporary=')[1]
  const open = (key: string) => w.call('/mcp/temporary/open', { key, id }, origin)
  const other = await connect(both)
  expect((await other.call('propose_change', change)).result.isError).toBe(true)
  expect((await open(other.key)).status).toBe(404)
  expect((await open(key)).body).toMatchObject({ change, name: 'Checkout', base: { nodes: [{ id: 'orders' }, { id: 'store' }] } })
  for (const title of ['Orders', 'Payments']) {
    expect((await call('draw_diagram', { ...proposal, title })).result.content[0].text).toContain('#temporary=')
  }
  expect((await call('propose_change', { ...change, title: 'Fourth' })).result.isError).toBe(true)
  expect(await read()).toEqual(graph)
  await w.call('/mcp/temporary/stop', { key }, origin)
  expect((await open(key)).status).toBe(404)
  expect((await w.read(token, 'tools/list')).status).toBe(401)
  w.advance(900001)
  expect((await w.read(other.token, 'tools/list')).status).toBe(401)
  expect(get).not.toHaveBeenCalled()
})
