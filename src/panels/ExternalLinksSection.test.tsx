import { ReactFlowProvider } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalLink } from '../model/types.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
import { ExternalLinksOmitted } from './ExternalLinksOmitted.tsx'
import { ExternalLinksSection } from './ExternalLinksSection.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const draw = (externalLinks?: ExternalLink[]) => {
  useDiagram.setState({ model: model([{ ...node('svc1', 'service'), ...(externalLinks ? { externalLinks } : {}) }]) })
  return renderToStaticMarkup(
    <ReactFlowProvider>
      <ExternalLinksSection target={{ kind: 'block', id: 'svc1' }} />
    </ReactFlowProvider>,
  )
}

beforeEach(() => useDiagram.setState(createInitialState(), true))

describe('the links of a block', () => {
  it('offers to add one, and shows no list, where there are none', () => {
    const html = draw()
    expect(html).toContain('Add a link')
    expect(html).not.toContain('<ul')
  })

  it('shows the host under a label that claims another, and opens without telling the site where from', () => {
    const html = draw([{ url: 'https://tracker.internal:8080/t/42?a=1&b=2#c', label: 'github.com/acme' }])
    expect(html).toContain('href="https://tracker.internal:8080/t/42?a=1&amp;b=2#c"')
    expect(html).toContain('target="_blank" rel="noopener noreferrer"')
    expect(html).toMatch(/external-links__host">tracker\.internal:8080</)
    expect(html).toContain('aria-label="Copy address of github.com/acme"')
    expect(html).toContain('aria-label="Remove link github.com/acme"')
  })

  it('treats every host alike, and loads nothing from any of them', () => {
    const shape = (host: string) => draw([{ url: `https://${host}/42` }]).replaceAll(host, 'HOST')
    const familiar = ['acme.atlassian.net', 'linear.app', 'github.com'].map(shape)
    expect(new Set([...familiar, shape('tracker.internal')]).size).toBe(1)
    expect(familiar[0]).not.toMatch(/<img|<iframe|<link|src=/)
  })
})

it('says links are left out of a shared copy only when there are some to leave out', () => {
  try {
    useDiagrams.setState({ shareHasExternalLinks: () => true })
    expect(renderToStaticMarkup(<ExternalLinksOmitted />)).toContain('left out of the shared copy')
    useDiagrams.setState({ shareHasExternalLinks: () => false })
    expect(renderToStaticMarkup(<ExternalLinksOmitted />)).toBe('')
  } finally {
    useDiagrams.setState(createDiagramsState(), true)
  }
})
