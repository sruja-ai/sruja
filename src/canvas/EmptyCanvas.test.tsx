import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'

// The empty canvas offers to open an example and to drop in a piece, which need a view to move. Nothing here has one.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// It is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { EmptyCanvas } from './Canvas.tsx'

const draw = () => renderToStaticMarkup(<EmptyCanvas />)

describe('the empty canvas', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([]))
    useUi.setState({ paletteOpen: true })
  })

  it('offers New system beside the starters, so a fresh architecture starts here too', () => {
    const html = draw()

    expect(html).toContain('New system')
  })

  it('says to drag a block from the left while the blocks panel is on show', () => {
    const html = draw()

    expect(html).toContain('Drag a block from the left.')
    expect(html).not.toContain('Show the blocks panel')
  })

  // So in a window too narrow for it, where the panel starts put away, the way to a block is still said.
  it('says how to get a block while the blocks panel is put away, and offers to show it', () => {
    useUi.setState({ paletteOpen: false })
    const html = draw()

    expect(html).toContain('Type anywhere on the canvas to find one')
    expect(html).not.toContain('Drag a block from the left.')
    expect(html).toMatch(/<button[^>]*>Show the blocks panel<\/button>/)
  })

  // The row of samples is there from the first paint, waiting for the packs: if it arrived only when
  // the packs had loaded, it would push the buttons above it while a click was on its way to one.
  it('offers the sample diagrams from the first paint, waiting for the packs', () => {
    const html = draw()

    expect(html).toContain('Or open a sample diagram:')
    expect(html).toContain('Orders on AWS')
    expect(html).toContain('Orders on Azure')
    expect(html).toContain('Booking service, inside')
    expect(html).toContain('GCP data lake')
    // Nothing can be opened before the packs are in, so the buttons wait, taken up.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Orders on AWS<\/button>/)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>GCP data lake<\/button>/)
  })
})
