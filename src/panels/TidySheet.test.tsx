import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { TidySheet } from './TidySheet.tsx'

describe('the sheet before anything is tidied', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([node('lb1', 'load-balancer'), node('svc1', 'service'), node('db1', 'database')], [edge('lb1', 'svc1')]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ tidying: false })

    expect(renderToStaticMarkup(<TidySheet />)).toBe('')
  })

  it('offers the two directions, left to right chosen', () => {
    useUi.setState({ tidying: true })

    const said = renderToStaticMarkup(<TidySheet />)

    expect(said).toContain('Left to right')
    expect(said).toContain('Top to bottom')
    // The field for the direction chosen carries the mark of being the one, and the other does not.
    const field = (value: string) => said.slice(Math.max(0, said.indexOf(`value="${value}"`) - 80), said.indexOf(`value="${value}"`))
    expect(field('right')).toContain('checked')
    expect(field('down')).not.toContain('checked')
  })

  it('says what will move: everything, or what is selected', () => {
    useUi.setState({ tidying: true })
    const everything = renderToStaticMarkup(<TidySheet />)

    expect(everything).toContain('3 blocks will move')

    useUi.setState({ selected: { nodes: ['svc1', 'db1'], edges: [] } })
    const some = renderToStaticMarkup(<TidySheet />)

    expect(some).toContain('2 of the blocks selected')
  })

  it('says that locked blocks and notes stay where they are', () => {
    useUi.setState({ tidying: true })

    expect(renderToStaticMarkup(<TidySheet />)).toContain('Locked blocks and notes stay where they are')
  })

  it('offers Tidy, which is the button that moves anything', () => {
    useUi.setState({ tidying: true })

    expect(renderToStaticMarkup(<TidySheet />)).toContain('Tidy')
  })

  it('offers Cancel before Tidy, in the row of actions the other dialogs have', () => {
    useUi.setState({ tidying: true })

    const actions = renderToStaticMarkup(<TidySheet />).split('class="dialog__actions"')[1] ?? ''
    expect([...actions.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, words]) => words)).toEqual(['Cancel', 'Tidy'])
  })
})
