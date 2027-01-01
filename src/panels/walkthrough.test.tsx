import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// Before anything that imports React (state/diagrams.ts does): the mock of React below is made from the harness.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { exampleModel } from '../io/example.ts'
import { putTipsAway } from '../io/tips.ts'
import type { StorageLike } from '../io/storage.ts'
import { translate, type Translate, installCatalog } from '../i18n/catalog.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { core } from '../packs/core/manifest.ts'
import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { openExampleLink } from '../state/examples.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { WALKTHROUGH_STAGES, useWalkthrough } from '../state/walkthrough.ts'
import { model, node } from '../testing/fixtures.ts'
import { openFindingProperties } from './reviewFocus.ts'
import { tipsFor } from './tips.ts'
import { WalkthroughBar } from './WalkthroughBar.tsx'
import { showWalkthroughQuestion, showWalkthroughTimeoutField, walkthroughConnection, walkthroughQuestion, walkthroughStage, walkthroughWords } from './walkthrough.ts'
import { startWalkthrough } from './walkthroughOffer.ts'

/** The words in English, as the bar says them on an English screen. */
const en: Translate = (key, values) => translate('en', key, values)

// Static rendering needs the active step synchronously.
vi.mock('./lazyPart.ts', async () => {
  const { WalkthroughStep: step } = await import('./WalkthroughStep.tsx')
  return { lazyPart: () => step }
})
vi.mock('react/jsx-dev-runtime', { spy: true })
// The bar is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
}))
vi.mock('../io/tips.ts', () => ({ putTipsAway: vi.fn() }))

const panel = panelTest(() => renderToStaticMarkup(<WalkthroughBar />))
/** What the bar says, without its markup. */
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

/** The sample the walkthrough opens, and what it asks. */
const sample = exampleModel([core])
const asked = runRules(sample, [core])
/** The connection the walkthrough is about, and its card as the review knows it. */
const connection = walkthroughConnection(sample)
const card = connection === null ? null : walkthroughQuestion(asked, connection)
const connectionName = 'Notification service → Email provider'
/** The short landscape screen of a phone, as state/layout.ts asks the window for it. Written here by hand, as there it is not exported; the first assertion of the test that uses it goes red if the two drift apart. */
const LANDSCAPE_REVIEW = '(max-width: 899px) and (max-height: 499px) and (orientation: landscape) and (any-pointer: coarse)'

/** Takes the offer as the first screen's button does: the walkthrough opens the sample and stands at its first step. */
async function taken() {
  useUi.setState({ tips: true })
  await startWalkthrough()
  await vi.waitFor(() => expect(useWalkthrough.getState().at).toBe(0))
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  useLocale.setState({ locale: 'en' })
  vi.mocked(putTipsAway).mockClear()
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(keptStorage())
  useWalkthrough.setState({ quickReviewId: null, at: null, sampleId: null, sampleRefused: false, askedFor: false, openedSample: null })
  useUi.setState({ tips: false, presenting: null, panelOpen: true, tab: 'review', reviewField: undefined, selected: { nodes: [], edges: [] }, reviewFocus: null, viewOnly: false, morePage: null })
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => {
    run(0)
    return 0
  })
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, getElementById: () => null, querySelector: vi.fn(() => null), documentElement: { style: { setProperty: vi.fn() } } }))
  panel.draw()
})

afterEach(() => {
  panel.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the homepage example', () => {
  it('selects the save call, resolves its real question and follows undo', async () => {
    await openExampleLink({ id: 'shared-document', present: false, review: true })
    expect(useUi.getState().selected.edges).toEqual(['save-edit'])
    expect(panel.draw()).toContain('Set a 1.5 s timeout')
    panel.click('Set a 1.5 s timeout')
    expect(useDiagram.getState().model.edges.find(edge => edge.id === 'save-edit')?.props.timeoutMs).toBe(1500)
    expect(panel.draw()).toContain('Timeout question resolved')
    useDiagram.getState().undo()
    expect(panel.draw()).toContain('Set a 1.5 s timeout')
    useDiagrams.setState({ id: 'another' })
    expect(panel.draw()).not.toContain('Set a 1.5 s timeout')
  })
})

