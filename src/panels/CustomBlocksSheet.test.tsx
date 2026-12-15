import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'
import { CustomBlocksSheet } from './CustomBlocksSheet.tsx'
import { typeIdOf } from './customBlocks.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

describe('the sheet for the block types a drawing defines', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ customBlocks: false })

    expect(renderToStaticMarkup(<CustomBlocksSheet />)).toBe('')
  })

  it('lists the types the drawing defines, and offers New block', () => {
    useUi.setState({ customBlocks: true })
    useDiagram.setState({
      model: { ...model([]), blocks: [{ type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service' }] },
    })

    const said = renderToStaticMarkup(<CustomBlocksSheet />)

    expect(said).toContain('Payment service')
    expect(said).toContain('a kind of service')
    expect(said).toContain('New block')
  })

  it('offers a name, the kinds to extend, an icon, a colour and a category', () => {
    useUi.setState({ customBlocks: true, })

    const said = renderToStaticMarkup(<CustomBlocksSheet />)

    expect(said).toContain('Is a kind of')
    expect(said).toContain('Icon')
    expect(said).toContain('Colour')
    expect(said).toContain('Category')
    expect(said).toContain('Define the block')
  })
})

describe('the id of a block type, from its name', () => {
  it('reads like the packs own: the first word low, the rest carried', () => {
    expect(typeIdOf('Payment service')).toBe('paymentService')
    expect(typeIdOf('  Orders DB  ')).toBe('ordersDb')
    expect(typeIdOf('')).toBe('custom')
  })
})

// The list of types is read from the store as it is drawn. A page drawn once cannot show what a browser does when the
// reading hands back a different answer each time it is asked — the sheet is drawn again and again until React gives
// up, and the page goes blank. So the reading is held to the source, as the canvas's other chrome is.
describe('what the sheet reads of the drawing', () => {
  it('reads the types from a snapshot that does not change under it', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./CustomBlocksSheet.tsx', { eager: true, query: '?raw', import: 'default' }))

    // A fresh `[]` made at each read is a different answer each time, however few the types. The drawing with none
    // defined must be read as the same standing empty list, and not a new one each time.
    expect(sheet).not.toMatch(/state\.model\.blocks \?\? \[\]/)
    expect(sheet).toMatch(/state\.model\.blocks \?\? NO_BLOCKS/)
  })
})
