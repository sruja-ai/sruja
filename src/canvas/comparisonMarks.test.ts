import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { comparisonMarks, markedBlocks } from './comparisonMarks.ts'

const packs = [core]
const named = (id: string, type: string, name: string) => ({ ...node(id, type), name })

const mine = model(
  [named('api', 'service', 'Orders'), named('db', 'database', 'Orders DB'), named('mail', 'service', 'Mail'), named('log', 'service', 'Log')],
  [edge('api', 'db'), edge('api', 'mail'), edge('mail', 'log')],
)

describe('the marks of a comparison', () => {
  it('names what is only here and what is set differently, and dims the rest', () => {
    const other = model(
      [named('api', 'service', 'Orders'), { ...named('db', 'database', 'Orders DB'), props: { replicas: 3 } }, named('log', 'service', 'Log'), named('queue', 'queue', 'Late mail')],
      [edge('api', 'db')],
    )
    const marks = comparisonMarks({ model: mine, packs }, { model: other, packs })

    expect([...marks.blocks]).toEqual([['mail', 'only-here'], ['db', 'changed']])
    expect([...marks.connections]).toEqual([['api->mail', 'only-here'], ['mail->log', 'only-here']])
    expect(marks.counts).toEqual({ onlyHere: 3, changed: 1, onlyThere: 1 })
    // Both ends of a marked connection stay readable, so only the connection that is the same is dimmed.
    expect([...marks.dimmed.blocks]).toEqual([])
    expect([...marks.dimmed.connections]).toEqual(['api->db'])
    expect(markedBlocks(mine, marks)).toEqual(['mail', 'db', 'api', 'log'])
  })

  it('dims a block that is the same in both and joins no marked connection', () => {
    const other = { ...mine, nodes: mine.nodes.map((own) => (own.id === 'db' ? { ...own, props: { replicas: 3 } } : own)) }
    const marks = comparisonMarks({ model: mine, packs }, { model: other, packs })
    expect([...marks.dimmed.blocks]).toEqual(['api', 'mail', 'log'])
    expect(marks.dimmed.connections.size).toBe(3)
  })

  it('marks a changed item by its id in the open diagram, not in the other one', () => {
    const other = model([named('svc7', 'service', 'Orders'), { ...named('db9', 'database', 'Orders DB'), props: { replicas: 3 } }], [{ ...edge('svc7', 'db9'), label: 'saves' }])
    const marks = comparisonMarks({ model: model(mine.nodes.slice(0, 2), [edge('api', 'db')]), packs }, { model: other, packs })
    expect([...marks.blocks]).toEqual([['db', 'changed']])
    expect([...marks.connections]).toEqual([['api->db', 'changed']])
  })

  it('dims nothing when no block or connection here differs', () => {
    const other = { ...mine, nodes: [...mine.nodes, named('extra', 'service', 'Extra')] }
    const marks = comparisonMarks({ model: mine, packs }, { model: other, packs })
    expect(marks.dimmed.blocks.size + marks.dimmed.connections.size).toBe(0)
    expect(marks.counts).toEqual({ onlyHere: 0, changed: 0, onlyThere: 1 })
  })
})
