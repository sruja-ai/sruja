import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { CompareDialog, ComparisonResult } from './CompareDialog.tsx'

/** A design and a proposed one: two replicas, and a service sized for 1,200 requests a second. */
const mine = () =>
  model(
    [node('lb1', 'load-balancer'), node('svc1', 'service'), { ...node('db1', 'database'), name: 'Orders DB' }],
    [edge('lb1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
  )
const proposed = () => ({
  ...mine(),
  nodes: mine().nodes.map((n) =>
    n.id === 'db1' ? { ...n, props: { replicas: 2 } } : n.id === 'svc1' ? { ...n, props: { requestsPerSecond: 1200 } } : n,
  ),
})

describe('the comparison of two designs', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: mine() })
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('says what the proposed design settles, keeps and adds, each question with its strength and what it is about', () => {
    const said = renderToStaticMarkup(<ComparisonResult mine={mine()} other={proposed()} packs={[core]} otherName="The proposal" />)

    expect(said).toContain('Settled by The proposal')
    expect(said).toContain('What happens if the primary')  // the question of the replicas rule, named by its id in compare.test.ts
    expect(said).toContain('Asked by both designs')
    expect(said).toContain('What happens when this instance dies?')
    expect(said).toContain('Added by The proposal')
    expect(said).toContain('How much data does this hold over time?')
    expect(said).toContain('Orders DB')
  })

  it('says each question in the names of the design the review asked it of, even when the drawings gave their blocks the same ids', () => {
    // Two designs drawn separately: nextId gave both a svc1 and a db1, and they name different things.
    const drawnApart = model(
      [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }],
      [edge('svc1', 'db1', { interaction: 'read-write' })],
    )
    const apart = model(
      [{ ...node('svc1', 'service'), name: 'Peak handler', props: { requestsPerSecond: 1200 } }, { ...node('db1', 'database'), name: 'Archive store' }],
      [edge('svc1', 'db1')],
    )

    const said = renderToStaticMarkup(<ComparisonResult mine={drawnApart} other={apart} packs={[core]} otherName="Drawn apart" />)

    // The peak question is the other design's, asked of its svc1: it is said in the Peak handler's name, not the Orders API that happens to hold the same id here.
    expect(said).toContain('Peak handler')
    // What both designs are asked, and what this one is asked alone, is still said in this design's names.
    expect(said).toContain('Orders API')
    expect(said).toContain('Orders DB')
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ comparing: false })

    expect(renderToStaticMarkup(<CompareDialog />)).toBe('')
  })

  it('offers the other diagrams by name, and not the one that is open', () => {
    useUi.setState({ comparing: true })
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.setState({
      id: 'mine-1',
      listing: [
        { id: 'mine-1', name: 'Orders today', savedAt: 1 },
        { id: 'other-1', name: 'Orders proposed', savedAt: 2 },
      ],
    })

    const said = renderToStaticMarkup(<CompareDialog />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    expect(said).toContain('Orders proposed')
    expect(said).not.toContain('Orders today')
  })
})
