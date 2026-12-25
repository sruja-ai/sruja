import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LinkCopy } from '../io/maintenance.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { DirectoryResult } from './DirectoryResult.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()),
}))

const system = { id: 'link000000000001', title: 'Checkout', purpose: '', team: '', version: 3, publishedAt: '2026-12-24T00:00:00Z', matches: [], matchCount: 0 }
let copy: LinkCopy | undefined
const panel = panelTest(() => renderToStaticMarkup(<DirectoryResult system={system} copy={copy} isWatched={null} takesFocus={false} onToggleWatch={() => {}} />))

beforeEach(() => {
  copy = undefined
  panel.reset()
  useUi.setState({ needsAttention: false, attentionAt: null, attentionFilters: { owner: 'Platform', reason: '' } })
})
afterEach(() => panel.dispose())

it('says nothing of attention without a copy, or when the copy needs nothing', () => {
  expect(panel.draw()).not.toContain('attention')
  copy = { systemId: 'top', version: 3, reasons: [] }
  expect(panel.draw()).not.toContain('attention')
})

it('says why the copy needs attention, and opens the list at that system without filters', () => {
  copy = { systemId: 'top', version: 3, reasons: ['Overdue review', 'No system owner'] }
  expect(panel.draw()).toContain('Your copy needs attention: Overdue review, No system owner.')
  panel.click('See why Checkout needs attention')
  expect(useUi.getState()).toMatchObject({
    needsAttention: true, attentionAt: { systemId: 'top', returnTo: 'directory-link000000000001' }, attentionFilters: { owner: '', reason: '' },
  })
})

it('says which version the copy is when a newer one was published', () => {
  copy = { systemId: 'top', version: 2, reasons: ['Never reviewed'] }
  expect(panel.draw()).toContain('Your copy is version 2. It needs attention: Never reviewed.')
})
