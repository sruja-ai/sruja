import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { portfolioFacts, portfolioScan } from '../io/portfolio.ts'
import { model, node } from '../testing/fixtures.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { ServiceTargets, TrafficPlanning } from './TrafficPlanning.tsx'

function scan(count: number, sized: boolean) {
  const portfolio = portfolioScan(Date.now(), false)
  const drawing = model([node('api', 'service', sized ? { instances: 3, requestsPerSecond: 100 } : {})])
  for (let i = 0; i < count; i++) {
    portfolio.add({ id: String(i), name: 'Checkout' }, drawing, [{ id: 'main', name: 'Shop', model: drawing }], packsOfModel)
  }
  return portfolio.finish()
}

it('shows only the first hundred options and gives repeated names different positions', () => {
  const html = renderToStaticMarkup(<ServiceTargets portfolio={scan(101, true)} targets={new Map()} update={vi.fn()} />)
  expect(html).toContain('Find a system, diagram or service')
  expect(html).toContain('Showing the first 100 of 101 services')
  expect(html).toContain('Checkout / Shop / api (#1.1.1)')
  expect(html).toContain('Checkout / Shop / api (#100.1.1)')
  expect(html).not.toContain('Checkout / Shop / api (#101.1.1)')
})

it('distinguishes a selection with no matches, unknown loads, and known zero extra instances', () => {
  const render = (count: number, known: boolean) => renderToStaticMarkup(
    <TrafficPlanning shown={portfolioFacts(scan(count, known), 3, 100)} factor={3} limit={100} select={vi.fn()} />,
  )
  expect(render(0, true)).toContain('No systems match')
  expect(render(1, false).match(/<td>Unknown<\/td>/g)).toHaveLength(5)
  const sized = render(1, true)
  expect(sized).toContain('aria-label="Use 3× peak" aria-pressed="true"')
  expect(sized).toContain('<td>0 of 1</td><td>0</td><td>0</td>')
  expect(sized).toContain('<td>1 of 1</td><td>0</td><td>7</td>')
})
