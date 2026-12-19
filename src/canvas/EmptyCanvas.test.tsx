import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'

// The empty canvas offers to open an example and to drop in a piece, which need a view to move. Nothing here has one.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// It is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { EmptyCanvas } from './EmptyCanvas.tsx'

const draw = () => renderToStaticMarkup(<EmptyCanvas />)

describe('the empty canvas', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([]))
    useUi.setState({ paletteOpen: true })
  })

  it('offers two first actions and keeps the rest behind a closed disclosure', () => {
    const [start, more] = draw().split('<details class="canvas-empty__more">')
    expect(start?.match(/<button /g)).toHaveLength(2)
    expect(start).toContain('Try a review')
    expect(start).toContain('Add a block')
    expect(more).toContain('<summary>More ways to start</summary>')
    expect(more).toContain('Describe your system')
    expect(more).toContain('New system')
    expect(more).not.toContain('Show the blocks panel')
  })

  it('keeps a way to open the hidden palette without requiring a keyboard', () => {
    useUi.setState({ paletteOpen: false, viewOnly: true })
    const html = draw()
    expect(html).not.toContain('Type anywhere')
    expect(html).toContain('Show the blocks panel')
  })

  // The row of samples is there from the first paint, waiting for the packs: if it arrived only when
  // the packs had loaded, it would push the buttons above it while a click was on its way to one.
  it('offers the sample diagrams from the first paint, waiting for the packs', () => {
    const html = draw()

    expect(html).toContain('Sample diagrams')
    expect(html).toContain('Orders on AWS')
    expect(html).toContain('Orders on Azure')
    expect(html).toContain('Booking service, inside')
    expect(html).toContain('GCP data lake')
    // Nothing can be opened before the packs are in, so the buttons wait, taken up.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Orders on AWS<\/button>/)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>GCP data lake<\/button>/)
  })
})
