import { beforeEach, describe, expect, it, vi } from 'vitest'
import lessons from '../../site/examples/lessons.json'
import { packRegistry } from '../packs/appRegistry.ts'
import { overlapsOf } from '../model/overlaps.ts'
import { importDiagram } from '../io/importExport.ts'
import { drawingIds, drawingText, titleOf } from '../io/drawings.ts'
import type { StorageLike } from '../io/storage.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { askedBy, model, node } from '../testing/fixtures.ts'
import { createDiagramsState, diagramsKept, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { openExampleLink } from './examples.ts'
import { fillScreen, presentFromLink } from './playback.ts'
import { rememberedMarks } from './reviewMarks.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(standIn())
  useUndoStorage(standIn())
  useUi.setState({ toasts: [], presenting: null, saved: 'idle' })
})

describe('a link to an example', () => {
  it.each([...drawingIds, 'sruja', 'checkout-incident'])('opens the drawing "%s" by the name of its file', async (id) => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    const file = JSON.parse((await drawingText(id)) ?? '{}') as {
      nodes: unknown[]
      edges: unknown[]
      diagrams?: { model: { nodes: unknown[]; edges: unknown[] } }[]
    }
    // A file of several diagrams opens its first one on screen, the rest beside it.
    const top = file.diagrams === undefined ? file : file.diagrams[0]?.model
    expect(top).toBeDefined()
    if (top === undefined) return

    const opened = await openExampleLink({ id, present: false })

    expect(opened).toBe('in place')
    expect(useDiagrams.getState().name).toBe(titleOf(id))
    expect(useDiagram.getState().model.nodes).toHaveLength(top.nodes.length)
    expect(useDiagram.getState().model.edges).toHaveLength(top.edges.length)
    expect(useUi.getState()).toMatchObject(
      id === 'checkout-incident'
        ? { tab: 'review', reviewMarks: true, reviewMarksFromLink: true }
        : { tab: 'properties', reviewMarks: false },
    )
  })

  it('scopes review=1 and checkout-incident review marks to the landing without persisting them', async () => {
    const saved = standIn()
    saved.setItem('sruja:review-marks', 'off')
    useUi.setState({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    const origStorage = globalThis.localStorage
    vi.stubGlobal('localStorage', saved)
    try {
      const opened = await openExampleLink({ id: 'checkout-incident', present: false, review: true })
      expect(opened).toBe('in place')
      expect(useUi.getState()).toMatchObject({ tab: 'review', reviewMarks: true, reviewMarksFromLink: true })
      expect(rememberedMarks()).toBe(false)
      expect(saved.getItem('sruja:review-marks')).toBe('off')

      // A subsequent ordinary example restores the saved off preference.
      expect(await openExampleLink({ id: 'orders', present: false })).toBe('new')
      expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
      expect(saved.getItem('sruja:review-marks')).toBe('off')
    } finally {
      vi.stubGlobal('localStorage', origStorage)
    }
  })

  it('keeps the Review tab when a review=1 link also selects a diagram and block', async () => {
    useUi.setState({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    const opened = await openExampleLink({
      id: 'payments-platform',
      present: false,
      diagram: 'pay-top',
      block: 'merchantStore',
      review: true,
    })
    expect(opened).toBe('in place')
    expect(useUi.getState()).toMatchObject({ tab: 'review', reviewMarks: true, reviewMarksFromLink: true })
    expect(useUi.getState().selected.nodes).toEqual(['merchantStore'])
  })

  it('keeps the Review tab when a review=1 link lands on a child diagram and block', async () => {
    useUi.setState({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    const opened = await openExampleLink({
      id: 'payments-platform',
      present: false,
      diagram: 'pay-containers',
      block: 'browser',
      review: true,
    })
    expect(opened).toBe('in place')
    expect(useUi.getState()).toMatchObject({ tab: 'review', reviewMarks: true, reviewMarksFromLink: true })
    expect(useUi.getState().selected.nodes).toEqual(['browser'])
  })

  it('keeps temporary review marks scoped after switching to Diagram settings and opening a child diagram', async () => {
    const saved = standIn()
    saved.setItem('sruja:review-marks', 'off')
    useUi.setState({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    const origStorage = globalThis.localStorage
    vi.stubGlobal('localStorage', saved)
    try {
      expect(await openExampleLink({ id: 'payments-platform', present: false, review: true })).toBe('in place')
      expect(useUi.getState()).toMatchObject({ tab: 'review', reviewMarks: true, reviewMarksFromLink: true })

      // Switching to Diagram settings (properties) keeps the temporary flag so navigating restores saved off.
      useUi.getState().setTab('properties')
      expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: true, reviewMarksFromLink: true })

      const containers = useDiagrams.getState().listing.find((one) => one.name.includes('containers'))!
      await useDiagrams.getState().open(containers.id)
      expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: false, reviewMarksFromLink: false })
      expect(saved.getItem('sruja:review-marks')).toBe('off')
    } finally {
      vi.stubGlobal('localStorage', origStorage)
    }
  })

  it('ships the twenty drawings of the evaluation, and the testers’ payments platform beside them', () => {
    expect(drawingIds).toHaveLength(21)
    expect(drawingIds).toEqual(expect.arrayContaining(['order-saga', 'online-store', 'hospital-appointments', 'payments-platform']))
    // A name that is not one of them gives no drawing, whatever it says.
    expect(drawingIds).not.toContain('../package')
  })

  it('opens the payments platform the outside testers walk, with all four levels and nothing left out', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })

    expect(await openExampleLink({ id: 'payments-platform', present: false })).toBe('in place')

    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual([
      'Payments platform',
      'Payments platform, the containers',
      'Payment service, inside',
      'Card network adapter, inside',
    ])

    // Every marker opens a diagram the example brought, under the ids this browser gave them: the
    // platform opens the containers, the payment service opens its parts, the adapter opens its own,
    // and each stand-in leads back up to where it is drawn in full.
    const kept = diagramsKept()
    for (const diagram of kept) {
      for (const node of diagram.model.nodes) {
        if (node.opens !== undefined) expect(kept.some((one) => one.id === node.opens), `"${node.name}" opens a diagram that did not open`).toBe(true)
      }
    }

    // What the testers are sent to find: who owns the payments service and where its runbook is,
    // said on the block itself, and four diagrams checked on four different days.
    const containers = kept.find((diagram) => diagram.name === 'Payments platform, the containers')
    const payments = containers?.model.nodes.find((node) => node.id === 'svc-payments')
    expect(payments?.about?.owner).toBe('Priya Raman')
    expect(payments?.about?.runbook).toBe('https://wiki.payments.example/runbooks/payment-service')
    expect(new Set(kept.map((diagram) => diagram.model.checked?.at)).size).toBe(4)
  })

  it.each(['orders', 'learn-ride-matching', 'system-ride-matching-late'])('opens %s without listing the optional packs', async id => {
    const list = vi.spyOn(packRegistry, 'list')
    try {
      expect(await openExampleLink({ id, present: false })).toMatch(/^(new|in place)$/)
      expect(list).not.toHaveBeenCalled()
    } finally {
      list.mockRestore()
    }
  })

  it('still resolves a pack sample by its link', async () => {
    expect(await openExampleLink({ id: 'aws-orders', present: false })).toMatch(/^(new|in place)$/)
    expect(useDiagrams.getState().name).toBe('Orders on AWS')
  })

  it('opens the order example beside a diagram that is kept, which is left as it was', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    const before = useDiagram.getState().model

    expect(await openExampleLink({ id: 'orders', present: false })).toBe('new')

    expect(useDiagrams.getState().name).toBe('Orders system example')
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Work in progress', 'Orders system example', 'Orders API, inside'])
    await useDiagrams.getState().open('d1')
    expect(useDiagram.getState().model).toEqual(before)
  })

  it('opens a drawing beside a diagram that is kept too', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))

    expect(await openExampleLink({ id: 'maps', present: false })).toBe('new')

    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Work in progress', 'Maps'])
  })

  it('says so where no example has that name, and opens nothing', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))

    expect(await openExampleLink({ id: 'no-such-example', present: false })).toBe('not known')

    expect(useUi.getState().toasts.at(-1)?.message).toBe('There is no example called "no-such-example".')
    expect(useDiagrams.getState().name).toBe('Work in progress')
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
  })

  it('asks before taking the place of a diagram this browser is not keeping', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ saved: 'unsaved' })

    expect(await openExampleLink({ id: 'maps', present: false })).toBe('kept')

    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    const ask = useUi.getState().toasts.at(-1)
    expect(ask?.stays).toBe(true)
    expect(ask?.action?.label).toBe('Open "Maps" all the same')

    // Said yes to, the example opens.
    ask?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().name).toBe('Maps'))
  })

  it('does what the link asked once the opening it asked about is confirmed', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ saved: 'unsaved' })
    const confirmed = vi.fn()

    expect(await openExampleLink({ id: 'maps', present: true }, { confirmed })).toBe('kept')
    expect(confirmed).not.toHaveBeenCalled()

    useUi.getState().toasts.at(-1)?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().name).toBe('Maps'))
    // The link's talk, and its coming out of the address, are the caller's, through this.
    expect(confirmed).toHaveBeenCalledOnce()
  })

  it('selects a block named by &b= without &d= on a single-diagram example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'hospital-appointments', present: false, block: 'deskApp' })).toBe('in place')

    expect(useDiagrams.getState().name).toBe('Hospital appointments')
    expect(useUi.getState().selected.nodes).toEqual(['deskApp'])
  })

  it('selects a block named by &b= without &d= when unique on the root of a multi-diagram example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, block: 'platform' })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform')
    expect(useUi.getState().selected.nodes).toEqual(['platform'])
  })

  it('opens the child diagram and selects a block named by &b= without &d= when unique in a multi-diagram example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, block: 'svc-payments', review: true })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform, the containers')
    expect(useUi.getState().tab).toBe('review')
    expect(useUi.getState().selected.nodes).toEqual(['svc-payments'])
  })

  it('refuses to guess when &b= without &d= matches blocks in multiple diagrams', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, block: 'n1' })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform')
    expect(useUi.getState().selected.nodes).toEqual([])
    expect(useUi.getState().toasts.at(-1)?.message).toBe('That block appears in more than one diagram. Include the diagram in the link.')
  })

  it('reports when &b= without &d= is not found in the opened example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, block: 'no-such-block' })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform')
    expect(useUi.getState().selected.nodes).toEqual([])
    expect(useUi.getState().toasts.at(-1)?.message).toBe('That block is not in the example the link opened.')
  })

  it('preserves &d= links on a multi-diagram example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, diagram: 'pay-containers' })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform, the containers')
    expect(useUi.getState().selected.nodes).toEqual([])
  })

  it('preserves combined &d=&b= links on a multi-diagram example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(await openExampleLink({ id: 'payments-platform', present: false, diagram: 'pay-containers', block: 'svc-payments' })).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Payments platform, the containers')
    expect(useUi.getState().selected.nodes).toEqual(['svc-payments'])
  })

  it('asks about nothing where the diagram on screen is empty, whatever is kept of it', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    useUi.setState({ saved: 'unsaved' })

    expect(await openExampleLink({ id: 'orders', present: false })).toBe('new')
    expect(useUi.getState().toasts.some((toast) => toast.stays)).toBe(false)
  })
})

