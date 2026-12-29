import { describe, expect, it } from 'vitest'
import { kindOfWord } from './fromOutline.ts'
import { suggestedBlockType } from './suggestedBlockType.ts'

describe('optional type suggestions for a sketch', () => {
  it.each([
    ['Orders DB', 'database'], ['OrdersDB', 'database'], ['PostgreSQL', 'database'],
    ['Payments API', 'service'], ['PaymentService', 'service'], ['API gateway', 'apiGateway'],
    ['session-cache', 'cache'], ['Redis', 'cache'], ['order_queue', 'queue'],
    ['CustomerService', 'service'], ['OpenSearch', 'searchIndex'],
    ['Email worker', 'service'], ['Nightly worker', 'job'],
  ])('recognises %s', (name, type) => expect(suggestedBlockType(name)).toBe(type))

  it.each(['', '   ', 'Orders', 'Feedback', 'Approval', 'Webhook'])('leaves %s undecided without changing the outline fallback', name => {
    expect(suggestedBlockType(name)).toBeUndefined()
    expect(kindOfWord(name)).toBe('service')
  })
})
