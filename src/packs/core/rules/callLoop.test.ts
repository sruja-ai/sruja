import { describe, expect, it } from 'vitest'
import { runRules } from '../../../rules/engine.ts'
import type { PackManifest } from '../../../packs/types.ts'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'
import { callLoop } from './callLoop.ts'

const rule = 'core-call-loop'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const asked = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.why])

/** What is said of every circle, after the words that name it. */
const WHY = 'Each call waits for the next to answer, so nothing in the circle finishes until a timeout breaks it, and one request holds a worker at every block on the way round.'

describe(rule, () => {
  it('asks what happens when two services call each other, each waiting for the other', () => {
    const findings = askedBy(rule, model([node('a', 'service'), node('b', 'service')], [edge('a', 'b'), edge('b', 'a')]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      [
        'core-call-loop',
        'high',
        'a->b',
        'What happens when these calls go round in a circle?',
        'Break the circle: let one of them send to a queue instead of waiting, or return at once and tell the caller later.',
      ],
    ])
    // Said about the first call in the drawing, and in the words of the circle it is in.
    expect(findings[0]?.why).toBe(`a calls b, which calls a again. ${WHY}`)
  })

  it('asks once for a circle, however many blocks are in it, and names the way round', () => {
    const ring = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')])

    expect(asked(ring)).toEqual([['a->b', `a calls b, which calls c, which calls a again. ${WHY}`]])
  })

  it('asks once for a knot of calls, where several circles share their blocks', () => {
    const knot = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'a'), edge('b', 'c'), edge('c', 'b'), edge('c', 'a'), edge('a', 'c')])

    expect(targets(knot)).toEqual(['a->b'])
  })

  // From b the first call out leads to c and back to b, and only the second call of c comes back to a.
  it('comes to the end in a knot whose first way out does not lead back', () => {
    const tangled = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c'), edge('c', 'b'), edge('c', 'a')])

    expect(asked(tangled)).toEqual([['a->b', `a calls b, which calls c, which calls a again. ${WHY}`]])
  })

  it('asks of each circle that shares nothing with another', () => {
    const two = model([node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service')], [edge('c', 'd'), edge('d', 'c'), edge('a', 'b'), edge('b', 'a')])

    // In the order of the drawing.
    expect(targets(two)).toEqual(['c->d', 'a->b'])
  })

  it('ignores a message, a take and a stream, since none of them waits', () => {
    const byQueue = model([node('a', 'service'), node('q', 'queue'), node('b', 'service')], [edge('a', 'q', { interaction: 'sends' }), edge('q', 'b', { interaction: 'takes' }), edge('b', 'a')])
    const byStream = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', { interaction: 'stream' }), edge('b', 'a')])

    expect(targets(byQueue)).toEqual([])
    expect(targets(byStream)).toEqual([])
  })

  it('is quiet where the calls only go one way', () => {
    const line = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c'), edge('a', 'c')])

    expect(targets(line)).toEqual([])
  })

  it('asks of a service that calls itself', () => {
    const findings = askedBy(rule, model([node('a', 'service')], [edge('a', 'a')]))

    expect(findings.map((f) => [f.targetId, f.why])).toEqual([['a->a', `a calls itself, and waits for its own answer. ${WHY}`]])
  })

  it('comes to an end on a circle of many blocks', () => {
    const size = 300
    const ring = Array.from({ length: size }, (_, i) => `s${i}`)
    const wide = model(ring.map((id) => node(id, 'service')), ring.map((id, i) => edge(id, ring[(i + 1) % size]!)))

    expect(askedBy(rule, wide).map((f) => f.targetId)).toEqual(['s0->s1'])
  })

  // The walk is kept on a stack of its own, so a circle deeper than the call stack is still read:
  // at five thousand blocks the recursive walk ran out of stack (#196's benchmark found it).
  it('comes to an end on a circle deeper than the call stack', () => {
    const size = 10_000
    const ring = Array.from({ length: size }, (_, at) => `s${at}`)
    const deep = model(ring.map((id) => node(id, 'service')), ring.map((id, at) => edge(id, ring[(at + 1) % size]!)))
    const onlyLoop: PackManifest = { id: 'loop-only', name: 'Loop only', version: '1.0.0', description: 'The call loop rule alone, for a deep drawing.', rules: [callLoop] }

    expect(runRules(deep, [onlyLoop]).map((finding) => finding.targetId)).toEqual(['s0->s1'])
  })

  it('goes on asking of the same call, so that one put aside stays put aside', () => {
    const ring = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')])
    const [first] = targets(ring)

    expect(first).toBe('a->b')
    expect(targets({ ...ring, dismissed: [`${rule}:${first}`] })).toEqual([])
  })

  it('asks about the circle of the trap drawing', async () => {
    expect(asked(await openedTrap())).toEqual([['e3', `Service A calls Service B, which calls Service C, which calls Service A again. ${WHY}`]])
  })
})
