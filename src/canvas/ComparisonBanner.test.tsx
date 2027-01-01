import { compareWith } from './comparisonMarks.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { model } from '../testing/fixtures.ts'
import { ComparisonBanner } from './ComparisonBanner.tsx'
import type { ComparisonMarks } from './comparisonMarks.ts'

const shown = { otherId: 'd2', otherName: 'With a queue', marksFor: compareWith({ model: model([], []), packs: [] }) }
const marksOf = (counts: ComparisonMarks['counts']): ComparisonMarks => ({ blocks: new Map(), connections: new Map(), dimmed: { blocks: new Set(), connections: new Set() }, counts })
const markup = (counts: ComparisonMarks['counts']) => renderToStaticMarkup(<ComparisonBanner shown={shown} marks={marksOf(counts)} />)

it('names the other design, the counts, and what is not drawn here', () => {
  const said = markup({ onlyHere: 2, changed: 1, onlyThere: 3 })
  expect(said).toContain('Compared with <strong>With a queue</strong>')
  expect(said).toContain('2 only here')
  expect(said).toContain('1 set differently')
  expect(said).toContain('3 only there, not drawn here')
  expect(said).toContain('Back to comparison')
  expect(said).toContain('Stop')
})

it('leaves out a count of nothing, and says when nothing differs any more', () => {
  expect(markup({ onlyHere: 0, changed: 1, onlyThere: 0 })).not.toMatch(/only here|only there/)
  expect(markup({ onlyHere: 0, changed: 0, onlyThere: 0 })).toContain('No differences left')
})

it('draws nothing while the marks are hidden', () => {
  expect(renderToStaticMarkup(<ComparisonBanner shown={shown} marks={null} />)).toBe('')
})
