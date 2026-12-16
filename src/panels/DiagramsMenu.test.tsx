import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider, ProviderId } from '../io/files/types.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { bundledExamples } from '../state/examples.ts'
import { useDiagram } from '../state/store.ts'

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
  [...html.matchAll(/<button\b[^>]*class="diagrams__action[^"]*"[^>]*>(.*?)<\/button>/g)].map(([, inner]) => (inner ?? '').split(/<[^>]+>/).join(''))

// The foot is the page's own rendering of words this test names itself, and the only mark the markup
// writes otherwise is the quote. Reading it back is not a cleaning of anything.
const foot = (html: string) =>
  (html.match(/<p class="popover__foot">(.*?)<\/p>/)?.[1] ?? '').split('&quot;').join('"')

beforeEach(() => {
  useDiagrams.setState(createDiagramsState(), true)
  useProviders([])
})

afterEach(() => {
  useProviders(null)
})

describe('the diagrams menu, audited', () => {
  it('offers no diagram of its own to make: a system is made in the switcher, a child by Zoom in', () => {
    const html = renderToStaticMarkup(<DiagramsMenu />)

    expect(buttons(html)).not.toContain('New diagram')
    expect(buttons(html)).not.toContain('New with the same packs')
  })

  it('duplicates the whole system, and only from its top', () => {
    const html = renderToStaticMarkup(<DiagramsMenu />)

    expect(buttons(html)).toContain('Duplicate system')
    // Nothing is adopted here, so the menu cannot say the open diagram is a top: it stands disabled.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*<svg[\s\S]*?<\/svg>\s*Duplicate system/)
  })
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

// The examples of the packs are read while the menu is open, and the block they make is drawn in late. Where the actions
// stood under the examples, the late block moved every action down the moment it arrived: a click aimed at Duplicate
// landed on the sample that had just taken its place. The actions stand above the examples now, so a late block moves
// nothing that a click may be aimed at.
describe('the diagrams menu with its examples read', () => {
  it('stands the actions above the examples, so the examples arriving late cannot move a button under the pointer', async () => {
    await bundledExamples()

    const html = renderToStaticMarkup(<DiagramsMenu />)

    const actions = html.indexOf('diagrams__actions')
    const examples = html.indexOf('diagrams__heading')
    expect(actions).toBeGreaterThan(-1)
    expect(examples).toBeGreaterThan(-1)
    expect(actions).toBeLessThan(examples)
    // The sample that took Duplicate's place that day sits below it now, wherever the menu is scrolled to.
    expect(html.indexOf('>Duplicate<')).toBeLessThan(html.indexOf('GCP data lake'))
  })

  it('draws the examples with the menu when they have been read before, without waiting for another read', () => {
    const html = renderToStaticMarkup(<DiagramsMenu />)

    expect(html).toContain('diagrams__heading')
    expect(html).toContain('GCP data lake')
  })
})

describe('the level beside the name of the diagram', () => {
  it('says what level the open diagram is drawn at', () => {
    useDiagram.setState({ model: { ...useDiagram.getState().model, level: 'containers' } })

    const said = renderToStaticMarkup(<DiagramsMenu />)

    expect(said).toContain('topbar__level')
    expect(said).toContain('Containers')
  })

  it('says nothing of a level when the diagram is drawn at none', () => {
    useDiagram.setState({ model: { ...useDiagram.getState().model, level: undefined } })

    expect(renderToStaticMarkup(<DiagramsMenu />)).not.toContain('topbar__level')
  })
})
