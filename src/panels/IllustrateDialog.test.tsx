import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { coreFindings, edge, model, node } from '../testing/fixtures.ts'
import { core } from '../packs/core/manifest.ts'
import { downloadBlob } from '../io/importExport.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { IllustrateDialog } from './IllustrateDialog.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../io/importExport.ts', async (original) => ({
  ...(await original<typeof import('../io/importExport.ts')>()),
  downloadBlob: vi.fn(),
}))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
const panel = panelTest(() => renderToStaticMarkup(<IllustrateDialog />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
}))

beforeEach(() => {
  panel.reset()
  useUi.getState().setExporting(true, {})
  useDiagrams.setState({ id: 'home', name: 'Order system' })
  useDiagram.setState({ model: model(), packs: [core], findings: [] })
})
afterEach(() => {
  panel.dispose()
  vi.mocked(downloadBlob).mockReset()
  useUi.getState().setExporting(false)
})

it('explains what to add on an empty canvas', () => {
  const html = panel.draw()
  expect(html).toContain('Add a block')
  expect(html).not.toContain('Download SVG')
})

it('exports exactly the selected finding and can switch to a still without changing the diagram', async () => {
  const m = model(
    ['Web', 'Orders', 'Billing', 'Shipping'].map((id) => node(id, 'service')),
    [edge('Web', 'Orders', { retries: 2 }), edge('Orders', 'Billing', { retries: 2 }), edge('Orders', 'Shipping', { retries: 1 })],
  )
  useDiagram.setState({ model: m, findings: coreFindings(m) })
  useUi.getState().setExporting(true, { target: 'Orders->Shipping' })
  expect(panel.draw()).toContain('Up to 6 calls → 3')
  panel.click(/Replay/)
  panel.click('Download SVG')
  const [blob, name] = vi.mocked(downloadBlob).mock.calls[0]!
  expect(name).toBe('order-system-illustration.svg')
  expect(await blob.text()).toContain('animateMotion')
  expect(await blob.text()).not.toContain('Billing')
  expect(panel.click('Still')).not.toContain('Replay')
  panel.click('Download SVG')
  expect(await vi.mocked(downloadBlob).mock.calls[1]![0].text()).not.toContain('<animate')
  expect(useDiagram.getState().model).toBe(m)
})

it('allows another download after a browser error', () => {
  useDiagram.setState({ model: model([node('Person', 'user')]) })
  vi.mocked(downloadBlob).mockImplementationOnce(() => {
    throw Error('Unavailable')
  })
  panel.draw()
  expect(panel.click('Download SVG')).toContain('Could not save')
  expect(panel.click('Download SVG')).not.toContain('Could not save')
})
