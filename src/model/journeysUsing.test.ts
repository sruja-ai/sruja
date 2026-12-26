import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { journeysUsing } from './journeysUsing.ts'
import type { Step } from './types.ts'

const step = (id: string, rest: Partial<Step>): Step => ({ id, type: 'message', caption: `Caption ${id}`, ...rest })
const shop = {
  ...model([node('web', 'service'), node('pay', 'service'), node('mail', 'service')], [edge('web', 'pay'), edge('web', 'mail')]),
  flows: [
    { id: 'buy', name: 'Buy', steps: [step('s1', { nodes: ['web'] }), step('s2', { edge: 'web->pay' }), step('s3', { edge: 'web->mail', parallel: [step('s4', { nodes: ['pay'] })] })] },
    { id: 'tell', name: 'Tell', steps: [step('s5', { edge: 'web->mail' }), step('s6', { nodes: ['pay'], diagram: 'other' })] },
  ],
}

it('finds each step that lights the block or runs along its connections, at the same time as another too', () => {
  expect(journeysUsing(shop, 'pay')).toEqual([{ flowId: 'buy', name: 'Buy', steps: [{ number: 2, caption: 'Caption s2' }, { number: 3, caption: 'Caption s3' }] }])
})

it('finds none for a block no scenario visits, or in a diagram with no scenario', () => {
  expect(journeysUsing(shop, 'elsewhere')).toEqual([])
  expect(journeysUsing(model([node('pay', 'service')], []), 'pay')).toEqual([])
})
