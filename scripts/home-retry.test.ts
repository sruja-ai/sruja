import { runRules } from '../src/rules/engine.ts'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import incident from '../docs/examples/checkout-incident.json?raw'
import fixed from '../docs/examples/checkout-fixed.json?raw'
import { drawingText } from '../src/io/drawings.ts'
import { importDiagram } from '../src/io/importExport.ts'
import { checkedDraft, consequences, diagramProposal } from '../src/io/proposedChange.ts'
import { core } from '../src/packs/core/manifest.ts'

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

it('checks the effect of just the proposed retry change on the repaired diagram', async () => {
  const base = await importDiagram(fixed)
  if (!base.ok) throw new Error(base.errors.join(', '))
  const next = {
    ...base.model,
    edges: base.model.edges.map(edge => edge.id === 'e2' ? { ...edge, props: { ...edge.props, retries: 2 } } : edge),
  }
  const plan = diagramProposal(base.model, next, 'Coding agent', true)
  expect(plan.items).toHaveLength(1)
  const draft = await checkedDraft(plan, new Set([0]), [core])
  const impact = consequences(base.model, draft, [core])
  expect(impact.added).toBe(2)
  const blockers = runRules(draft, [core]).filter(f => f.kind === 'invariant')
  expect(blockers.map(f => f.ruleId)).toEqual(expect.arrayContaining(['core-retry-amplification', 'core-unconfirmed-evidence']))
  expect(page).toContain(`Adds ${impact.added} blocking questions`)
})
