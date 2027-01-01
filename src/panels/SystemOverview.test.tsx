import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import overviewCss from './overview.css?raw'
import { SystemOverview } from './SystemOverview.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const diagram = (
  id: string,
  name: string,
  drawing: ReturnType<typeof model>,
  parent: { diagramId: string; blockId: string } | null,
  level?: 'system-context' | 'containers' | 'components',
) => ({ id, name, model: level === undefined ? drawing : { ...drawing, level }, viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: 's1', parent })

/** The payments system: an authored context, its containers, and the parts of one service. */
function paymentsSaved(levelOfTop: 'system-context' | undefined, words?: { purpose?: string; journeys?: { diagram: string; flow: string }[] }): Saved {
  const topDrawing = model(
    [
      named('shopper', 'user', 'Shopper'),
      named('store', 'externalSystem', 'Merchant store'),
      named('platform', 'softwareSystem', 'Payments platform'),
      named('network', 'externalSystem', 'Card network'),
    ],
    [
      { id: 'e1', from: 'shopper', to: 'store', props: { interaction: 'uses' } },
      { id: 'e2', from: 'store', to: 'platform', props: {} },
      { id: 'e3', from: 'platform', to: 'network', props: { interaction: 'sends' } },
    ],
  )
  topDrawing.flows = [{ id: 'flow-tap', name: 'A tap to a confirmation email', steps: [{ id: 's1', type: 'intro', caption: 'Someone taps pay.' }, { id: 's2', type: 'conclusion', caption: 'Paid; the receipt follows.' }] }]
  if (words !== undefined) topDrawing.overview = words
  const containers = model([named('svc', 'service', 'Payment service')])
  const components = model([{ ...named('chargeApi', 'service', 'Charge API'), opens: 'pay-psp' }])
  const adapter = model([named('call', 'service', 'Adapter')])
  return {
    version: 3,
    systems: { s1: { id: 's1', name: 'Payments platform', rootDiagramId: 'pay-top', createdAt: '', updatedAt: '' } },
    open: 'pay-components',
    prefs: {},
    diagrams: [
      diagram('pay-top', 'Payments platform', topDrawing, null, levelOfTop),
      diagram('pay-containers', 'Payments platform, the containers', containers, { diagramId: 'pay-top', blockId: 'platform' }, 'containers'),
      diagram('pay-components', 'Payment service, inside', components, { diagramId: 'pay-containers', blockId: 'svc' }, 'components'),
      diagram('pay-psp', 'Card network adapter, inside', adapter, { diagramId: 'pay-components', blockId: 'chargeApi' }, 'components'),
    ],
  }
}