describe('what the walkthrough is about, in the sample', () => {
  it('is the connection from Notification service to Email provider, and the card of the question about it', () => {
    expect(connection).toBe('e6')
    const [question] = mergeFindings(asked.filter((finding) => finding.targetId === 'e6'))
    expect(question).toBeDefined()
    expect(card).toBe(presentationKey(question!))
    expect(question!.question).toBe('What happens when the downstream hangs?')
  })

  it('is at its question step until the connection is selected, at properties then, at the timeout once Properties is on show, and done once the call has a timeout', () => {
    expect(walkthroughStage(sample, { nodes: [], edges: [] }, 'review', 'e6')).toBe('question')
    expect(walkthroughStage(sample, { nodes: [], edges: ['e6'] }, 'review', 'e6')).toBe('properties')
    expect(walkthroughStage(sample, { nodes: [], edges: ['e6'] }, 'properties', 'e6')).toBe('timeout')

    const fixed = { ...sample, edges: sample.edges.map((edge) => (edge.id === 'e6' ? { ...edge, props: { ...edge.props, timeoutMs: 1500 } } : edge)) }
    expect(walkthroughStage(fixed, { nodes: [], edges: [] }, 'review', 'e6')).toBe('done')
  })

  // The stage reads the diagram, not the review: putting the question aside only takes it off the list, so it settles nothing.
  it('is not done while the question is only put aside', () => {
    expect(walkthroughStage(sample, { nodes: [], edges: ['e6'] }, 'properties', 'e6')).toBe('timeout')
  })

  it('says what to do at each step, naming the connection as the card does', () => {
    expect(walkthroughWords(en, 'question', connectionName, 9)).toBe(`In Review, find the question about ${connectionName} and press its card: that selects the connection on the canvas.`)
    expect(walkthroughWords(en, 'properties', connectionName, 9)).toBe(`Press "Open the properties of ${connectionName}" on the card. Show the question brings the card back.`)
    expect(walkthroughWords(en, 'timeout', connectionName, 9)).toBe('Set Timeout (ms) to 1500. The question leaves the review once the call has a timeout.')
    expect(walkthroughWords(en, 'done', connectionName, 8)).toBe('The question is gone: the call has a timeout now. That is a review: a question, the connection it is about, a change, and the result. 8 questions remain in the sample.')
    expect(walkthroughWords(en, 'done', connectionName, 1)).toContain('1 question remains in the sample')
  })
})

describe('the walkthrough in the language of the screen', () => {
  const es: Translate = (key, values) => translate('es', key, values)

  it('says its offer, its buttons and its steps in Spanish, with the one and the many told apart', async () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    await openSample()
    useUi.setState({ tips: true })

    const offered = words(panel.draw())
    expect(offered).toContain(esMessages['walkthrough.take'])
    expect(offered).toContain(esMessages['walkthrough.notNow'])
    expect(offered).not.toContain('Take the walkthrough')

    expect(walkthroughWords(es, 'done', connectionName, 1)).toBe(`${esMessages['walkthrough.words.done']} ${translate('es', 'walkthrough.words.remaining', { count: 1 })}`)
    expect(walkthroughWords(es, 'done', connectionName, 1)).not.toContain('#')

    await taken()
    expect(words(panel.draw())).toContain(translate('es', 'walkthrough.step', { step: 1, total: 3 }))
    expect(words(panel.draw())).toContain(esMessages['walkthrough.showQuestion'])
  })
})

/** The sample open as the app opens it: loaded as a sample, so the walkthrough's bar knows it by its id. */
async function openSample(): Promise<void> {
  await useDiagram.getState().open(sample)
  useWalkthrough.getState().noteSample(useDiagrams.getState().id)
}

