import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptShare } from '../io/shareCrypto.ts'
import { shareFetchIs, shareServiceIs, sharedLinkIn } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { treeProblems } from '../io/systems.ts'
import { fakeShareService } from '../testing/shareService.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import type { ShareOutcome } from './diagrams.ts'
import { heldLinkOriginOf } from './teamOrigin.ts'
import { linkOriginOf, originOf, setLinkOrigin } from './teamLinks.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

/*
 * A link is made from the open diagram and opened in another browser, with the real share service in between: run
 * without a Worker, on a bucket that is a map (testing/shareService.ts), and reached without a line.
 */

const PAGE = 'https://sruja-ai.github.io/'
const orders = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')])
const LINK = /^https:\/\/sruja-ai\.github\.io\/#s=[A-Za-z0-9_-]{16}&k=[A-Za-z0-9_-]{43}$/

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

let storage: StorageLike
let service: ReturnType<typeof fakeShareService>
const now = () => useDiagrams.getState()
const clear = vi.fn()
const lastToast = () => useUi.getState().toasts.at(-1)

const linkOf = (made: ShareOutcome): string => {
  if (!made.ok) throw new Error(`No link was made: ${made.reason}`)
  return made.link
}

/**
 * This app with nothing kept and nothing open, as in another browser, returning where it keeps things. The service is
 * where it was. It is named as the two it uses are, because the linter holds those to be asked from something so named.
 */
function useEmptyBrowser(): StorageLike {
  const fresh = fakeStorage()
  useDiagramStorage(fresh)
  useUndoStorage(fakeStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ toasts: [] })
  return fresh
}

const openOrders = async () => {
  await now().importModel(orders(), 'Orders')
}

beforeEach(() => {
  service = fakeShareService()
  shareServiceIs('https://share.example')
  shareFetchIs(service.answer)
  storage = useEmptyBrowser()
  clear.mockClear()
})

afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
  vi.unstubAllGlobals()
})

// The address a test takes as the app's own is held to the domain exactly, dot for dot: a lookalike
// of the domain — one mark of it different — is not this address.
describe('the link a test takes as the app’s own', () => {
  it('is taken from the domain the app is served from, and from no lookalike of it', () => {
    const tail = `#s=${'a'.repeat(16)}&k=${'k'.repeat(43)}`

    expect(LINK.test(`https://sruja-ai.github.io/${tail}`)).toBe(true)
    expect(LINK.test(`https://sruja-aixgithub.io/${tail}`)).toBe(false)
    expect(LINK.test(`https://sruja-ai.github.iox/${tail}`)).toBe(false)
  })
})

