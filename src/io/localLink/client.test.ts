import { describe, expect, it, vi } from 'vitest'
import { LinkRefused, localLinkClient, localLinkCodeIn, pairLocalLink } from './client.ts'
import { linkProof } from './proof.ts'

const ORIGIN = 'http://127.0.0.1:51731'
const CODE = 'k'.repeat(43)
const SECRET = 's'.repeat(43)

/** The answer of the command that holds the secret. */
async function proofFor(init: RequestInit, secret = SECRET): Promise<Response> {
  const { challenge } = JSON.parse(String(init.body)) as { challenge: string }
  return Response.json({ proof: await linkProof(secret, challenge) })
}

/** A link that answers what it is told to, and remembers what it was asked. */
function link(answer: (path: string, init: RequestInit) => { status: number; body: unknown } = () => ({ status: 404, body: { error: 'no such request' } })) {
  const asked: { path: string; method: string; headers: Record<string, string>; body: unknown }[] = []
  const fetch = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    if (new URL(url).pathname === '/link/prove') {
      expect(new Headers(init.headers).has('authorization')).toBe(false)
      return proofFor(init)
    }
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]))
    asked.push({ path: new URL(url).pathname, method: init.method ?? 'GET', headers, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const { status, body } = answer(new URL(url).pathname, init)
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  })
  return { fetch, asked }
}

