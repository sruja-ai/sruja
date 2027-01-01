import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { ModelEdge, ModelNode } from '../model/types.ts'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, systemRecord } from '../testing/fixtures.ts'
import { OverviewContextMap, OverviewMapDetails } from './OverviewContextMap.tsx'
import { SystemOverview } from './SystemOverview.tsx'
import { systemContextOf } from './systemOverview.ts'
import type { OverviewTarget, SystemContext } from './systemOverview.ts'

/*
 * The context drawing used the way a reader uses it: every box is the way into the drawing its
 * participant is named in. The handlers React would attach in a browser are taken from a real draw
 * and called, on the drawing alone and standing in the page over the real stores.
 */

// Keep React's renderer and hooks. Capture the event handlers it would attach in a browser.
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

type Clicked = { preventDefault?: () => void }
type Pressed = Clicked & { key: string }

/** An element as React drew it: what it is tagged as, how it is named, and the presses it answers. */
type Shown = {
  tag?: unknown
  role?: string
  className?: string
  children?: unknown
  'aria-label'?: string
  'data-participant'?: string
  onClick?: (event: Clicked) => void
  onKeyDown?: (event: Pressed) => void
  onPointerEnter?: (event: { pointerType: string }) => void
  onPointerLeave?: () => void
}

/** One draw, with the boxes, the joins, the cards and the named controls it attached. */
type Drawn = { markup: string; boxes(): Shown[]; box(name: string): Shown; joins(): Shown[]; control(className: string, text: string): Shown; cards(): Shown[]; card(id: string): Shown }

function draw(element: ReactElement): Drawn {
  const before = vi.mocked(jsxDEV).mock.calls.length
  const markup = renderToStaticMarkup(element)
  const shown = vi.mocked(jsxDEV).mock.calls.slice(before).map(([tag, props]) => ({ tag, ...(props as Shown) }))
  const boxes = (): Shown[] => shown.filter((one) => one.tag === 'g' && one.role === 'button')
  const joins = (): Shown[] => shown.filter((one) => one.tag === 'path' && one.role === 'button')
  const cards = (): Shown[] => shown.filter((one) => one.className === 'context-cards__card')
  const found = <T extends Shown>(hit: T | undefined, what: string): T => {
    if (!hit) throw new Error(`Nothing is drawn for ${what}`)
    return hit
  }
  return {
    markup,
    boxes,
    joins,
    cards,
    box: (name) => found(boxes().find((one) => one['aria-label']?.startsWith(`${name}, `)), `the box ${name}`),
    card: (id) => found(cards().find((one) => one['data-participant'] === id), `the card ${id}`),
    control: (className, text) => found(shown.find((one) => one.className === className && one.children === text), `${className} ${text}`),
  }
}

/** Presses a key on a control. Returns whether the page was kept from the key. */
function pressed(on: (event: Pressed) => void, key: string): boolean {
  let taken = false
  on({ key, preventDefault: () => void (taken = true) })
  return taken
}

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const kept = (id: string, name: string, nodes: ModelNode[], edges: ModelEdge[] = [], over: Partial<StoredDiagram> = {}): StoredDiagram => ({
  id,
  name,
  model: model(nodes, edges),
  viewport: DEFAULT_VIEWPORT,
  savedAt: 1,
  systemId: 's1',
  parent: null,
  ...over,
})

const levelled = (diagram: StoredDiagram, level: NonNullable<StoredDiagram['model']['level']>): StoredDiagram => ({ ...diagram, model: { ...diagram.model, level } })

const packs = () => [core]

