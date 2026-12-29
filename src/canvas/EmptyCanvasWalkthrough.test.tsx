import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// Before anything that imports React (state/diagrams.ts does): the mock of React below is made from the harness.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { putTipsAway } from '../io/tips.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { WalkthroughBar } from '../panels/WalkthroughBar.tsx'
import { startWalkthrough } from '../panels/walkthroughOffer.ts'
import { model } from '../testing/fixtures.ts'
import { translate } from '../i18n/catalog.ts'

// Static rendering needs the active step synchronously.
vi.mock('../panels/lazyPart.ts', async () => {
  const { WalkthroughStep: step } = await import('../panels/WalkthroughStep.tsx')
  return { lazyPart: () => step }
})
vi.mock('react/jsx-dev-runtime', { spy: true })
// Both are drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
// The hooks read the slots of whichever harness is drawing: the first screen with the bar above it, or the bar alone.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => drawing.panel.slots()),
}))
vi.mock('../io/tips.ts', () => ({ putTipsAway: vi.fn() }))
// Adding a block from the first screen asks the canvas where its middle is: nothing here has one, so the positions are returned as given.
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useReactFlow: () => ({ screenToFlowPosition: (point: { x: number; y: number }) => point, flowToScreenPosition: (point: { x: number; y: number }) => point }),
}))

import { EmptyCanvas } from './EmptyCanvas.tsx'

const drawing: { panel: ReturnType<typeof panelTest> } = { panel: undefined as unknown as ReturnType<typeof panelTest> }
/** The first screen with the bar above it, as the app draws both on a blank canvas (App.tsx). */
const firstScreen = panelTest(() => renderToStaticMarkup(<><WalkthroughBar /><EmptyCanvas /></>))
/** The bar alone: once the sample is open, the app no longer draws the first screen, and the bar's step has more hooks than its offer. */
const barAlone = panelTest(() => renderToStaticMarkup(<WalkthroughBar />))
const drawBar = (): string => {
  drawing.panel = barAlone
  try {
    return barAlone.draw()
  } finally {
    drawing.panel = firstScreen
  }
}
/** What is drawn, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')

/** A browser that keeps what it is given. */
function keptStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** A browser that keeps nothing it is given, as one set to block what sites keep does. */
function noStorage(): StorageLike {
  return {
    getItem: () => null,
    setItem: () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
    removeItem: () => undefined,
  }
}

beforeEach(() => {
  drawing.panel = firstScreen
  firstScreen.reset()
  barAlone.reset()
  vi.mocked(putTipsAway).mockClear()
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(keptStorage())
  useWalkthrough.setState({ quickReviewId: null, at: null, sampleId: null, sampleRefused: false, askedFor: false, openedSample: null })
  useUi.setState({ tips: false, presenting: null, panelOpen: true, tab: 'review', quickAdd: null, describing: false, importing: false })
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => {
    run(0)
    return 0
  })
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, getElementById: () => null, querySelector: vi.fn(() => null), documentElement: { style: { setProperty: vi.fn() } } }))
})

