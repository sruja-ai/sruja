import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { StorageLike } from '../io/storage.ts'
import { availableProviders, providerOf, useProviders } from '../io/files/providers.ts'
import { allowSharing, endAgentLink, SUGGESTION_POLL_MS, stopAgentLink, useAgentLink } from './agentLink.ts'
import { useDiagrams, createDiagramsState, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'
import { openLinkedFile } from './localLinkMode.ts'

const downloadDiagramsSpy = vi.fn()

vi.mock('../io/importExport.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../io/importExport.ts')>()
  return {
    ...original,
    downloadDiagrams: (...args: Parameters<typeof original.downloadDiagrams>) => downloadDiagramsSpy(...args),
  }
})

// Real hashing does not finish while the clock is faked. The proof has its own tests in client.test.ts.
vi.mock('../io/localLink/proof.ts', () => ({ newChallenge: () => 'challenge', linkProof: async () => 'leaving-proof', isLinkProof: async (_secret: string, _challenge: string, proof: unknown) => proof === 'proof' }))

const ORIGIN = 'http://127.0.0.1:51731'
const CODE = 'c'.repeat(43)
const SECRET = 's'.repeat(43)
const DIAGRAM = { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }
const textOf = (diagram: unknown) => `${JSON.stringify(diagram, null, 2)}\n`

type Asked = { path: string; method: string; body: unknown }

/** A link as the page sees it: it answers what it is told, and remembers what it was asked. `shareStatus` is the status of each share in turn, the last one standing for the rest. */
function link(options: { paired?: boolean; withdraw?: () => Promise<Response>; saveStatus?: number; shareStatus?: number | number[]; file?: unknown; text?: string } = {}) {
  const asked: Asked[] = []
  let shares = 0
  const fetch = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    const path = new URL(url).pathname
    if (path === '/link/prove') return Response.json({ proof: 'proof' })
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    asked.push({ path, method, body })
    const answer = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
    if (path === '/link/pair') return options.paired === false ? answer(401, { error: 'unpaired' }) : answer(200, { secret: SECRET })
    if (path === '/link/stop') return answer(200, { stopped: true })
    if (path === '/link/file') {
      return method === 'PUT' ? answer(options.saveStatus ?? 200, options.saveStatus === 409 ? { error: 'conflict' } : { revision: 'sha256:new' }) : answer(200, { name: 'orders.json', path: '/p/orders.json', revision: 'sha256:old', text: options.text ?? textOf(options.file ?? DIAGRAM) })
    }
    if (path === '/link/open') {
      if (method === 'DELETE') return options.withdraw?.() ?? answer(200, { revision: null })
      const statuses = options.shareStatus ?? 200
      const status = typeof statuses === 'number' ? statuses : (statuses[shares] ?? 200)
      shares++
      return answer(status, status === 200 ? { revision: 'sha256:open', suggestion: null } : { error: 'refused', reason: 'the body is past the shape limits' })
    }
    return answer(404, { error: 'no such request' })
  })
  return { fetch, asked }
}

function page() {
  const replaced: string[] = []
  return { page: { origin: ORIGIN, path: '/', replaceState: (url: string) => replaced.push(url) }, replaced }
}

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

const now = () => useDiagrams.getState()
const toasts = () => useUi.getState().toasts

