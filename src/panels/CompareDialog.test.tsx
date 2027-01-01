import { compareWith } from '../canvas/comparisonMarks.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import { core } from '../packs/core/manifest.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { CompareDialog } from './CompareDialog.tsx'
import { ComparisonResult } from './ComparisonResult.tsx'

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
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [], comparing: false, compareMode: 'diagrams' })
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

  it('reverses both the review and the settings without claiming delivery', () => {
    const compare = (reverse: boolean) => renderToStaticMarkup(
      <ComparisonResult mine={mine()} other={proposed()} packs={[core]} otherName="Tomorrow" withDrawing evolution={{ openName: 'Today', reverse }} />,
    ).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    const forward = compare(false)
    expect(forward).toMatch(/New in target.*How much data.*No longer raised in target.*What happens if the primary/)
    expect(forward).not.toContain('Settled by')
    expect(forward).not.toContain('Built')
    expect(forward).toContain('1 (default) → 2')
    const backward = compare(true)
    expect(backward).toMatch(/New in target.*What happens if the primary.*No longer raised in target.*How much data/)
    expect(backward).toContain('2 → 1 (default)')
  })

  it('offers to show the differences on the diagram only when something drawn here differs', () => {
    const shown = (other: ReturnType<typeof mine>) => renderToStaticMarkup(<ComparisonResult mine={mine()} other={other} packs={[core]} otherName="The proposal" withDrawing onShow={() => {}} />)
    expect(shown(proposed())).toContain('Show on the diagram')
    expect(shown(mine())).not.toContain('Show on the diagram')
    expect(shown({ ...mine(), nodes: [...mine().nodes, node('extra', 'service')] })).not.toContain('Show on the diagram')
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

  // Whether a pick brings the result to the start of the sheet, whether a second, different pick does
  // it again, whether the keyboard keeps its place in the list, and whether a long list scrolls at a
  // height of its own, is walked in the browser in scripts/smoke-compare.mjs.

  // Whether the packs of the build are read, and what a read that comes to nothing leaves on the page,
  // is asked of the result itself in ComparisonResult.test.tsx, on a page whose effect is run by hand.

  it('is not on show until it is asked for', () => {
    useUi.setState({ comparing: false })

    expect(renderToStaticMarkup(<CompareDialog />)).toBe('')
  })

  it('offers resource inventory in the same sheet that compares deployed files', () => {
    useUi.getState().setComparing(true, 'deployed')
    const said = renderToStaticMarkup(<CompareDialog />)
    expect(said).toContain('id="compare-tab-deployed" type="button" role="tab" aria-controls="compare-tab-panel" aria-selected="true"')
    expect(said).toContain('id="compare-tab-resources" type="button" role="tab" aria-controls="compare-tab-panel"')
    expect(said).toContain('Resource inventory')
    expect(said).toContain('compare-deployed-file')
    expect(said).not.toContain('compare-resources-mapping')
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

  describe('with a diagram inside the open one', () => {
    const text = () => renderToStaticMarkup(<CompareDialog />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    beforeEach(() => {
      const entries = new Map<string, string>()
      const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
      vi.stubGlobal('localStorage', storage)
      const saved = savedWith(
        [stored('orders', 'Orders', mine().nodes, { systemId: 'one' }), stored('inside', 'Service, inside', [], { systemId: 'one', parent: { diagramId: 'orders', blockId: 'svc1' } })],
        { systems: { one: systemRecord('one', 'Orders', 'orders') } },
      )
      saveSaved(saved, storage)
      useDiagrams.setState(createDiagramsState(), true)
      useDiagrams.setState({ id: 'orders', listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
      useUi.setState({ comparing: true, comparisonShown: null })
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      useUi.setState({ comparisonShown: null })
    })

    it('does not offer it, and says how to get a design to compare against', () => {
      expect(text()).not.toContain('Service, inside')
      expect(text()).toContain('duplicate this diagram')
    })

    it('still opens on it when it is already marked on the canvas', () => {
      useUi.setState({ comparisonShown: { otherId: 'inside', otherName: 'Service, inside', marksFor: compareWith({ model: model(), packs: [core] }) } })
      expect(text()).toContain('What is drawn differently')
      expect(text()).toContain('Service, inside')
    })
  })
})

// Whether the environment of a deployed import starts empty, and starts over for a second file, is
// asked of the panel itself in CompareDeployedBehavior.test.tsx, on a page whose events are worked by hand.
