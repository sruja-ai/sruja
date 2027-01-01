import { describe, expect, it } from 'vitest'
import { askClientStub } from '../testing/askClientStub.ts'
import { linkTestBed } from '../testing/serveLinkHarness.ts'

/*
 * The /link/ask requests of the local link server, behind the same session secret as every other
 * request, with a stand-in for the client. Without a client the requests do not exist.
 */

describe('the Ask requests of the local link server', () => {
  const bed = linkTestBed()
  const ask = { requestId: 'ask-1', question: 'How can Reporting get totals?', selection: { nodes: ['svc'], edges: [] } }

  const shared = async (api: StartedLinkApi, secret: string) => {
    const put = await api('/link/open', { method: 'PUT', secret, body: { name: 'orders', diagram: { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: {} }], edges: [] }, selection: { nodes: ['svc'], edges: [] } } })
    expect(put.status).toBe(200)
    return ((await put.json()) as { revision: string }).revision
  }

  it('has no /link/ask and names no client when the link was started without one', async () => {
    const { api, pair } = await bed.start()
    const { secret } = await pair()
    for (const method of ['POST', 'GET', 'DELETE']) expect((await api('/link/ask', { method, secret, ...(method === 'GET' ? {} : { body: ask }) })).status, method).toBe(404)
    expect(await (await api('/link/open', { secret })).json()).toMatchObject({ client: null })
  })

  it('names the client on the open diagram, and starts, reads and cancels a turn behind the secret', async () => {
    const stub = askClientStub('Stub')
    const { api, pair } = await bed.start(undefined, { ask: stub.client })
    const { secret } = await pair()
    const open = (await (await api('/link/open', { secret })).json()) as { client: unknown }
    expect(open.client).toEqual({ name: 'Stub', access: 'Stub runs nowhere, in a test.' })

    // Without the secret, nothing starts.
    expect((await api('/link/ask', { method: 'POST', secret: null, body: ask })).status).toBe(401)
    expect(stub.runs).toHaveLength(0)

    const revision = await shared(api, secret)
    const started = await api('/link/ask', { method: 'POST', secret, body: { ...ask, baseRevision: revision } })
    expect(started.status).toBe(200)
    expect(await started.json()).toEqual({ accepted: true, requestId: 'ask-1' })
    expect(stub.runs).toHaveLength(1)
    expect(stub.runs[0]!.request.prompt).toContain('How can Reporting get totals?')

    expect(await (await api('/link/ask', { secret })).json()).toMatchObject({ turn: { requestId: 'ask-1', state: 'running', progress: [] } })
    stub.say({ type: 'progress', text: 'Running: ls' })
    expect(await (await api('/link/ask', { secret })).json()).toMatchObject({ turn: { progress: ['Running: ls'] } })

    expect(await (await api('/link/ask', { method: 'DELETE', secret, body: { requestId: 'ask-1' } })).json()).toEqual({ cancelled: true })
    expect(stub.runs[0]!.cancelled).toBe(true)
    expect(await (await api('/link/ask', { secret })).json()).toMatchObject({ turn: { state: 'cancelled' } })
    // Cancelling again, or another id, ends nothing.
    expect(await (await api('/link/ask', { method: 'DELETE', secret, body: { requestId: 'ask-1' } })).json()).toEqual({ cancelled: false })
    const other = await api('/link/ask', { method: 'DELETE', secret, body: { requestId: 'ask-other' } })
    expect(await other.json()).toEqual({ cancelled: false })
  })

  it('answers a send that cannot start with its reason, as the page shows it', async () => {
    const stub = askClientStub('Stub')
    const { api, pair } = await bed.start(undefined, { ask: stub.client })
    const { secret } = await pair()
    const revision = await shared(api, secret)

    // Stale: the diagram is not the revision the page saw.
    const stale = await api('/link/ask', { method: 'POST', secret, body: { ...ask, baseRevision: `sha256:${'0'.repeat(64)}` } })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: 'stale' })

    // Refused: a question with nothing selected.
    const refused = await api('/link/ask', { method: 'POST', secret, body: { ...ask, selection: { nodes: [], edges: [] }, baseRevision: revision } })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ error: 'refused' })

    // Nothing open.
    expect((await api('/link/open', { method: 'DELETE', secret })).status).toBe(200)
    const nothing = await api('/link/ask', { method: 'POST', secret, body: { ...ask, selection: { nodes: ['svc'], edges: [] }, baseRevision: revision } })
    expect(nothing.status).toBe(409)
    expect(await nothing.json()).toMatchObject({ error: 'nothing-open' })

    // Busy while a turn runs, then a used id is not sent again.
    const current = await shared(api, secret)
    expect((await api('/link/ask', { method: 'POST', secret, body: { ...ask, selection: { nodes: ['svc'], edges: [] }, baseRevision: current } })).status).toBe(200)
    expect(await (await api('/link/ask', { method: 'POST', secret, body: { ...ask, requestId: 'ask-2', selection: { nodes: ['svc'], edges: [] }, baseRevision: current } })).json()).toMatchObject({ error: 'busy' })
    stub.runs[0]!.resolve({ kind: 'answer', answer: 'Through an event.' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await (await api('/link/ask', { secret })).json()).toMatchObject({ turn: { state: 'answered', answer: 'Through an event.' } })
    const again = await api('/link/ask', { method: 'POST', secret, body: { ...ask, selection: { nodes: ['svc'], edges: [] }, baseRevision: current } })
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: 'duplicate' })
    expect(stub.runs).toHaveLength(1)
  })

  it('ends the running turn and the client when the link stops, after which nothing answers', async () => {
    const stub = askClientStub('Stub')
    const { api, pair, server } = await bed.start(undefined, { ask: stub.client })
    const { secret } = await pair()
    const revision = await shared(api, secret)
    expect((await api('/link/ask', { method: 'POST', secret, body: { ...ask, baseRevision: revision } })).status).toBe(200)
    expect((await api('/link/stop', { method: 'POST', secret, body: {} })).status).toBe(200)
    await server.closed
    expect(stub.runs[0]!.cancelled).toBe(true)
    expect(stub.isClosed()).toBe(true)
    // The port is gone, as after any stop: the page sees that nothing answers.
    await expect(api('/link/ask', { secret })).rejects.toThrow()
  })
})

type StartedLinkApi = (path: string, init?: { method?: string; body?: unknown; secret?: string | null; headers?: Record<string, string> }) => Promise<Response>