describe('the offer of the walkthrough', () => {
  // The first screen carries the offer itself (canvas/EmptyCanvas.tsx); the bar offers over a sample, told by its id.
  it('is shown on a first visit over the sample, and opens nothing until it is chosen', async () => {
    await openSample()
    useUi.setState({ tips: true })

    const said = words(panel.draw())

    expect(said).toContain('Take the walkthrough')
    expect(said).toContain('Not now')
    expect(useDiagrams.getState().listing).toEqual([])
    expect(useWalkthrough.getState().at).toBeNull()
  })

  it('stays off an empty canvas and is primary over the sample', async () => {
    useUi.setState({ tips: true })
    expect(panel.draw()).toBe('')

    await openSample()
    expect(panel.draw()).toContain('class="button button--primary walkthrough__action"')
  })

  it('shows the walkthrough on a blank canvas when explicitly requested from More', () => {
    useUi.setState({ tips: true })
    useWalkthrough.getState().ask()
    expect(panel.draw()).toContain('Take the walkthrough')
  })

  it('is not shown over a diagram of the person’s own, even on a first visit, whatever way its first block arrived', async () => {
    useUi.setState({ tips: true })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    expect(panel.draw()).toBe('')
  })

  // The bar tells the sample by the diagram opened as one, never by reading names: the sample's own drawing, merely opened, is the person's.
  it('is not shown over the sample’s drawing opened as a diagram of the person’s own, even with the sample’s names in it', async () => {
    useUi.setState({ tips: true })
    await useDiagram.getState().open(sample)
    expect(panel.draw()).toBe('')

    useWalkthrough.getState().noteSample(useDiagrams.getState().id)
    expect(words(panel.draw())).toContain('Take the walkthrough')
  })

  it('offers again over a diagram of the person’s own when asked for from More, until Not now', async () => {
    useUi.setState({ tips: true })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    expect(panel.draw()).toBe('')

    useWalkthrough.getState().ask()
    const said = words(panel.draw())
    expect(said).toContain('Take the walkthrough')
    expect(said).toContain('Not now')

    panel.click('Not now')
    expect(panel.draw()).toBe('')
    expect(useWalkthrough.getState().askedFor).toBe(false)
  })

  // The homepage's one-change prompt has the bar while its diagram is on screen (#1273). Asked for by name, the offer takes
  // its place: one bar, the one asked for.
  it('takes the place of the homepage’s one-change prompt over its example when asked for from More', async () => {
    await openExampleLink({ id: 'shared-document', present: false, review: true })
    expect(panel.draw()).toContain('Set a 1.5 s timeout')

    useUi.setState({ tips: true })
    useWalkthrough.getState().ask()

    const said = words(panel.draw())
    expect(said).toContain('Take the walkthrough')
    expect(said).toContain('Not now')
    expect(said).not.toContain('Set a 1.5 s timeout')
    expect(useWalkthrough.getState().quickReviewId).toBeNull()
  })

  // The prompt says nothing once its connection is gone, but it still held the bar: the offer asked for is shown all the same.
  it('is offered over the homepage’s example once its connection is gone, when asked for from More', async () => {
    await openExampleLink({ id: 'shared-document', present: false, review: true })
    useDiagram.getState().removeElements([], ['save-edit'])
    expect(panel.draw()).toBe('')

    useUi.setState({ tips: true })
    useWalkthrough.getState().ask()

    expect(words(panel.draw())).toContain('Take the walkthrough')
  })

  // A short screen in landscape with a finger keeps its room for the drawing: an offer nobody asked for stays off it. What
  // was asked for by name is wanted, as a running step is, and stands there.
  it('stays off a short touch screen over the sample, but stands there once asked for from More', async () => {
    await openSample()
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === LANDSCAPE_REVIEW, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    // The harness keeps each hook's first value for the whole test, and the window is asked on the first draw, which was before the stub.
    panel.reset()

    useUi.setState({ tips: true })
    expect(panel.draw()).toBe('')

    useWalkthrough.getState().ask()
    expect(words(panel.draw())).toContain('Take the walkthrough')
  })

  it('is not shown on a returning visit, nor while a talk is on', async () => {
    await openSample()
    expect(panel.draw()).toBe('')

    useUi.setState({ tips: true, presenting: { flowId: 'order', index: 0, away: null } })
    expect(panel.draw()).toBe('')
  })

  it('goes for good with Not now: kept in the browser, and off the canvas', async () => {
    await openSample()
    useUi.setState({ tips: true })
    panel.draw()

    panel.click('Not now')

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)
    expect(panel.draw()).toBe('')
  })
})

