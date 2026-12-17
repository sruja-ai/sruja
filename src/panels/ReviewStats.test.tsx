import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSaved } from '../io/storage.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
import { ReviewStats } from './ReviewStats.tsx'

// The kept diagrams are read when the fold asks for them, and not while the surface is drawn: the review stands open by
// default, and a read of the whole book per draw would be a read too many. The read is counted here through a stand-in
// of the storage, so a read that slips into the body of the review is caught the way a person would catch it — the page
// drawn and drawn again, and the book never opened. One blind spot to know: effects never run under a page drawn once,
// so a read moved into a useEffect would go unseen by the count here and by the pin below alike. This holds the draws,
// not every road to the storage. The fold's own open is React's, which a page drawn once cannot open, so the asking
// itself is read from the source at the foot of this file.
vi.mock('../io/storage.ts', async (original) => {
  const real = await original<typeof import('../io/storage.ts')>()
  return { ...real, loadSaved: vi.fn(real.loadSaved) }
})

const reads = vi.mocked(loadSaved)

beforeEach(() => {
  reads.mockClear()
  useDiagram.setState(createInitialState(), true)
})

describe('what the review has asked, counted', () => {
  it('stands folded shut, the fold the only thing on show', () => {
    const html = renderToStaticMarkup(<ReviewStats />)

    expect(html).toContain('What the review has asked, counted')
    expect(html).toMatch(/aria-expanded="false"/)
    expect(html).not.toContain('<table')
  })

  it('reads the kept diagrams not at all while it is drawn, however the drawing changes beneath it', () => {
    renderToStaticMarkup(<ReviewStats />)
    useDiagram.setState({ model: model([node('svc1', 'service'), node('db1', 'database')]) })
    renderToStaticMarkup(<ReviewStats />)
    useDiagram.setState({ model: model([node('svc1', 'service')]) })

    expect(reads).not.toHaveBeenCalled()
  })
})

// The fold's open is React's own state; a page drawn once cannot open it, so the asking — the read behind the toggle,
// and behind no other turn — is read from the source, as the wiring-only facts are.
describe('the read behind the fold', () => {
  it('is asked when the fold is opened, and of no other turn', () => {
    const [stats] = Object.values(import.meta.glob<string>('./ReviewStats.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(stats).toMatch(/const toggle = \(\) => \{\s*if \(!open\) setDiagrams\(loadSaved\(\)/)
    expect(stats).not.toMatch(/const diagrams = loadSaved\(\)/)
  })
})
