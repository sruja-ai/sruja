import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SystemReview } from '../io/systemReview.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Question } from '../rules/engine.ts'
import { OverviewOwnership, OverviewReview } from './OverviewOps.tsx'

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const diagramOf = (id: string, name: string): StoredDiagram => ({ id, name, model: model([named('api', 'service', 'Orders API')]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null })

const asked = (severity: Question['severity'], targetId: string): Question => ({
  ruleId: 'core-no-owner',
  packId: 'core',
  severity,
  question: 'Who calls this when it is slow?',
  why: 'Because it is not said.',
  findings: [{ ruleId: 'core-no-owner', packId: 'core', severity, targetId, question: 'Who calls this when it is slow?', why: 'Because it is not said.' }],
})

const reviewOf = (diagrams: SystemReview['diagrams'], total: number): SystemReview => ({ children: [], diagrams, total, counts: { questions: total, places: total, proven: 0, unverified: 0 }, own: new Map(), subtree: new Map() })

describe('the operational section of the overview', () => {
  it('says how fresh the reading is, plainly, and never "as of" a thing that is not a time', () => {
    // One owned part, nothing reviewed: the note ends in the freshness it says, and the singular
    // count names its verb.
    const members = [{ ...diagramOf('d1', 'Orders, inside'), model: { ...model([{ ...named('api', 'service', 'Orders API'), about: { owner: 'Payments team' } }]) } }]
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />)
    expect(shown).toContain('1 of 1 part names an owner.')
    expect(shown).toContain('How fresh the reading is: no diagram of the system has been reviewed.')
    // "Fresh as of" hung a status where a time is asked for, and the all-owned note promised a
    // freshness below that it said right here; neither may come back.
    expect(shown).not.toContain('fresh as of')
    expect(shown).not.toContain('said below')
  })

  it('shows the waiting questions worst first, with the places asked about and their diagram', () => {
    const members = [diagramOf('d1', 'Orders, inside'), diagramOf('d2', 'Billing, inside')]
    const review = reviewOf(
      [
        { diagramId: 'd1', name: 'Orders, inside', path: ['Orders, inside'], questions: [asked('high', 'api')], count: 1, nameOf: () => 'Orders API' },
        { diagramId: 'd2', name: 'Billing, inside', path: ['Billing, inside'], questions: [asked('info', 'api')], count: 1, nameOf: () => 'Billing API' },
      ],
      2,
    )
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} focusId="d1" />)
    expect(shown).toContain('2 questions waiting')
    expect(shown).toContain('High')
    expect(shown).toContain('Who calls this when it is slow?')
    expect(shown).toContain('Because it is not said.')
    // Worst first: the high one's diagram stands before the info one's.
    expect(shown.indexOf('Orders, inside')).toBeGreaterThan(-1)
    expect(shown).toContain('no owner recorded')
  })

  it('says beside each place a question asks about who owns it, where that was read from, or that nobody is recorded', () => {
    const own = { ...named('api', 'service', 'Orders API'), about: { owner: 'Payments team' } }
    const inherited = named('db', 'database', 'Orders store')
    // A diagram's defaults are inherited by every block of it that names no owner of its own, so the block nobody owns
    // stands in a diagram of its own beneath the first.
    const members = [
      { ...diagramOf('d1', 'Orders, inside'), systemId: 's1', model: { ...model([own, inherited]), about: { owner: 'Platform team' } } },
      { ...diagramOf('d2', 'Orders store, inside'), systemId: 's1', parent: { diagramId: 'd1', blockId: 'db' } },
    ]
    const names: Record<string, string> = { api: 'Orders API', db: 'Orders store' }
    const findings = ['api', 'db'].flatMap((targetId) => asked('high', targetId).findings)
    const review = reviewOf(
      [
        { diagramId: 'd1', name: 'Orders, inside', path: ['Orders, inside'], questions: [{ ...asked('high', 'api'), findings }], count: 2, nameOf: (targetId: string) => names[targetId]! },
        { diagramId: 'd2', name: 'Orders store, inside', path: ['Orders, inside', 'Orders store, inside'], questions: [asked('info', 'api')], count: 1, nameOf: () => 'Store API' },
      ],
      3,
    )
    const shown = renderToStaticMarkup(<OverviewReview members={members} review={review} focusId="d1" />)
    // The owner is said as the Ownership tab says it, at the row's own size: only where it was read from is quiet.
    expect(shown).toMatch(/Orders API\s*<\/button>\s*<span class="overview__question-owner"> · Payments team<\/span>/)
    expect(shown).toMatch(/Orders store\s*<\/button>\s*<span class="overview__question-owner"> · Platform team<span class="overview__participant-how"> \(from the diagram\)<\/span><\/span>/)
    expect(shown).toMatch(/Store API\s*<\/button>\s*<span class="overview__participant-how"> · no owner recorded<\/span>/)
  })

  it('says who owns each end of a connection a question asks about, and says a gap once where nobody owns either end', () => {
    const members = [
      {
        ...diagramOf('d1', 'Orders, inside'),
        systemId: 's1',
        model: model(
          [
            { ...named('api', 'service', 'Orders API'), about: { owner: 'Payments team' } },
            named('db', 'database', 'Orders store'),
            named('queue', 'queue', 'Order events'),
          ],
          [edge('api', 'db', {}, 'e1'), edge('db', 'queue', {}, 'e2')],
        ),
      },
    ]
    const questions = [asked('high', 'e1'), asked('high', 'e2')]
    const names: Record<string, string> = { e1: 'Orders API → Orders store', e2: 'Orders store → Order events' }
    const review = reviewOf([{ diagramId: 'd1', name: 'Orders, inside', path: ['Orders, inside'], questions, count: 2, nameOf: (targetId: string) => names[targetId]! }], 2)
    const shown = renderToStaticMarkup(<OverviewReview members={members} review={review} focusId="d1" />)
    expect(shown).toMatch(/Orders API → Orders store\s*<\/button>\s*<span class="overview__question-owner"> · Payments team → <span class="overview__participant-how">no owner recorded<\/span><\/span>/)
    expect(shown).toMatch(/Orders store → Order events\s*<\/button>\s*<span class="overview__participant-how"> · no owner recorded on either end<\/span>/)
  })

  it('says who is responsible for each aspect, once for the diagram that names them, beside the owners and beside the questions', () => {
    const first = diagramOf('d1', 'Orders, inside')
    const responsibilities = [{ aspect: 'security', responsible: 'Platform team' }, { aspect: 'security', responsible: 'Asha' }]
    const members = [{ ...first, systemId: 's1', model: { ...first.model, responsibilities } }, { ...diagramOf('d2', 'Billing, inside'), systemId: 's1', parent: { diagramId: 'd1', blockId: 'api' } }]
    for (const shown of [renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />), renderToStaticMarkup(<OverviewReview members={members} review={reviewOf([], 0)} focusId="d1" />)]) {
      expect(shown).toContain('Orders, inside</span><ul')
      expect(shown.match(/Responsible for security: (Platform team|Asha)</g)).toHaveLength(2)
      expect(shown).not.toContain('Billing, inside')
    }
    expect(renderToStaticMarkup(<OverviewOwnership members={[first]} focusId="d1" />)).not.toContain('esponsible')
  })

  it('never turns an empty review into a word about production', () => {
    const members = [diagramOf('d1', 'Orders, inside')]
    const review = reviewOf([], 0)
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} focusId="d1" />)
    expect(shown).toContain('No questions are waiting on this system.')
    expect(shown).toContain('That says nothing about how it runs in production.')
  })

  it('keeps the owners behind their own fold, with the missing ones said as missing', () => {
    const members = [diagramOf('d1', 'Orders, inside')]
    const review = reviewOf([], 0)
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} focusId="d1" />)
    expect(shown).toContain('Show the owners, diagram by diagram')
    expect(shown).toContain('no owner recorded')
    // The list itself waits for the ask.
    expect(shown).not.toContain('Orders API ·')
  })
})
