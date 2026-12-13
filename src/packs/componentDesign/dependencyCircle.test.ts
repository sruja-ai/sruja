import { describe, expect, it } from 'vitest'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-dependency-circle'
/** What this rule asks about a diagram: "block", with what it says, for each finding. */
const asked = (m: ReturnType<typeof model>) => runRules(m, packs).filter((f) => f.ruleId === rule).map((f) => [f.targetId, f.why] as const)
const component = (id: string) => node(id, 'component')
const line = (from: string, to: string, interaction = 'call') => edge(from, to, interaction === 'call' ? {} : { interaction })

/* Three components that depend on each other round a circle, each in its own way. */
const circle = () => model([component('a'), component('b'), component('c')], [line('a', 'b'), line('b', 'c', 'depends'), line('c', 'a', 'implements')])

describe(rule, () => {
  it('asks of a circle of dependencies what breaks it, once, naming what is in it and the way it goes round', () => {
    const findings = runRules(circle(), packs).filter((f) => f.ruleId === rule)

    expect(findings.map((f) => [f.packId, f.severity, f.targetId, f.question])).toEqual([
      [manifest.id, 'warn', 'a', 'What breaks this circle?'],
      [manifest.id, 'warn', 'b', 'What breaks this circle?'],
      [manifest.id, 'warn', 'c', 'What breaks this circle?'],
    ])
    expect(new Set(findings.map((f) => f.why)).size).toBe(1)
    expect(findings[0]).toMatchObject({
      why: 'a, b and c depend on each other in a circle: a depends on b, b on c, and c back on a. A change in one comes back to it, and none of them can be understood or tested without the others.',
      suggestion: 'Break it at one line, usually by putting an interface between two of the blocks, so that one depends on what the other offers and not on the other.',
    })
  })

  it('is quiet where the lines run one way', () => {
    expect(asked(model([component('a'), component('b'), component('c')], [line('a', 'b'), line('b', 'c')]))).toEqual([])
    expect(asked(model([component('a')], []))).toEqual([])
  })

  it('does not count a line that sends or streams, since the block it reaches does not know the one that sends', () => {
    expect(asked(model([component('a'), component('b')], [line('a', 'b', 'sends'), line('b', 'a')]))).toEqual([])
    expect(asked(model([component('a'), component('b')], [line('a', 'b', 'stream'), line('b', 'a', 'writes')]))).toEqual([])
  })

  it('does not count a block that is not part of the program', () => {
    // A component and a service that call each other are two programs talking, not a circle inside one.
    expect(asked(model([component('a'), node('svc', 'service')], [line('a', 'svc'), line('svc', 'a')]))).toEqual([])
  })

  it('asks once for each circle', () => {
    const two = model([component('a'), component('b'), component('c'), component('d')], [line('a', 'b', 'depends'), line('b', 'a'), line('c', 'd'), line('d', 'c', 'depends')])

    const found = asked(two)

    // Two cards: one for each circle, each naming its own two.
    expect(found.map(([target]) => target)).toEqual(['a', 'b', 'c', 'd'])
    expect(new Set(found.slice(0, 2).map(([, why]) => why)).size).toBe(1)
    expect(new Set(found.slice(2).map(([, why]) => why)).size).toBe(1)
    expect(found[0]![1]).not.toBe(found[2]![1])
    expect(found[2]![1].startsWith('c and d depend on each other in a circle: c depends on d, and d back on c.')).toBe(true)
  })

  it('lets a line from a block to itself change nothing, whichever place it has among the lines', () => {
    const self = edge('a', 'a', {}, 'self')
    const round = [line('a', 'b'), line('b', 'a')]
    const why = 'a and b depend on each other in a circle: a depends on b, and b back on a. A change in one comes back to it, and none of them can be understood or tested without the others.'

    // A block that calls itself is one block, so it is not a circle: it must not end the way round at once.
    for (const edges of [[self, ...round], [...round, self]]) expect(asked(model([component('a'), component('b')], edges))).toEqual([['a', why], ['b', why]])

    // By itself it is asked nothing.
    expect(asked(model([component('a'), component('b')], [self, line('a', 'b')]))).toEqual([])
  })

  it('asks nothing of the core pack about the same lines, which are inside one process', () => {
    expect(runRules(circle(), packs).filter((f) => f.packId === core.id)).toEqual([])
  })
})
