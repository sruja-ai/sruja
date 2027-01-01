import { useEffect } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { stopPresenting } from '../state/playback.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { SystemOverview } from './SystemOverview.tsx'

/*
 * The page walked the way a reader walks it. Each step takes the handlers React would attach in a
 * browser from a real draw of the real page over the real stores, calls them, and draws the page
 * again to see where the walk stands.
 */

// Keep React's renderer and hooks. Capture the event handlers it would attach in a browser.
vi.mock('react', { spy: true })
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

type Clicked = { preventDefault?: () => void }
type Pressed = Clicked & { key: string }

/** An element as React drew it: the marks a reader finds it by, and the keys and presses it answers. */
type Shown = {
  id?: string
  role?: string
  'aria-label'?: string
  title?: string
  className?: string
  children?: unknown
  'aria-current'?: boolean
  'aria-selected'?: boolean
  onClick?: (event: Clicked) => void
  onKeyDown?: (event: Pressed) => void
}

/** One draw of the page, with the controls it attached. */
type Drawn = {
  markup: string
  /** Every element wearing the class in the order a reader meets them, saying the text when one is named. */
  all(className: string, text?: string): Shown[]
  /** The last of those: the one nearest the end of the page. */
  control(className: string, text?: string): Shown
  byId(id: string): Shown
  byLabel(label: string): Shown
  byTitle(title: string): Shown
}

function draw(): Drawn {
  const before = vi.mocked(jsxDEV).mock.calls.length
  const markup = renderToStaticMarkup(<SystemOverview />)
  const shown = vi.mocked(jsxDEV).mock.calls.slice(before).map(([, props]) => props as Shown)
  const found = (test: (one: Shown) => boolean, what: string): Shown => {
    const hit = shown.findLast(test)
    if (!hit) throw new Error(`Nothing is drawn for ${what}`)
    return hit
  }
  const wears = (one: Shown, className: string): boolean => (one.className ?? '').split(' ').includes(className)
  const says = (one: Shown, text: string): boolean =>
    one.children === text || (Array.isArray(one.children) && one.children.some((child) => typeof child === 'string' && child.trim() === text))
  const all = (className: string, text?: string): Shown[] => shown.filter((one) => wears(one, className) && (text === undefined || says(one, text)))
  return {
    markup,
    all,
    control: (className, text) => {
      const last = all(className, text).at(-1)
      if (!last) throw new Error(`Nothing is drawn for ${className} ${text ?? ''}`)
      return last
    },
    byId: (id) => found((one) => one.id === id, id),
    byLabel: (label) => found((one) => one['aria-label'] === label, label),
    byTitle: (title) => found((one) => one.title === title, title),
  }
}

function fakeStorage(): StorageLike & { bytes(): string } {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
    bytes: () => JSON.stringify([...entries]),
  }
}

