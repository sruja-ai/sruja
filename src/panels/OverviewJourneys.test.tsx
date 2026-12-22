import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { derivedPathsOf, journeySummariesOf, overviewWordsOf } from './overviewJourneys.ts'
import type { DerivedPath, OverviewWords } from './overviewJourneys.ts'
import { OverviewJourneys } from './OverviewJourneys.tsx'
import type { ContextParticipant, ContextRelation } from './systemOverview.ts'

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const withFlows = (flows: unknown[], over: Partial<StoredDiagram> = {}): StoredDiagram => ({
  ...{ id: 'top', name: 'Top', model: model([named('api', 'service', 'API')]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null },
  ...over,
  model: { ...model([named('api', 'service', 'API')]), flows: flows as never },
})

const participant = (id: string, name: string, role: ContextParticipant['role'], target: { diagramId: string; blockId?: string } | null): ContextParticipant => ({
  id,
  name,
  role,
  typeLabel: null,
  indirect: false,
  unconnected: false,
  target: target === null ? null : { diagramId: target.diagramId, ...(target.blockId === undefined ? {} : { blockId: target.blockId }) },
})

describe('the journeys section of the overview', () => {
  const flow = {
    id: 'f1',
    name: 'A tap to a confirmation email',
    steps: [
      { id: 's1', type: 'intro', caption: 'Someone taps pay.' },
      { id: 's2', type: 'conclusion', caption: 'Paid; the receipt follows.' },
    ],
  }

  it('tells each recorded journey with its beat count, its start and its outcome', () => {
    const members = [withFlows([flow], { id: 'top', name: 'Payments platform' })]
    const words = overviewWordsOf(members)
    const shown = renderToStaticMarkup(<OverviewJourneys members={members} words={words} derived={[]} openPath={null} onOpen={() => {}} />)
    expect(shown).toContain('A tap to a confirmation email')
    expect(shown).toContain('2 steps')
    expect(shown).toContain('Someone taps pay.')
    expect(shown).toContain('Paid; the receipt follows.')
    expect(shown).toContain('in drawing order')
    expect(shown).toContain('aria-label="Play A tap to a confirmation email"')
    expect(shown).toContain('aria-label="Edit A tap to a confirmation email"')
  })

  it('traces the ways through when nothing is recorded, one per way a person reaches out', () => {
    const members = [withFlows([], { id: 'hosp', name: 'Hospital appointments' })]
    const words: OverviewWords = { purpose: null, journeys: [], chosen: false }
    const people: ContextParticipant[] = [
      participant('patient', 'Patient', 'person', { diagramId: 'hosp', blockId: 'patient' }),
      participant('app', 'Patient mobile app', 'client', { diagramId: 'hosp', blockId: 'patientApp' }),
      participant('web', 'Patient web portal', 'client', { diagramId: 'hosp', blockId: 'patientWeb' }),
      participant('sys', 'Hospital appointments', 'system', { diagramId: 'hosp' }),
    ]
    const relations: ContextRelation[] = [
      { id: 'r1', from: 'patient', to: 'app', label: '' },
      { id: 'r2', from: 'patient', to: 'web', label: 'books' },
      { id: 'r3', from: 'app', to: 'sys', label: '' },
      { id: 'r4', from: 'web', to: 'sys', label: '' },
    ]
    const derived: DerivedPath[] = derivedPathsOf(people, relations)
    const shown = renderToStaticMarkup(<OverviewJourneys members={members} words={words} derived={derived} openPath={null} onOpen={() => {}} />)
    expect(shown).toContain('No journeys are recorded.')
    expect(shown).toContain('Patient mobile app → Hospital appointments · traced, not recorded')
    expect(shown).toContain('Patient web portal → Hospital appointments · traced, not recorded')
    expect(shown).toContain('traced, not recorded')
    // The hops wait behind the fold of their path, so the list stays short.
    expect(shown).not.toContain('Open where it is drawn')
  })

  it('says plainly when there is nothing recorded and nothing to trace', () => {
    const members = [withFlows([], { id: 'top', name: 'Top' })]
    const words: OverviewWords = { purpose: null, journeys: [], chosen: false }
    const shown = renderToStaticMarkup(<OverviewJourneys members={members} words={words} derived={[]} openPath={null} onOpen={() => {}} />)
    expect(shown).toContain('No journeys are recorded, and no way through is drawn to trace.')
  })

  it('counts the variants into the telling', () => {
    const members = [
      withFlows(
        [
          { ...flow },
          { id: 'f2', name: 'When the card is refused', base: 'f1', branchAfter: 0, steps: [{ id: 'v1', type: 'fallback', caption: 'Refused.' }] },
        ],
        { id: 'top', name: 'Payments platform' },
      ),
    ]
    const words = overviewWordsOf(members)
    const summaries = journeySummariesOf(members, words)
    expect(summaries[0]).toMatchObject({ variants: 1 })
  })
})