describe('making a link to the open diagram', () => {
  it('sends the diagram sealed, and gives back a link that carries the key', async () => {
    await openOrders()

    const made = await now().share(null, PAGE)

    expect(made).toMatchObject({ ok: true, remembered: true })
    expect(linkOf(made)).toMatch(LINK)
    // The service holds sealed bytes and nothing else: not the diagram, and not the word that changes the share.
    const kept = [...service.objects.values()]
    expect(kept).toHaveLength(1)
    expect(new TextDecoder().decode(kept[0]?.body)).not.toContain('Orders')
    expect(JSON.stringify(kept[0]?.customMetadata)).not.toContain(shareOf(now().id, storage)?.word)
  })

  it('opens in another browser from the link alone, as a new diagram', async () => {
    await openOrders()
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()

    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)

    expect(now().name).toBe('Orders')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1', 'db1'])
    expect(useDiagram.getState().model.edges.map((e) => e.id)).toEqual(['e1'])
    expect(now().listing).toHaveLength(1)
    expect(lastToast()).toMatchObject({ tone: 'success', message: 'Opened "Orders" from a shared link: 2 blocks, 1 connection.' })
  })

  it('remembers that the copy came through a link, but never as a team link', async () => {
    await openOrders()
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()

    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)

    // What a link leaves out is said where the copy is read, and team-link places stay out of its reach.
    expect(linkOriginOf(now().id, storage)).toBe(true)
    expect(linkOriginOf('another-diagram', storage)).toBe(false)
    expect(originOf(now().id, storage)).toBeNull()
  })

  it('says what the link left out beside a diagram a block opens from the copy, too', () => {
    const parent = stored('p1', 'Orders', [node('svc1', 'service')])
    const inside = { ...stored('c1', 'svc1, inside', []), parent: { diagramId: 'p1', blockId: 'svc1' } }
    storage = useEmptyBrowser()
    vi.stubGlobal('localStorage', storage)
    saveSaved(savedWith([parent, inside]), storage)

    setLinkOrigin('p1')

    // The origin is kept where the link was opened, and what it means is read beside the diagrams below it too.
    expect(linkOriginOf('c1', storage)).toBe(false)
    expect(heldLinkOriginOf('p1')).toBe(true)
    expect(heldLinkOriginOf('c1')).toBe(true)
    expect(heldLinkOriginOf('no-such')).toBe(false)
  })

  it("takes the link out of the page's address once its diagram is open", async () => {
    await openOrders()
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()

    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)

    expect(clear).toHaveBeenCalledOnce()
  })

  it('brings every diagram a block opens, with the blocks still opening them', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    await now().zoomIn('svc1')
    await now().open(now().listing[0]!.id)
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()

    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)

    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Orders', 'svc1, inside'])
    // The tree travels with the share: the inside one hangs from the same block, under new ids.
    const kept = loadSaved(storage).saved!
    const orders = kept.diagrams.find((diagram: StoredDiagram) => diagram.name === 'Orders')!
    const inside = kept.diagrams.find((diagram: StoredDiagram) => diagram.name === 'svc1, inside')!
    expect(inside.parent).toEqual({ diagramId: orders.id, blockId: 'svc1' })
    expect(inside.systemId).toBe(orders.systemId)
    expect(kept.systems[orders.systemId]?.rootDiagramId).toBe(orders.id)
  })

  it('opens a shared nested diagram whose view hangs outside it as one standing tree', async () => {
    const s1 = systemRecord('s1', 'Orders system', 'd1')
    const top = stored('d1', 'Top', [{ ...node('svc1', 'service'), opens: 'd2' }], { systemId: 's1' })
    const mid = stored('d2', 'Nested', [{ ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'd3' }] }], { systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' } })
    const view = stored('d3', 'Deployed', [node('pod1', 'service')], { systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' } })
    const deep = stored('d4', 'Pod detail', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'd3', blockId: 'pod1' } })
    saveSaved(savedWith([top, mid, view, deep], { systems: { s1 }, open: 'd2' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    await now().open('d2')

    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)

    const kept = loadSaved(storage).saved!
    // The view and its descendant travel, and the imported system is a tree: one root, every parent kept.
    expect(kept.diagrams.map((diagram) => diagram.name).sort()).toEqual(['Deployed', 'Nested', 'Pod detail'])
    expect(treeProblems(kept)).toEqual([])
  })

  it('keeps the same link when the diagram is shared again after a change', async () => {
    await openOrders()
    const first = linkOf(await now().share(null, PAGE))
    await useDiagram.getState().replace(model([node('svc1', 'service'), node('queue1', 'queue')]))

    const second = await now().share(null, PAGE)

    expect(linkOf(second)).toBe(first)
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(first).hash)!, clear)
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1', 'queue1'])
  })

  it('is remembered only where the browser can keep it', async () => {
    await openOrders()
    const kept = storage.setItem.bind(storage)
    storage.setItem = (key, value) => {
      if (key === 'sruja:shares') throw new Error('full')
      kept(key, value)
    }

    const made = await now().share(null, PAGE)

    expect(made).toMatchObject({ ok: true, remembered: false })
    expect(shareOf(now().id, storage)).toBeNull()
    // The link works all the same.
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)
    expect(now().name).toBe('Orders')
  })

  it('is not sent when the diagram is more than a share may hold', async () => {
    await now().importModel(model(Array.from({ length: 3000 }, (_, at) => node(`svc${at}`, 'service', { notes: 'x'.repeat(200) }))), 'Huge')

    expect(await now().share(null, PAGE)).toEqual({ ok: false, reason: 'size' })
    expect(service.objects.size).toBe(0)
  })

  it("gives the service's reason when it keeps nothing, and remembers no link", async () => {
    await openOrders()
    service = fakeShareService({ UPLOADS: { limit: async () => ({ success: false }) } })
    shareFetchIs(service.answer)

    expect(await now().share(null, PAGE)).toEqual({ ok: false, reason: 'often' })
    expect(shareOf(now().id, storage)).toBeNull()
  })

  it('carries the proof of a person where the service asks for it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }))))
    service = fakeShareService({ TURNSTILE_SITE_KEY: '0x4AAA', TURNSTILE_SECRET_KEY: '0x4BBB' })
    shareFetchIs(service.answer)
    await openOrders()

    expect(await now().share(null, PAGE)).toEqual({ ok: false, reason: 'proof' })
    expect((await now().share('a-proof', PAGE)).ok).toBe(true)
  })

  it('says what would be shared now, so that a sheet can tell whether its link is out of date', async () => {
    await openOrders()
    const before = now().toShare()

    await useDiagram.getState().replace(model([node('svc1', 'service'), node('queue1', 'queue')]))

    expect(now().toShare().of).not.toBe(before.of)
    expect(before.size).toBeGreaterThan(100)
    // A link just made is for what would be shared now.
    await now().share(null, PAGE)
    expect(shareOf(now().id, storage)?.of).toBe(now().toShare().of)
  })

  it('is not made where no service is set up', async () => {
    await openOrders()
    shareServiceIs('')

    expect(await now().share(null, PAGE)).toEqual({ ok: false, reason: 'no-answer' })
  })
})

