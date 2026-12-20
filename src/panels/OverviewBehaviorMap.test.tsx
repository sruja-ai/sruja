import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { ModelEdge, ModelNode } from '../model/types.ts'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike, StoredDiagram } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { visitOverview } from '../state/overviewNavigation.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, systemRecord } from '../testing/fixtures.ts'
import { OverviewContextMap } from './OverviewContextMap.tsx'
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
  onClick?: (event: Clicked) => void
  onKeyDown?: (event: Pressed) => void
}

/** One draw, with the boxes, the joins and the named controls it attached. */
type Drawn = { markup: string; boxes(): Shown[]; box(name: string): Shown; joins(): Shown[]; control(className: string, text: string): Shown }

function draw(element: ReactElement): Drawn {
  const before = vi.mocked(jsxDEV).mock.calls.length
  const markup = renderToStaticMarkup(element)
  const shown = vi.mocked(jsxDEV).mock.calls.slice(before).map(([tag, props]) => ({ tag, ...(props as Shown) }))
  const boxes = (): Shown[] => shown.filter((one) => one.tag === 'g' && one.role === 'button')
  const joins = (): Shown[] => shown.filter((one) => one.tag === 'path' && one.role === 'button')
  const found = <T extends Shown>(hit: T | undefined, what: string): T => {
    if (!hit) throw new Error(`Nothing is drawn for ${what}`)
    return hit
  }
  return {
    markup,
    boxes,
    joins,
    box: (name) => found(boxes().find((one) => one['aria-label']?.startsWith(`${name}, `)), `the box ${name}`),
    control: (className, text) => found(shown.find((one) => one.className === className && one.children === text), `${className} ${text}`),
  }
}

/** Presses a key on a control. Returns whether the page was kept from the key. */
function pressed(on: (event: Pressed) => void, key: string): boolean {
  let taken = false
  on({ key, preventDefault: () => void (taken = true) })
  return taken
}

/** Where a target lands, as one word. */
const keyOf = (target: OverviewTarget): string => `${target.diagramId}:${target.blockId ?? ''}`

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

  it('opens, from a click on a box, the drawing its participant is named in', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    expect(page.boxes()).toHaveLength(context.participants.length)
    for (const box of page.boxes()) box.onClick!({})
    expect(opened.map(keyOf).toSorted()).toEqual(context.participants.flatMap((one) => (one.target ? [keyOf(one.target)] : [])).toSorted())
  })

  it('is a way in and not a fold: a second click on the same box opens the same drawing again', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    page.box('Merchant store').onClick!({})
    page.box('Merchant store').onClick!({})
    expect(opened).toEqual([
      { diagramId: 'top', blockId: 'store' },
      { diagramId: 'top', blockId: 'store' },
    ])
  })

  it('opens the whole drawing for the box that stands for the system, and the block where the system is one drawn', () => {
    // No level 1 is drawn here, so one box stands for the whole shop and opens its drawing whole.
    const shop = kept('shop', 'Shop', [named('visitor', 'user', 'Visitor'), named('web', 'service', 'Web'), named('bank', 'externalSystem', 'Bank')], [edge('visitor', 'web', {}, 'e1'), edge('web', 'bank', {}, 'e2')])
    const opened: OverviewTarget[] = []
    draw(<OverviewContextMap context={systemContextOf([shop], packs)} systemName="Shop" onOpen={(target) => void opened.push(target)} />).box('Shop').onClick!({})
    expect(opened).toEqual([{ diagramId: 'shop' }])
    // Where a level 1 is drawn, the system is a block of it as any other participant is.
    draw(map((target) => void opened.push(target))).box('Payments platform').onClick!({})
    expect(opened.at(-1)).toEqual({ diagramId: 'top', blockId: 'platform' })
  })

  it('opens a focused box on Enter and on Space as a click does, and leaves every other key to the page', () => {
    const opened: OverviewTarget[] = []
    const page = draw(map((target) => void opened.push(target)))
    for (const key of ['Enter', ' ']) expect(pressed((event) => page.box('Card network').onKeyDown!(event), key)).toBe(true)
    expect(opened).toEqual([
      { diagramId: 'top', blockId: 'network' },
      { diagramId: 'top', blockId: 'network' },
    ])
    for (const key of ['Escape', 'ArrowRight', 'ArrowDown', 'Tab']) expect(pressed((event) => page.box('Card network').onKeyDown!(event), key)).toBe(false)
    expect(opened).toHaveLength(2)
  })

  it('says a box opens its drawing only where a way in is given, and opens nothing where none is', () => {
    const withAWayIn = draw(map(() => undefined))
    expect(withAWayIn.boxes().map((one) => one['aria-label']?.endsWith('. Open it'))).toEqual(context.participants.map(() => true))
    const without = draw(map())
    expect(without.boxes().map((one) => one['aria-label'])).toEqual(withAWayIn.boxes().map((one) => one['aria-label']?.slice(0, -'. Open it'.length)))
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

  it('lands on the drawing a box is named in with that block picked, and again from the page once it is reopened', async () => {
    openOn('pay-components')
    draw(<SystemOverview />).box('Shopper').onClick!({})
    await until(() => !useUi.getState().overview, 'left the page for the context')
    expect(useDiagrams.getState()).toMatchObject({ id: 'pay-top', name: 'Payments platform' })
    expect(useUi.getState().selected.nodes).toEqual(['shopper'])
    visitOverview('home')
    draw(<SystemOverview />).box('Card network').onClick!({})
    await until(() => !useUi.getState().overview, 'left the page for the network')
    expect(useDiagrams.getState().id).toBe('pay-top')
    expect(useUi.getState().selected.nodes).toEqual(['network'])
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

  it('leaves the page standing when the drawing a box is named in is no longer kept', async () => {
    openOn('pay-components')
    const box = draw(<SystemOverview />).box('Shopper')
    // Another tab of the browser took the drawing away after the page was drawn.
    saveSaved({ ...saved, diagrams: saved.diagrams.filter((one) => one.id !== 'pay-top') }, storage)
    box.onClick!({})
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'home', selected: { nodes: [], edges: [] } })
    expect(useDiagrams.getState().id).toBe('pay-components')
  })
})