describe('the system overview page', () => {
  let storage: StorageLike
  let saved: Saved

  const openOn = (id: string): void => {
    const on = saved.diagrams.find((one) => one.id === id)!
    useDiagram.setState({ model: on.model })
    useDiagrams.setState({ id: on.id, name: on.name, viewport: DEFAULT_VIEWPORT, listing: saved.diagrams.map(({ id: listed, name, savedAt }) => ({ id: listed, name, savedAt })) })
    useUi.setState({ overview: true })
  }

  beforeEach(() => {
    storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    saved = paymentsSaved('system-context')
    saveSaved(saved, storage)
    useUi.setState({ overview: false, viewOnly: false })
  })

  it('opens on the whole page: the system, its purpose, and the tabs of everything else', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('Payments platform')
    expect(shown).toContain('What this system is for is not written down yet.')
    expect(shown).toContain('Resume diagram')
    expect(shown).toContain('Payment service, inside')
    expect(shown).toContain('Write what it is for')
    // Five parts of the overview, named plainly; the first stands open.
    for (const tab of ['home', 'journeys', 'diagrams', 'ownership', 'review']) expect(shown).toContain(`overview-tab-${tab}`)
    expect(shown).toMatch(/id="overview-tab-home" aria-selected="true"/)
    // The first tab answers the three questions without a fold: the context, the key journeys.
    expect(shown).toContain('System context')
    expect(shown).toContain('C4 · level 1, as drawn')
    expect(shown).toContain('>From the system context diagram</span>')
    expect(shown).toContain("Merchant store")
    expect(shown).toContain('Key journeys')
    expect(shown).toContain('A tap to a confirmation email')
    // The other tabs hold their bodies until they are asked for.
    expect(shown).not.toContain('Show the parts of')
    expect(shown).not.toContain('no owner recorded')
  })

  it('says what each diagram row counts: the blocks inside it, and its open questions', () => {
    openOn('pay-components')
    useUi.setState({ overviewTab: 'diagrams' })
    try {
      const shown = renderToStaticMarkup(<SystemOverview />)

      // The count names what is counted — the blocks drawn inside each diagram — and not "parts",
      // which could be read as the parent's or the child's. Where the diagram asks questions, the
      // count says so beside the blocks.
      expect(shown).toContain('blocks inside')
      expect(shown).toContain('1 block inside')
      expect(shown).not.toMatch(/\d+ parts? ·/)
    } finally {
      useUi.setState({ overviewTab: 'home' })
    }
  })

  it('says where the key journeys of the first tab come from, in each state of the recording', () => {
    // Recorded scenarios and no choice of any: the subtitle says the journeys stand in their
    // drawing order, and the cards say nothing of a choice.
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('Key journeys')
    expect(shown).toContain('first of the recordings, in drawing order')
    expect(shown).not.toContain('as chosen')

    // Nothing recorded anywhere in the system: the subtitle says so; what stands instead is
    // traced from the drawing, and each card of it says that for itself.
    saved = {
      version: 3,
      systems: { s1: { id: 's1', name: 'Bare system', rootDiagramId: 'bare', createdAt: '', updatedAt: '' } },
      open: 'bare',
      prefs: {},
      diagrams: [diagram('bare', 'Bare system', model([named('shopper', 'user', 'Shopper')]), null, 'system-context')],
    }
    saveSaved(saved, storage)
    openOn('bare')
    const empty = renderToStaticMarkup(<SystemOverview />)
    expect(empty).toContain('none recorded')
  })

  it('does not say "none recorded" beside journeys that are traced from the drawing', () => {
    // Connections are drawn but no flow is recorded: the ways through are traced, so the heading says both.
    saved = paymentsSaved('system-context')
    const top = saved.diagrams.find((one) => one.id === 'pay-top')!
    top.model = { ...top.model, flows: [] }
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('>traced, none recorded</span>')
    expect(shown).not.toContain('>none recorded</span>')
  })

  describe('traced paths against recorded flows', () => {
    /** A one-diagram system with its people and joins drawn and no flow recorded. */
    const drawnWithoutFlows = (people: string[], joins: readonly (readonly [string, string])[], owner: Pick<Saved, 'systems'> & { systemId: string }): Saved => ({
      version: 3,
      systems: owner.systems,
      open: 'top',
      prefs: {},
      diagrams: [
        {
          ...diagram(
            'top',
            'Shop platform',
            model(
              [named('platform', 'softwareSystem', 'Shop platform'), ...people.map((id) => named(id, 'user', id))],
              joins.map(([from, to], index) => edge(from, to, { interaction: 'uses' }, `join-${index}`)),
            ),
            null,
            'system-context',
          ),
          systemId: owner.systemId,
        },
      ],
    })
    const shopSystem = { systemId: 's1', systems: { s1: { id: 's1', name: 'Shop platform', rootDiagramId: 'top', createdAt: '', updatedAt: '' } } }

    it.each([
      ['no', [], 'none recorded', null, null],
      ['one', [['shopper', 'platform']], 'traced, none recorded', '1 traced', '1'],
      ['several', [['shopper', 'platform'], ['admin', 'platform']], 'traced, none recorded', '2 traced', '2'],
    ] as const)('with %s traced paths, names the heading and the count as traced', (_, joins, heading, count, short) => {
      saved = drawnWithoutFlows(['shopper', 'admin'], [...joins], shopSystem)
      saveSaved(saved, storage)
      openOn('top')
      const shown = renderToStaticMarkup(<SystemOverview />)
      expect(shown).toContain(`>${heading}</span>`)
      if (count === null || short === null) {
        expect(shown).not.toContain('ovpage__tab-count')
      } else {
        // The count is visible text, so the tab's accessible name reads it too; the short count beside it is
        // for a phone's eyes alone.
        expect(shown).toMatch(new RegExp(`id="overview-tab-journeys" aria-label="Journeys ${count}"[^>]*>Journeys<span class="ovpage__tab-count"><span class="ovpage__tab-count-words">${count}</span><span class="ovpage__tab-count-short" aria-hidden="true">${short}</span></span></button>`))
      }
    })

    it('reads a local-only drawing, with no saved system, the same way', () => {
      saved = drawnWithoutFlows(['shopper'], [['shopper', 'platform']], { systemId: '', systems: {} })
      saveSaved(saved, storage)
      openOn('top')
      const shown = renderToStaticMarkup(<SystemOverview />)
      expect(shown).toContain('>traced, none recorded</span>')
      expect(shown).toContain('>1 traced</span>')
    })

    it('reads an imported drawing with no C4 level the same way', () => {
      saved = drawnWithoutFlows(['shopper', 'admin'], [['shopper', 'platform'], ['admin', 'platform']], shopSystem)
      saved.diagrams[0]!.model = { ...saved.diagrams[0]!.model, level: undefined }
      saveSaved(saved, storage)
      openOn('top')
      const shown = renderToStaticMarkup(<SystemOverview />)
      expect(shown).toContain('>traced, none recorded</span>')
      expect(shown).toContain('>2 traced</span>')
    })
  })

  describe('recorded journeys against a chosen subset', () => {
    /** The payments system with two recorded flows; the first is chosen when `chosen` is set. */
    const withTwoFlows = (chosen: boolean): void => {
      saved = paymentsSaved('system-context', chosen ? { journeys: [{ diagram: 'pay-top', flow: 'flow-tap' }] } : undefined)
      const top = saved.diagrams.find((one) => one.id === 'pay-top')!
      top.model = {
        ...top.model,
        flows: [...(top.model.flows ?? []), { id: 'flow-refund', name: 'A refund to the card', steps: [{ id: 's1', type: 'intro', caption: 'A refund is asked.' }] }],
      }
      saveSaved(saved, storage)
      openOn('pay-components')
    }

    it('counts every recorded journey when none is chosen', () => {
      withTwoFlows(false)
      const shown = renderToStaticMarkup(<SystemOverview />)
      expect(shown).toContain('>2 recorded</span>')
    })

    it('counts a chosen subset against every recorded journey, so one of two is not read as one recorded', () => {
      withTwoFlows(true)
      const shown = renderToStaticMarkup(<SystemOverview />)
      expect(shown).toContain('>1 of 2 recorded</span>')
      expect(shown).not.toContain('>1 recorded</span>')
    })

    // On a phone the words of the count ("3 recorded") widened the tab until Ownership hid behind the scroll
    // hint. The number alone keeps every tab in the row; the words stay as the tab's accessible name.
    it('carries a short count beside the words, for a phone', () => {
      withTwoFlows(false)
      expect(renderToStaticMarkup(<SystemOverview />)).toContain('<span class="ovpage__tab-count-words">2 recorded</span><span class="ovpage__tab-count-short" aria-hidden="true">2</span>')
      withTwoFlows(true)
      expect(renderToStaticMarkup(<SystemOverview />)).toContain('<span class="ovpage__tab-count-words">1 of 2 recorded</span><span class="ovpage__tab-count-short" aria-hidden="true">1/2</span>')
    })

    it('shows the short count alone on a phone, and the words everywhere else', () => {
      expect(overviewCss).toMatch(/\.ovpage__tab-count-short\s*\{\s*display:\s*none/)
      expect(overviewCss).toMatch(/@media \(width < 600px\)\s*\{[^}]*\.ovpage__tab-count-words\s*\{\s*display:\s*none/s)
    })
  })

  it('is the one main landmark of the page while it is open, with a system to show or without one', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown.match(/<main\b/g)).toHaveLength(1)
    expect(shown).toMatch(/^<main [^>]*aria-label="System overview"/)

    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(fakeStorage())
    const empty = renderToStaticMarkup(<SystemOverview />)
    expect(empty).toContain('Open a diagram, and the system it belongs to is read here')
    expect(empty.match(/<main\b/g)).toHaveLength(1)
  })

  it('says a context is derived when no level 1 is drawn', () => {
    saved = paymentsSaved(undefined)
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('derived from the diagrams, no level 1 drawn')
    expect(shown).toContain('>Inferred from the other diagrams</span>')
    expect(shown).toContain('Shopper')
    expect(shown).toContain('Card network')
  })

  it('leads with the written purpose and says the journeys were chosen', () => {
    saved = paymentsSaved('system-context', { purpose: 'Moves money between people and shops.', journeys: [{ diagram: 'pay-top', flow: 'flow-tap' }] })
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('Moves money between people and shops.')
    expect(shown).not.toContain('not written down yet')
    expect(shown).toContain('as chosen')
    expect(shown).toContain('A tap to a confirmation email')
  })

  it('puts the writing in a sheet of its own, behind one quiet ask that view-only mode keeps', () => {
    saved = paymentsSaved('system-context', { purpose: 'Moves money.' })
    saveSaved(saved, storage)
    openOn('pay-components')
    const reading = renderToStaticMarkup(<SystemOverview />)
    expect(reading).toContain('Improve this')
    expect(reading).not.toContain('The system&#x27;s purpose, in a sentence')

    useUi.setState({ viewOnly: true })
    const viewing = renderToStaticMarkup(<SystemOverview />)
    expect(viewing).toContain('Moves money.')
    expect(viewing).toContain('Improve this')
  })

  it('offers to write a missing purpose in view-only mode, which is how a phone starts', () => {
    useUi.setState({ viewOnly: true })
    openOn('pay-components')
    expect(renderToStaticMarkup(<SystemOverview />)).toMatch(/<button[^>]*class="ovpage__improve"[^>]*>.*?Write what it is for<\/button>/)
  })

  it('keeps the tabs on one row that scrolls sideways, at every width', () => {
    const rules = [...overviewCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => /\.ovpage__tabs\s*$/.test(selector!)).map(([, , body]) => body!)
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.join()).not.toMatch(/flex-wrap:\s*wrap|flex-flow:[^;]*\bwrap\b/)
    expect(rules.join()).toMatch(/overflow-x:\s*auto/)
  })

  it('wraps the overview tab bar with fade and chevron scroll hints for overflowing mobile tabs', () => {
    openOn('pay-components')
    const html = renderToStaticMarkup(<SystemOverview />)
    expect(html).toContain('class="ovpage__tabs-wrap"')
    expect(html).toContain('class="ovpage__tabs-hint"')
    expect(overviewCss).toContain('.ovpage__tabs-wrap.is-more-right::after')
    expect(overviewCss).toContain('.ovpage__tabs-wrap.is-more-right .ovpage__tabs-hint')
    expect(overviewCss).toContain('.ovpage__tabs-wrap.is-more-left::before')
  })

  it('names the way back for what it does, in both modes: the return it makes, never the edit the bar\u2019s own button starts', () => {
    saved = paymentsSaved('system-context', { purpose: 'Moves money.' })
    saveSaved(saved, storage)
    openOn('pay-components')
    const editing = renderToStaticMarkup(<SystemOverview />)
    expect(editing).toContain('Resume diagram')
    expect(editing).not.toContain('Edit diagram')
    expect(editing).not.toContain('Back to the diagram')

    useUi.setState({ viewOnly: true })
    // The page's button only returns to the drawing, whatever the mode. It must not carry the name the bar gives
    // the one button that does start editing, nor the one that stops it.
    const viewing = renderToStaticMarkup(<SystemOverview />)
    expect(viewing).toContain('Resume diagram')
    expect(viewing).not.toContain('Edit diagram')
    expect(viewing).not.toContain('Back to the diagram')
  })

  it.each([
    ['Payments platform', false],
    ['Payments platform overview', false],
    ['Payment service, inside', true],
  ])('returning to "%s": shows the diagram name only when it differs from the heading, and always keeps it in the accessible name', (name, isShown) => {
    openOn('pay-top')
    useDiagrams.setState({ name })
    const button = renderToStaticMarkup(<SystemOverview />).match(/<button[^>]*class="ovpage__switch"[^>]*>.*?<\/button>/)![0]
    expect(button).toContain(`aria-label="Resume diagram ${name}"`)
    expect(button.includes(`<strong>${name}</strong>`)).toBe(isShown)
  })

  it('reads an empty drawing honestly', () => {
    saved = {
      version: 3,
      systems: {},
      open: 'blank',
      prefs: {},
      diagrams: [diagram('blank', 'Untitled', model([]), null)],
    }
    saveSaved(saved, storage)
    openOn('blank')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('Nothing is drawn yet.')
    expect(shown).toContain('Untitled')
  })
})