describe('the walkthrough, chosen', () => {
  it('opens the sample as a diagram of its own, on its review, leaving what was there kept', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [{ id: 'd1', name: 'Mine', savedAt: 1 }] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ panelOpen: false, tab: 'flows' })

    await taken()

    expect(useDiagrams.getState().name).toBe('Orders system example')
    expect(useDiagram.getState().model.nodes).toHaveLength(7)
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toContain('Mine')
    expect(useUi.getState().tab).toBe('review')
    expect(useUi.getState().panelOpen).toBe(true)
    expect(useWalkthrough.getState().sampleId).toBe(useDiagrams.getState().id)
  })

  // Where the browser keeps nothing, the app cannot open a diagram of its own: the bar says so and stays on its offer.
  it('says where the sample could not be opened, and stays on the offer', async () => {
    useDiagramStorage(noStorage())
    await openSample()
    useUi.setState({ tips: true })
    panel.draw()
    panel.click('Take the walkthrough')
    await vi.waitFor(() => expect(useWalkthrough.getState().sampleRefused).toBe(true))

    const said = words(panel.draw())
    expect(said).toContain(en('walkthrough.refused'))
    expect(said).toContain('Take the walkthrough')
    expect(useWalkthrough.getState().at).toBeNull()
    expect(useDiagram.getState().model.nodes).toHaveLength(sample.nodes.length)
  })

  it('keeps retry available after a Library request even if tips were dismissed', async () => {
    useDiagramStorage(noStorage())
    await useDiagram.getState().open(model([node('mine', 'service')]))
    useUi.setState({ tips: false })

    await startWalkthrough()
    expect(words(panel.draw())).toContain(en('walkthrough.refused'))
    expect(words(panel.draw())).toContain('Take the walkthrough')
    expect(useDiagram.getState().model.nodes.map(item => item.id)).toEqual(['mine'])

    panel.click('Not now')
    expect(panel.draw()).toBe('')
  })

  it('leads the focus to its next action once the sample is open', async () => {
    const action = { focus: vi.fn() }
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.walkthrough__action' ? (action as unknown as Element) : null))

    await taken()

    expect(document.querySelector).toHaveBeenCalledWith('.walkthrough__action')
    expect(action.focus).toHaveBeenCalledOnce()
  })

  it('shows the question by the review’s own mark, with the keys following, and leaves selecting the connection to the person', async () => {
    await taken()

    await showWalkthroughQuestion(true)

    expect(useUi.getState().reviewFocus).toMatchObject({ target: 'e6', keys: [card], byKeys: true })
    expect(useUi.getState().selected.edges).toEqual([])
    expect(useUi.getState().tab).toBe('review')
    expect(useUi.getState().panelOpen).toBe(true)
  })

  it('brings the sample back when another diagram is on screen, then shows the question', async () => {
    await taken()
    const sampleId = useDiagrams.getState().id
    await useDiagrams.getState().create('Mine')
    expect(useDiagrams.getState().id).not.toBe(sampleId)

    await showWalkthroughQuestion(false)

    expect(useDiagrams.getState().id).toBe(sampleId)
    expect(useUi.getState().reviewFocus).toMatchObject({ target: 'e6', keys: [card], byKeys: false })
  })

  it('shows the Timeout field of the connection', async () => {
    await taken()

    await showWalkthroughTimeoutField(true, openFindingProperties)

    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().reviewField).toBe('timeoutMs')
    expect(useUi.getState().selected.edges).toEqual(['e6'])
  })

  it('brings the sample back when another diagram is on screen, then shows the Timeout field', async () => {
    await taken()
    const sampleId = useDiagrams.getState().id
    await useDiagrams.getState().create('Mine')
    expect(useDiagrams.getState().id).not.toBe(sampleId)

    await showWalkthroughTimeoutField(false, openFindingProperties)

    expect(useDiagrams.getState().id).toBe(sampleId)
    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().reviewField).toBe('timeoutMs')
    expect(useUi.getState().selected.edges).toEqual(['e6'])
  })

  it('brings the panel back when it was put away, so the Timeout field can be shown', async () => {
    await taken()
    useUi.setState({ panelOpen: false })

    await showWalkthroughTimeoutField(true, openFindingProperties)

    expect(useUi.getState().panelOpen).toBe(true)
    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().reviewField).toBe('timeoutMs')
  })
})

describe("the walkthrough's step", () => {
  it('changes nothing when the step was already reached, so nothing is told again', () => {
    useWalkthrough.setState({ at: 2, sampleId: 'sample', sampleRefused: false })
    const before = useWalkthrough.getState()

    useWalkthrough.getState().reach('properties')

    expect(useWalkthrough.getState()).toBe(before)
  })
})

