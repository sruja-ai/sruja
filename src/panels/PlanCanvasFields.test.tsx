import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { PlanCanvasFields } from './PlanCanvasFields.tsx'

it('protects review records when changing an account connection and excludes duplicate destinations', () => {
  const drawing = model(['a', 'b', 'c'].map(id => node(id, 'service')), [
    edge('a', 'b', {}, 'e'), edge('a', 'c', {}, 'other'),
  ])
  const fields = () => renderToStaticMarkup(<PlanCanvasFields model={drawing} id="e" change={() => {}} />)
  expect(fields()).toMatch(/<option[^>]*value="c"[^>]*disabled/)
  drawing.dismissed = ['core-no-timeout:e']
  expect(fields()).toMatch(/name="plan-connection-to" disabled/)
  expect(fields()).toContain('Resolve it before changing its endpoints')
})
