import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider, ProviderId } from '../io/files/types.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'

vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('./popover.ts', () => ({
  usePopover: () => ({ open: true, root: { current: null }, toggle: () => undefined, close: () => undefined }),
}))

import { DiagramsMenu } from './DiagramsMenu.tsx'

function fakeProvider(id: ProviderId, label: string, isAvailable: boolean): FileProvider {
  return {
    id,
    label,
    available: () => isAvailable,
    open: async () => ({ ok: false, problem: 'cancelled' }),
    save: async () => ({ ok: false, problem: 'cancelled' }),
    saveAs: async () => ({ ok: false, problem: 'cancelled' }),
  }
}

const buttons = (html: string) =>
  [...html.matchAll(/<button\b[^>]*class="diagrams__action[^"]*"[^>]*>(.*?)<\/button>/g)].map(([, inner]) => (inner ?? '').replace(/<[^>]+>/g, ''))

const foot = (html: string) =>
  (html.match(/<p class="popover__foot">(.*?)<\/p>/)?.[1] ?? '').replace(/&quot;/g, '"')

beforeEach(() => {
  useDiagrams.setState(createDiagramsState(), true)
  useProviders([])
})

afterEach(() => {
  useProviders(null)
})

describe('the diagrams menu', () => {
  it('shows Save to a file when the local provider is available, and omits it otherwise', () => {
    const withoutLocal = renderToStaticMarkup(<DiagramsMenu />)
    expect(buttons(withoutLocal)).toContain('Open a file…')
    expect(buttons(withoutLocal)).not.toContain('Save to a file…')

    useProviders([fakeProvider('local', 'this computer', true)])
    const withLocal = renderToStaticMarkup(<DiagramsMenu />)
    expect(buttons(withLocal)).toContain('Open a file…')
    expect(buttons(withLocal)).toContain('Save to a file…')
    expect(buttons(withLocal)).toContain('Download')
  })

  it('shows Open from and Save to buttons for each other available provider', () => {
    useProviders([fakeProvider('local', 'this computer', true), fakeProvider('drive', 'Google Drive', true)])

    const html = renderToStaticMarkup(<DiagramsMenu />)

    expect(buttons(html)).toContain('Open from Google Drive…')
    expect(buttons(html)).toContain('Save to Google Drive…')
  })

  it('shows the linked file in the foot line in place of the drop hint', () => {
    expect(foot(renderToStaticMarkup(<DiagramsMenu />))).toBe('A diagram file dropped anywhere on the page opens as a new diagram.')

    useProviders([fakeProvider('local', 'this computer', true)])
    useDiagrams.setState({ file: { provider: 'local', id: 'f1', name: 'orders.json', version: '1' } })

    expect(foot(renderToStaticMarkup(<DiagramsMenu />))).toBe('Ctrl/Cmd+S saves to "orders.json" on this computer.')
  })
})
