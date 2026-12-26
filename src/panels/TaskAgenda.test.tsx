import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { PortfolioSystem } from '../io/portfolio.ts'
import { TaskAgenda } from './TaskAgenda.tsx'

const system: PortfolioSystem = {
  id: 'private-link', name: 'Checkout', drawings: [], incomplete: false, owner: 'Commerce',
  tasks: [
    { owner: 'QA', due: '2026-04-30', version: 3 },
    { owner: 'SRE', due: '2026-05-01', version: 4 },
  ],
}
function render(systems: PortfolioSystem[], owner = '', overdueOnly = false, complete = true) {
  return renderToStaticMarkup(<TaskAgenda systems={systems} at={new Date(2026, 4, 1, 12).getTime()}
    owner={owner} overdueOnly={overdueOnly} complete={complete} visit={() => {}} />)
}

it('uses the selected owner without exposing link ids or inventing missing thread links', () => {
  const html = render([system], 'SRE')
  expect(html).toContain('SRE · Checkout · v4')
  expect(html).toContain('Today ·')
  expect(html).not.toMatch(/QA|private-link|View discussion/)
})

it('respects the overdue filter and removes the conflicting date selector', () => {
  const html = render([system], '', true)
  expect(html).toContain('QA · Checkout · v3')
  expect(html).not.toMatch(/SRE|task-period/)
})

it('distinguishes missing data from a complete empty scan', () => {
  const html = render([{ ...system, tasks: null }, { ...system, id: 'other', tasks: undefined }])
  expect(html).toContain('1 unavailable · 1 unscanned')
  expect(render([], '', false, false)).toContain('Partial scan')
  expect(render([])).not.toContain('Partial scan')
})

it('shows the earliest 25 tasks initially and counts those remaining', () => {
  const html = render(Array.from({ length: 50 }, (_, i) => ({ ...system, id: String(i) })))
  expect(html.match(/<time /g)).toHaveLength(25)
  expect(html).not.toContain('SRE ·')
  expect(html).toContain('Show more tasks (75 left)')
})
