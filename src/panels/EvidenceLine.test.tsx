import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EvidenceLine } from './EvidenceLine.tsx'

describe('EvidenceLine', () => {
  it('tucks tool, date, and confidence inside a details disclosure', () => {
    const html = renderToStaticMarkup(
      <EvidenceLine
        entry={{ origin: 'inferred', tool: 'outline import', at: '2026-12-20T12:00:00Z', confidence: 0.6 }}
        what="Instances"
        onConfirm={vi.fn()}
      />,
    )
    expect(html).toContain('Inferred')
    expect(html).toContain('evidence__assumed')
    expect(html).toContain('assumed')
    expect(html).toContain('Confirm this value')
    expect(html).toMatch(/<details class="evidence__details"><summary class="evidence__details-summary">Details<\/summary>[\s\S]*by outline import[\s\S]*on 2026-12-20[\s\S]*confidence 0\.6[\s\S]*<\/details>/)
  })

  it('omits the details disclosure when no tool, actor, date, or confidence is present', () => {
    const html = renderToStaticMarkup(<EvidenceLine entry={{ origin: 'human' }} />)
    expect(html).toContain('Entered by a person')
    expect(html).not.toContain('<details')
    expect(html).not.toContain('Confirmed')
    expect(html).not.toContain('assumed')
  })

  it('keeps the source and actor visible for an unknown without offering to confirm a missing value', () => {
    const html = renderToStaticMarkup(
      <EvidenceLine entry={{ origin: 'inferred', actor: 'Agent', tool: 'file.ts', certainty: 'unknown' }} onConfirm={vi.fn()} />,
    )
    expect(html).toContain('Unknown')
    expect(html).toContain('by Agent')
    expect(html).toContain('Source file.ts')
    expect(html).not.toContain('assumed')
    expect(html).not.toContain('Confirm this value')
  })

  it('shows Confirmed only when explicitly confirmed', () => {
    const html = renderToStaticMarkup(
      <EvidenceLine
        entry={{ origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-21T00:00:00Z' }}
      />,
    )
    expect(html).toContain('Confirmed by Ada on 2026-12-21')
    expect(html).not.toContain('evidence__assumed')
    expect(html).not.toContain('Confirm this value')
    expect(html).toContain('by outline import')
  })
})
