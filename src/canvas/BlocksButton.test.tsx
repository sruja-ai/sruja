import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { hideBlocksPanel } from '../panels/blocksPanel.ts'
import { BlocksButton } from './BlocksButton.tsx'

const viewport = vi.hoisted(() => ({ noRoom: true }))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../state/layout.ts', async (original) => ({
  ...(await original<typeof import('../state/layout.ts')>()),
  useNoRoomForPanels: () => viewport.noRoom,
}))

const panel = panelTest(() => renderToStaticMarkup(<BlocksButton />))
const focus = vi.fn()
const getElementById = vi.fn((_id: string): { focus: () => void } | null => ({ focus }))
const focusMore = vi.fn()
const querySelector = vi.fn((_selector: string) => ({ focus: focusMore }))

describe('the way to the blocks panel on a canvas with no room for it', () => {
  beforeEach(() => {
    panel.reset()
    focus.mockClear()
    getElementById.mockClear()
    vi.stubGlobal('document', { getElementById, querySelector })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    viewport.noRoom = true
    useUi.setState({ paletteOpen: false, paletteTab: 'blocks', viewOnly: false })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the panel on its blocks, takes itself away, and puts the focus in the panel', () => {
    useUi.setState({ paletteTab: 'map' })
    expect(panel.draw()).toContain('>Blocks<')

    expect(panel.click('Show the blocks panel')).toBe('')

    expect(useUi.getState()).toMatchObject({ paletteOpen: true, paletteTab: 'blocks' })
    expect(getElementById).toHaveBeenLastCalledWith('palette-tab-blocks')
    expect(focus).toHaveBeenCalledOnce()
  })

  it('is not drawn while the diagram is only looked at, since the panel adds blocks', () => {
    useUi.setState({ viewOnly: true })
    expect(panel.draw()).toBe('')
  })

  it('leaves the focus on More where the button is not drawn once the panel is hidden', () => {
    useUi.setState({ paletteOpen: true })
    getElementById.mockReturnValueOnce(null)
    focusMore.mockClear()

    hideBlocksPanel()

    expect(useUi.getState().paletteOpen).toBe(false)
    expect(querySelector).toHaveBeenLastCalledWith('button[aria-label="More"]')
    expect(focusMore).toHaveBeenCalledOnce()
  })

  it('is not drawn in a wide window, where a panel put away was put away on purpose', () => {
    viewport.noRoom = false
    expect(panel.draw()).toBe('')
  })
})