describe('what a shared copy carries of evidence', () => {
  const AT = '2026-12-18T00:00:00.000Z'
  const marked = () =>
    model(
      [
        {
          ...node('svc1', 'service', { instances: 2 }),
          evidence: {
            instances: { origin: 'inferred', tool: 'outline import', at: AT, confidence: 0.6, confirmedBy: 'Ada', confirmedAt: AT },
            '': { origin: 'generated', actor: 'an agent', at: AT },
          },
        },
        { ...node('db1', 'database', { replicas: 1 }), evidence: { replicas: { origin: 'human', actor: 'Ada' } } },
      ],
      [{ ...edge('svc1', 'db1', { retries: 3 }, 'e1'), evidence: { retries: { origin: 'inferred', tool: 'an importer' } } }],
    )

  it('leaves evidence out by default, keeping only that a guess is unconfirmed', async () => {
    await now().importModel(marked(), 'Marked')
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)
    const copy = useDiagram.getState().model

    // A value still a guess keeps just its origin, so the copy is still asked about it; the tool, the
    // person, the time and the confidence stay behind.
    expect(copy.nodes[0]?.evidence).toEqual({ '': { origin: 'generated' } })
    expect(copy.nodes[1]?.evidence).toBeUndefined()
    expect(copy.edges[0]?.evidence).toEqual({ retries: { origin: 'inferred' } })
  })

  it('keeps that a block came from an outline or a file, so a copy does not state unknown settings as facts', async () => {
    const outline = { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: AT } as const
    await now().importModel(model([
      { ...node('svc1', 'service'), evidence: { '': outline } },
      { ...node('db1', 'database'), props: {}, evidence: { '': { origin: 'imported', tool: 'deployed file', at: AT } } },
    ]), 'Imported')
    const made = await now().share(null, PAGE)
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)
    expect(useDiagram.getState().model.nodes.map(({ evidence }) => evidence)).toEqual([
      { '': { origin: 'human', tool: 'outline import' } },
      { '': { origin: 'imported', tool: 'deployed file' } },
    ])
  })

  // The key an older version wrote, with the tool and confidence in it, and the stable one it means.
  const LEGACY = `core:core-unconfirmed-evidence:warn:instances was inferred by outline import with confidence 0.6, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
  const STABLE = `core:core-unconfirmed-evidence:warn:instances was inferred, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
  const sharedDiagram = (json: string) => (JSON.parse(json) as { diagrams: { model: { comments?: { target: string }[]; dismissalNotes?: Record<string, string>; reviewBaseline?: { snapshot: string } } }[] }).diagrams[0]!.model

  it('brings a saved question key to its stable form, wherever it is kept', async () => {
    const note = { [LEGACY]: 'Waiting on the owner.' }
    const snapshot = JSON.stringify({ nodes: [{ id: 'svc1', name: 'Orders by Ada' }], dismissalNotes: note })
    await now().importModel(
      {
        ...marked(),
        comments: [{ id: 'c1', target: LEGACY, author: 'Ada', at: AT, text: 'This one needs a look.' }],
        dismissalNotes: note,
        reviewBaseline: { at: AT, by: 'Ada', snapshot },
      },
      'Marked',
    )

    const shared = sharedDiagram(now().toTeamJson())

    // The same words the copy's own review will make from the origin alone, so its comment still finds it.
    expect(shared.comments?.[0]?.target).toBe(STABLE)
    expect(Object.keys(shared.dismissalNotes ?? {})).toEqual([STABLE])
    // A baseline is read and written back: only its dismissal-note keys change, never the drawing's own names.
    const baseline = JSON.parse(shared.reviewBaseline!.snapshot) as { nodes: { name: string }[]; dismissalNotes: Record<string, string> }
    expect(baseline.nodes[0]?.name).toBe('Orders by Ada')
    expect(Object.keys(baseline.dismissalNotes)).toEqual([STABLE])
    // Asked for in full, the evidence is kept: the key is already stable by then, since the file was read.
    const whole = now().toTeamJson(true)
    expect(whole).toContain(STABLE)
    expect(whole).toContain('"tool":"outline import"')
    expect(whole).toContain('"confidence":0.6')
  })

  it('normalizes a key whose property is gone, so the history in it does not travel', async () => {
    await now().importModel({ ...marked(), comments: [{ id: 'c1', target: LEGACY, author: 'Ada', at: AT, text: 'This one needs a look.' }] }, 'Marked')
    // The property and its evidence are removed, but the comment on its question stays.
    useDiagram.getState().updateBlock('svc1', { removeProps: ['instances'] })

    const shared = sharedDiagram(now().toTeamJson())

    expect(shared.comments?.[0]?.target).toBe(STABLE)
    expect(JSON.stringify(shared)).not.toContain('outline import')
    expect(JSON.stringify(shared)).not.toContain('confidence 0.6')
  })

  it('carries it whole where it is explicitly included', async () => {
    await now().importModel(marked(), 'Marked')
    const made = await now().share(null, PAGE, true)
    storage = useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(linkOf(made)).hash)!, clear)
    const copy = useDiagram.getState().model

    expect(copy.nodes[0]?.evidence).toEqual(marked().nodes[0]?.evidence)
    expect(copy.nodes[1]?.evidence).toEqual(marked().nodes[1]?.evidence)
    expect(copy.edges[0]?.evidence).toEqual(marked().edges[0]?.evidence)
  })
})

