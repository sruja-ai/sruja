import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putTipsAway } from '../io/tips.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Tips } from './Tips.tsx'
import { TIPS, putTheTipsAway, startBlank } from './tips.ts'

vi.mock('../io/tips.ts', () => ({ putTipsAway: vi.fn() }))

/** What the bar says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')

describe('the tips of a first visit', () => {
  beforeEach(() => {
    vi.mocked(putTipsAway).mockClear()
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage({
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    })
    useUi.setState({ tips: true })
  })

  it('are four, each a few words: a block, a connection, the review, and a scenario that goes wrong', () => {
    expect(TIPS).toHaveLength(4)
    expect(TIPS.map(([name]) => name)).toEqual(['Add a block', 'Connect two', 'Review', 'See it go wrong'])
    for (const [, said] of TIPS) expect(said.length).toBeLessThan(80)
  })

  it('say them in a bar with the way to a blank canvas and the way to put them away', () => {
    const html = renderToStaticMarkup(<Tips />)

    for (const [name, said] of TIPS) expect(words(html)).toContain(`${name} ${said}`)
    expect(html).toMatch(/<section class="tips" aria-label="Tips for getting started">/)
    expect(html).toMatch(/<button[^>]*>Start from a blank canvas<\/button>/)
    expect(html).toMatch(/<button[^>]*aria-label="Put the tips away"/)
  })

  it('are put away for good by their own button, and no longer shown', () => {
    putTheTipsAway()

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)
  })

  it('lead to a blank canvas that is a diagram of its own, leaving what was there kept', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Orders system example', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))

    await startBlank()

    expect(useDiagrams.getState().name).toBe(UNTITLED_DIAGRAM)
    expect(useDiagram.getState().model.nodes).toHaveLength(0)
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Orders system example', UNTITLED_DIAGRAM])
  })

  // The chosen start is an answer to the tips: they go away for good, and the drawing area takes the
  // keys. Both happen in a page, which a server that draws one once has none of, so where the focus
  // lands is read from the source.
  it('are put away for good by the blank canvas too, and the drawing area takes the focus', async () => {
    await startBlank()

    expect(putTipsAway).toHaveBeenCalledOnce()
    expect(useUi.getState().tips).toBe(false)

    const [tips] = Object.values(import.meta.glob<string>('./tips.ts', { eager: true, query: '?raw', import: 'default' }))
    expect(tips).toMatch(/app__canvas/)
  })
})
