import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { node } from '../testing/fixtures.ts'
import { ChangeBlockType } from './ChangeBlockType.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

describe('ChangeBlockType', () => {
  it('starts collapsed with a keyboard-accessible button', () => {
    const html = renderToStaticMarkup(<ChangeBlockType node={node('queue', 'queue')} />)
    expect(html).toMatch(/<button type="button"[^>]*aria-expanded="false">Change type<\/button>/)
    expect(html).not.toContain('Apply type')
  })

  it.each(['group', 'note', 'unknown'])('omits the editor for %s', (type) => {
    expect(renderToStaticMarkup(<ChangeBlockType node={node('block', type)} />)).toBe('')
  })
})
