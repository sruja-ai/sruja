import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelTest } from '../testing/panelTest.ts'
import { ProjectBrowser } from './ProjectBrowser.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<ProjectBrowser />))
beforeEach(() => panel.reset())
afterEach(() => panel.dispose())

function choose(...files: File[]) {
  panel.draw()
  const input = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'input' && (props as { name: string }).name === 'project-files')
  const { onChange } = input![1] as { onChange: (event: { currentTarget: { files: File[] } }) => void }
  onChange({ currentTarget: { files } })
  return panel.draw()
}

const overview = () => new File([JSON.stringify({
  version: 1, documentId: 'shop', edges: [],
  nodes: [{ id: 'api', name: 'Payments', type: 'service', props: {} }],
  projectLinks: [{ diagram: 'root', block: 'api', document: 'payments.json', documentId: 'service', diagramId: 'root' }],
})], 'shop.json')

it('offers a starting file and renders an accessible marker without opening the damaged child', async () => {
  const child = new File(['{'], 'payments.json')
  const read = vi.spyOn(child, 'arrayBuffer')
  expect(choose(overview(), child)).toContain('Choose a starting file')
  panel.click('shop.json')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  expect(panel.button('Select Payments')).toBeDefined()
  expect(panel.button('Open Payments')).toBeDefined()
  expect(read).not.toHaveBeenCalled()
  expect(panel.click('Back')).toContain('Choose a starting file')
})

it('retries a transient read error and replaces the old project on reselection', async () => {
  const entry = overview()
  vi.spyOn(entry, 'arrayBuffer').mockRejectedValueOnce(new Error('no access'))
  choose(entry)
  await vi.waitFor(() => expect(panel.draw()).toContain('Could not read shop.json'))
  panel.click('Retry')
  await vi.waitFor(() => expect(panel.draw()).toContain('shop.json#root'))
  choose(new File(['{'], 'broken.json'))
  await vi.waitFor(() => expect(panel.draw()).toContain('broken.json'))
  expect(panel.draw()).not.toContain('shop.json')
})
