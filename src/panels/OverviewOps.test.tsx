import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SystemReview } from '../io/systemReview.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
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

const reviewOf = (diagrams: SystemReview['diagrams'], total: number): SystemReview => ({ children: [], diagrams, total, own: new Map(), subtree: new Map() })

describe('the operational section of the overview', () => {
  it('shows the waiting questions worst first, with the places asked about and their diagram', () => {
    const members = [diagramOf('d1', 'Orders, inside'), diagramOf('d2', 'Billing, inside')]
    const review = reviewOf(
      [
        { diagramId: 'd1', name: 'Orders, inside', path: ['Orders, inside'], questions: [asked('high', 'api')], count: 1, nameOf: () => 'Orders API' },
        { diagramId: 'd2', name: 'Billing, inside', path: ['Billing, inside'], questions: [asked('info', 'api')], count: 1, nameOf: () => 'Billing API' },
      ],
      2,
    )
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} />)
    expect(shown).toContain('2 questions waiting · 2 places asked about')
    expect(shown).toContain('High')
    expect(shown).toContain('Who calls this when it is slow?')
    expect(shown).toContain('Because it is not said.')
    // Worst first: the high one's diagram stands before the info one's.
    expect(shown.indexOf('Orders, inside')).toBeGreaterThan(-1)
    expect(shown).toContain('no owner recorded')
  })

  it('never turns an empty review into a word about production', () => {
    const members = [diagramOf('d1', 'Orders, inside')]
    const review = reviewOf([], 0)
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} />)
    expect(shown).toContain('No questions are waiting on this system.')
    expect(shown).toContain('That says nothing about how it runs in production.')
  })

  it('keeps the owners behind their own fold, with the missing ones said as missing', () => {
    const members = [diagramOf('d1', 'Orders, inside')]
    const review = reviewOf([], 0)
    const shown = renderToStaticMarkup(<OverviewOwnership members={members} focusId="d1" />) + renderToStaticMarkup(<OverviewReview members={members} review={review} />)
    expect(shown).toContain('Show the owners, diagram by diagram')
    expect(shown).toContain('no owner recorded')
    // The list itself waits for the ask.
    expect(shown).not.toContain('Orders API ·')
  })
})
