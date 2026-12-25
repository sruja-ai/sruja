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

  // Bringing the result into view is done in a page, which a server that draws a page once has none of. So it is
  // read from the source, as the review's cards are. The sheet itself is the one that scrolls, so the picker that a
  // long list fills is held to a height of its own in the style sheet.
  it('brings the result into view when a design is picked, and keeps the picker to a height of its own', () => {
    const [result] = Object.values(import.meta.glob<string>('./ComparisonResult.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [dialog] = Object.values(import.meta.glob<string>('./CompareDialog.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [sheet] = Object.values(import.meta.glob<string>('./sheets.css', { eager: true, query: '?raw', import: 'default' }))

    // The result is drawn below the list, out of view once the list fills the sheet: a pick brings it into view...
    expect(result).toMatch(/scrollIntoView\(\{ block: 'nearest' \}\)/)
    // ...and the focus stays where it was, in the list: whoever picked with the keys keeps their place in it.
    expect(result).not.toMatch(/querySelector<HTMLElement>\('\.compare__group-title'\)\?\.focus\(\)/)
    expect(result).not.toContain('tabIndex={-1}')
    // Each pick of its own is brought into view, not only the first.
    expect(dialog).toMatch(/key=\{picked\.id\}/)
    // The list of diagrams scrolls on its own, so a long one does not push the result out of the sheet.
    expect(sheet).toMatch(/\.compare__picker\s*\{[^}]*?max-height:[^}]*?overflow-y:\s*auto/s)
  })

  // Whether the packs of the build have been read is a matter of what happened before the sheet was
  // opened, which a page drawn once cannot show. So the asking is read from the source: the result
  // reads the other design's packs after the packs of the build are in, and says the comparison again.
  it('asks for the packs of the build before it says what the other design runs', () => {
    const [dialog] = Object.values(import.meta.glob<string>('./ComparisonResult.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(dialog).toMatch(/otherPacksOf\(other\)/)
    expect(dialog).toMatch(/setOtherPacks\(read\)/)
    // A read of the packs that comes to nothing is held, so the page is not shaken by it: the comparison
    // stands on what it can name, which is core alone.
    expect(dialog).toMatch(/otherPacksOf\(other\)[\s\S]{0,180}\.catch\(/)
  })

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
      useUi.setState({ comparisonShown: null, viewOnly: false })
    })

    it('does not offer it, and says how to get a design to compare against', () => {
      expect(text()).not.toContain('Service, inside')
      expect(text()).toContain('duplicate this diagram')
    })

    it('says to start editing first while the diagram is only looked at, since no copy can be made then', () => {
      expect(text()).not.toContain('Edit diagram')
      useUi.setState({ viewOnly: true })
      expect(text()).toContain('first choose Edit diagram under More. Open the Library, duplicate this diagram')
    })

    it('still opens on it when it is already marked on the canvas', () => {
      useUi.setState({ comparisonShown: { otherId: 'inside', otherName: 'Service, inside', other: { model: model(), packs: [core] } } })
      expect(text()).toContain('What is drawn differently')
      expect(text()).toContain('Service, inside')
    })
  })
})

describe('the environment of a deployed import (whole-PR review)', () => {
  it('starts empty, so the scope is not the source twice over', () => {
    const [source] = Object.values(import.meta.glob<string>('./CompareDeployed.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toMatch(/setScopeName\(''\)/)
    expect(source).not.toMatch(/setScopeName\(res\.source\)/)
  })
})
