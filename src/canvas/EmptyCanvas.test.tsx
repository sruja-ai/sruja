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
})
