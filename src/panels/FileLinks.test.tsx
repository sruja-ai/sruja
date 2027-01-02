import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDiagrams } from '../state/diagrams.ts'
import { choicesOf } from '../state/fileChoices.ts'
import { panelTest } from '../testing/panelTest.ts'
import { FileLinks } from './FileLinks.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('../state/fileChoices.ts', () => ({ choicesOf: vi.fn() }))
vi.mock('react', async original => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<FileLinks />))
const link = (key: string) => ({ key, target: { kind: 'block', id: 'svc1' }, place: 'Block · ' + key, diagram: 'Checkout', url: 'https://tracker.example/' + key, label: key }) as const
const downloadShared = vi.fn()

function tick(at: number) {
  const box = vi.mocked(jsxDEV).mock.calls.filter(([tag]) => tag === 'input')[at]![1] as { onChange: (event: { target: { checked: boolean } }) => void }
  box.onChange({ target: { checked: true } })
  return panel.draw()
}

beforeEach(() => {
  useDiagrams.setState({ downloadShared })
  panel.reset()
})
afterEach(() => {
  panel.dispose()
  vi.clearAllMocks()
  useDiagrams.setState(useDiagrams.getInitialState(), true)
})

it('warns that notes, decisions and ADR links may hold private text', () => {
  vi.mocked(choicesOf).mockReturnValue([])
  expect(panel.draw()).toContain('notes, decisions and ADR links')
})

it('refreshes a list that is out of date and keeps only the ticks still in it', () => {
  vi.mocked(choicesOf).mockReturnValue([link('kept'), link('removed')])
  expect(panel.draw()).not.toContain('svc1')
  tick(0)
  tick(1)
  vi.mocked(choicesOf).mockReturnValue([link('kept'), link('added')])
  expect(panel.click(/^Download copy/)).toContain('may be out of date')
  expect(downloadShared).not.toHaveBeenCalled()

  expect(panel.click('Refresh')).toContain('Download copy (1 selected)')
  panel.click(/^Download copy/)
  expect(downloadShared).toHaveBeenCalledWith(false, new Set(['kept']))
})