/** Waits for a landing the page started, which runs to its own end. */
async function until(read: () => boolean, what: string): Promise<void> {
  for (let waited = 0; waited < 4000; waited += 5) {
    if (read()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`The page never ${what}`)
}

describe('the boxes of the context drawing', () => {
  const context: SystemContext = systemContextOf(
    [
      levelled(
        kept(
          'top',
          'Payments platform',
          [named('shopper', 'user', 'Shopper'), named('store', 'externalSystem', 'Merchant store'), named('platform', 'softwareSystem', 'Payments platform'), named('network', 'externalSystem', 'Card network'), named('issuer', 'externalSystem', 'Issuing bank'), named('hermit', 'user', 'Hermit')],
          [edge('shopper', 'store', { interaction: 'uses' }, 'e1'), edge('store', 'platform', {}, 'e2'), edge('platform', 'network', { interaction: 'sends' }, 'e3'), edge('network', 'issuer', { interaction: 'sends' }, 'e4')],
        ),
        'system-context',
      ),
    ],
    packs,
  )
  const map = (onOpen?: (target: OverviewTarget) => void) => <OverviewContextMap context={context} systemName="Payments platform" onOpen={onOpen} />
  const namedOne = (name: string) => context.participants.find((one) => one.name === name)!
  // The messaging drawing, where nine joins crowd four participants: three one way, two another.
  const messaging = systemContextOf(
    [
      levelled(
        kept(
          'msg',
          'Messaging',
          [named('sender', 'user', 'Sender'), named('platform', 'softwareSystem', 'Messaging'), named('carrier', 'externalSystem', 'Carrier'), named('handset', 'externalSystem', 'Handset')],
          [
            edge('sender', 'platform', { interaction: 'writes' }, 'j1'),
            edge('platform', 'carrier', { interaction: 'sends' }, 'j2'),
            edge('platform', 'carrier', { interaction: 'queues' }, 'j3'),
            edge('platform', 'carrier', { interaction: 'retries' }, 'j4'),
            edge('carrier', 'handset', { interaction: 'delivers' }, 'j5'),
            edge('carrier', 'handset', { interaction: 'reports' }, 'j6'),
            edge('handset', 'carrier', { interaction: 'acknowledges' }, 'j7'),
            edge('carrier', 'platform', { interaction: 'answers' }, 'j8'),
            edge('handset', 'platform', { interaction: 'reads' }, 'j9'),
          ],
        ),
        'system-context',
      ),
    ],
    packs,
  )

  it('chooses a box on click, and leaves the page standing: the opening waits for its own control', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    expect(page.boxes()).toHaveLength(context.participants.length)
    for (const box of page.boxes()) box.onClick!({})
    expect(opened).toEqual([])
  })

  it('answers a second click on the same box by choosing it again, still without leaving', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    page.box('Merchant store').onClick!({})
    page.box('Merchant store').onClick!({})
    expect(opened).toEqual([])
  })

  it('previews with the pointer through its own handler, opening nothing on the way', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(any-hover: hover)' }) })
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    for (const target of [page.box('Card network'), page.joins()[0]!]) {
      target.onPointerEnter!({ pointerType: 'mouse' })
      target.onPointerLeave!()
      expect(opened).toEqual([])
    }
  })

  it('opens, from its explicit control, exactly the drawing the participant is named in', () => {
    const opened: OverviewTarget[] = []
    const details = (one: SystemContext['participants'][number]) => draw(
      <OverviewMapDetails participant={one} joinsOf={[]} describeOf={() => ''} describeBundleOf={() => ''} onOpen={(target) => void opened.push(target)} />,
    )
    // No level 1 is drawn here, so one box stands for the whole shop and opens its drawing whole.
    const shop = systemContextOf([kept('shop', 'Shop', [named('visitor', 'user', 'Visitor'), named('web', 'service', 'Web')], [edge('visitor', 'web', {}, 'e1')])], packs)
    details(shop.participants.find((one) => one.role === 'system')!).control('overview-map__open', 'Open in diagram').onClick!({})
    expect(opened).toEqual([{ diagramId: 'shop' }])
    // Where a level 1 is drawn, the system opens at its block, as any participant does.
    details(namedOne('Payments platform')).control('overview-map__open', 'Open in diagram').onClick!({})
    expect(opened.at(-1)).toEqual({ diagramId: 'top', blockId: 'platform' })
  })

  it('opens the drawing again from its control each time it is asked', () => {
    const opened: OverviewTarget[] = []
    const page = draw(<OverviewMapDetails participant={namedOne('Merchant store')} joinsOf={[]} describeOf={() => ''} describeBundleOf={() => ''} onOpen={(target) => void opened.push(target)} />)
    const open = page.control('overview-map__open', 'Open in diagram')
    open.onClick!({})
    open.onClick!({})
    expect(opened).toEqual([
      { diagramId: 'top', blockId: 'store' },
      { diagramId: 'top', blockId: 'store' },
    ])
  })

  it('chooses a focused box on Enter and on Space as a click does, and leaves every other key to the page', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    for (const key of ['Enter', ' ']) expect(pressed((event) => page.box('Card network').onKeyDown!(event), key)).toBe(true)
    expect(opened).toEqual([])
    for (const key of ['Escape', 'ArrowRight', 'ArrowDown', 'Tab']) expect(pressed((event) => page.box('Card network').onKeyDown!(event), key)).toBe(false)
    expect(opened).toEqual([])
  })

  it('says a box shows its connections here, by the same words whoever is to open it', () => {
    const withAWayIn = draw(map(() => undefined))
    expect(withAWayIn.boxes().map((one) => one['aria-label']?.endsWith('. Activate to show its connections.'))).toEqual(context.participants.map(() => true))
    const without = draw(map())
    expect(without.boxes().map((one) => one['aria-label'])).toEqual(withAWayIn.boxes().map((one) => one['aria-label']))
    expect(() => {
      for (const box of without.boxes()) box.onClick!({})
      for (const box of without.boxes()) box.onKeyDown!({ key: 'Enter', preventDefault: () => undefined })
    }).not.toThrow()
  })

  it('takes Enter and Space on a join so the page does not scroll, without opening anything', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    expect(page.joins()).toHaveLength(context.relations.length)
    for (const key of ['Enter', ' ']) expect(pressed((event) => page.joins()[0]!.onKeyDown!(event), key)).toBe(true)
    expect(pressed((event) => page.joins()[0]!.onKeyDown!(event), 'Escape')).toBe(false)
    expect(opened).toEqual([])
  })

  it('draws the crowded messaging map as one line per direction, and answers the keyboard on a bundled line', () => {
    const opened: OverviewTarget[] = []
    const page = draw(<OverviewContextMap context={messaging} systemName="Messaging" onOpen={(target) => void opened.push(target)} />)
    expect(page.boxes()).toHaveLength(messaging.participants.length)
    // Nine joins, three of which crowd one direction and two another: six lines are drawn.
    expect(page.joins()).toHaveLength(6)
    const bundled = page.joins().find((one) => one['aria-label'] === 'From Messaging to Carrier, 3 joins')!
    for (const key of ['Enter', ' ']) expect(pressed((event) => bundled.onKeyDown!(event), key)).toBe(true)
    bundled.onClick!({})
    expect(opened).toEqual([])
    expect(pressed((event) => bundled.onKeyDown!(event), 'Escape')).toBe(false)
  })

  it('answers a tap on one join of an opened list with that join, and the fold with its toggle', () => {
    let asked: string | null = null
    let folded = 0
    const bundle = { id: 'sends', from: 'platform', to: 'carrier', joins: [
      { id: 'sends', from: 'platform', to: 'carrier', label: 'sends' },
      { id: 'queues', from: 'platform', to: 'carrier', label: 'queues' },
      { id: 'retries', from: 'platform', to: 'carrier', label: 'retries' },
    ] }
    const page = draw(
      <OverviewMapDetails
        bundle={bundle}
        joinsOf={[]}
        describeOf={(one) => one.label}
        describeBundleOf={() => 'From Messaging to Carrier, 3 joins'}
        open
        onChooseJoin={(id) => void (asked = id)}
        onToggle={() => void folded++}
      />,
    )
    page.control('overview-map__join-word', 'queues').onClick!({})
    expect(asked).toBe('queues')
    page.control('overview-map__fold', 'Hide the joins').onClick!({})
    expect(folded).toBe(1)
    expect(asked).toBe('queues')
  })
})

