import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Step } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { Player } from './Player.tsx'

vi.mock('./Drawing.tsx', () => ({ Drawing: () => null }))

function renderPlayer(steps: Step[], query = ''): string {
  vi.stubGlobal('document', { fullscreenEnabled: false })
  const blocks = [node('a', 'service'), node('b', 'service')]
  const nodes = query.includes('system-')
    ? [node('Dispatch', 'group'), ...blocks.map(block => ({ ...block, parent: 'Dispatch' }))]
    : blocks
  const base = model(nodes, [edge('a', 'b')])
  return renderToStaticMarkup(
    <Player
      drawing={{
        ok: true,
        id: 'd1',
        name: 'Ping',
        model: { ...base, flows: [{ id: 'ping', name: 'Ping', brief: steps[0]?.scene ? true : undefined, steps }] },
        others: [],
        leftOut: [],
        warnings: [],
      }}
      app={new URL('https://app.sruja.ai/' + query)}
    />,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Player scenario step count caption', () => {
  it('uses singular "1 step" for a scenario with one step', () => {
    const html = renderPlayer([
      { id: 's1', type: 'message', caption: 'Send ping', edge: 'a->b' },
    ])
    expect(html).toContain('<strong>Ping · 1 step</strong>')
  })

  it('uses plural "2 steps" for a scenario with two steps', () => {
    const html = renderPlayer([
      { id: 's1', type: 'message', caption: 'Send ping', edge: 'a->b' },
      { id: 's2', type: 'response', caption: 'Return pong', edge: 'a->b' },
    ])
    expect(html).toContain('<strong>Ping · 2 steps</strong>')
  })
})

it.each(['system-ride-matching-late', 'learn-banking'])('introduces %s with the complete diagram', example => {
  const html = renderPlayer([{ id: 's1', type: 'message', caption: 'Send ping', edge: 'a->b' }], '?example=' + example)
  expect(html).toContain('System overview')
  if (example.startsWith('system-')) {
    expect(html).toContain('system-map')
    expect(html).toContain('Dispatch')
    expect(html).toContain('a · b')
  } else {
    expect(html).toContain('class="system-links"')
    expect(html).toContain('→')
  }
  expect(html).toContain('Press Play to follow')
  expect(html).not.toContain('Send ping')
})

it('shows a heading-only brief scene in the embed', () => {
  expect(renderPlayer([{ id: 's', type: 'note', caption: '', scene: { heading: 'A private copy', purpose: 'Outcome' } }])).toContain('A private copy')
})
