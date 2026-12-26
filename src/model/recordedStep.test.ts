import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { addFlow, addStep, flowsOf, recordedStep } from './flows.ts'
import type { Model } from './types.ts'

const drawing = (ids: readonly string[], edges: Model['edges']) => addFlow(model(ids.map((id) => node(id, 'service')), edges))

/** The captions of a scenario recorded by clicking these blocks in order. */
function record(start: Model, clicks: readonly string[]): string[] {
  const recorded = clicks.reduce((m, id) => addStep(m, 'flow1', recordedStep(m, flowsOf(m)[0]!, id)), start)
  return flowsOf(recorded)[0]!.steps.map((step) => step.caption)
}

describe('recording by clicking blocks', () => {
  it('keeps the caller of several services called in turn', () => {
    const shop = drawing(['checkout', 'payment', 'email'], [edge('checkout', 'payment'), edge('checkout', 'email')])
    expect(record(shop, ['checkout', 'payment', 'email'])).toEqual(['checkout', 'checkout calls payment and waits', 'checkout calls email and waits'])
  })

  it('says the called block answers when the caller is clicked again', () => {
    const chain = drawing(['web', 'api', 'db'], [edge('web', 'api'), edge('api', 'db')])
    expect(record(chain, ['web', 'api', 'db', 'api', 'web'])).toEqual(['web', 'web calls api and waits', 'api calls db and waits', 'db answers api', 'api answers web'])
  })

  it('takes a connection the story has not used before reading a click as an answer', () => {
    const shop = drawing(['web', 'cart', 'checkout'], [edge('web', 'cart'), edge('web', 'checkout'), edge('checkout', 'cart')])
    expect(record(shop, ['web', 'cart', 'checkout'])).toEqual(['web', 'web calls cart and waits', 'web calls checkout and waits'])
  })

  it('says only that two blocks connect while the interaction is unspecified', () => {
    const shop = drawing(['web', 'cart'], [{ ...edge('web', 'cart'), props: { interaction: 'unspecified' } }])
    expect(record(shop, ['web', 'cart'])).toEqual(['web', 'web connects to cart'])
  })

  it('lights a block nothing joins to the story', () => {
    expect(record(drawing(['web', 'other'], []), ['web', 'other'])).toEqual(['web', 'other'])
  })
})