/** Waits for a landing the page started, which runs to its own end. */
async function until(read: () => boolean, what: string): Promise<void> {
  for (let waited = 0; waited < 4000; waited += 5) {
    if (read()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`The page never ${what}`)
}

/** How many parts the row of one diagram of the tree says it holds. */
function blocksInside(markup: string, name: string): string | undefined {
  return markup.match(new RegExp(`title="Open &quot;${name}&quot;(?:(?!overview__counts)[\\s\\S])*?<span class="overview__counts">(\\d+) blocks? inside`))?.[1]
}

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const diagram = (id: string, name: string, drawing: ReturnType<typeof model>, parent: { diagramId: string; blockId: string } | null, level?: 'system-context' | 'containers' | 'components') => ({
  id,
  name,
  model: level === undefined ? drawing : { ...drawing, level },
  viewport: DEFAULT_VIEWPORT,
  savedAt: 1,
  systemId: 's1',
  parent,
})

/** The payments system: an authored context, its containers, and the parts of one service. */
function paymentsSaved(): Saved {
  const topDrawing = model(
    [named('shopper', 'user', 'Shopper'), named('store', 'externalSystem', 'Merchant store'), named('platform', 'softwareSystem', 'Payments platform'), named('network', 'externalSystem', 'Card network')],
    [
      { id: 'e1', from: 'shopper', to: 'store', props: { interaction: 'uses' } },
      { id: 'e2', from: 'store', to: 'platform', props: {} },
      { id: 'e3', from: 'platform', to: 'network', props: { interaction: 'sends' } },
    ],
  )
  return {
    version: 3,
    systems: { s1: { id: 's1', name: 'Payments platform', rootDiagramId: 'pay-top', createdAt: '', updatedAt: '' } },
    open: 'pay-components',
    prefs: {},
    diagrams: [
      diagram('pay-top', 'Payments platform', { ...topDrawing, level: 'system-context' }, null),
      diagram('pay-containers', 'Payments platform, the containers', model([named('svc', 'service', 'Payment service')]), { diagramId: 'pay-top', blockId: 'platform' }, 'containers'),
      diagram('pay-components', 'Payment service, inside', model([{ ...named('chargeApi', 'service', 'Charge API'), opens: 'pay-psp' }]), { diagramId: 'pay-containers', blockId: 'svc' }, 'components'),
      diagram('pay-psp', 'Card network adapter, inside', model([named('call', 'service', 'Adapter')]), { diagramId: 'pay-components', blockId: 'chargeApi' }, 'components'),
    ],
  }
}

describe('walking the system overview page', () => {
  let storage: ReturnType<typeof fakeStorage>
  let saved: Saved

  const openOn = (id: string): void => {
    const on = saved.diagrams.find((one) => one.id === id)!
    // The canvas has drawn it by the time the overview stands over it.
    useDiagram.setState({ model: on.model, putOnScreen: true })
    useDiagrams.setState({ id: on.id, name: on.name, viewport: DEFAULT_VIEWPORT, listing: saved.diagrams.map(({ id: listed, name, savedAt }) => ({ id: listed, name, savedAt })) })
    useUi.setState({ overview: true })
  }

  beforeEach(() => {
    storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    saved = paymentsSaved()
    saveSaved(saved, storage)
    useUi.setState({ overview: false, viewOnly: false, overviewTab: 'home', selected: { nodes: [], edges: [] } })
  })

  it('plays a journey on another diagram, returns to Journeys, and opens Flows only for Edit', async () => {
    saved.diagrams[0]!.model.flows = [{
      id: 'checkout',
      name: 'Checkout',
      steps: [{ id: 'intro', type: 'intro', caption: 'Pay for the order' }],
    }]
    saveSaved(saved, storage)
    openOn('pay-components')
    useUi.getState().setOverview(true, 'journeys')

    draw().byLabel('Play Checkout').onClick!({})
    await until(() => useUi.getState().presenting !== null, 'starts Checkout')
    expect(useDiagrams.getState().id).toBe('pay-top')
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'checkout', index: 0 })

    const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
    escape.preventDefault()
    await stopPresenting()
    expect(useDiagrams.getState().id).toBe('pay-components')

    // Playback handled Escape in capture. The remounted Overview can see it during bubbling.
    const documentEvents = Object.assign(new EventTarget(), { querySelector: () => null })
    vi.stubGlobal('document', documentEvents)
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    vi.mocked(useEffect).mockClear()
    const returned = draw()
    const cleanups = vi.mocked(useEffect).mock.calls.map(([effect]) => effect())
    documentEvents.dispatchEvent(escape)
    for (const cleanup of cleanups) cleanup?.()
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'journeys', presenting: null })

    returned.byLabel('Edit Checkout').onClick!({})
    await until(() => useUi.getState().flowId === 'checkout', 'opens Checkout for editing')
    expect(useUi.getState()).toMatchObject({ overview: false, tab: 'flows', stepId: 'intro', presenting: null })
  })

  it('moves between the five parts on a click, and holds only the body of the part asked for', () => {
    openOn('pay-components')
    const before = storage.bytes()
    const parts = [
      ['journeys', ''],
      ['diagrams', 'Show the parts of'],
      ['ownership', 'Show the owners, diagram by diagram'],
      ['review', ''],
      ['home', 'id="overview-context-heading"'],
    ] as const
    for (const [name, body] of parts) {
      draw().byId(`overview-tab-${name}`).onClick!({})
      expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: name })
      const after = draw()
      expect(after.byId(`overview-tab-${name}`)['aria-selected']).toBe(true)
      expect(after.markup.match(/aria-selected="true"/g)).toHaveLength(1)
      expect(after.markup).toContain(`id="overview-panel-${name}" aria-labelledby="overview-tab-${name}"`)
      if (body !== '') expect(after.markup).toContain(body)
      // The context is the first part's answer; it does not stand under another part.
      expect(after.markup.includes('id="overview-context-heading"')).toBe(name === 'home')
    }
    // The walk is a reading: nothing of it is written to what is kept.
    expect(storage.bytes()).toBe(before)
  })

  it('walks the parts with the arrow keys, round both ends, and moves the focus with them', () => {
    openOn('pay-components')
    const focused: string[] = []
    vi.stubGlobal('document', { getElementById: (id: string) => ({ focus: () => void focused.push(id) }) })
    const walk = (key: string) => {
      const preventDefault = vi.fn()
      draw().control('ovpage__tabs').onKeyDown!({ key, preventDefault })
      return preventDefault
    }
    expect(walk('ArrowRight').mock.calls).toHaveLength(1)
    expect(useUi.getState().overviewTab).toBe('journeys')
    walk('ArrowRight')
    expect(useUi.getState().overviewTab).toBe('diagrams')
    walk('ArrowLeft')
    expect(useUi.getState().overviewTab).toBe('journeys')
    // The row is a ring: past the last part stands the first, and before the first stands the last.
    useUi.setState({ overviewTab: 'changes' })
    walk('ArrowRight')
    expect(useUi.getState().overviewTab).toBe('home')
    walk('ArrowLeft')
    expect(useUi.getState().overviewTab).toBe('changes')
    expect(focused).toEqual(['overview-tab-journeys', 'overview-tab-diagrams', 'overview-tab-journeys', 'overview-tab-home', 'overview-tab-changes'])
    // A key that is not a walk belongs to the page: nothing moves, and the key is not taken.
    expect(walk('Enter').mock.calls).toHaveLength(0)
    expect(useUi.getState().overviewTab).toBe('changes')
    expect(focused).toHaveLength(5)
  })

  it('lands on a diagram of the system from its row, puts the page away, and marks that row as last viewed', async () => {
    openOn('pay-components')
    draw().byId('overview-tab-diagrams').onClick!({})
    draw().byTitle('Open "Payments platform, the containers"').onClick!({})
    await until(() => !useUi.getState().overview, 'left the page')
    expect(useDiagrams.getState()).toMatchObject({ id: 'pay-containers', name: 'Payments platform, the containers' })
    expect(useDiagram.getState().model.nodes.map((one) => one.id)).toEqual(['svc'])
    // Back on the page, the tree knows where the reader stands.
    visitOverview('diagrams')
    const back = draw()
    expect(back.byTitle('Open "Payments platform, the containers"')['aria-current']).toBe(true)
    expect(back.byTitle('Open "Payment service, inside"')['aria-current']).toBeUndefined()
    expect(back.markup).toContain('<strong>Payments platform, the containers</strong>')
  })

  it('opens the drawing beneath the system from the first part, each link to its own diagram', async () => {
    openOn('pay-psp')
    const links: readonly [kind: string, place: number, diagram: string][] = [
      ['Containers', 0, 'pay-containers'],
      ['Components', 0, 'pay-components'],
      ['Components', 1, 'pay-psp'],
    ]
    for (const [kind, place, diagram] of links) {
      visitOverview('home')
      draw().all('overview__inside-link', kind)[place]!.onClick!({})
      await until(() => !useUi.getState().overview, `left the page for ${diagram}`)
      expect(useDiagrams.getState().id).toBe(diagram)
    }
  })

  it('keeps the drawing, its unsaved edits, the selection and the view exactly as they were when the row of the diagram on show is asked for', async () => {
    openOn('pay-components')
    const kept = useDiagram.getState().model
    const edits = { ...kept, nodes: [...kept.nodes, named('audit', 'service', 'Audit log')] }
    useDiagram.setState({ model: edits })
    useDiagrams.setState({ viewport: { x: 40, y: -12, zoom: 1.5 } })
    useUi.setState({ overviewTab: 'diagrams', selected: { nodes: ['chargeApi'], edges: [] } })
    const before = storage.bytes()
    draw().byTitle('Open "Payment service, inside"').onClick!({})
    await until(() => !useUi.getState().overview, 'returned to the drawing')
    expect(useDiagrams.getState()).toMatchObject({ id: 'pay-components', viewport: { x: 40, y: -12, zoom: 1.5 } })
    expect(useDiagram.getState().model).toBe(edits)
    expect(useUi.getState().selected.nodes).toEqual(['chargeApi'])
    // The row of the drawing on show only returns to it; the edits are neither written nor lost.
    expect(storage.bytes()).toBe(before)
  })

  it('returns to the drawing from its own button, gives the focus to the switch in the bar, and stands as it was when the page is opened again', () => {
    openOn('pay-components')
    const kept = useDiagram.getState().model
    const edits = { ...kept, nodes: [...kept.nodes, named('audit', 'service', 'Audit log')] }
    useDiagram.setState({ model: edits })
    const before = storage.bytes()
    const focused: string[] = []
    vi.stubGlobal('document', { getElementById: (id: string) => ({ focus: () => void focused.push(id) }) })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run()
      return 1
    })
    draw().control('ovpage__switch').onClick!({})
    expect(useUi.getState().overview).toBe(false)
    expect(focused).toEqual(['topbar-overview'])
    visitOverview('home')
    const again = draw()
    expect(again.markup).toContain('<strong>Payment service, inside</strong>')
    expect(useDiagram.getState().model).toBe(edits)
    expect(storage.bytes()).toBe(before)
  })

  it('reads the edits on screen, and reads them undone when they are taken back', () => {
    openOn('pay-components')
    useUi.setState({ overviewTab: 'diagrams' })
    expect(blocksInside(draw().markup, 'Payment service, inside')).toBe('1')
    const kept = useDiagram.getState().model
    useDiagram.setState({ model: { ...kept, nodes: [...kept.nodes, named('audit', 'service', 'Audit log')] } })
    expect(blocksInside(draw().markup, 'Payment service, inside')).toBe('2')
    useDiagram.setState({ model: kept })
    expect(blocksInside(draw().markup, 'Payment service, inside')).toBe('1')
  })

  it('says nothing is open until a diagram is, then reads the system it belongs to', () => {
    openOn('pay-top')
    useDiagrams.setState({ id: '' })
    const empty = draw()
    expect(empty.markup).toContain('Open a diagram, and the system it belongs to is read here')
    expect(empty.markup).not.toContain('overview-tab-')
    openOn('pay-top')
    const read = draw()
    expect(read.markup).toContain('Payments platform')
    expect(read.markup).toContain('Resume diagram')
    expect(read.byId('overview-tab-home')).toBeDefined()
  })

  it('follows the diagram on show while the page stands', () => {
    openOn('pay-components')
    useUi.setState({ overviewTab: 'diagrams' })
    const first = draw()
    expect(first.byTitle('Open "Payment service, inside"')['aria-current']).toBe(true)
    // A landing of the browser's own puts another diagram of the system on screen under the page.
    useDiagrams.setState({ id: 'pay-top', name: 'Payments platform' })
    const second = draw()
    expect(second.byTitle('Open "Payments platform"')['aria-current']).toBe(true)
    expect(second.byTitle('Open "Payment service, inside"')['aria-current']).toBeUndefined()
    expect(second.markup).toContain('aria-label="Resume diagram Payments platform"')
  })

  it('leaves the page standing when the diagram a row named is no longer kept', async () => {
    openOn('pay-components')
    useUi.setState({ overviewTab: 'diagrams' })
    draw().byTitle('Open "Card network adapter, inside"')
    // Another tab of the browser took the diagram away after the page was drawn.
    saveSaved({ ...saved, diagrams: saved.diagrams.filter((one) => one.id !== 'pay-psp') }, storage)
    draw().byTitle('Open "Card network adapter, inside"').onClick!({})
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'diagrams' })
    expect(useDiagrams.getState().id).toBe('pay-components')
    // Once the browser says what is kept now, the page says it too.
    useDiagrams.setState({ listing: useDiagrams.getState().listing.filter((one) => one.id !== 'pay-psp') })
    expect(draw().markup).not.toContain('Card network adapter, inside')
  })

  it('asks for the journeys from a way traced on the first part, and lands on the Journeys part with that way', () => {
    // No level 1 is drawn, so nothing is recorded and the ways through are traced from the drawing.
    const authored = paymentsSaved()
    saved = { ...authored, diagrams: authored.diagrams.map((one) => (one.id === 'pay-top' ? { ...one, model: { ...one.model, level: undefined } } : one)) }
    saveSaved(saved, storage)
    openOn('pay-components')
    const first = draw()
    expect(first.markup).toContain('Derived · traced from the drawing')
    first.control('overview__card').onClick!({})
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'journeys' })
    const after = draw()
    expect(after.markup).toContain('traced, not recorded')
    expect(after.markup).toMatch(/overview__journey-name">Shopper</)
  })
})
