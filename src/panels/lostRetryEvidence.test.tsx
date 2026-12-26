import { ReactFlowProvider } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

// The panel is drawn once, the way a server draws a page (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { deltaBetween } from '../io/reviewDelta.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { ComparisonResult } from './ComparisonResult.tsx'
import { DeltaGroups } from './DeltaGroups.tsx'
import { Inspector } from './Inspector.tsx'

const QUESTION = 'What happens when retries stack on retries?'
const SAFE = { call: 'sync', idempotent: true, circuitBreaker: true }
const checkout = (inner: { retries?: number }): Model =>
  model(
    [node('checkout', 'service'), node('orders', 'service'), node('payments', 'service')],
    [edge('checkout', 'orders', { ...SAFE, retries: 2 }, 'e1'), edge('orders', 'payments', { ...SAFE, ...inner }, 'e2')],
  )

it('lists a question under unverified when its retry count is lost, and under settled when it is set to 0', () => {
  for (const [inner, compared, since] of [
    [{}, 'Unverified in Import: a retry count is not recorded', 'Unverified: a retry count is no longer recorded'],
    [{ retries: 0 }, 'Settled by Import', 'Questions no longer asked'],
  ] as const) {
    const [before, after] = [checkout({ retries: 2 }), checkout(inner)]
    const sheet = renderToStaticMarkup(<ComparisonResult mine={before} other={after} packs={[core]} otherName="Import" />)
    const group = sheet.split('<section').find((part) => part.includes(`aria-label="${compared}"`))
    expect(group).toContain(QUESTION)
    expect(sheet.split(QUESTION)).toHaveLength(2)
    expect(sheet).not.toContain('the other is asked too')
    expect(renderToStaticMarkup(<DeltaGroups delta={deltaBetween(before, after, [core])} />)).toContain(`<strong>${since}</strong><ul><li>${QUESTION}</li>`)
  }
})

it('shows a missing retry count as an empty field, and an explicit 0 as 0', () => {
  const retriesInput = (inner: { retries?: number }) => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: checkout(inner) })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: ['e2'] }, toasts: [] })
    return renderToStaticMarkup(<ReactFlowProvider><Inspector /></ReactFlowProvider>).match(/<[^<]*aria-label="Retries"[^>]*>/)?.[0]
  }
  expect(retriesInput({})).toMatch(/placeholder="Not set"/)
  expect(retriesInput({})).toMatch(/value=""/)
  expect(retriesInput({ retries: 0 })).toMatch(/value="0"/)
})
