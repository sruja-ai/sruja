import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import incident from '../docs/examples/checkout-incident.json?raw'
import fixed from '../docs/examples/checkout-fixed.json?raw'
import { drawingText } from '../src/io/drawings.ts'

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8')

it('opens the same checkout incident as the homepage', async () => {
  const id = page.match(/href="https:\/\/app\.sruja\.ai\/\?example=([^"]+)"/)?.[1]
  expect(JSON.parse((await drawingText(id ?? '')) ?? 'null')).toEqual(JSON.parse(incident))
})

it.each([['incident', incident], ['fixed', fixed]] as const)('shows the %s retry limits and maximum calls', (state, file) => {
  const { edges } = JSON.parse(file) as { edges: { id: string; props: { retries: number } }[] }
  const retries = (id: string) => edges.find(edge => edge.id === id)!.props.retries
  const calls = (1 + retries('e1')) * (1 + retries('e2'))
  expect(page).toContain(`data-checkout="${retries('e1')}"`)
  expect(page).toContain(`id="${state}" data-orders="${retries('e2')}"`)
  expect(page).toContain(`id="${state}-calls">${calls}</strong>`)
})
