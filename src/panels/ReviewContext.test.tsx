import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installCatalog } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { linkOriginOf } from '../state/teamLinks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { Model } from '../model/types.ts'
import { ReviewContext } from './ReviewContext.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('../state/teamOrigin.ts', () => ({ teamOriginOf: vi.fn(() => null) }))
vi.mock('../state/teamLinks.ts', () => ({ linkOriginOf: vi.fn(() => false) }))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { callback: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<ReviewContext />))

const headings = ['What this is', 'What it must satisfy', 'What is settled', 'What is open', 'How it behaves']
const ordersNode = { ...node('svc1', 'service'), name: 'Orders API' }

function draw(over: Partial<Model> = {}) {
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: { ...model([ordersNode]), ...over } })
  useUi.setState({ panelOpen: true, tab: 'context', selected: { nodes: [], edges: [] }, toasts: [] })
  return panel.draw()
}

beforeEach(async () => {
  panel.reset()
  vi.mocked(teamOriginOf).mockReturnValue(null)
  vi.mocked(linkOriginOf).mockReturnValue(false)
  const { useDiagrams } = await import('../state/diagrams.ts')
  useDiagrams.setState({ id: '' })
})

describe('the review context briefing', () => {
  it('draws the five sections in the order a reviewer asks, and says where each is empty', () => {
    const html = draw({ nodes: [] })
    const positions = headings.map((heading) => html.indexOf(heading))
    for (const position of positions) expect(position).toBeGreaterThan(-1)
    expect(positions).toEqual([...positions].toSorted((a, b) => a - b))
    expect(html).toContain('No purpose recorded yet.')
    expect(html).toContain('No requirements recorded yet.')
    expect(html).toContain('Nothing decided here yet.')
    expect(html).toContain('Nothing put aside with a reason.')
    expect(html).toContain('Nothing open.')
    expect(html).toContain('No scenarios recorded.')
  })

  it('says a link can share the drawing without its excerpts, and still shows any the copy holds', async () => {
    const { useDiagrams } = await import('../state/diagrams.ts')
    useDiagrams.setState({ id: 'd1' })
    vi.mocked(teamOriginOf).mockReturnValue({ share: 's1', version: 1 })
    const bare = draw({ nodes: [] })
    expect(bare).toContain('A link can share this diagram without its requirement excerpts')
    expect(bare).toContain('the ones this copy still holds')
    expect(bare).not.toContain('No requirements recorded yet.')
    const carried = draw({ requirements: [{ id: 'r1', text: 'Audit every change.', targets: ['svc1'] }] })
    expect(carried).toContain('A link can share this diagram without its requirement excerpts')
    expect(carried).toContain('Audit every change.')
  })

  it('says the same where the copy came through an ordinary share link, and stays quiet for a diagram that did not', async () => {
    const { useDiagrams } = await import('../state/diagrams.ts')
    useDiagrams.setState({ id: 'd1' })
    vi.mocked(linkOriginOf).mockReturnValue(true)
    const bare = draw({ nodes: [] })
    expect(bare).toContain('A link can share this diagram without its requirement excerpts')
    expect(bare).not.toContain('No requirements recorded yet.')
    // A diagram this browser did not receive through a link says plainly what it holds.
    vi.mocked(linkOriginOf).mockReturnValue(false)
    vi.mocked(teamOriginOf).mockReturnValue(null)
    expect(draw({ nodes: [] })).toContain('No requirements recorded yet.')
  })

  it('shows an accepted decision with what it is about, and keeps a superseded one beneath it', () => {
    const html = draw({
      decisions: [
        { id: 'd1', target: 'svc1', statement: 'Keep one database.', status: 'superseded' },
        { id: 'd2', target: 'svc1', statement: 'Add a read replica.', status: 'accepted', supersedes: 'd1' },
      ],
    })
    expect(html).toContain('Add a read replica.')
    expect(html).toContain('Keep one database.')
    expect(html).toContain('Orders API')
    expect(html).toContain('superseded, kept for its reasoning')
  })

  it('reads a requirements payload that is not a list without throwing, and shows nothing from it', () => {
    const html = draw({ requirements: 'not a list' as unknown as Model['requirements'] })
    expect(html).toContain('No requirements recorded yet.')
    expect(html).not.toContain('not a list')
  })

  it('selects the block a decision is about when its name is pressed, without changing the model', () => {
    draw({
      decisions: [{ id: 'd1', target: 'svc1', statement: 'Add a read replica.', status: 'accepted' }],
    })
    const before = structuredClone(useDiagram.getState().model)
    panel.click('Open Orders API')
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
    expect(useDiagram.getState().model).toEqual(before)
  })

  it('shows the standing questions and opens the review from the briefing', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('db1', 'database')]))
    useUi.setState({ panelOpen: true, tab: 'context', selected: { nodes: [], edges: [] }, toasts: [] })
    const html = panel.draw()
    expect(html).toContain('2 questions stand (1 high / 1 consider / 0 info)')
    expect(html).toContain('What happens if the primary')
    expect(html).not.toContain('Nothing open.')
    panel.click('Open the review')
    expect(useUi.getState().tab).toBe('review')
  })

  it('speaks Spanish across the whole briefing, headings and empty states alike', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    const html = draw({ nodes: [] })
    for (const heading of ['Qué es esto', 'Lo que debe cumplir', 'Lo que está decidido', 'Lo que está abierto', 'Cómo se comporta']) {
      expect(html).toContain(heading)
    }
    expect(html).toContain('Aún no hay requisitos registrados.')
    expect(html).toContain('Aún no hay escenarios registrados.')
    for (const english of ['What this is', 'What it must satisfy', 'What is settled', 'What is open', 'How it behaves']) {
      expect(html).not.toContain(english)
    }
  })
})
