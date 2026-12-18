import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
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

describe('the system overview', () => {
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
    useUi.setState({ overview: false })
  })

  it('is nothing when it is closed', () => {
    expect(renderToStaticMarkup(<SystemOverview />)).toBe('')
  })

  it('names the system and every diagram from the top down, wherever it was opened from', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('System overview')
    expect(shown).toContain('· 4 diagrams ·')
    expect(shown).toContain('Payments platform, the containers')
    expect(shown).toContain('Card network adapter, inside')
    expect(shown).toContain('on screen')
    expect(shown).toContain('System context')
    expect(shown).toContain('Containers')
    expect(shown).toContain('Components')
  })

  it('draws the authored context, and says so', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('From the system context drawn at level 1.')
    expect(shown).toContain("Merchant store")
    expect(shown).not.toContain('No system context is drawn.')
  })

  it('lists the people and the outside systems as ways in, and keeps the parts of a diagram one ask away', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('People and their apps')
    expect(shown).toContain('Outside systems')
    // The parts sit behind a fold that says what it opens, so the row stays short until they are wanted.
    expect(shown).toContain('Show the parts of &quot;Payment service, inside&quot;')
  })

  it('says a context is derived when no level 1 is drawn', () => {
    saved = paymentsSaved(undefined)
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('No system context is drawn.')
    expect(shown).toContain('Shopper')
    expect(shown).toContain('Card network')
  })

  it('says the purpose is unknown when nothing was written, however much the drawing says', () => {
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('The purpose is not written down yet.')
    // A note drawn on the canvas is words beside a drawing, never the system's mission.
    expect(shown).not.toContain('What it is for — ')
    expect(shown).toContain('Who it is for, as the context draws them: Shopper.')
  })

  it('leads with the written purpose and the chosen journeys, told in their own words', () => {
    saved = paymentsSaved('system-context', { purpose: 'Moves money between people and shops.', journeys: [{ diagram: 'pay-top', flow: 'flow-tap' }] })
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('Moves money between people and shops.')
    expect(shown).toContain('How it works, for the people who use it')
    expect(shown).toContain('A tap to a confirmation email')
    expect(shown).toContain('2 steps')
    expect(shown).toContain('Paid; the receipt follows.')
    expect(shown).not.toContain('in drawing order')
  })

  it('falls back to recorded order under a neutral telling when nothing was chosen', () => {
    saved = paymentsSaved('system-context')
    saveSaved(saved, storage)
    openOn('pay-components')
    const shown = renderToStaticMarkup(<SystemOverview />)
    expect(shown).toContain('How it works')
    expect(shown).toContain('A tap to a confirmation email')
    expect(shown).toContain('in drawing order')
  })

  it('lets a maintainer write the words while editing, and only reads them in view-friendly mode', () => {
    saved = paymentsSaved('system-context', { purpose: 'Moves money.' })
    saveSaved(saved, storage)
    openOn('pay-components')
    const editing = renderToStaticMarkup(<SystemOverview />)
    expect(editing).toContain('The system&#x27;s purpose, in a sentence')
    expect(editing).toContain('Journeys chosen to stand for the outcomes')

    useUi.setState({ viewOnly: true })
    const viewing = renderToStaticMarkup(<SystemOverview />)
    expect(viewing).toContain('Moves money.')
    expect(viewing).not.toContain('The system&#x27;s purpose, in a sentence')
    expect(viewing).not.toContain("Journeys chosen to stand for the outcomes")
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
