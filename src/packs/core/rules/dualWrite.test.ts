import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'

const rule = 'core-dual-write'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const asked = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.why])

/** What is said of every service that writes and tells, after the words that name what it writes to and sends to. */
const WHY =
  'If the write holds and the send does not, whatever takes the event never hears of the change. If the send holds and the write does not, it hears of one that never happened.'

const writes = { interaction: 'writes' }
const sends = { interaction: 'sends' }

describe(rule, () => {
  it('asks what happens if the write and the event disagree', () => {
    const findings = askedBy(
      rule,
      model([node('orders', 'service'), node('db', 'database'), node('events', 'queue')], [edge('orders', 'db', writes), edge('orders', 'events', sends)]),
    )

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      [
        'core-dual-write',
        'info',
        'orders',
        'What happens if the write and the event disagree?',
        'Write the event into the database in the same transaction as the change, and have something send it from there: an outbox. A diagram cannot show an outbox yet, so if this has one, put the question aside.',
      ],
    ])
    expect(findings[0]?.why).toBe(`orders writes to db and sends to events. ${WHY}`)
  })

  it('is quiet when a service only writes, or only sends', () => {
    const writesOnly = model([node('orders', 'service'), node('db', 'database'), node('q', 'queue')], [edge('orders', 'db', writes), edge('q', 'orders', { interaction: 'takes' })])
    const sendsOnly = model([node('orders', 'service'), node('db', 'database'), node('q', 'queue')], [edge('orders', 'db', { interaction: 'reads' }), edge('orders', 'q', sends)])

    // Taking from a queue is not telling it of a change, and neither is reading from a database.
    expect(targets(writesOnly)).toEqual([])
    expect(targets(sendsOnly)).toEqual([])
  })

  it('counts a line that reads and writes as writing', () => {
    const both = model([node('orders', 'service'), node('db', 'database'), node('q', 'queue')], [edge('orders', 'db', { interaction: 'read-write' }), edge('orders', 'q', sends)])

    expect(targets(both)).toEqual(['orders'])
  })

  it('does not count a stream as telling a queue', () => {
    const streams = model([node('orders', 'service'), node('db', 'database'), node('other', 'service')], [edge('orders', 'db', writes), edge('orders', 'other', { interaction: 'stream' })])

    expect(targets(streams)).toEqual([])
  })

  it('counts a message sent to a queue, and not one sent to a service', () => {
    const toService = model([node('orders', 'service'), node('db', 'database'), node('shipping', 'service')], [edge('orders', 'db', writes), edge('orders', 'shipping', sends)])

    expect(targets(toService)).toEqual([])
  })

  // The plan says a service. A job that does both is a question for another day.
  it('asks only of a service', () => {
    const job = model([node('nightly', 'job'), node('db', 'database'), node('q', 'queue')], [edge('nightly', 'db', writes), edge('nightly', 'q', sends)])

    expect(targets(job)).toEqual([])
  })

  it('asks once of a service, however many it writes to or sends to, and names them', () => {
    const several = model(
      [node('orders', 'service'), node('one', 'database'), node('two', 'database'), node('three', 'database'), node('q1', 'queue'), node('q2', 'queue')],
      [edge('orders', 'one', writes), edge('orders', 'two', writes), edge('orders', 'three', writes), edge('orders', 'q1', sends), edge('orders', 'q2', sends)],
    )

    expect(asked(several)).toEqual([['orders', `orders writes to one, two and three and sends to q1 and q2. ${WHY}`]])
  })

  it('names a database once that the service writes along two lines', () => {
    const twice = model([node('orders', 'service'), node('db', 'database'), node('q', 'queue')], [
      edge('orders', 'db', writes, 'a'),
      edge('orders', 'db', { interaction: 'read-write' }, 'b'),
      edge('orders', 'q', sends),
    ])

    expect(asked(twice)).toEqual([['orders', `orders writes to db and sends to q. ${WHY}`]])
  })

  it('asks of each service that does both', () => {
    const two = model([node('a', 'service'), node('b', 'service'), node('db', 'database'), node('q', 'queue')], [edge('a', 'db', writes), edge('a', 'q', sends), edge('b', 'db', writes), edge('b', 'q', sends)])

    expect(targets(two)).toEqual(['a', 'b'])
  })

  // The plan asks for this: where an outbox is used and cannot be drawn, putting the question aside has to work.
  it('goes on asking of the same service, so that one put aside stays put aside', () => {
    const both = model([node('orders', 'service'), node('db', 'database'), node('q', 'queue')], [edge('orders', 'db', writes), edge('orders', 'q', sends)])

    expect(targets({ ...both, dismissed: [`${rule}:orders`] })).toEqual([])
  })

  it('asks about Service A of the trap drawing', async () => {
    expect(asked(await openedTrap())).toEqual([['a', `Service A writes to Shared DB and sends to Events. ${WHY}`]])
  })
})