describe('the bar of the walkthrough', () => {
  it('says the step the diagram is at, and never goes back to an earlier one', async () => {
    await taken()
    expect(words(panel.draw())).toMatch(/Step 1 of 3/)

    // The person pressed the card: the connection is selected on the canvas.
    useUi.getState().select({ edges: ['e6'] }, { keepTab: true })
    expect(words(panel.draw())).toMatch(/Step 2 of 3/)

    // Selecting something else is not going back.
    useUi.getState().select({})
    expect(words(panel.draw())).toMatch(/Step 2 of 3/)
    expect(words(panel.draw())).not.toMatch(/Step 1 of 3/)

    useUi.getState().select({ edges: ['e6'] })
    expect(words(panel.draw())).toMatch(/Step 3 of 3/)
    expect(words(panel.draw())).toContain('Show the Timeout field')
  })

  it('says when another diagram is on screen, keeps its step, and its button brings the sample back', async () => {
    await taken()
    await useDiagrams.getState().create('Mine')

    const said = words(panel.draw())

    expect(said).toContain(en('walkthrough.away'))
    expect(said).toMatch(/Step 1 of 3/)
    expect(said).toContain('Show the question')
  })

  it('confirms when the question is gone, with how many remain, and says where to go next', async () => {
    await taken()
    useDiagram.getState().setProperties([], ['e6'], { timeoutMs: 1500 })

    const said = words(panel.draw())

    expect(said).toContain('The question is gone: the call has a timeout now.')
    expect(said).toContain('8 questions remain in the sample.')
    for (const [name, text] of tipsFor(en, useUi.getState().paletteOpen, useUi.getState().viewOnly)) expect(said).toContain(`${name} ${text}`)
    expect(said).toContain('Start my own diagram')
    expect(said).toContain('Done')
  })

  it('keeps the timeout step through navigation and follows the question through Undo and Redo', async () => {
    await taken()
    useUi.getState().select({ edges: ['e6'] })
    expect(words(panel.draw())).toContain('Step 3 of 3')
    useDiagram.getState().setProperties([], ['e6'], { timeoutMs: 1500 })
    expect(words(panel.draw())).toContain('The question is gone')
    expect(walkthroughQuestion(useDiagram.getState().findings, 'e6')).toBeNull()

    useUi.getState().select({})
    useUi.getState().showReview()
    useDiagram.getState().undo()
    expect(walkthroughQuestion(useDiagram.getState().findings, 'e6')).toBe(card)
    const undone = words(panel.draw())
    expect(undone).not.toContain('The question is gone')
    expect(undone).toContain('Step 3 of 3')
    expect(undone).toContain('Show the Timeout field')

    useDiagram.getState().redo()
    expect(walkthroughQuestion(useDiagram.getState().findings, 'e6')).toBeNull()
    expect(words(panel.draw())).toContain('The question is gone')
  })

  it('puts the walkthrough and the offer away for good with Done', async () => {
    await taken()
    useDiagram.getState().setProperties([], ['e6'], { timeoutMs: 1500 })
    panel.draw()

    panel.click('Done')

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)
    expect(useWalkthrough.getState().at).toBeNull()
    expect(panel.draw()).toBe('')
  })

  it('starts a blank system of the person’s own with its button, keeping the sample, and lets it be drawn in', async () => {
    await taken()
    useDiagram.getState().setProperties([], ['e6'], { timeoutMs: 1500 })
    // A phone starts with the diagram only looked at; starting one of your own is the switch to drawing.
    useUi.setState({ viewOnly: true })
    panel.draw()

    panel.click('Start my own diagram')
    await vi.waitFor(() => expect(useDiagrams.getState().name).toBe('Untitled system overview'))

    expect(useDiagram.getState().model.nodes).toHaveLength(0)
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toContain('Orders system example')
    expect(useUi.getState().viewOnly).toBe(false)
    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useWalkthrough.getState().at).toBeNull()
  })

  it('can be put away at any step with its own button', async () => {
    await taken()
    // Every step but the last, which ends with Done (above).
    for (const stage of WALKTHROUGH_STAGES.slice(0, -1)) {
      useWalkthrough.getState().reach(stage)
      panel.draw()
      panel.button('Put the walkthrough away')
    }

    panel.click('Put the walkthrough away')

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useWalkthrough.getState().at).toBeNull()
    expect(panel.draw()).toBe('')
  })

  it('sends the keys back to where they were before the bar took them, and forgets it once put away', async () => {
    // A real way back: the stub above would send every dismissal to the canvas.
    class KeptElement {
      focus = vi.fn()
      isConnected = true
    }
    vi.stubGlobal('HTMLElement', KeptElement)
    const canvasFocus = vi.fn()
    const canvas = { focus: canvasFocus, classList: { add: vi.fn(), remove: vi.fn() } } as unknown as Element
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.app__canvas' ? canvas : null))
    const insideCount = () => insideFocus.mock.calls.length
    const insideFocus = vi.fn()
    const inside = () => Object.assign(new KeptElement(), { focus: insideFocus })
    await taken()
    const sectionProps = () => vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === 'section')?.[1] as {
      onKeyDown: (event: { key: string }) => void
      onFocusCapture: (event: { relatedTarget: unknown; currentTarget: { contains: (other: unknown) => boolean } }) => void
    }
    const origin = new KeptElement()
    // A focus that never left the bar is not a way back, even first: the keys fall to the canvas.
    sectionProps().onFocusCapture({ relatedTarget: inside(), currentTarget: { contains: () => true } })
    sectionProps().onKeyDown({ key: 'Escape' })
    panel.draw()

    expect(canvasFocus).toHaveBeenCalledOnce()
    expect(origin.focus).not.toHaveBeenCalled()
    expect(useWalkthrough.getState().at).toBeNull()

    // Taken again: the keys came into the bar from the origin, so it is the way back...
    await taken()
    sectionProps().onFocusCapture({ relatedTarget: origin, currentTarget: { contains: () => false } })
    sectionProps().onKeyDown({ key: 'Escape' })
    panel.draw()

    expect(origin.focus).toHaveBeenCalledOnce()
    expect(canvasFocus).toHaveBeenCalledTimes(1)
    expect(useWalkthrough.getState().at).toBeNull()

    // ...and once put away it is gone: a focus inside the reopened bar sends the keys to the canvas again.
    await taken()
    sectionProps().onFocusCapture({ relatedTarget: inside(), currentTarget: { contains: () => true } })
    sectionProps().onKeyDown({ key: 'Escape' })
    panel.draw()

    expect(origin.focus).toHaveBeenCalledTimes(1)
    expect(insideCount()).toBe(0)
    expect(canvasFocus).toHaveBeenCalledTimes(2)
  })

  it('sends the keys back to the canvas after a dismissal from the keys', async () => {
    const canvasFocus = vi.fn()
    const canvas = { focus: canvasFocus, classList: { add: vi.fn(), remove: vi.fn() } } as unknown as Element
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.app__canvas' ? canvas : null))
    await taken()

    panel.click('Put the walkthrough away')

    expect(canvasFocus).toHaveBeenCalledOnce()
    expect(useWalkthrough.getState().at).toBeNull()
  })

  it("a pointer's dismissal leaves the focus where the person put it, and still puts the walkthrough away", async () => {
    const canvasFocus = vi.fn()
    const canvas = { focus: canvasFocus, classList: { add: vi.fn(), remove: vi.fn() } } as unknown as Element
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.app__canvas' ? canvas : null))
    await taken()

    const dismiss = panel.button('Put the walkthrough away').onClick as (event?: { detail: number }) => void
    dismiss({ detail: 1 })
    panel.draw()

    expect(canvasFocus).not.toHaveBeenCalled()
    expect(useWalkthrough.getState().at).toBeNull()
  })

  it('Escape puts the walkthrough away and sends the keys back', async () => {
    const canvasFocus = vi.fn()
    const canvas = { focus: canvasFocus, classList: { add: vi.fn(), remove: vi.fn() } } as unknown as Element
    vi.mocked(document.querySelector).mockImplementation((selector: string) => (selector === '.app__canvas' ? canvas : null))
    await taken()

    const section = vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === 'section')?.[1] as { onKeyDown?: (event: { key: string }) => void } | undefined
    expect(section?.onKeyDown).toBeTruthy()
    section?.onKeyDown?.({ key: 'Escape' })
    panel.draw()

    expect(canvasFocus).toHaveBeenCalledOnce()
    expect(useWalkthrough.getState().at).toBeNull()
    expect(panel.draw()).toBe('')
  })

  // The canvas reads Escape as its own unless the focused element says it handles it (canvas/keyboard.ts).
  it('is put away by Escape inside the bar, which the canvas leaves alone', async () => {
    await taken()
    useUi.getState().select({ edges: ['e6'] }, { keepTab: true })
    panel.draw()
    const section = vi.mocked(jsxDEV).mock.calls.find(([tag]) => tag === 'section')?.[1] as { 'data-handles-escape'?: boolean; onKeyDown: (event: { key: string }) => void }

    expect(section['data-handles-escape']).toBe(true)
    section.onKeyDown({ key: 'Escape' })

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().selected.edges).toEqual(['e6'])
    expect(panel.draw()).toBe('')
  })

  it('has nothing that moves, so reduced motion asks nothing of it', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./walkthrough.css', { eager: true, query: '?raw', import: 'default' }))
    expect(sheet).not.toMatch(/transition|animation|@keyframes/)
  })
})
