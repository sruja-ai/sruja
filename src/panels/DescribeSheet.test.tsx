import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { DescribeSheet } from './DescribeSheet.tsx'

describe('the sheet for describing a system', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ describing: false })

    expect(renderToStaticMarkup(<DescribeSheet />)).toBe('')
  })

  it('offers the outline to write, and the word that draws it', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Describe your system')
    expect(said).toContain('Draw it')
    expect(said).toContain('one thing a line')
    expect(said).toContain('deeper line')
  })
})