describe('the editor on a page the local link served', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    downloadDiagramsSpy.mockReset()
    useUi.getState().clearToasts()
    useDiagram.setState(createInitialState(), true)
    useDiagramStorage(fakeStorage())
    useUndoStorage(fakeStorage())
    useDiagrams.setState(createDiagramsState(), true)
    useProviders([])
  })

  afterEach(() => {
    endAgentLink()
    vi.useRealTimers()
    useProviders(null)
  })

  it('pairs, takes the code out of the address, opens the file the command named, and links it', async () => {
    const { fetch, asked } = link()
    const { page: at, replaced } = page()

    expect(await openLinkedFile(CODE, at, fetch)).toBe(true)

    expect(asked.map((one) => `${one.method} ${one.path}`)).toEqual(['POST /link/pair', 'GET /link/file'])
    expect(replaced).toEqual(['/'])
    expect(providerOf('link')).toBeDefined()
    expect(availableProviders().some((one) => one.id === 'link')).toBe(false)
    expect(now().file).toEqual({ provider: 'link', id: '/p/orders.json', name: 'orders.json', version: 'sha256:old' })
    expect(useDiagram.getState().model.nodes.map((node) => node.name)).toEqual(['Orders'])
  })

  it('opens an empty linked file as a new diagram linked to it, so the first save writes the file', async () => {
    const { fetch, asked } = link({ text: '  \n' })
    expect(await openLinkedFile(CODE, page().page, fetch)).toBe(true)

    expect(now().file).toMatchObject({ provider: 'link', id: '/p/orders.json', version: 'sha256:old' })
    expect(useDiagram.getState().model.nodes).toEqual([])
    expect(toasts().some((toast) => toast.tone === 'success' && toast.message.startsWith('Opened "orders.json"'))).toBe(true)

    expect(await now().save()).toBe(true)
    const saved = asked.find((one) => one.method === 'PUT' && one.path === '/link/file')!
    expect(saved.body).toMatchObject({ revision: 'sha256:old' })
    expect(JSON.parse((saved.body as { text: string }).text)).toMatchObject({ nodes: [] })
  })

  it('opens nothing and links nothing when the linked file is not a diagram, and says so', async () => {
    const { fetch } = link({ text: '{ not a diagram' })
    expect(await openLinkedFile(CODE, page().page, fetch)).toBe(false)
    expect(now().file).toBeNull()
    expect(toasts().at(-1)?.message).toContain('is not a diagram this app can open')
  })

  it('opens nothing and tells the person when the code does not work, asking once so the command hears of it', async () => {
    const { fetch, asked } = link({ paired: false })
    const { page: at, replaced } = page()

    expect(await openLinkedFile(null, at, fetch)).toBe(false)

    expect(asked).toEqual([{ path: '/link/pair', method: 'POST', body: { code: null } }])
    expect(replaced).toEqual([])
    expect(providerOf('link')).toBeUndefined()
    expect(now().file).toBeNull()
    expect(toasts().at(-1)).toMatchObject({ tone: 'error' })
    expect(toasts().at(-1)?.message).toContain('code')
    expect(toasts().at(-1)?.detail).toContain('command')
  })

  it('tells the person to download a copy first, since the browser does not keep it for the next run, and offers the download', async () => {
    // As after a reload: the diagram came back from the browser's own keeping, and the page has no working code.
    await now().importModel(model([node('svc', 'service', { instances: 1 })]), 'Orders')
    const { fetch } = link({ paired: false })

    expect(await openLinkedFile(CODE, page().page, fetch)).toBe(false)

    const toast = toasts().at(-1)
    // A new run of the command serves a new address, and what the browser kept under the old one cannot be opened from there.
    expect(toast?.detail).not.toMatch(/kept in this browser/i)
    expect(toast?.detail).toMatch(/Download a copy first/)
    expect(toast?.detail).toMatch(/stop the command.*start it again/)
    expect(toast?.action?.label).toBe('Download a copy')
    toast?.action?.run()
    expect(downloadDiagramsSpy.mock.calls.at(-1)?.[1]).toBe('Orders')
  })

  it('shares nothing until the person allows it, while saving already works', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    expect(useAgentLink.getState()).toMatchObject({ status: 'linked', isAllowed: false, fileName: 'orders.json' })
    useDiagram.getState().updateBlock('svc', { name: 'Private' })
    useUi.getState().select({ nodes: ['svc'] })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked.filter((one) => one.path === '/link/open' && one.method !== 'GET')).toEqual([])
    expect(await now().save()).toBe(true)

    allowSharing()
    await vi.advanceTimersByTimeAsync(500)
    expect(asked.findLast((one) => one.path === '/link/open')).toMatchObject({ method: 'PUT', body: { diagram: { nodes: [{ name: 'Private' }] } } })
  })

  it('asks again on the next link after one was allowed and stopped', async () => {
    const { fetch } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    await stopAgentLink()
    await openLinkedFile(CODE, page().page, fetch)
    expect(useAgentLink.getState()).toMatchObject({ status: 'linked', isAllowed: false })
  })

  it('shares only while the diagram opened from the linked file is the one on screen, and takes it back while another is', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    const linkedId = now().id
    await vi.advanceTimersByTimeAsync(500)
    const shares = () => asked.filter((one) => one.path === '/link/open')
    expect(shares().map((one) => one.method)).toEqual(['PUT'])

    // Another diagram goes on screen: nothing of it reaches the agent, and what was shared before is taken back.
    await now().create()
    expect(now().id).not.toBe(linkedId)
    await vi.advanceTimersByTimeAsync(500)
    expect(shares().slice(1)).toEqual([{ path: '/link/open', method: 'DELETE', body: undefined }])

    // Back on the linked diagram: it is shared again, as it is now.
    await now().open(linkedId)
    await vi.advanceTimersByTimeAsync(500)
    expect(shares().at(-1)).toMatchObject({ method: 'PUT', body: { name: 'orders', diagram: { nodes: [{ id: 'svc', name: 'Orders' }] } } })
    expect(shares()).toHaveLength(3)
  })

  async function switchAway(withdraw: () => Promise<Response>) {
    const { fetch, asked } = link({ withdraw })
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    const linked = now().id
    await vi.advanceTimersByTimeAsync(500)
    await now().create()
    await vi.advanceTimersByTimeAsync(500)
    const writes = () => asked.filter((one) => one.path === '/link/open' && one.method !== 'GET').map((one) => one.method)
    return { linked, writes }
  }

  it('retries a lost withdrawal even when polls succeed and other diagrams keep changing', async () => {
    const withdraw = vi.fn(async () => Response.json({ revision: null }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
    const { writes } = await switchAway(withdraw)
    expect(withdraw).toHaveBeenCalledTimes(1)
    expect(useAgentLink.getState().withdrawalPending).toBe(true)
    for (let i = 0; i < 10; i++) {
      useDiagram.getState().addBlock('service', { x: i * 200, y: 0 })
      await vi.advanceTimersByTimeAsync(SUGGESTION_POLL_MS / 10)
    }
    expect(withdraw).toHaveBeenCalledTimes(2)
    expect(useAgentLink.getState()).toMatchObject({ status: 'linked', withdrawalPending: true })
    await vi.advanceTimersByTimeAsync(3 * SUGGESTION_POLL_MS)
    expect(useAgentLink.getState().withdrawalPending).toBe(false)
    expect(writes()).toEqual(['PUT', 'DELETE', 'DELETE', 'DELETE'])
  })

  it('cancels withdrawal retries on return to the linked diagram or Stop', async () => {
    const withdraw = vi.fn(async () => new Response('{}', { status: 503 }))
    const { writes, linked } = await switchAway(withdraw)
    await now().open(linked)
    await vi.advanceTimersByTimeAsync(3 * SUGGESTION_POLL_MS)
    expect(writes()).toEqual(['PUT', 'DELETE', 'PUT'])
    expect(useAgentLink.getState().withdrawalPending).toBe(false)
    await now().create()
    await vi.advanceTimersByTimeAsync(500)
    await stopAgentLink()
    await vi.advanceTimersByTimeAsync(3 * SUGGESTION_POLL_MS)
    expect(withdraw).toHaveBeenCalledTimes(2)
  })

  it('finishes a slow withdrawal before sharing the linked diagram again', async () => {
    let finish!: (answer: Response) => void
    const { writes, linked } = await switchAway(() => new Promise((resolve) => { finish = resolve }))
    await now().open(linked)
    await vi.advanceTimersByTimeAsync(500)
    expect(writes()).toEqual(['PUT', 'DELETE'])
    finish(Response.json({ revision: null }))
    await vi.advanceTimersByTimeAsync(500)
    expect(writes()).toEqual(['PUT', 'DELETE', 'PUT'])
    expect(useAgentLink.getState().withdrawalPending).toBe(false)
  })

  it('takes back what the link held when a share is refused, so the agent is not left with an older diagram as current', async () => {
    const { fetch, asked } = link({ shareStatus: [200, 400] })
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    await vi.advanceTimersByTimeAsync(500)

    useDiagram.getState().updateBlock('svc', { name: 'Orders v2' })
    await vi.advanceTimersByTimeAsync(500)

    const shares = asked.filter((one) => one.path === '/link/open')
    expect(shares.map((one) => one.method)).toEqual(['PUT', 'PUT', 'DELETE'])
    // The refusal did not end the link: a change still goes out.
    useDiagram.getState().updateBlock('svc', { name: 'Orders v3' })
    await vi.advanceTimersByTimeAsync(500)
    expect(asked.filter((one) => one.path === '/link/open').at(-1)).toMatchObject({ method: 'PUT', body: { diagram: { nodes: [{ name: 'Orders v3' }] } } })
  })

  it('sends again a text the link refused, instead of remembering it as sent', async () => {
    const { fetch, asked } = link({ shareStatus: [400] })
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    await vi.advanceTimersByTimeAsync(500)

    // What is open comes back to the refused text before the quiet moment ends.
    useDiagram.getState().updateBlock('svc', { name: 'Orders v2' })
    useDiagram.getState().updateBlock('svc', { name: 'Orders' })
    await vi.advanceTimersByTimeAsync(500)

    expect(asked.filter((one) => one.path === '/link/open').map((one) => one.method)).toEqual(['PUT', 'DELETE', 'PUT'])
  })

  it('shares what is open after a quiet moment, carrying an edit before it is saved', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()

    useUi.getState().select({ nodes: ['svc'] })
    useDiagram.getState().updateBlock('svc', { name: 'Orders v2' })
    useDiagram.getState().updateBlock('svc', { props: { instances: 2 } })
    // Nothing goes out for every keystroke: one ask once the drawing is quiet.
    expect(asked.filter((one) => one.path === '/link/open')).toEqual([])
    await vi.advanceTimersByTimeAsync(500)

    const shared = asked.filter((one) => one.path === '/link/open')
    expect(shared).toHaveLength(1)
    expect(shared[0]?.body).toMatchObject({ name: 'orders', diagram: { nodes: [{ id: 'svc', name: 'Orders v2' }] }, selection: { nodes: ['svc'], edges: [] } })
  })

  it('saves through the link with the revision it read the file with, and keeps the new one', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()

    expect(await now().save()).toBe(true)

    const saved = asked.find((one) => one.method === 'PUT' && one.path === '/link/file')
    expect(saved?.body).toMatchObject({ revision: 'sha256:old' })
    expect(JSON.parse((saved!.body as { text: string }).text)).toMatchObject({ nodes: [{ id: 'svc', name: 'Orders' }] })
    expect(now().file?.version).toBe('sha256:new')
    expect(toasts().at(-1)).toMatchObject({ tone: 'success', message: 'Saved to "orders.json" on this computer.' })
  })

  it('keeps the edit in the editor, with no way over the other version, when the file changed on disk', async () => {
    const { fetch } = link({ saveStatus: 409 })
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    useDiagram.getState().updateBlock('svc', { name: 'Orders v2' })

    expect(await now().save()).toBe(false)

    const toast = toasts().at(-1)
    expect(toast?.message).toBe('"orders.json" was changed on this computer after it was opened here.')
    expect(toast?.detail).toContain('still in this editor')
    expect(toast?.action).toBeUndefined()
    expect(useDiagram.getState().model.nodes.map((node) => node.name)).toEqual(['Orders v2'])
    expect(now().file).toMatchObject({ provider: 'link', version: 'sha256:old' })
  })

  it('ends the link when something else answers on its port', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    fetch.mockImplementation(async () => new Response('{}', { status: 200 }))
    await vi.advanceTimersByTimeAsync(500)
    expect(useAgentLink.getState().status).toBe('ended')
    const requests = [asked.length, fetch.mock.calls.length]
    useDiagram.getState().updateBlock('svc', { name: 'Private' })
    await vi.advanceTimersByTimeAsync(5000)
    expect([asked.length, fetch.mock.calls.length]).toEqual(requests)
  })

  it('shares what was drawn while the link did not answer, once it answers again', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    await vi.advanceTimersByTimeAsync(500)
    const answering = fetch.getMockImplementation()!
    fetch.mockImplementation(async () => { throw new TypeError('refused') })
    await vi.advanceTimersByTimeAsync(3000)
    expect(useAgentLink.getState().status).toBe('silent')
    useDiagram.getState().updateBlock('svc', { name: 'Drawn meanwhile' })
    await vi.advanceTimersByTimeAsync(1000)
    fetch.mockImplementation(answering)
    await vi.advanceTimersByTimeAsync(3000)
    expect(useAgentLink.getState().status).toBe('linked')
    expect(asked.findLast((one) => one.method === 'PUT')?.body).toMatchObject({ diagram: { nodes: [{ name: 'Drawn meanwhile' }] } })
    expect(await now().save()).toBe(true)
  })

  it('sends nothing more once the person stops the link, and keeps the drawing', async () => {
    const { fetch, asked } = link()
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    await vi.advanceTimersByTimeAsync(500)
    expect(useAgentLink.getState()).toMatchObject({ status: 'linked', diagramId: now().id })
    useDiagram.getState().updateBlock('svc', { name: 'Edited' })
    await stopAgentLink()
    const requests = asked.length
    useDiagram.getState().updateBlock('svc', { name: 'Edited again' })
    expect(await now().save()).toBe(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked).toHaveLength(requests)
    expect(useAgentLink.getState().status).toBe('ended')
    expect(useDiagram.getState().model.nodes[0]?.name).toBe('Edited again')
  })

  it('stops sharing once the link is gone, without touching the drawing', async () => {
    const { fetch, asked } = link({ shareStatus: 401 })
    await openLinkedFile(CODE, page().page, fetch)
    allowSharing()
    useDiagram.getState().updateBlock('svc', { name: 'First' })
    await vi.advanceTimersByTimeAsync(500)
    useDiagram.getState().updateBlock('svc', { name: 'Second' })
    await vi.advanceTimersByTimeAsync(500)

    expect(asked.filter((one) => one.path === '/link/open')).toHaveLength(1)
    expect(useDiagram.getState().model.nodes.map((node) => node.name)).toEqual(['Second'])
  })
})
