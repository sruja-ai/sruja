import { isLinkProof, newChallenge } from '../../../src/io/localLink/proof.ts'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import { DIAGRAM, linkTestBed, textOf } from '../testing/serveLinkHarness.ts'
import { MAX_LINK_BODY_BYTES } from './limits.ts'
// The rename is the one step a stop can land in the middle of: a test holds it there on purpose.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  return { ...actual, rename: vi.fn(actual.rename) }
})

describe('the one file over the local link', () => {
  const bed = linkTestBed()
  const start = bed.start
  const temporaryFiles = bed.temporaryFiles

  it('reads the one file, saves it only with the revision it was opened with, and never over a change on disk', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    expect(session.fileRevision).toBeNull()
    const opened = (await (await api('/link/file', { secret })).json()) as { name: string; path: string; revision: string; text: string }
    expect(opened.name).toBe('orders.json')
    expect(opened.path).toBe(join(bed.project(), 'architecture', 'orders.json'))
    expect(opened.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(opened.text).toBe(textOf(DIAGRAM))
    expect(session.fileRevision).toBe(opened.revision)

    const next = textOf({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'db', type: 'database', name: 'DB', props: { replicas: 1, backups: true } }] })
    const saved = await api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: next } })
    expect(saved.status).toBe(200)
    const { revision } = (await saved.json()) as { revision: string }
    expect(revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(next)
    expect(session.fileRevision).toBe(revision)

    // The file changed on disk meanwhile: the save with the old revision is refused, and both stay as they are.
    const onDisk = textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'Changed elsewhere' }] })
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), onDisk)
    const stale = await api('/link/file', { method: 'PUT', secret, body: { revision, text: next } })
    expect(stale.status).toBe(409)
    expect(((await stale.json()) as { error: string }).error).toBe('conflict')
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(onDisk)

    // A malformed ask is refused before the disk is looked at; a well-formed one with the disk's current revision reaches the reader.
    const current = ((await (await api('/link/file', { secret })).json()) as { revision: string }).revision
    for (const [body, status] of [
      [{ revision: 'nonsense', text: next }, 400],
      [{ revision: null, text: next }, 400],
      [{ revision: 'sha256:00' }, 400],
      [{ text: next }, 400],
      ['not an object', 400],
      [{ revision: current, text: '{ not json' }, 400],
      [{ revision: current, text: '{"a":1}' }, 400],
    ] as const) {
      expect((await api('/link/file', { method: 'PUT', secret, body })).status, JSON.stringify(body)).toBe(status)
    }
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(onDisk)
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), textOf(DIAGRAM))
  })
  it('takes two saves sent at once one after the other, so the second hears of the first and does not write over it', async () => {
    const { rename } = await import('node:fs/promises')
    const { rename: realRename } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    const { api, pair } = await start()
    const { secret } = await pair()
    const opened = (await (await api('/link/file', { secret })).json()) as { revision: string }
    const withBlock = (id: string) => textOf({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id, type: 'cache', name: id, props: { instances: 1 } }] })

    // Both carry the revision the file was opened with, so each on its own finds the file unchanged and writes over it.
    // Every rename is held until both saves had their chance to reach it: taken one at a time, only the first ever does.
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    vi.mocked(rename).mockImplementation(async (...args: Parameters<typeof realRename>) => {
      await held
      return realRename(...args)
    })
    const saves = Promise.all(['one', 'two'].map((id) => api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: withBlock(id) } })))
    for (let waited = 0; vi.mocked(rename).mock.calls.length < 2 && waited < 50; waited++) await new Promise((done) => setTimeout(done, 10))
    const reachedTheRename = vi.mocked(rename).mock.calls.length
    release()
    const answered = await saves

    expect(reachedTheRename).toBe(1)
    expect(answered.map((save) => save.status)).toEqual([200, 409])
    expect(((await answered[1]!.json()) as { error: string }).error).toBe('conflict')
    // The file holds the first save whole, and no temporary file of the second is left.
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(withBlock('one'))
    expect(await temporaryFiles()).toEqual([])
    vi.mocked(rename).mockImplementation(realRename)
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), textOf(DIAGRAM))
  })
  it('goes on to the next save when one fails on the way, so a failed save holds nothing up', async () => {
    // Reading the saved text against the packs is the one step of a save that can throw rather than answer.
    const packs = nodeRegistry()
    let failing = true
    const flaky: Registry = {
      ...packs,
      activeFor: (refs) => {
        if (failing) {
          failing = false
          throw new Error('the packs could not be read')
        }
        return packs.activeFor(refs)
      },
    }
    const { api, pair, session } = await start(undefined, { registry: flaky })
    const { secret } = await pair()
    const opened = (await (await api('/link/file', { secret })).json()) as { revision: string }
    const next = textOf({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'cache', type: 'cache', name: 'Cache', props: { instances: 1 } }] })

    const failed = await api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: next } })
    expect(failed.status).toBe(500)
    expect(session.fileRevision).toBe(opened.revision)
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(textOf(DIAGRAM))

    // The next save is served as if nothing had happened, with the revision the file still has.
    const after = await api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: next } })
    expect(after.status).toBe(200)
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(next)
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), textOf(DIAGRAM))
  })
  it('shares the open diagram and the waiting suggestion with the page', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    const shared = await api('/link/open', { method: 'PUT', secret, body: { name: 'orders', diagram: DIAGRAM, selection: { nodes: ['svc'], edges: [] } } })
    expect(shared.status).toBe(200)
    const { revision } = (await shared.json()) as { revision: string }
    expect(session.opened?.revision).toBe(revision)
    // No client was given for an Ask, so the answer says so.
    expect(await (await api('/link/open', { secret })).json()).toEqual({ revision, suggestion: null, client: null })
    expect((await api('/link/open', { method: 'PUT', secret, body: { name: 'orders' } })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: '{ "' + 'a'.repeat(200) })).status).toBe(400)
  })
  it('takes back what is open when the paired page asks, so the agent\'s side is left with nothing of another diagram', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    const shared = await api('/link/open', { method: 'PUT', secret, body: { name: 'orders', diagram: DIAGRAM, selection: { nodes: ['svc'], edges: [] } } })
    expect(shared.status).toBe(200)
    expect(session.opened?.name).toBe('orders')

    const takenBack = await api('/link/open', { method: 'DELETE', secret })
    expect(takenBack.status).toBe(200)
    expect(await takenBack.json()).toEqual({ revision: null })
    expect(session.opened).toBeNull()
    expect(await (await api('/link/open', { secret })).json()).toEqual({ revision: null, suggestion: null, client: null })

    // Only the paired page can: without the secret, it is the ask of a page that came without a code.
    expect((await api('/link/open', { method: 'DELETE', secret: null })).status).toBe(401)
  })
  it('proves itself to the paired page, by the check the page uses, and to nobody before the pairing or after a stop', async () => {
    const { api, pair, session } = await start()
    const challenge = newChallenge()
    const prove = (value: unknown) => api('/link/prove', { method: 'POST', secret: null, body: { challenge: value } })
    expect((await prove(challenge)).status).toBe(401)
    const { secret } = await pair()
    const { proof } = (await (await prove(challenge)).json()) as { proof: string }
    expect(await isLinkProof(secret, challenge, proof)).toBe(true)
    expect(await isLinkProof(secret, newChallenge(), proof)).toBe(false)
    expect(await isLinkProof('x'.repeat(43), challenge, proof)).toBe(false)
    for (const bad of ['short', 1, null, challenge + 'a']) expect((await prove(bad)).status).toBe(401)
    session.stop()
    expect(session.prove(challenge)).toBeNull()
  })
  it('clears the waiting suggestion for the paired page only', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    const shared = await api('/link/open', { method: 'PUT', secret, body: { name: 'orders', diagram: DIAGRAM, selection: { nodes: [], edges: [] } } })
    const { revision: baseRevision } = (await shared.json()) as { revision: string }
    session.hold({ baseRevision, patch: { patchVersion: 1, operations: [] }, reason: 'Why', source: { file: 'a.ts' } })

    expect((await api('/link/suggestion', { method: 'DELETE', secret: null, body: { baseRevision } })).status).toBe(401)
    expect(await (await api('/link/suggestion', { method: 'DELETE', secret, body: { baseRevision: 'sha256:other' } })).json()).toEqual({ cleared: false })
    expect(session.suggestion).not.toBeNull()
    expect(await (await api('/link/suggestion', { method: 'DELETE', secret, body: { baseRevision } })).json()).toEqual({ cleared: true })
    expect(session.suggestion).toBeNull()
  })
  it('ignores a late discard even when the agent proposes the same change again', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    const shared = session.share({ name: 'orders', diagram: DIAGRAM, selection: { nodes: [], edges: [] } })
    if (!shared.ok) throw new Error(shared.reason)
    const baseRevision = shared.revision
    const proposal = { baseRevision, patch: { patchVersion: 1, operations: [] }, reason: 'Why', source: { file: 'a.ts' } }
    const read = async () => ((await (await api('/link/open', { secret })).json()) as { suggestion: { suggestionId: string } }).suggestion.suggestionId
    const discard = async (suggestionId: string) => (await api('/link/suggestion', { method: 'DELETE', secret, body: { baseRevision, suggestionId } })).json()

    expect(session.hold(proposal).ok).toBe(true)
    const first = await read()
    expect(first).toEqual(expect.any(String))
    expect(await read()).toBe(first)
    expect(await discard(first)).toEqual({ cleared: true })
    expect(session.hold({ ...proposal, suggestionId: first }).ok).toBe(true)
    const second = await read()
    expect(second).not.toBe(first)
    expect(await discard(first)).toEqual({ cleared: false })
    expect(await read()).toBe(second)
    expect(await discard(second)).toEqual({ cleared: true })
  })

  it('refuses a body over the cap, and one that is not JSON', async () => {
    const { api, pair } = await start()
    const { secret } = await pair()
    // The cap itself: a body of exactly its size is read and judged on what it holds, one byte more is refused as too large.
    const exact = '"' + 'a'.repeat(MAX_LINK_BODY_BYTES - 2) + '"'
    expect(Buffer.byteLength(exact)).toBe(MAX_LINK_BODY_BYTES)
    expect((await api('/link/open', { method: 'PUT', secret, body: exact })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: exact + ' ' })).status).toBe(413)
    expect((await api('/link/open', { method: 'PUT', secret, body: '{ nope' })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: [] })).status).toBe(400)
    // Nested deeper than the shape allows, under the byte cap.
    let nested: unknown = {}
    for (let at = 0; at < 70; at++) nested = { a: nested }
    expect((await api('/link/open', { method: 'PUT', secret, body: nested })).status).toBe(400)
  })
  it('saves a diagram file larger than one string may be, since the file is one string on the way in', async () => {
    const { api, pair } = await start()
    const { secret } = await pair()
    const { revision } = (await (await api('/link/file', { secret })).json()) as { revision: string }
    // Two long notes make a file well over the 100,000-character limit of one string, each within it.
    const large = textOf({
      ...DIAGRAM,
      nodes: [...DIAGRAM.nodes.map((node) => ({ ...node, notes: 'n'.repeat(60_000) })), { id: 'db', type: 'database', name: 'DB', props: { replicas: 1, backups: true }, notes: 'd'.repeat(60_000) }],
    })
    expect(large.length).toBeGreaterThan(100_000)
    const saved = await api('/link/file', { method: 'PUT', secret, body: { revision, text: large } })
    expect(saved.status).toBe(200)
    expect(await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')).toBe(large)
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), textOf(DIAGRAM))
  })
  it('ends at once when the page stops it: nothing is served or answered afterwards', async () => {
    const { api, pair, session, server } = await start()
    const { secret } = await pair()
    const stopped = await api('/link/stop', { method: 'POST', secret, body: {} })
    expect(stopped.status).toBe(200)
    expect(session.stopped).toBe(true)
    await server.closed
    await expect(api('/')).rejects.toThrow()
  })
  it('ends at once when the agent stops the session, closing the sockets', async () => {
    const { api, pair, session, server } = await start()
    await pair()
    session.stop()
    await server.closed
    await expect(api('/link/file')).rejects.toThrow()
  })
  it('leaves the file whole when a stop lands while a save is mid-write, and says nothing crashed', async () => {
    const { rename } = await import('node:fs/promises')
    const { rename: realRename } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    const { api, pair, session, server } = await start()
    const { secret } = await pair()
    const opened = (await (await api('/link/file', { secret })).json()) as { revision: string }
    // Held at the rename, after the temporary file is written: the save is truly in flight.
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    vi.mocked(rename).mockImplementationOnce(async (...args: Parameters<typeof realRename>) => {
      await held
      return realRename(...args)
    })
    const next = textOf({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'cache', type: 'cache', name: 'Cache', props: { instances: 1 } }] })
    const saving = api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: next } }).catch(() => 'gone')
    for (let waited = 0; vi.mocked(rename).mock.calls.length === 0; waited++) {
      if (waited > 400) throw new Error('the save never reached its rename')
      await new Promise((done) => setTimeout(done, 10))
    }
    session.stop()
    await server.closed
    // A crash in the command would be an uncaught exception here, which fails this file.
    release()
    await vi.mocked(rename).mock.results[0]?.value
    expect(['gone', undefined]).toContain(await saving)

    // The rename ran after the stop, so the file holds the whole new text, and no temporary file is left.
    const onDisk = await readFile(join(bed.project(), 'architecture', 'orders.json'), 'utf8')
    expect(onDisk).toBe(next)
    expect(await temporaryFiles()).toEqual([])
    await writeFile(join(bed.project(), 'architecture', 'orders.json'), textOf(DIAGRAM))
  })
})
