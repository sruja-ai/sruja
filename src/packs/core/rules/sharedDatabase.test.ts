import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'

const rule = 'core-shared-database'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const asked = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.why])

/** What is said of every shared database, after the words that name who writes to it. */
const WHY = 'Each comes to depend on its tables and their shape, so a change made for one breaks another, and no one of them can say what the data means.'

describe(rule, () => {
  it('asks which service owns a database that two services write to', () => {
    const findings = askedBy(
      rule,
      model([node('orders', 'service'), node('billing', 'service'), node('db', 'database')], [edge('orders', 'db', { interaction: 'writes' }), edge('billing', 'db', { interaction: 'writes' })]),
    )

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      [
        'core-shared-database',
        'info',
        'db',
        'Which service owns this database?',
        'Have one service own the database and its tables, and let the others reach the data through it, or give each its own store.',
      ],
    ])
    expect(findings[0]?.why).toBe(`orders and billing write here. ${WHY}`)
  })

  it('is quiet while only one service writes to it, however many read from it', () => {
    const one = model([node('orders', 'service'), node('reports', 'service'), node('search', 'service'), node('db', 'database')], [
      edge('orders', 'db', { interaction: 'writes' }),
      edge('reports', 'db', { interaction: 'reads' }),
      edge('search', 'db', { interaction: 'reads' }),
    ])

    expect(targets(one)).toEqual([])
  })

  it('counts a line that reads and writes as writing', () => {
    const both = model([node('orders', 'service'), node('billing', 'service'), node('db', 'database')], [edge('orders', 'db', { interaction: 'read-write' }), edge('billing', 'db', { interaction: 'read-write' })])

    expect(targets(both)).toEqual(['db'])
  })

  it('counts a job that writes, beside a service', () => {
    const nightly = model([node('orders', 'service'), node('audit', 'job'), node('db', 'database')], [edge('orders', 'db', { interaction: 'writes' }), edge('audit', 'db', { interaction: 'read-write' })])

    expect(asked(nightly)).toEqual([['db', `orders and audit write here. ${WHY}`]])
  })

  it('counts a service once, however many lines it writes along', () => {
    const twice = model([node('orders', 'service'), node('billing', 'service'), node('db', 'database')], [
      edge('orders', 'db', { interaction: 'writes' }, 'a'),
      edge('orders', 'db', { interaction: 'read-write' }, 'b'),
      edge('billing', 'db', { interaction: 'writes' }),
    ])

    expect(asked(twice)).toEqual([['db', `orders and billing write here. ${WHY}`]])
  })

  it('names three writers in order, the last joined with and', () => {
    const three = model([node('c', 'service'), node('a', 'service'), node('b', 'service'), node('db', 'database')], [
      edge('a', 'db', { interaction: 'writes' }),
      edge('b', 'db', { interaction: 'writes' }),
      edge('c', 'db', { interaction: 'writes' }),
    ])

    expect(asked(three)).toEqual([['db', `a, b and c write here. ${WHY}`]])
  })

  it('asks of each database that several write to', () => {
    const two = model([node('a', 'service'), node('b', 'service'), node('one', 'database'), node('two', 'database')], [
      edge('a', 'one', { interaction: 'writes' }),
      edge('b', 'one', { interaction: 'writes' }),
      edge('a', 'two', { interaction: 'writes' }),
      edge('b', 'two', { interaction: 'writes' }),
    ])

    expect(targets(two)).toEqual(['one', 'two'])
  })

  it('counts only a service or a job as a writer', () => {
    const outside = model([node('app', 'client'), node('lb', 'loadBalancer'), node('db', 'database')], [edge('app', 'db', { interaction: 'writes' }), edge('lb', 'db', { interaction: 'writes' })])

    expect(targets(outside)).toEqual([])
  })

  it('asks nothing of a store that is not a database, however many write to it', () => {
    const files = model([node('a', 'service'), node('b', 'service'), node('files', 'fileStore')], [edge('a', 'files', { interaction: 'writes' }), edge('b', 'files', { interaction: 'writes' })])

    expect(targets(files)).toEqual([])
  })

  it('asks about the shared database of the trap drawing', async () => {
    expect(asked(await openedTrap())).toEqual([['d', `Service A and Service B write here. ${WHY}`]])
  })
})