describe('the page side of the local link', () => {
  it('finds the code only where the link put it: after the #, under its own name', () => {
    expect(localLinkCodeIn('#link=' + CODE)).toBe(CODE)
    expect(localLinkCodeIn('#s=abc&link=' + CODE)).toBe(CODE)
    expect(localLinkCodeIn('#link=')).toBeNull()
    expect(localLinkCodeIn('#link=too-short')).toBeNull()
    expect(localLinkCodeIn('#link=has%20spaces-has-spaces-has-spaces-has-spaces')).toBeNull()
    expect(localLinkCodeIn('#s=share&k=key')).toBeNull()
    expect(localLinkCodeIn('')).toBeNull()
  })

  it('exchanges the code once for the secret, and takes the code out of the address at once', async () => {
    const { fetch, asked } = link((path) => (path === '/link/pair' ? { status: 200, body: { secret: SECRET } } : { status: 404, body: {} }))
    const replaced: string[] = []
    const client = await pairLocalLink(CODE, {
      origin: ORIGIN,
      path: '/?d=orders',
      replaceState: (url) => replaced.push(url),
    }, fetch)

    expect(asked).toEqual([{ path: '/link/pair', method: 'POST', headers: { 'content-type': 'application/json' }, body: { code: CODE } }])
    expect(replaced).toEqual(['/?d=orders'])
    // The secret is sent as a header on every later ask, and in nothing else.
    await client.readFile().catch(() => undefined)
    expect(asked.at(-1)).toEqual({ path: '/link/file', method: 'GET', headers: { authorization: `Bearer ${SECRET}` }, body: undefined })
    expect(JSON.stringify(asked.slice(1))).not.toContain(CODE)
  })

  it('says the code did not work, without a secret, when the link refuses the exchange', async () => {
    const { fetch } = link(() => ({ status: 401, body: { error: 'unpaired' } }))
    const replaced: string[] = []
    await expect(pairLocalLink(CODE, { origin: ORIGIN, path: '/', replaceState: (url) => replaced.push(url) }, fetch)).rejects.toMatchObject({ status: 401 })
    // Nothing was exchanged, so the address is left as it is: the code is still the page's to see.
    expect(replaced).toEqual([])
  })

  it('reads the file, saves it with the revision it opened with, shares what is open, and stops', async () => {
    const { fetch, asked } = link((path, init) => {
      if (path === '/link/file') return init.method === 'PUT' ? { status: 200, body: { revision: 'sha256:new' } } : { status: 200, body: { name: 'orders.json', path: '/p/orders.json', revision: 'sha256:old', text: '{}' } }
      if (path === '/link/open') return init.method === 'DELETE' ? { status: 200, body: { revision: null } } : { status: 200, body: { revision: 'sha256:open', suggestion: null, client: null } }
      if (path === '/link/stop') return { status: 200, body: { stopped: true } }
      return { status: 404, body: {} }
    })
    const client = localLinkClient(SECRET, ORIGIN, fetch)

    expect(await client.readFile()).toEqual({ name: 'orders.json', path: '/p/orders.json', revision: 'sha256:old', text: '{}' })
    expect(await client.saveFile('{"a":1}', 'sha256:old')).toEqual({ revision: 'sha256:new' })
    expect(asked.at(-1)).toMatchObject({ path: '/link/file', method: 'PUT', body: { revision: 'sha256:old', text: '{"a":1}' }, headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' } })

    const shared = { name: 'orders', diagram: { version: 1, nodes: [], edges: [] }, selection: { nodes: ['a'], edges: [] } }
    expect(await client.shareOpen(shared)).toEqual({ revision: 'sha256:open' })
    expect(asked.at(-1)).toMatchObject({ path: '/link/open', method: 'PUT', body: shared })
    expect(await client.readOpen()).toEqual({ revision: 'sha256:open', suggestion: null, client: null })
    // Taking back what was shared carries nothing of what is open now: not even its name.
    await client.unshareOpen()
    expect(asked.at(-1)).toEqual({ path: '/link/open', method: 'DELETE', headers: { authorization: `Bearer ${SECRET}` }, body: undefined })
    await client.stop()
    expect(asked.at(-1)).toMatchObject({ path: '/link/stop', method: 'POST' })
  })

  it('addresses a discard to the exact suggestion the person reviewed', async () => {
    const { fetch, asked } = link(() => ({ status: 200, body: { cleared: true } }))
    const client = localLinkClient(SECRET, ORIGIN, fetch)
    await client.clearSuggestion('sha256:open', 'first')
    expect(asked.at(-1)).toMatchObject({ path: '/link/suggestion', method: 'DELETE', body: { baseRevision: 'sha256:open', suggestionId: 'first' } })
  })

  it('names the client of an Ask with what is open, and sends one question, reads its turn and cancels it, behind the secret', async () => {
    const turn = { requestId: 'ask-1', baseRevision: `sha256:${'a'.repeat(64)}`, state: 'running', progress: [], answer: null, reason: null, usage: null }
    const { fetch, asked } = link((path, init) => {
      if (path === '/link/open') return { status: 200, body: { revision: 'sha256:open', suggestion: null, client: { name: 'Codex', access: 'Codex runs in /p.' } } }
      if (path === '/link/ask') {
        if (init.method === 'POST') return { status: 200, body: { accepted: true, requestId: 'ask-1' } }
        return init.method === 'GET' ? { status: 200, body: { turn } } : { status: 200, body: { cancelled: true } }
      }
      return { status: 404, body: { error: 'no such request' } }
    })
    const client = localLinkClient(SECRET, ORIGIN, fetch)

    expect(await client.readOpen()).toEqual({ revision: 'sha256:open', suggestion: null, client: { name: 'Codex', access: 'Codex runs in /p.' } })

    const request = { requestId: 'ask-1', question: 'How?', baseRevision: `sha256:${'a'.repeat(64)}`, selection: { nodes: [], edges: ['read'] }, violated: [] }
    expect(await client.askTurn(request)).toEqual({ requestId: 'ask-1' })
    expect(asked.at(-1)).toMatchObject({ path: '/link/ask', method: 'POST', body: request, headers: { authorization: `Bearer ${SECRET}` } })
    expect(await client.readTurn()).toEqual(turn)
    expect(asked.at(-1)).toMatchObject({ path: '/link/ask', method: 'GET' })
    await client.cancelTurn('ask-1')
    expect(asked.at(-1)).toMatchObject({ path: '/link/ask', method: 'DELETE', body: { requestId: 'ask-1' } })
  })

  it.each([{ cancelled: false }, {}])('requires an explicit stop confirmation from the link (%j)', async body => {
    const { fetch } = link(() => ({ status: 200, body }))
    const client = localLinkClient(SECRET, ORIGIN, fetch)
    await expect(client.cancelTurn('ask-1')).rejects.toBeInstanceOf(LinkRefused)
  })

  it('says why a question could not be sent, with the status and reason the link gives, and takes a turn that is not whole as no link', async () => {
    const { fetch } = link((path, init) => {
      if (path === '/link/ask' && init.method === 'POST') return { status: 409, body: { error: 'stale', reason: 'the diagram changed since you looked' } }
      if (path === '/link/ask' && init.method === 'GET') return { status: 200, body: { turn: { state: 'running' } } }
      return { status: 404, body: { error: 'no such request' } }
    })
    const client = localLinkClient(SECRET, ORIGIN, fetch)
    await expect(client.askTurn({ requestId: 'ask-1', question: 'How?', baseRevision: `sha256:${'a'.repeat(64)}`, selection: { nodes: [], edges: ['read'] }, violated: [] })).rejects.toMatchObject({ status: 409, error: 'stale', reason: 'the diagram changed since you looked' })
    await expect(client.readTurn()).rejects.toMatchObject({ status: 410 })
    // A link without an Ask has no request to send to.
    await expect(client.cancelTurn('ask-1')).rejects.toMatchObject({ status: 404 })
  })

  it('refuses with the status and the reason the link gives, and never reads a body that is not JSON', async () => {
    const { fetch } = link((path, init) => (path === '/link/file' && init.method === 'PUT' ? { status: 409, body: { error: 'conflict', reason: 'orders.json changed on disk after it was opened' } } : { status: 410, body: { error: 'gone' } }))
    const client = localLinkClient(SECRET, ORIGIN, fetch)
    await expect(client.saveFile('{}', 'sha256:old')).rejects.toMatchObject({ status: 409, error: 'conflict', reason: 'orders.json changed on disk after it was opened' })
    await expect(client.readFile()).rejects.toMatchObject({ status: 410, error: 'gone' })

    const plain = vi.fn(async (url: string, init: RequestInit = {}) => (url.endsWith('/link/prove') ? proofFor(init) : new Response('<html>nope</html>', { status: 500 })))
    await expect(localLinkClient(SECRET, ORIGIN, plain).readFile()).rejects.toBeInstanceOf(LinkRefused)
    await expect(localLinkClient(SECRET, ORIGIN, plain).readFile()).rejects.toMatchObject({ status: 500 })
  })

  it.each<[string, (init: RequestInit) => Response | Promise<Response>]>([
    ['another secret', (init) => proofFor(init, 'x'.repeat(43))],
    ['no proof', () => Response.json({})],
    ['a page that is not the link', () => new Response('<html></html>', { status: 404 })],
  ])('sends neither the secret nor the drawing to a program that answers with %s', async (_label, answer) => {
    const sent: string[] = []
    const client = localLinkClient(SECRET, ORIGIN, async (url, init = {}) => {
      sent.push(url + JSON.stringify(init.headers) + String(init.body))
      return answer(init)
    })
    await expect(client.saveFile('private drawing', 'sha256:old')).rejects.toMatchObject({ status: 410 })
    await expect(client.shareOpen({ name: 'private name', diagram: {}, selection: { nodes: [], edges: [] } })).rejects.toMatchObject({ status: 410 })
    await expect(client.readOpen()).rejects.toMatchObject({ status: 410 })
    expect(sent).toHaveLength(3)
    expect(sent.join()).not.toMatch(new RegExp(`${SECRET}|private`))
  })

  it('tells a link that does not answer from one that is not the link, and sends nothing once closed', async () => {
    const offline = vi.fn(async () => { throw new TypeError('refused') })
    const client = localLinkClient(SECRET, ORIGIN, offline)
    await expect(client.readOpen()).rejects.toMatchObject({ status: 0 })
    client.close()
    await expect(client.saveFile('{}', 'sha256:old')).rejects.toMatchObject({ status: 410 })
    expect(offline).toHaveBeenCalledOnce()
  })
})