describe('stopping a link', () => {
  it('takes the share away from the service, and is forgotten here', async () => {
    await openOrders()
    await now().share(null, PAGE)

    expect(await now().stopSharing()).toEqual({ ok: true })

    expect(shareOf(now().id, storage)).toBeNull()
    expect(service.objects.size).toBe(0)
  })

  it('is as good as done where no link was made', async () => {
    expect(await now().stopSharing()).toEqual({ ok: true })
  })

  it('is not forgotten where the service will not take the share away', async () => {
    await openOrders()
    await now().share(null, PAGE)
    // The share was replaced from elsewhere, under another word.
    const kept = [...service.objects.values()][0]
    if (kept) kept.customMetadata.edit = '0'.repeat(64)

    expect(await now().stopSharing()).toEqual({ ok: false, reason: 'word' })
    expect(shareOf(now().id, storage)).not.toBeNull()
  })

  it('is forgotten with its diagram, and the share is left where it is', async () => {
    await openOrders()
    await now().share(null, PAGE)
    const id = now().id
    // The diagram hangs from a block of another system's overview, so it is one a removal can take.
    await now().importModel(model([node('top1', 'service')]), 'Shelf')
    const shelf = now().listing.find((diagram) => diagram.name === 'Shelf')!.id
    now().setChildBlock(id, shelf, 'top1')

    await now().remove(id)

    expect(shareOf(id, storage)).toBeNull()
    expect(service.objects.size).toBe(1)
  })
})

describe('a link that opens nothing', () => {
  const said = (message: string) => expect(lastToast()).toMatchObject({ tone: 'error', message })

  it('says so where the share is not there, and leaves the link in the address to be tried again', async () => {
    await now().openShared({ id: 'abcdefghijklmnop', key: 'k'.repeat(43) }, clear)

    said('This link opens nothing. The share may have run out, or been stopped.')
    expect(clear).not.toHaveBeenCalled()
    expect(now().listing).toEqual([])
  })

  it('says so where the service does not answer', async () => {
    shareFetchIs(async () => {
      throw new TypeError('no line')
    })

    await now().openShared({ id: 'abcdefghijklmnop', key: 'k'.repeat(43) }, clear)

    said('The share service did not answer. Try the link again in a moment.')
    expect(clear).not.toHaveBeenCalled()
  })

  it('says so where the key does not open what is there', async () => {
    await openOrders()
    const link = sharedLinkIn(new URL(linkOf(await now().share(null, PAGE))).hash)!
    storage = useEmptyBrowser()

    await now().openShared({ ...link, key: 'k'.repeat(43) }, clear)

    said('The link is not whole: its key does not open what was shared. Ask for the link again.')
    expect(clear).not.toHaveBeenCalled()
    expect(now().listing).toEqual([])
  })

  it('says so where what is there is not a diagram, and changes nothing', async () => {
    const sealed = await encryptShare(new TextEncoder().encode('a note that is not a diagram'))
    await service.answer(`https://share.example/s/abcdefghijklmnop`, { method: 'PUT', headers: { 'X-Sruja-Edit': 'w'.repeat(43) }, body: sealed.bytes })

    await now().openShared({ id: 'abcdefghijklmnop', key: sealed.key }, clear)

    said('What was shared is not a diagram this app can open. Nothing was changed.')
    expect(clear).not.toHaveBeenCalled()
    expect(now().listing).toEqual([])
  })
})