afterEach(() => {
  firstScreen.dispose()
  barAlone.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// The first screen of a blank canvas, with the bar of the walkthrough above it.
describe('the walkthrough’s offer on the first screen', () => {
  it('stands in the first screen’s group once on a first visit, and not in the bar', () => {
    useUi.setState({ tips: true })

    const said = words(firstScreen.draw())

    expect(said.match(/Take the walkthrough/g)).toHaveLength(1)
    expect(said.match(/New to Sruja\?/g)).toHaveLength(1)
    expect(said).toContain('Orders example')
    expect(said).not.toContain('Not now')
  })

  it('is put away for good when a diagram of the person’s own is started from the first screen', () => {
    useUi.setState({ tips: true })
    firstScreen.draw()
    firstScreen.click('Add a block')
    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)
    expect(useUi.getState().quickAdd?.sketch).toBe(true)
    expect(useUi.getState().quickAdd?.fromEmptyCanvas).toBe(true)

    useUi.setState({ tips: true, quickAdd: null })
    firstScreen.draw()
    firstScreen.click('Describe your system')
    expect(useUi.getState().describing).toBe(true)
    expect(useUi.getState().tips).toBe(false)

    useUi.setState({ tips: true, describing: false })
    firstScreen.draw()
    firstScreen.click('Import existing system')
    expect(useUi.getState().importing).toBe(true)
    expect(useUi.getState().tips).toBe(false)
    expect(putTipsAway).toHaveBeenCalledTimes(3)
  })

  // Where the browser keeps nothing, the app cannot open the sample: the bar says so, once, and the unguided sample stays.
  it('is said by the bar alone where the sample could not be opened, keeping the unguided sample on the first screen', async () => {
    useDiagramStorage(noStorage())
    useUi.setState({ tips: true })
    firstScreen.draw()
    firstScreen.click('Take the walkthrough')
    await vi.waitFor(() => expect(useWalkthrough.getState().sampleRefused).toBe(true))

    const said = words(firstScreen.draw())
    expect(said).toContain(translate('en', 'walkthrough.refused'))
    expect(said.match(/Take the walkthrough/g)).toHaveLength(1)
    expect(said).toContain('Not now')
    expect(said).toContain('Orders example')
    expect(useWalkthrough.getState().at).toBeNull()
  })

  it('runs the walkthrough from the first screen, and the bar takes over', async () => {
    useUi.setState({ tips: true })
    firstScreen.draw()
    firstScreen.click('Take the walkthrough')
    await vi.waitFor(() => expect(useWalkthrough.getState().at).toBe(0))

    expect(useDiagrams.getState().name).toBe('Orders system example')
    expect(useUi.getState().tab).toBe('review')
    expect(drawBar()).toContain('Step 1 of 3')
  })

  // The refusal is the bar's to explain until Not now: starting a diagram beside it takes nothing away, even when that is cancelled.
  it('keeps the bar’s refusal on show when a diagram of the person’s own is started from the first screen, and then cancelled', async () => {
    useDiagramStorage(noStorage())
    useUi.setState({ tips: true })
    firstScreen.draw()
    firstScreen.click('Take the walkthrough')
    await vi.waitFor(() => expect(useWalkthrough.getState().sampleRefused).toBe(true))

    firstScreen.click('Add a block')
    expect(useUi.getState().quickAdd?.sketch).toBe(true)
    expect(putTipsAway).not.toHaveBeenCalled()
    expect(useWalkthrough.getState().sampleRefused).toBe(true)
    expect(words(firstScreen.draw())).toContain(translate('en', 'walkthrough.refused'))
  })

  // The first screen's guided button is gone once the bar says the refusal, so the keys go on from the bar's own button.
  it('moves the keys to the bar’s own button when the first screen’s guided button is refused', async () => {
    const focus = vi.fn()
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.walkthrough__action' ? ({ focus } as unknown as Element) : null))
    useDiagramStorage(noStorage())
    useUi.setState({ tips: true })
    firstScreen.draw()
    firstScreen.click('Take the walkthrough')
    await vi.waitFor(() => expect(useWalkthrough.getState().sampleRefused).toBe(true))

    await vi.waitFor(() => expect(focus).toHaveBeenCalledOnce())
  })

  it('shows no guided button, and ends nothing, on a blank diagram while the walkthrough runs elsewhere', async () => {
    useUi.setState({ tips: true })
    await startWalkthrough()
    await vi.waitFor(() => expect(useWalkthrough.getState().at).toBe(0))

    await useDiagram.getState().open(model([]))
    expect(words(firstScreen.draw())).not.toContain('Take the walkthrough')

    firstScreen.click('Add a block')
    expect(useUi.getState().quickAdd?.sketch).toBe(true)
    expect(useWalkthrough.getState().at).toBe(0)
    expect(putTipsAway).not.toHaveBeenCalled()
  })
})
