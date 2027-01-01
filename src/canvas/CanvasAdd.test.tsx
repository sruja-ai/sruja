import { compareWith } from './comparisonMarks.ts'
import { model } from '../testing/fixtures.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installCatalog } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { CANVAS_ADD_BUTTON_ID, CanvasAdd, canvasAddRequests } from './CanvasAdd.tsx'

const mockFlow = vi.hoisted(() => ({
  screenToFlowPosition: vi.fn((point: { x: number; y: number }) => ({ x: point.x + 100, y: point.y + 50 })),
}))

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useReactFlow: () => mockFlow,
}))

const panel = panelTest(() => renderToStaticMarkup(<CanvasAdd />))

describe('CanvasAdd', () => {
  beforeEach(() => {
    panel.reset()
    mockFlow.screenToFlowPosition.mockClear()
    useUi.setState({
      viewOnly: false,
      presenting: null,
      recording: false,
      comparisonShown: null,
      quickAdd: null,
      selected: { nodes: [], edges: [] },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders a labelled Add button while editing', () => {
    const html = panel.draw()
    expect(html).toContain(`id="${CANVAS_ADD_BUTTON_ID}"`)
    expect(html).toContain('>Add<')
    expect(html).toContain('aria-label="Add a block"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
  })

  it('says the button in Spanish when the language is', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    const html = panel.draw()

    expect(html).toContain(`id="${CANVAS_ADD_BUTTON_ID}"`)
    expect(html).toContain('>Añadir<')
    expect(html).toContain('aria-label="Añadir un bloque"')
    expect(html).toContain('title="Añadir un bloque"')
  })

  it('hides while view-only (including phone default), presenting, recording, or comparing', () => {
    useUi.setState({ viewOnly: true })
    expect(panel.draw()).toBe('')

    useUi.setState({ viewOnly: false, presenting: { flowId: 'f1', index: 0, away: null } })
    expect(panel.draw()).toBe('')

    useUi.setState({ presenting: null, recording: true })
    expect(panel.draw()).toBe('')

    useUi.setState({
      recording: false,
      comparisonShown: { otherId: 'o1', otherName: 'Other', marksFor: compareWith({ model: model(), packs: [] }) },
    })
    expect(panel.draw()).toBe('')
  })

  it('opens QuickAdd with blank query at the visible canvas center and toggles it closed on second click', () => {
    useUi.setState({ selected: { nodes: ['existing'], edges: [] } })
    panel.draw()

    const afterOpen = panel.click('Add a block')
    const request = useUi.getState().quickAdd
    expect(request).not.toBeNull()
    expect(request?.query).toBe('')
    expect(request?.connectFrom).toBeUndefined()
    expect(request?.placeAt).toEqual({ x: 100, y: 50 })
    expect(request && canvasAddRequests.has(request)).toBe(true)
    expect(afterOpen).toContain('aria-expanded="true"')
    expect(afterOpen).toContain('aria-controls="quick-add-dialog"')

    const afterClose = panel.click('Add a block')
    expect(useUi.getState().quickAdd).toBeNull()
    expect(afterClose).toContain('aria-expanded="false"')
  })

  it('does not treat a QuickAdd request from another entry point as its own', () => {
    const other = { x: 20, y: 30, query: 'api', connectFrom: 'n1' }
    useUi.setState({ quickAdd: other })
    const html = panel.draw()
    expect(canvasAddRequests.has(other)).toBe(false)
    expect(html).toContain('aria-expanded="false"')
  })
})
