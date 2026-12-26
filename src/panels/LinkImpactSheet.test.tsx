import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { LinkImpactSheet } from './LinkImpactSheet.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const externalLinks = [{ url: 'https://tracker.example.com/item/42', label: 'PAY-42' }]
const orders = { ...node('orders', 'service'), name: 'Orders' }
const payments = { ...node('payments', 'service'), name: 'Payments' }

const drawWith = (drawing: ReturnType<typeof model>) => {
  useDiagram.setState({ model: drawing })
  return renderToStaticMarkup(<LinkImpactSheet />)
}

beforeEach(() => {
  const entries = new Map<string, string>()
  useDiagramStorage({ getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) })
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState({ ...createDiagramsState(), id: 'main' }, true)
  useUi.setState({ linkImpact: { url: externalLinks[0]!.url, name: 'PAY-42' } })
})

describe('the sheet of what a link touches', () => {
  it('shows the linked places and their dependents under headings of their own', () => {
    const html = drawWith(model([orders, { ...payments, externalLinks }], [edge('orders', 'payments', { interaction: 'call', call: 'sync' })]))
    expect(html).toMatch(/Attached to \(1\).*Payments.*Depends on them directly \(1\).*Orders/s)
    expect(html).toMatch(/Payments<\/span><\/button>/)
    // One diagram needs no name beside every place.
    expect(html).not.toContain('impact__reach">in ')
  })

  it('says when nothing depends on the places, and when there is nothing to follow', () => {
    expect(drawWith(model([{ ...payments, externalLinks }]))).toContain('Nothing else in this system depends on them.')
    expect(drawWith({ ...model([payments]), externalLinks })).toContain('The link is on no block or connection')
  })
})