describe('the context drawing standing in the page', () => {
  let storage: StorageLike
  let saved: Saved

  const openOn = (id: string): void => {
    const on = saved.diagrams.find((one) => one.id === id)!
    // The canvas has drawn it by the time the overview stands over it.
    useDiagram.setState({ model: on.model, putOnScreen: true })
    useDiagrams.setState({ id: on.id, name: on.name, viewport: DEFAULT_VIEWPORT, listing: saved.diagrams.map(({ id: listed, name, savedAt }) => ({ id: listed, name, savedAt })) })
    useUi.setState({ overview: true })
  }

  beforeEach(() => {
    const entries = new Map<string, string>()
    storage = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    // An authored context over a service that draws an outside system the context does not name.
    saved = savedWith(
      [
        levelled(
          kept('pay-top', 'Payments platform', [named('shopper', 'user', 'Shopper'), named('platform', 'softwareSystem', 'Payments platform'), named('network', 'externalSystem', 'Card network')], [edge('shopper', 'platform', { interaction: 'uses' }, 'e1'), edge('platform', 'network', { interaction: 'sends' }, 'e2')]),
          'system-context',
        ),
        kept('pay-components', 'Payment service, inside', [named('chargeApi', 'service', 'Charge API'), named('psp', 'externalSystem', 'Card PSP')], [], { parent: { diagramId: 'pay-top', blockId: 'platform' } }),
      ],
      { systems: { s1: systemRecord('s1', 'Payments platform', 'pay-top') }, open: 'pay-top' },
    )
    saveSaved(saved, storage)
    useUi.setState({ overview: false, viewOnly: false, overviewTab: 'home', selected: { nodes: [], edges: [] } })
  })

  it('stands the overview on compact cards, whose tap only shows its details here, and never leaves the page', async () => {
    openOn('pay-components')
    const page = draw(<SystemOverview />)
    // The drawing stands behind the summary until it is asked for.
    expect(page.markup).not.toContain('overview-map__svg')
    expect(page.markup).toContain('Show every participant')
    page.card('pay-top:shopper').onClick!({})
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'home' })
    expect(useDiagrams.getState().id).toBe('pay-components')
  })

  it('opens the deeper drawing where a participant the context leaves out is drawn, with it picked', async () => {
    openOn('pay-top')
    const page = draw(<SystemOverview />)
    expect(page.markup).toContain('Also drawn deeper in, not on this map:')
    page.control('overview__choose', 'Card PSP').onClick!({})
    await until(() => !useUi.getState().overview, 'left the page for the service')
    expect(useDiagrams.getState().id).toBe('pay-components')
    expect(useUi.getState().selected.nodes).toEqual(['psp'])
  })

  it('leaves the page standing when the drawing a participant is named in is no longer kept', async () => {
    openOn('pay-components')
    const page = draw(<SystemOverview />)
    // Another tab of the browser took the drawing away after the page was drawn.
    saveSaved({ ...saved, diagrams: saved.diagrams.filter((one) => one.id !== 'pay-top') }, storage)
    page.card('pay-top:shopper').onClick!({})
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'home', selected: { nodes: [], edges: [] } })
    expect(useDiagrams.getState().id).toBe('pay-components')
  })
})
