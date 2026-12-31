import { expect, it } from 'vitest'
import { frameAt } from '../model/playback.ts'
import { playerSource } from './source.ts'

it('plays the gateway callback forward on both order paths and the charge failure back to the saga', async () => {
  const { drawing } = await playerSource(new URL('https://app.sruja.ai/embed.html?example=order-saga'))
  const { id, model } = drawing
  const diagrams = new Map([[id, model]])
  function step(flowId: string, position: number) {
    const flow = model.flows!.find(item => item.id === flowId)!
    return frameAt(id, diagrams, flow, position - 1)
  }

  expect(model.edges.find(edge => edge.id === 'e-pay-callback')).toMatchObject({
    from: 'paymentGateway', to: 'paymentSvc',
  })
  for (const flow of ['flow-happy', 'flow-out-of-stock']) {
    const callback = step(flow, 7)
    expect(callback.step?.id).toBe('hs7')
    expect(callback.caption).toBe('The gateway calls back: paid.')
    expect(callback.travelling).toEqual([{ edge: 'e-pay-callback', kind: 'call', back: false }])
  }

  expect(model.edges.find(edge => edge.id === 'e-saga-charge')).toMatchObject({
    from: 'sagaOrch', to: 'paymentSvc',
  })
  expect(step('flow-payment-hangs', 6).travelling).toEqual([{ edge: 'e-pay-charge', kind: 'timeout', back: false }])
  expect(step('flow-payment-hangs', 7).travelling).toEqual([{ edge: 'e-saga-charge', kind: 'call', back: true }])
  expect(step('flow-out-of-stock', 11).travelling).toEqual([{ edge: 'e-saga-refund', kind: 'call', back: false }])
  expect(step('flow-out-of-stock', 12).travelling).toEqual([{ edge: 'e-pay-refund', kind: 'call', back: false }])
})
