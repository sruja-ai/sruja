import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'
import { CustomBlocksSheet } from './CustomBlocksSheet.tsx'
import { typeIdOf } from './customBlocks.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const ledger = { type: 'paymentLedger', label: 'Payment ledger', colour: '#4F6BED', category: 'Payments', extends: 'service' }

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

  it('opens on its list, and offers the way to add a type where none is defined yet', () => {
    useUi.setState({ customBlocks: true })

    const said = renderToStaticMarkup(<CustomBlocksSheet />)

    expect(said).toContain('This drawing defines no block types of its own.')
    expect(said).toContain('Add a block type')
    expect(said).not.toContain('Keep these words')
  })

  it('lists the types the drawing defines with their kind, each to change or remove, and still offers Add', () => {
    useUi.setState({ customBlocks: true })
    useDiagram.setState({ model: { ...model([]), blocks: [ledger] } })

    const said = renderToStaticMarkup(<CustomBlocksSheet />)

    expect(said).toContain('Payment ledger')
    expect(said).toContain('a kind of service')
    expect(said).toContain('aria-label="Change Payment ledger"')
    expect(said).toContain('aria-label="Remove Payment ledger"')
    expect(said).toContain('Add a block type')
    expect(said).not.toContain('New block')
  })

  it('tells what a type is by more than its colour', () => {
    useUi.setState({ customBlocks: true })
    useDiagram.setState({ model: { ...model([]), blocks: [ledger] } })

    const said = renderToStaticMarkup(<CustomBlocksSheet />)

    // The icon of the type, in the type's colour, and its name.
    expect(said).toMatch(/class="palette__icon" style="--block:#4F6BED"/)
    expect(said).toContain('<svg')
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

  it('is fetched when it is opened, and is not part of what the page loads first', () => {
    const [entry] = Object.values(import.meta.glob<string>('../App.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(entry).toBeDefined()

    expect(entry).not.toContain('CustomBlocksSheet')
    expect(entry).not.toContain('custom-blocks.css')
  })

  it('keeps its look in a sheet of its own, made of design tokens only', () => {
    const [own] = Object.values(import.meta.glob<string>('./custom-blocks.css', { eager: true, query: '?raw', import: 'default' }))
    const [sheets] = Object.values(import.meta.glob<string>('./sheets.css', { eager: true, query: '?raw', import: 'default' }))

    expect(own).toContain('.custom-blocks__list')
    expect(own).toContain('.custom-block-choice__tile')
    expect(sheets).not.toContain('custom-blocks')
  })

  it('draws its icons from the icon set, not through the icon component of the canvas', () => {
    // Seen in the build of 23 December 2026: a sheet fetched on demand that imports canvas/icons.tsx has every icon
    // moved out of the icons file, which keeps from one release to the next, and into the chunk the page loads first.
    const sources = import.meta.glob<string>('./CustomBlock*.tsx', { eager: true, query: '?raw', import: 'default' })

    expect(Object.keys(sources).length).toBeGreaterThan(5)
    for (const [path, text] of Object.entries(sources)) expect(text, path).not.toMatch(/from '\.\.\/canvas\/icons\.tsx'/)
  })
})