describe('a link that opens straight into a talk', () => {
  it.each(lessons)('plays the same $slug steps as the gallery', async lesson => {
    const id = `learn-${lesson.slug}`
    const imported = await importDiagram((await drawingText(id)) ?? '')
    if (!imported.ok) throw new Error(imported.errors.join(', '))
    expect(imported.warnings).toEqual([])
    expect(overlapsOf(imported.model)).toEqual([])
    expect(askedBy('core-call-loop', imported.model)).toEqual([])
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    expect(await openExampleLink({ id, present: true })).toBe('in place')
    presentFromLink()
    expect(useUi.getState().flowId).toBe(lesson.slug)
    expect(useUi.getState().presenting).not.toBeNull()
    const drawing = useDiagram.getState().model
    expect(drawing.nodes.map(node => node.name)).toEqual(lesson.nodes.map(node => node.name))
    const messages = drawing.flows?.[0]?.steps.map(step => {
      const edge = drawing.edges.find(item => item.id === step.edge)
      const [from, to] = step.type === 'response' ? [edge?.to, edge?.from] : [edge?.from, edge?.to]
      return { from, to, caption: step.caption }
    })
    expect(messages).toEqual(lesson.steps.map(({ from, to, caption }) => ({ from, to, caption })))
    expect(drawing.edges.map(edge => edge.label)).toEqual(
      lesson.steps.filter(step => step.kind !== 'response' && step.kind !== 'repeat').map(step => step.label),
    )
    if (lesson.slug === 'kafka') expect(drawing.edges.filter(edge => edge.to === 'topic').map(edge => edge.from)).toEqual(['producer'])
  })

  it('declines unknown lesson names', async () => {
    expect(await drawingText('learn-unknown')).toBeNull()
  })

  it('starts the talk of the example opened, in the window', async () => {
    // A page that has just loaded is never allowed the whole screen, since nothing was clicked, so it is not asked for.
    const requestFullscreen = vi.fn(() => Promise.resolve())
    vi.stubGlobal('document', { documentElement: { requestFullscreen }, fullscreenElement: undefined })
    await openExampleLink({ id: 'order-saga', present: true })

    presentFromLink()

    expect(useUi.getState().presenting).not.toBeNull()
    expect(useUi.getState().flowId).toBe('flow-happy')
    expect(requestFullscreen).not.toHaveBeenCalled()
  })

  it('leaves an example with nothing to play as it is, and says so', async () => {
    await openExampleLink({ id: 'maps', present: true })

    presentFromLink()

    expect(useUi.getState().presenting).toBeNull()
    expect(useUi.getState().toasts.at(-1)?.message).toBe('This diagram has no flow to play, so it is shown as it is.')
  })
})

describe('the talk bar filling the screen', () => {
  it('asks for the screen where the browser has a way to', () => {
    const requestFullscreen = vi.fn(() => Promise.resolve())
    vi.stubGlobal('document', { documentElement: { requestFullscreen } })

    fillScreen()

    expect(requestFullscreen).toHaveBeenCalledOnce()
  })

  it('asks for nothing where the browser has no way to, as a phone’s has not', () => {
    vi.stubGlobal('document', { documentElement: {} })

    expect(() => fillScreen()).not.toThrow()
  })
})
