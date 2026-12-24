import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { outlineKinds } from '../model/fromOutline.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { DescribePreview, DescribeSheet, OutlineConnections } from './DescribeSheet.tsx'
import { submitDescribed, withKindAt } from './describeKinds.ts'

describe('the sheet for describing a system', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([]) })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ describing: false })

    expect(renderToStaticMarkup(<DescribeSheet />)).toBe('')
  })

  it('offers the outline to write, and names the first press for what it shows', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Describe your system')
    expect(said).toContain('Show types and connections')
    expect(said).not.toContain('Draw it')
    expect(said).not.toContain('flowchart in')
    expect(said).toContain('one thing a line')
    expect(said).toContain('deeper line')
  })

  it('asks what the drawing is called, and says the kinds are shown first', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Described system')
    expect(said).toContain('Name')
    expect(said).toContain('shown before anything is drawn')
  })

  it('takes the words of an outline or a flowchart pasted in Mermaid', () => {
    useUi.setState({ describing: true })

    const said = renderToStaticMarkup(<DescribeSheet />)

    expect(said).toContain('Outline')
    expect(said).toContain('Paste Mermaid')
  })
})

describe('the kinds shown before anything is drawn', () => {
  const lines = outlineKinds(['API gateway', '  Payments service', '    Stripe'].join('\n'))

  it('grows to reach the line the person answered, even past what was said so far', () => {
    // The first kind said may be of the last line: the lines before it were read and left as guessed.
    expect(withKindAt([], 2, 'queue')).toEqual(['', '', 'queue'])
    expect(withKindAt(['service'], 0, 'database')).toEqual(['database'])
    expect(withKindAt(['service'], 1, 'database')).toEqual(['service', 'database'])
  })

  it('lists each thing of the outline with its name and a kind to change', () => {
    const said = renderToStaticMarkup(<DescribePreview lines={lines} overrides={[]} onKind={() => {}} />)

    expect(said).toContain('API gateway')
    expect(said).toContain('· Payments service')
    expect(said).toContain('· · Stripe')
    expect(said).toContain('Kind of API gateway')
    expect(said).toContain('Kind of Payments service')
    expect(said).toContain('Kind of Stripe')
  })

  it('stands each kind where the person put it, and offers every kind of the core', () => {
    const said = renderToStaticMarkup(<DescribePreview lines={lines} overrides={['', 'database', 'queue']} onKind={() => {}} />)

    expect(said).toContain('<option value="" selected="">API gateway (guessed)</option>')
    expect(said).toContain('<option value="unclassified">Decide later</option>')
    expect(said).toMatch(/<option[^>]*value="database"[^>]*selected|<option[^>]*selected[^>]*value="database"/)
    expect(said).toMatch(/<option[^>]*value="queue"[^>]*selected|<option[^>]*selected[^>]*value="queue"/)
    expect(said).toContain('Search index')
    expect(said).toContain('Identity provider')
    expect(said).toContain('CDN')
    expect(said).toContain('Event log')
  })

  it('keeps the describe dialog open when persistence is refused', async () => {
    const { createDiagramsState, useDiagrams, useDiagramStorage } = await import('../state/diagrams.ts')
    const { node } = await import('../testing/fixtures.ts')
    const entries = new Map<string, string>()
    const okStorage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(okStorage)
    await useDiagrams.getState().importModel(model([node('orig', 'service')]), 'Existing')
    useDiagramStorage({
      ...okStorage,
      setItem: () => {
        throw new Error('full')
      },
    })
    useUi.setState({ describing: true })

    expect(await submitDescribed('outline', 'API gateway\n  Orders service', '', '', '', [], 'My system')).toBe(false)
    expect(useUi.getState().describing).toBe(true)
  })
})

describe('outline connections', () => {
  const outline = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'

  it('shows directed suggestions and native selects for keyboard editing', () => {
    const html = renderToStaticMarkup(<OutlineConnections outline={outline} overrides={[]} interactions={{}} onChange={() => {}} />)
    expect(html).toContain('Orders API → Real-time stream')
    expect(html).toContain('aria-label="Interaction from Orders API to Billing API"')
    expect(html).toContain('value="sends" selected=""')
    expect(html).toContain('value="call" selected=""')
    expect(html).toContain('value="unspecified"')
  })

  it('updates suggestions on type changes while retaining explicit choices', () => {
    const html = renderToStaticMarkup(<OutlineConnections outline={outline} overrides={['', '', 'cache', 'queue']} interactions={{ 3: 'unspecified' }} onChange={() => {}} />)
    expect(html).toContain('value="reads" selected=""')
    expect(html).toContain('value="unspecified" selected=""')
    expect(html).not.toContain('value="sends" selected=""')
  })
})
