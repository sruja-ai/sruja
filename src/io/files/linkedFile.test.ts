import { afterEach, describe, expect, it, vi } from 'vitest'
import { localLinkClient } from '../localLink/client.ts'
import type { LocalLinkClient } from '../localLink/client.ts'
import { linkProof } from '../localLink/proof.ts'
import { fileOf, noteFile } from './links.ts'
import { linkFileProvider } from './linkedFile.ts'
import { availableProviders, providerOf, registerProvider, useProviders } from './providers.ts'
import type { FileRef, Problem, Written } from './types.ts'

const ORIGIN = 'http://127.0.0.1:51731'
const DIAGRAM = '{"version":1,"nodes":[],"edges":[]}\n'

const SECRET = 's'.repeat(43)

/** Answers the page's check of who is there, and leaves every other request to `fetch`. */
function proving(fetch: (url: string, init?: RequestInit) => Promise<Response>) {
  return async (url: string, init: RequestInit = {}) => {
    if (!url.endsWith('/link/prove')) return fetch(url, init)
    return Response.json({ proof: await linkProof(SECRET, (JSON.parse(String(init.body)) as { challenge: string }).challenge) })
  }
}

/** A client whose link answers with the status given, and whose refusals carry no secret. */
function clientAnswering(status: number, body: Record<string, unknown> = {}): { client: LocalLinkClient; fetch: ReturnType<typeof vi.fn> } {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
  return { client: localLinkClient(SECRET, ORIGIN, proving(fetch)), fetch }
}

const openedRef: FileRef = { provider: 'link', id: '/p/orders.json', name: 'orders.json', version: 'sha256:old' }

afterEach(() => {
  useProviders(null)
})

describe('the local link as a place a diagram file is kept', () => {
  it('opens the one file the link serves, linked by its path and the revision it was read with', async () => {
    const { client } = clientAnswering(200, { name: 'orders.json', path: '/p/orders.json', revision: 'sha256:old', text: DIAGRAM })
    const provider = linkFileProvider(client)
    expect(provider.id).toBe('link')
    expect(await provider.open()).toEqual({ ok: true, ref: openedRef, text: DIAGRAM })
    // A link that will not answer is a file that could not be opened, not a crash.
    expect(await linkFileProvider(clientAnswering(410, { error: 'gone' }).client).open()).toEqual({ ok: false, problem: 'gone' })
    expect(await linkFileProvider(clientAnswering(401, { error: 'unpaired' }).client).open()).toEqual({ ok: false, problem: 'gone' })
    expect(await linkFileProvider(clientAnswering(500, { error: 'failed' }).client).open()).toEqual({ ok: false, problem: 'unknown' })
    const offline = localLinkClient('s'.repeat(43), ORIGIN, vi.fn(async () => {
      throw new TypeError('fetch failed')
    }))
    expect(await linkFileProvider(offline).open()).toEqual({ ok: false, problem: 'offline' })
  })

  it('hands a blank file back as an empty diagram, linked by the revision of its blank bytes', async () => {
    const { client } = clientAnswering(200, { name: 'new.json', path: '/p/new.json', revision: 'sha256:blank', text: ' \n' })
    const opened = await linkFileProvider(client).open()
    expect(opened).toMatchObject({ ok: true, ref: { provider: 'link', id: '/p/new.json', name: 'new.json', version: 'sha256:blank' } })
    expect(JSON.parse((opened as { text: string }).text)).toMatchObject({ version: 1, nodes: [], edges: [] })
  })

  it('is reached by a save, but never offered as a place to open from or save to', async () => {
    const provider = linkFileProvider(clientAnswering(200).client)
    expect(provider.available()).toBe(true)
    expect(provider.inLibrary).toBe(false)
    expect(provider.forceAllowed).toBe(false)
    registerProvider(provider)
    expect(providerOf('link')).toBe(provider)
    expect(availableProviders().some((one) => one.id === 'link')).toBe(false)
    expect(await provider.saveAs('orders', DIAGRAM)).toEqual({ ok: false, problem: 'unknown' })
  })

  /** A provider whose link served a file, and answers everything else with the status given. `fetch` can be changed after the opening. */
  async function providerOpenedOn(status: number, body: Record<string, unknown> = {}) {
    const file = { name: 'orders.json', path: '/p/orders.json', revision: 'sha256:old', text: DIAGRAM }
    const fetch = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      const read = (init.method ?? 'GET') === 'GET' && new URL(url).pathname === '/link/file'
      return new Response(JSON.stringify(read ? file : body), { status: read ? 200 : status, headers: { 'content-type': 'application/json' } })
    })
    const provider = linkFileProvider(localLinkClient(SECRET, ORIGIN, proving(fetch)))
    expect(await provider.open()).toMatchObject({ ok: true, ref: openedRef })
    return { provider, fetch }
  }

  it('saves with the revision it last knew, and comes back with the new one', async () => {
    const { provider } = await providerOpenedOn(200, { revision: 'sha256:new' })
    expect(await provider.save(openedRef, DIAGRAM)).toEqual({ ok: true, ref: { ...openedRef, version: 'sha256:new' } })
    // A ref that was never written, as one made by hand, carries no revision and is refused by the link rather than sent blind.
    const { provider: refusing } = await providerOpenedOn(400, { error: 'unreadable' })
    expect(await refusing.save({ ...openedRef, version: null }, DIAGRAM)).not.toMatchObject({ ok: true })
  })

  it('turns what the link refuses into the problem a save already understands', async () => {
    const cases: [number, Record<string, unknown>, Problem][] = [
      [409, { error: 'conflict', reason: 'orders.json changed on disk after it was opened' }, 'conflict'],
      [401, { error: 'unpaired' }, 'gone'],
      [410, { error: 'gone' }, 'gone'],
      [413, { error: 'tooLarge' }, 'denied'],
      [400, { error: 'unreadable', reason: 'the file is not JSON' }, 'denied'],
      [500, { error: 'failed' }, 'unknown'],
      [404, { error: 'no such request' }, 'unknown'],
    ]
    for (const [status, body, problem] of cases) {
      const { provider } = await providerOpenedOn(status, body)
      const written: Written = await provider.save(openedRef, DIAGRAM)
      expect(written, String(status)).toEqual({ ok: false, problem })
    }
    // Nothing coming back at all is the command being gone, not the link refusing.
    const { provider, fetch } = await providerOpenedOn(200)
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await provider.save(openedRef, DIAGRAM)).toEqual({ ok: false, problem: 'offline' })
  })

  it('keeps a file link the browser can read back after a reload', () => {
    const storage = new Map<string, string>()
    const back = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value), removeItem: (key: string) => void storage.delete(key) }
    noteFile('d1', openedRef, back)
    expect(fileOf('d1', back)).toEqual(openedRef)
  })
})
