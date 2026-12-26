import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { questionKey } from '../rules/engine.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import { edge, model, node, stored } from '../testing/fixtures.ts'
import { portfolioScan, portfolioFacts } from './portfolio.ts'
import { questionWords, reviewCards } from './reviewCounts.ts'
import { systemReviewOf } from './systemReview.ts'
import { factsOf } from './systemMap.ts'
import mapCss from '../panels/map.css?raw'
import inspectorCss from '../panels/inspector.css?raw'
import statusCss from '../styles/app-bar.css?raw'

const finding: Finding = {
  packId: 'one', ruleId: 'check', severity: 'high', question: 'Verified?', why: 'Required.',
  kind: 'invariant', outcome: 'violated', targetId: 'a',
}

it('counts invariant cards once, including answered and set-aside cards', () => {
  const unknown = { ...finding, outcome: 'unverified' as const, targetId: 'c', ruleId: 'other' }
  const findings = [finding, { ...finding, targetId: 'b' }, unknown]
  const initial = reviewCards(model(), findings)
  expect(initial.counts).toEqual({ questions: 2, places: 3, proven: 1, unverified: 1 })
  expect(questionWords(initial.counts)).toBe('2 questions in 3 places')
  const comments = [{ id: 'c', target: questionKey(initial.open[0]!), author: 'QA', at: '2026-01-01', text: 'Reviewed' }]
  const after = reviewCards({ ...model(), comments, dismissed: [findingKey(unknown)] }, findings)
  expect(after.counts).toEqual({ questions: 0, places: 0, proven: 1, unverified: 1 })
  expect(questionWords(reviewCards(model(), [finding]).counts)).toBe('1 question')
})

it('includes a named view once in system and portfolio totals and excludes it from containment', () => {
  const root = stored('cards-root', 'Root', [{ ...node('api', 'service'), views: [{ label: 'Deploy', diagram: 'cards-view' }] }])
  const view = stored('cards-view', 'Deployment', [], {
    model: model([node('one', 'service'), node('two', 'service')], [edge('one', 'two')]),
    parent: { diagramId: root.id, blockId: 'api' },
  })
  const review = systemReviewOf([root, view], root.id)
  const own = factsOf(root, packsOfModel).questions
  expect(review.subtree.get(root.id)).toBe(own)
  expect(review.total).toBeGreaterThan(own)
  expect(review.total).toBe(own + factsOf(view, packsOfModel).questions)
  const scan = portfolioScan(0, false)
  scan.add(root, root.model, [root, view, view], packsOfModel)
  expect(portfolioFacts(scan.finish(), 1, 100)[0]!.counts).toEqual(review.counts)
})

it('keeps advisory question badges neutral even for high severity', () => {
  const { counts } = reviewCards(model(), [{ ...finding, kind: 'advisory', outcome: undefined }])
  expect(counts.proven + counts.unverified).toBe(0)
  expect(mapCss.split('.map-tree__status {')[1]?.split('}')[0]).not.toContain('--high')
  expect(mapCss).toMatch(/status\[data-status="!"\] \{\s*color: var\(--high\)/)
  for (const [css, selector] of [ [inspectorCss, '.tab__badge'], [statusCss, '.statusbar__questions']] as const) {
    const rule = css.split(selector + ' {')[1]?.split('}')[0]
    expect(rule).toContain('var(--accent-strong)')
    expect(rule).not.toContain('--high')
  }
})
